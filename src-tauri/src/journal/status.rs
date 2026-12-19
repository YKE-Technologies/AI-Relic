use crate::db::{self, UserProfile};
use crate::journal::models::{PilotState, HIP_88323_ADDRESS, HIP_88323_NAME};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

// Official Frontier Status.json Flags bitmask
pub const FLAG_DOCKED: u64 = 1 << 0;
pub const FLAG_LANDED: u64 = 1 << 1;
pub const FLAG_SUPERCRUISE: u64 = 1 << 4;
pub const FLAG_FSD_MASS_LOCKED: u64 = 1 << 16;
pub const FLAG_FSD_CHARGING: u64 = 1 << 17;
pub const FLAG_FSD_COOLDOWN: u64 = 1 << 18;
pub const FLAG_OVERHEATING: u64 = 1 << 20;
pub const FLAG_HAS_LAT_LONG: u64 = 1 << 21;

// Official Frontier Status.json Flags2 bitmask (Odyssey+)
pub const FLAG2_ON_FOOT: u64 = 1 << 0;
pub const FLAG2_GLIDE_MODE: u64 = 1 << 12;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LatLonAlt {
    pub body_id: Option<i64>,
    pub body_name: String,
    pub latitude_deg: f64,
    pub longitude_deg: f64,
    pub altitude_m: f64,
    pub heading_deg: Option<f64>,
    pub planet_radius_m: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PilotKinematicAnchor {
    pub user_id: String,
    pub cmdr_name: String,
    pub handle: Option<String>,
    pub ship_type: Option<String>,
    pub is_self: bool,
    pub in_hip88323: bool,
    /// "docked" | "surface_or_orbital" | "glide" | "normal_space" | "supercruise_transit" | "deep_space_sc" | "offline"
    pub mode: String,
    /// "exact" | "estimated" | "sector_only"
    pub confidence: String,
    pub origin_body_id: Option<i64>,
    pub origin_station_name: Option<String>,
    pub dest_body_id: Option<i64>,
    pub dest_name: Option<String>,
    pub departed_at_utc: f64,
    pub sco_active: bool,
    pub fuel_burn_rate_tps: f64,
    pub lat_lon_alt: Option<LatLonAlt>,
    pub pace_factor: f64,
    /// "off" | "docked_only" | "live_telemetry"
    pub privacy_mode: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveTelemetrySnapshot {
    pub self_anchor: Option<PilotKinematicAnchor>,
    pub remote_anchors: Vec<PilotKinematicAnchor>,
    pub privacy_mode: String,
    pub pace_factor: f64,
}

#[derive(Debug, Clone, Default)]
pub struct LiveTelemetryRuntime {
    pub self_anchor: Option<PilotKinematicAnchor>,
    pub remote_anchors: Vec<PilotKinematicAnchor>,
    pub last_fuel_total: Option<f64>,
    pub last_fuel_ts_s: Option<f64>,
    pub last_known_body_id: Option<i64>,
    pub last_mode: Option<String>,
    pub last_dest_body_id: Option<i64>,
    pub last_logged_poi_key: Option<String>,
    pub leg_departed_at_utc: Option<f64>,
    pub privacy_mode: String,
    pub pace_factor: f64,
}

impl LiveTelemetryRuntime {
    pub fn new(privacy_mode: String, pace_factor: f64) -> Self {
        Self {
            privacy_mode,
            pace_factor: pace_factor.clamp(0.45, 2.4),
            ..Self::default()
        }
    }

    pub fn snapshot(&self) -> LiveTelemetrySnapshot {
        LiveTelemetrySnapshot {
            self_anchor: self.self_anchor.clone(),
            remote_anchors: self.remote_anchors.clone(),
            privacy_mode: if self.privacy_mode.is_empty() {
                "live_telemetry".to_string()
            } else {
                self.privacy_mode.clone()
            },
            pace_factor: if self.pace_factor <= 0.0 {
                1.0
            } else {
                self.pace_factor
            },
        }
    }

    /// Updates the live kinematic anchor from a freshly parsed `Status.json` payload plus SQLite pilot/body state.
    pub fn ingest_status_json(
        &mut self,
        conn: &Connection,
        raw: &Value,
        pilot: &PilotState,
        profile: &UserProfile,
    ) -> PilotKinematicAnchor {
        let now_rfc = raw
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        let now_s = DateTime::parse_from_rfc3339(&now_rfc)
            .map(|dt| dt.timestamp_millis() as f64 / 1000.0)
            .unwrap_or_else(|_| Utc::now().timestamp_millis() as f64 / 1000.0);

        let flags = raw.get("Flags").and_then(Value::as_u64).unwrap_or(0);
        let flags2 = raw.get("Flags2").and_then(Value::as_u64).unwrap_or(0);

        let is_docked = (flags & FLAG_DOCKED) != 0;
        let is_supercruise = (flags & FLAG_SUPERCRUISE) != 0;
        let is_overheating = (flags & FLAG_OVERHEATING) != 0;
        let has_lat_long = (flags & FLAG_HAS_LAT_LONG) != 0;
        let is_glide = (flags2 & FLAG2_GLIDE_MODE) != 0;

        let in_hip = pilot.current_system_address == Some(HIP_88323_ADDRESS)
            || pilot
                .current_system
                .as_deref()
                .map(|s| s.eq_ignore_ascii_case(HIP_88323_NAME))
                .unwrap_or(false);

        // Fuel burn rate detection for SCO (Supercruise Overcharge)
        let fuel_main = raw
            .pointer("/Fuel/FuelMain")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        let fuel_res = raw
            .pointer("/Fuel/FuelReservoir")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        let total_fuel = fuel_main + fuel_res;
        let mut burn_rate_tps = 0.0;
        if total_fuel > 0.0 {
            if let (Some(prev_fuel), Some(prev_ts)) = (self.last_fuel_total, self.last_fuel_ts_s) {
                let dt = now_s - prev_ts;
                if (0.45..=20.0).contains(&dt) && prev_fuel >= total_fuel {
                    burn_rate_tps = (prev_fuel - total_fuel) / dt;
                }
            }
            self.last_fuel_total = Some(total_fuel);
            self.last_fuel_ts_s = Some(now_s);
        }

        // Normal SC burns ~0.0002 - 0.002 t/s; SCO spikes to ~0.03 - 0.5+ t/s
        let sco_active = is_supercruise
            && (burn_rate_tps > 0.015 || (burn_rate_tps > 0.008 && is_overheating));

        // Parse body-local spherical coordinates whenever HasLatLong is active
        let lat_lon_alt = if has_lat_long {
            let lat = raw.get("Latitude").and_then(Value::as_f64);
            let lon = raw.get("Longitude").and_then(Value::as_f64);
            let alt = raw.get("Altitude").and_then(Value::as_f64);
            let body_name = raw
                .get("BodyName")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| pilot.current_body_name.clone());
            match (lat, lon, body_name) {
                (Some(latitude_deg), Some(longitude_deg), Some(bname)) => {
                    let body_id = resolve_body_id_by_name(conn, &bname).or(pilot.current_body_id);
                    if let Some(bid) = body_id {
                        self.last_known_body_id = Some(bid);
                    }
                    Some(LatLonAlt {
                        body_id,
                        body_name: bname,
                        latitude_deg,
                        longitude_deg,
                        altitude_m: alt.unwrap_or(0.0).max(0.0),
                        heading_deg: raw.get("Heading").and_then(Value::as_f64),
                        planet_radius_m: raw.get("PlanetRadius").and_then(Value::as_f64),
                    })
                }
                _ => None,
            }
        } else {
            None
        };

        // Parse live Destination target (if locked inside HIP 88323)
        let dest_obj = raw.get("Destination");
        let dest_sys = dest_obj
            .and_then(|d| d.get("System"))
            .and_then(Value::as_i64);
        let dest_raw_body = dest_obj.and_then(|d| d.get("Body")).and_then(Value::as_i64);
        let dest_name = dest_obj
            .and_then(|d| d.get("Name"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .filter(|s| !s.trim().is_empty());

        let dest_body_id = if dest_sys == Some(HIP_88323_ADDRESS) || (dest_sys.is_none() && in_hip)
        {
            resolve_destination_body_id(conn, dest_raw_body, dest_name.as_deref())
        } else {
            None
        };

        // Empirically log dynamic surface POIs locked in the Nav Panel (e.g. Irregular Markers, Crash Site, Artificial Structure)
        // once per distinct lock so AI-Relic tracks whether they persist across multiple days/sessions.
        if in_hip && dest_sys == Some(HIP_88323_ADDRESS) {
            if let (Some(bid), Some(ref dname)) = (dest_body_id, &dest_name) {
                if is_dynamic_surface_poi_name(conn, dname) {
                    let poi_dedup = format!("{bid}::{}", dname.to_ascii_lowercase());
                    if self.last_logged_poi_key.as_deref() != Some(poi_dedup.as_str()) {
                        let (lat, lon) = match &lat_lon_alt {
                            Some(l) if l.body_id == Some(bid) => {
                                (Some(l.latitude_deg), Some(l.longitude_deg))
                            }
                            _ => (None, None),
                        };
                        let _ = db::record_surface_poi(
                            conn,
                            bid,
                            dname,
                            "human_poi",
                            lat,
                            lon,
                            &now_rfc,
                        );
                        self.last_logged_poi_key = Some(poi_dedup);
                    }
                }
            }
        }

        // Keep track of last known exact body anchor from journal pilot state too
        if let Some(bid) = pilot.current_body_id {
            if !is_supercruise || self.last_known_body_id.is_none() {
                self.last_known_body_id = Some(bid);
            }
        }
        let origin_body_id = lat_lon_alt
            .as_ref()
            .and_then(|l| l.body_id)
            .or(self.last_known_body_id)
            .or(pilot.current_body_id)
            .or(Some(1)); // Star A arrival fallback inside HIP 88323

        // Determine honest 3-tier flight mode & confidence
        let (mode, confidence) = if !in_hip {
            ("offline".to_string(), "sector_only".to_string())
        } else if is_docked || pilot.docked {
            ("docked".to_string(), "exact".to_string())
        } else if is_glide && lat_lon_alt.is_some() {
            ("glide".to_string(), "exact".to_string())
        } else if lat_lon_alt.is_some() {
            ("surface_or_orbital".to_string(), "exact".to_string())
        } else if is_supercruise {
            if dest_body_id.is_some() && dest_body_id != origin_body_id {
                ("supercruise_transit".to_string(), "estimated".to_string())
            } else {
                ("deep_space_sc".to_string(), "sector_only".to_string())
            }
        } else {
            ("normal_space".to_string(), "exact".to_string())
        };

        // Reset leg departure timestamp cleanly on transition INTO supercruise_transit or new target
        let entering_transit = mode == "supercruise_transit"
            && (self.last_mode.as_deref() != Some("supercruise_transit")
                || self.last_dest_body_id != dest_body_id
                || self.leg_departed_at_utc.is_none());
        if entering_transit || mode != "supercruise_transit" {
            self.leg_departed_at_utc = Some(now_s);
        }

        self.last_mode = Some(mode.clone());
        self.last_dest_body_id = dest_body_id;

        let privacy_mode = if self.privacy_mode.is_empty() {
            "live_telemetry".to_string()
        } else {
            self.privacy_mode.clone()
        };

        let anchor = PilotKinematicAnchor {
            user_id: profile.user_id.clone(),
            cmdr_name: pilot
                .cmdr_name
                .clone()
                .unwrap_or_else(|| profile.cmdr_name.clone()),
            handle: profile.handle.clone(),
            ship_type: pilot.ship_type.clone(),
            is_self: true,
            in_hip88323: in_hip,
            mode,
            confidence,
            origin_body_id,
            origin_station_name: pilot.docked_station.clone(),
            dest_body_id,
            dest_name,
            departed_at_utc: self.leg_departed_at_utc.unwrap_or(now_s),
            sco_active,
            fuel_burn_rate_tps: burn_rate_tps,
            lat_lon_alt,
            pace_factor: if self.pace_factor <= 0.0 {
                1.0
            } else {
                self.pace_factor
            },
            privacy_mode,
            updated_at: now_rfc,
        };

        self.self_anchor = Some(anchor.clone());
        anchor
    }

    /// Fallback anchor derived purely from journal `pilot_state` when `Status.json` is absent.
    pub fn seed_from_pilot_state(&mut self, pilot: &PilotState, profile: &UserProfile) {
        if self.self_anchor.is_some() {
            return;
        }
        let in_hip = pilot.current_system_address == Some(HIP_88323_ADDRESS)
            || pilot
                .current_system
                .as_deref()
                .map(|s| s.eq_ignore_ascii_case(HIP_88323_NAME))
                .unwrap_or(false);
        let now_rfc = pilot
            .updated_at
            .clone()
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        let now_s = DateTime::parse_from_rfc3339(&now_rfc)
            .map(|dt| dt.timestamp_millis() as f64 / 1000.0)
            .unwrap_or_else(|_| Utc::now().timestamp_millis() as f64 / 1000.0);

        self.last_known_body_id = pilot.current_body_id;
        let mode = if !in_hip {
            "offline"
        } else if pilot.docked {
            "docked"
        } else {
            "normal_space"
        };

        self.self_anchor = Some(PilotKinematicAnchor {
            user_id: profile.user_id.clone(),
            cmdr_name: pilot
                .cmdr_name
                .clone()
                .unwrap_or_else(|| profile.cmdr_name.clone()),
            handle: profile.handle.clone(),
            ship_type: pilot.ship_type.clone(),
            is_self: true,
            in_hip88323: in_hip,
            mode: mode.to_string(),
            confidence: if in_hip { "exact" } else { "sector_only" }.to_string(),
            origin_body_id: pilot.current_body_id.or(Some(1)),
            origin_station_name: pilot.docked_station.clone(),
            dest_body_id: None,
            dest_name: None,
            departed_at_utc: now_s,
            sco_active: false,
            fuel_burn_rate_tps: 0.0,
            lat_lon_alt: None,
            pace_factor: if self.pace_factor <= 0.0 {
                1.0
            } else {
                self.pace_factor
            },
            privacy_mode: if self.privacy_mode.is_empty() {
                "live_telemetry".to_string()
            } else {
                self.privacy_mode.clone()
            },
            updated_at: now_rfc,
        });
    }
}

/// Safely reads `Status.json` (tolerates Elite Dangerous transient empty/mid-write files).
pub fn read_status_json_file(dir: &Path) -> Option<Value> {
    let path = dir.join("Status.json");
    if !path.exists() {
        return None;
    }
    let text = fs::read_to_string(&path).ok()?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    serde_json::from_str::<Value>(trimmed).ok()
}

pub fn resolve_body_id_by_name(conn: &Connection, body_name: &str) -> Option<i64> {
    let clean = body_name.trim();
    if clean.is_empty() {
        return None;
    }
    conn.query_row(
        "SELECT body_id FROM system_bodies WHERE LOWER(name) = LOWER(?1) LIMIT 1",
        params![clean],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn resolve_destination_body_id(
    conn: &Connection,
    raw_body: Option<i64>,
    dest_name: Option<&str>,
) -> Option<i64> {
    if let Some(bid) = raw_body {
        if bid > 0 {
            let exists = conn
                .query_row(
                    "SELECT body_id FROM system_bodies WHERE body_id = ?1",
                    params![bid],
                    |r| r.get::<_, i64>(0),
                )
                .optional()
                .ok()
                .flatten();
            if exists.is_some() {
                return exists;
            }
        }
    }

    let name = dest_name?.trim();
    if name.is_empty() {
        return None;
    }

    if let Some(bid) = resolve_body_id_by_name(conn, name) {
        return Some(bid);
    }

    // Check active construction depots by station_name
    if let Some(bid) = conn
        .query_row(
            "SELECT body_id FROM active_depots WHERE LOWER(station_name) = LOWER(?1) AND body_id IS NOT NULL LIMIT 1",
            params![name],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .ok()
        .flatten()
    {
        return Some(bid);
    }

    // Check staged HIP 88323 carriers by callsign or name
    if let Some(bid) = conn
        .query_row(
            "SELECT parked_body_id FROM fleet_carriers WHERE parked_body_id IS NOT NULL AND (LOWER(callsign) = LOWER(?1) OR LOWER(COALESCE(name, '')) = LOWER(?1) OR LOWER(?1) LIKE '%' || LOWER(callsign) || '%') LIMIT 1",
            params![name],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .ok()
        .flatten()
    {
        return Some(bid);
    }

    // Fallback: match Star A if destination is root system or primary star
    if name.eq_ignore_ascii_case(HIP_88323_NAME) {
        return Some(1);
    }
    None
}

/// Returns true when a locked HIP 88323 `Destination.Name` is a surface/dynamic POI rather than
/// a body, permanent station, active construction depot, or Fleet Carrier.
fn is_dynamic_surface_poi_name(conn: &Connection, name: &str) -> bool {
    let clean = name.trim();
    if clean.is_empty()
        || clean.starts_with('$')
        || clean.eq_ignore_ascii_case(HIP_88323_NAME)
        || clean.to_ascii_lowercase().contains("construction site")
        || clean.to_ascii_lowercase().contains("resource extraction")
        || clean.to_ascii_lowercase().contains("nav beacon")
    {
        return false;
    }
    if resolve_body_id_by_name(conn, clean).is_some() {
        return false;
    }
    let known_station: bool = conn
        .query_row(
            "SELECT 1 FROM system_stations WHERE LOWER(name) = LOWER(?1) LIMIT 1",
            params![clean],
            |_| Ok(true),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or(false);
    if known_station {
        return false;
    }
    let known_depot: bool = conn
        .query_row(
            "SELECT 1 FROM active_depots WHERE LOWER(station_name) = LOWER(?1) LIMIT 1",
            params![clean],
            |_| Ok(true),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or(false);
    if known_depot {
        return false;
    }
    let known_carrier: bool = conn
        .query_row(
            "SELECT 1 FROM fleet_carriers WHERE LOWER(callsign) = LOWER(?1) OR LOWER(COALESCE(name, '')) = LOWER(?1) OR LOWER(?1) LIKE '%' || LOWER(callsign) || '%' LIMIT 1",
            params![clean],
            |_| Ok(true),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or(false);
    !known_carrier
}

/// Applies the user's privacy setting before publishing an anchor to YTEC Supabase.
pub fn redact_anchor_for_publish(anchor: &PilotKinematicAnchor) -> Option<PilotKinematicAnchor> {
    match anchor.privacy_mode.as_str() {
        "off" => None,
        "docked_only" => {
            let mut copy = anchor.clone();
            copy.is_self = false;
            copy.lat_lon_alt = None;
            copy.sco_active = false;
            copy.fuel_burn_rate_tps = 0.0;
            if copy.mode != "docked" {
                copy.mode = "deep_space_sc".to_string();
                copy.confidence = "sector_only".to_string();
                copy.dest_body_id = None;
                copy.dest_name = None;
            }
            Some(copy)
        }
        _ => {
            let mut copy = anchor.clone();
            copy.is_self = false;
            Some(copy)
        }
    }
}

pub fn load_telemetry_prefs(conn: &Connection) -> (String, f64) {
    let privacy = db::get_setting_str(conn, "telemetry_privacy_mode")
        .unwrap_or_else(|| "live_telemetry".to_string());
    let pace = db::get_setting_str(conn, "sc_pace_factor")
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(1.0)
        .clamp(0.45, 2.4);
    (privacy, pace)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use serde_json::json;

    #[test]
    fn parses_orbital_cruise_then_supercruise_transit_and_detects_sco_fuel_spike() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let pilot = PilotState {
            cmdr_name: Some("Dylan Duval".to_string()),
            ship_type: Some("Mandalay".to_string()),
            current_system: Some("HIP 88323".to_string()),
            current_system_address: Some(HIP_88323_ADDRESS),
            current_body_id: Some(23),
            current_body_name: Some("HIP 88323 B 3".to_string()),
            docked: false,
            ..PilotState::default()
        };
        let profile = db::resolve_active_profile(&conn, None, &pilot).unwrap();
        let mut rt = LiveTelemetryRuntime::new("live_telemetry".to_string(), 1.0);

        // 1. Mapping HIP 88323 B 3 in orbital cruise (HasLatLong + Supercruise) -> Tier 1 EXACT
        let s1 = json!({
            "timestamp": "2026-12-14T11:40:00Z",
            "Flags": FLAG_SUPERCRUISE | FLAG_HAS_LAT_LONG,
            "Flags2": 0,
            "Fuel": { "FuelMain": 32.0, "FuelReservoir": 0.50 },
            "BodyName": "HIP 88323 B 3",
            "Latitude": 18.5,
            "Longitude": -44.2,
            "Altitude": 145000.0,
            "Heading": 92.0,
            "PlanetRadius": 4120000.0,
            "Destination": { "System": HIP_88323_ADDRESS, "Body": 46, "Name": "HIP 88323 BC 1" }
        });
        let a1 = rt.ingest_status_json(&conn, &s1, &pilot, &profile);
        assert_eq!(a1.mode, "surface_or_orbital");
        assert_eq!(a1.confidence, "exact");
        assert_eq!(a1.origin_body_id, Some(23));
        assert!(a1.lat_lon_alt.is_some());
        assert!(!a1.sco_active);

        // 2. Leaves B 3 orbital cruise heading for BC 1 with normal SC fuel burn -> Tier 2 ESTIMATED
        let s2 = json!({
            "timestamp": "2026-12-14T11:40:05Z",
            "Flags": FLAG_SUPERCRUISE,
            "Flags2": 0,
            "Fuel": { "FuelMain": 31.998, "FuelReservoir": 0.50 },
            "Destination": { "System": HIP_88323_ADDRESS, "Body": 46, "Name": "HIP 88323 BC 1" }
        });
        let a2 = rt.ingest_status_json(&conn, &s2, &pilot, &profile);
        assert_eq!(a2.mode, "supercruise_transit");
        assert_eq!(a2.confidence, "estimated");
        assert_eq!(a2.origin_body_id, Some(23));
        assert_eq!(a2.dest_body_id, Some(46));
        assert!(!a2.sco_active);

        // 3. Triggers SCO boost (0.40 t burned in 2 seconds -> 0.20 t/s)
        let s3 = json!({
            "timestamp": "2026-12-14T11:40:07Z",
            "Flags": FLAG_SUPERCRUISE | FLAG_OVERHEATING,
            "Flags2": 0,
            "Fuel": { "FuelMain": 31.598, "FuelReservoir": 0.50 },
            "Destination": { "System": HIP_88323_ADDRESS, "Body": 46, "Name": "HIP 88323 BC 1" }
        });
        let a3 = rt.ingest_status_json(&conn, &s3, &pilot, &profile);
        assert_eq!(a3.mode, "supercruise_transit");
        assert!(a3.sco_active);
        assert!(a3.fuel_burn_rate_tps > 0.15);

        // 4. Privacy redaction check
        let mut hidden = a3.clone();
        hidden.privacy_mode = "off".to_string();
        assert!(redact_anchor_for_publish(&hidden).is_none());

        let mut docked_only = a3.clone();
        docked_only.privacy_mode = "docked_only".to_string();
        let red = redact_anchor_for_publish(&docked_only).unwrap();
        assert_eq!(red.confidence, "sector_only");
        assert!(red.dest_body_id.is_none());
    }
}
