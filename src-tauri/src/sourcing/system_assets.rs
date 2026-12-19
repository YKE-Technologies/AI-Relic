use crate::db::{self, LandingPads, StationEconomyShare};
use crate::journal::models::{HIP_88323_ADDRESS, HIP_88323_NAME};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const SPANSH_HIP_88323_DUMP_URL: &str = "https://spansh.co.uk/api/dump/560182888811";
const ARDENT_HIP_88323_STATIONS_URL: &str =
    "https://api.ardent-insight.com/v2/system/name/HIP%2088323/stations";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicAssetsSyncSummary {
    pub spansh_stations: usize,
    pub ardent_stations: usize,
    pub stations_upserted: usize,
    pub bodies_matched: usize,
    pub synced_at: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct PublicStationRecord {
    pub market_id: i64,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub name: String,
    pub station_type: Option<String>,
    pub controlling_faction: Option<String>,
    pub primary_economy: Option<String>,
    pub economies: Vec<StationEconomyShare>,
    pub services: Vec<String>,
    pub distance_to_arrival_ls: Option<f64>,
    pub landing_pads: Option<LandingPads>,
    pub state: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub source: &'static str,
    pub updated_at: String,
}

fn is_carrier_type(raw: Option<&str>) -> bool {
    raw.map(|s| s.to_ascii_lowercase().contains("carrier"))
        .unwrap_or(false)
}

fn parse_spansh_station(
    st: &Value,
    body_id: Option<i64>,
    body_name: Option<&str>,
    fallback_ts: &str,
) -> Option<PublicStationRecord> {
    let market_id = st.get("id").and_then(Value::as_i64)?;
    let name = st.get("name").and_then(Value::as_str)?.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let station_type = st
        .get("type")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if is_carrier_type(station_type.as_deref()) {
        return None;
    }

    let controlling_faction = st
        .get("controllingFaction")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let primary_economy = st
        .get("primaryEconomy")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let state = st
        .get("controllingFactionState")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut raw_econ: Vec<(String, f64)> = st
        .get("economies")
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter_map(|(k, v)| {
                    let w = v.as_f64()?;
                    let clean = k.trim().to_string();
                    if clean.is_empty() || w <= 0.0 {
                        None
                    } else {
                        Some((clean, w))
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    raw_econ.sort_by(|a, b| b.1.total_cmp(&a.1));
    let total_w: f64 = raw_econ.iter().map(|(_, w)| *w).sum();
    let economies: Vec<StationEconomyShare> = if total_w > 0.0 {
        raw_econ
            .into_iter()
            .map(|(name, w)| StationEconomyShare {
                name,
                proportion: w / total_w,
            })
            .collect()
    } else {
        Vec::new()
    };

    let services: Vec<String> = st
        .get("services")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let landing_pads = st.get("landingPads").and_then(|p| {
        Some(LandingPads {
            large: p.get("large")?.as_i64()? as i32,
            medium: p.get("medium")?.as_i64()? as i32,
            small: p.get("small")?.as_i64()? as i32,
        })
    });

    let distance_to_arrival_ls = st.get("distanceToArrival").and_then(Value::as_f64);
    let latitude_deg = st.get("latitude").and_then(Value::as_f64);
    let longitude_deg = st.get("longitude").and_then(Value::as_f64);
    let updated_at = st
        .get("updateTime")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| fallback_ts.to_string());

    Some(PublicStationRecord {
        market_id,
        body_id,
        body_name: body_name.map(str::to_string),
        name,
        station_type,
        controlling_faction,
        primary_economy,
        economies,
        services,
        distance_to_arrival_ls,
        landing_pads,
        state,
        latitude_deg,
        longitude_deg,
        source: "spansh",
        updated_at,
    })
}

pub fn parse_spansh_dump(payload: &Value, fallback_ts: &str) -> Vec<PublicStationRecord> {
    let root = payload.get("system").unwrap_or(payload);
    if let Some(addr) = root.get("id64").and_then(Value::as_i64) {
        if addr != HIP_88323_ADDRESS {
            return Vec::new();
        }
    }
    let mut out = Vec::new();
    if let Some(arr) = root.get("stations").and_then(Value::as_array) {
        for st in arr {
            if let Some(rec) = parse_spansh_station(st, None, None, fallback_ts) {
                out.push(rec);
            }
        }
    }
    if let Some(bodies) = root.get("bodies").and_then(Value::as_array) {
        for body in bodies {
            let bid = body.get("bodyId").and_then(Value::as_i64);
            let bname = body.get("name").and_then(Value::as_str);
            if let Some(arr) = body.get("stations").and_then(Value::as_array) {
                for st in arr {
                    if let Some(rec) = parse_spansh_station(st, bid, bname, fallback_ts) {
                        out.push(rec);
                    }
                }
            }
        }
    }
    out
}

pub fn parse_ardent_stations(payload: &Value, fallback_ts: &str) -> Vec<PublicStationRecord> {
    let Some(arr) = payload.as_array() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for st in arr {
        let Some(market_id) = st.get("marketId").and_then(Value::as_i64) else {
            continue;
        };
        let Some(name) = st
            .get("stationName")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let station_type = st
            .get("stationType")
            .and_then(Value::as_str)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if is_carrier_type(station_type.as_deref()) {
            continue;
        }
        let body_name = st
            .get("bodyName")
            .and_then(Value::as_str)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let primary_economy = st
            .get("economy")
            .and_then(Value::as_str)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let distance_to_arrival_ls = st.get("distanceToArrival").and_then(Value::as_f64);
        let updated_at = st
            .get("updatedAt")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| fallback_ts.to_string());

        out.push(PublicStationRecord {
            market_id,
            body_id: None,
            body_name,
            name: name.to_string(),
            station_type,
            controlling_faction: None,
            primary_economy,
            economies: Vec::new(),
            services: Vec::new(),
            distance_to_arrival_ls,
            landing_pads: None,
            state: None,
            latitude_deg: None,
            longitude_deg: None,
            source: "ardent",
            updated_at,
        });
    }
    out
}

pub fn merge_public_records(
    spansh: Vec<PublicStationRecord>,
    ardent: Vec<PublicStationRecord>,
) -> Vec<PublicStationRecord> {
    let mut by_market: HashMap<i64, PublicStationRecord> = HashMap::new();
    for rec in spansh {
        by_market.insert(rec.market_id, rec);
    }
    for ard in ardent {
        if let Some(existing) = by_market.get_mut(&ard.market_id) {
            if existing.station_type.is_none() && ard.station_type.is_some() {
                existing.station_type = ard.station_type;
            }
            if existing.body_name.is_none() && ard.body_name.is_some() {
                existing.body_name = ard.body_name;
            }
            if existing.primary_economy.is_none() && ard.primary_economy.is_some() {
                existing.primary_economy = ard.primary_economy;
            }
            if existing.distance_to_arrival_ls.is_none() && ard.distance_to_arrival_ls.is_some() {
                existing.distance_to_arrival_ls = ard.distance_to_arrival_ls;
            }
        } else {
            by_market.insert(ard.market_id, ard);
        }
    }
    let mut merged: Vec<PublicStationRecord> = by_market.into_values().collect();
    merged.sort_by_key(|r| r.market_id);
    merged
}

fn infer_station_type_fallback(rec: &PublicStationRecord) -> String {
    if let Some(ref st) = rec.station_type {
        if !st.trim().is_empty() {
            return st.trim().to_string();
        }
    }
    let has_const = rec
        .services
        .iter()
        .any(|s| s.eq_ignore_ascii_case("Construction Services"));
    if has_const && rec.latitude_deg.is_some() {
        return "PlanetaryConstructionDepot".to_string();
    }
    if rec.latitude_deg.is_some() {
        return "Planetary Outpost".to_string();
    }
    "Station".to_string()
}

pub fn persist_public_station_records(
    conn: &Connection,
    records: &[PublicStationRecord],
    synced_at: &str,
) -> Result<(usize, usize), String> {
    // Load body name -> body_id map so Ardent bodyName strings resolve cleanly
    let mut body_id_by_name: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT body_id, name FROM system_bodies")
            .map_err(|e| format!("prepare body lookup: {e}"))?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| format!("query body lookup: {e}"))?;
        for row in rows.flatten() {
            body_id_by_name.insert(row.1.to_ascii_lowercase(), row.0);
        }
    }

    let mut open_depot_ids: HashSet<i64> = HashSet::new();
    {
        let mut stmt = conn
            .prepare("SELECT market_id FROM active_depots WHERE complete = 0 AND failed = 0")
            .map_err(|e| format!("prepare open depots: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .map_err(|e| format!("query open depots: {e}"))?;
        for id in rows.flatten() {
            open_depot_ids.insert(id);
        }
    }

    let mut upserted = 0usize;
    let mut bodies_matched: HashSet<i64> = HashSet::new();

    for rec in records {
        let resolved_type = infer_station_type_fallback(rec);
        let is_depot_type = resolved_type.to_ascii_lowercase().contains("constructiondepot");
        if is_depot_type && open_depot_ids.contains(&rec.market_id) {
            continue;
        }

        let resolved_body_id = rec.body_id.or_else(|| {
            rec.body_name
                .as_ref()
                .and_then(|n| body_id_by_name.get(&n.to_ascii_lowercase()).copied())
        });
        if let Some(bid) = resolved_body_id {
            bodies_matched.insert(bid);
        }

        let economies_json =
            serde_json::to_string(&rec.economies).unwrap_or_else(|_| "[]".to_string());
        let services_json =
            serde_json::to_string(&rec.services).unwrap_or_else(|_| "[]".to_string());
        let pads_json = rec
            .landing_pads
            .as_ref()
            .and_then(|p| serde_json::to_string(p).ok());

        let existing_source: Option<String> = conn
            .query_row(
                "SELECT source FROM system_stations WHERE market_id = ?1",
                params![rec.market_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("check station source {}: {e}", rec.market_id))?;

        if existing_source.as_deref() == Some("local_journal") {
            // Strict precedence: local journal wins; only backfill missing coordinates / body_id / pads
            conn.execute(
                r#"
                UPDATE system_stations SET
                    body_id = COALESCE(body_id, ?1),
                    controlling_faction = COALESCE(controlling_faction, ?2),
                    primary_economy = COALESCE(primary_economy, ?3),
                    economies_json = CASE WHEN economies_json = '[]' AND ?4 != '[]' THEN ?4 ELSE economies_json END,
                    services_json = CASE WHEN services_json = '[]' AND ?5 != '[]' THEN ?5 ELSE services_json END,
                    distance_to_arrival_ls = COALESCE(distance_to_arrival_ls, ?6),
                    landing_pads_json = COALESCE(landing_pads_json, ?7),
                    latitude_deg = COALESCE(latitude_deg, ?8),
                    longitude_deg = COALESCE(longitude_deg, ?9)
                WHERE market_id = ?10
                "#,
                params![
                    resolved_body_id,
                    rec.controlling_faction,
                    rec.primary_economy,
                    economies_json,
                    services_json,
                    rec.distance_to_arrival_ls,
                    pads_json,
                    rec.latitude_deg,
                    rec.longitude_deg,
                    rec.market_id
                ],
            )
            .map_err(|e| format!("backfill journal station {}: {e}", rec.market_id))?;
        } else {
            conn.execute(
                r#"
                INSERT INTO system_stations (
                    market_id, body_id, name, station_type, controlling_faction, primary_economy,
                    economies_json, services_json, distance_to_arrival_ls, landing_pads_json,
                    state, latitude_deg, longitude_deg, source, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
                ON CONFLICT(market_id) DO UPDATE SET
                    body_id = COALESCE(excluded.body_id, system_stations.body_id),
                    name = excluded.name,
                    station_type = excluded.station_type,
                    controlling_faction = COALESCE(excluded.controlling_faction, system_stations.controlling_faction),
                    primary_economy = COALESCE(excluded.primary_economy, system_stations.primary_economy),
                    economies_json = CASE WHEN excluded.economies_json != '[]' THEN excluded.economies_json ELSE system_stations.economies_json END,
                    services_json = CASE WHEN excluded.services_json != '[]' THEN excluded.services_json ELSE system_stations.services_json END,
                    distance_to_arrival_ls = COALESCE(excluded.distance_to_arrival_ls, system_stations.distance_to_arrival_ls),
                    landing_pads_json = COALESCE(excluded.landing_pads_json, system_stations.landing_pads_json),
                    state = COALESCE(excluded.state, system_stations.state),
                    latitude_deg = COALESCE(excluded.latitude_deg, system_stations.latitude_deg),
                    longitude_deg = COALESCE(excluded.longitude_deg, system_stations.longitude_deg),
                    source = excluded.source,
                    updated_at = excluded.updated_at
                "#,
                params![
                    rec.market_id,
                    resolved_body_id,
                    rec.name,
                    resolved_type,
                    rec.controlling_faction,
                    rec.primary_economy,
                    economies_json,
                    services_json,
                    rec.distance_to_arrival_ls,
                    pads_json,
                    rec.state,
                    rec.latitude_deg,
                    rec.longitude_deg,
                    rec.source,
                    rec.updated_at
                ],
            )
            .map_err(|e| format!("upsert public station {}: {e}", rec.market_id))?;
        }

        if let Some(bid) = resolved_body_id {
            let _ = conn.execute(
                "UPDATE system_signals SET body_id = ?1 WHERE LOWER(signal_name) = LOWER(?2) AND body_id IS NULL",
                params![bid, rec.name],
            );
        }
        upserted += 1;
    }

    db::set_setting_str(conn, "hip_88323_public_assets_synced_at", synced_at)?;
    Ok((upserted, bodies_matched.len()))
}

/// Strictly one-way read-only GET against Spansh's HIP 88323 system dump and Ardent's
/// HIP 88323 station endpoint. Zero CMDR, squadron, carrier, or build plan data is ever sent.
pub async fn fetch_hip_88323_public_assets(
    local_only_mode: bool,
) -> Result<(Vec<PublicStationRecord>, usize, usize, Vec<String>), String> {
    if local_only_mode {
        return Err(
            "Local-Only Mode is active: external read-only Spansh/Ardent lookups are disabled."
                .to_string(),
        );
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(14))
        .user_agent("AI-Relic-ReadOnly-Lookup/0.1")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let now = Utc::now().to_rfc3339();
    let mut warnings = Vec::new();

    let spansh_records = match client.get(SPANSH_HIP_88323_DUMP_URL).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(json) => parse_spansh_dump(&json, &now),
            Err(e) => {
                warnings.push(format!("Spansh parse warning: {e}"));
                Vec::new()
            }
        },
        Ok(resp) => {
            warnings.push(format!("Spansh returned HTTP {}", resp.status()));
            Vec::new()
        }
        Err(e) => {
            warnings.push(format!("Spansh request failed: {e}"));
            Vec::new()
        }
    };

    let ardent_records = match client.get(ARDENT_HIP_88323_STATIONS_URL).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(json) => parse_ardent_stations(&json, &now),
            Err(e) => {
                warnings.push(format!("Ardent parse warning: {e}"));
                Vec::new()
            }
        },
        Ok(resp) => {
            warnings.push(format!("Ardent returned HTTP {}", resp.status()));
            Vec::new()
        }
        Err(e) => {
            warnings.push(format!("Ardent request failed: {e}"));
            Vec::new()
        }
    };

    let spansh_count = spansh_records.len();
    let ardent_count = ardent_records.len();

    if spansh_count == 0 && ardent_count == 0 && !warnings.is_empty() {
        return Err(format!(
            "Failed to fetch public {HIP_88323_NAME} assets: {}",
            warnings.join("; ")
        ));
    }

    let merged = merge_public_records(spansh_records, ardent_records);
    Ok((merged, spansh_count, ardent_count, warnings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use serde_json::json;

    #[test]
    fn merges_spansh_and_ardent_and_respects_local_journal_precedence() {
        let conn = Connection::open_in_memory().expect("in-memory db");
        initialize_schema_and_seed(&conn).expect("seed");

        let spansh_json = json!({
            "system": {
                "id64": HIP_88323_ADDRESS,
                "name": HIP_88323_NAME,
                "stations": [
                    {
                        "id": 4249678851i64,
                        "name": "Kuleshov Mines",
                        "type": "Outpost",
                        "primaryEconomy": "Extraction",
                        "distanceToArrival": 26163.77
                    }
                ],
                "bodies": [
                    {
                        "bodyId": 7,
                        "name": "HIP 88323 A 2 a",
                        "stations": [
                            {
                                "id": 4249691395i64,
                                "name": "Shore Refinery",
                                "type": "Planetary Outpost",
                                "controllingFaction": "YKE Technologies",
                                "primaryEconomy": "Refinery",
                                "economies": { "Refinery": 265.0, "High Tech": 5.0 },
                                "landingPads": { "large": 4, "medium": 4, "small": 4 },
                                "latitude": 7.826,
                                "longitude": 38.225,
                                "services": ["Dock", "Market"],
                                "updateTime": "2026-07-04T03:21:59Z"
                            },
                            {
                                "id": 4250137347i64,
                                "name": "Seidelman's Pride",
                                "type": null,
                                "primaryEconomy": "Refinery",
                                "latitude": 81.55,
                                "longitude": -173.75,
                                "services": ["Dock", "Construction Services"],
                                "updateTime": "2025-05-17T06:06:04Z"
                            }
                        ]
                    }
                ]
            }
        });

        let ardent_json = json!([
            {
                "marketId": 4250137347i64,
                "stationName": "Seidelman's Pride",
                "stationType": "PlanetaryConstructionDepot",
                "bodyName": "HIP 88323 A 2 a"
            },
            {
                "marketId": 3715220224i64,
                "stationName": "YTEC Carrier",
                "stationType": "FleetCarrier",
                "bodyName": "HIP 88323 BC 1 b"
            }
        ]);

        // Pre-insert Shore Refinery as a newer local_journal rename to verify precedence
        conn.execute(
            r#"
            INSERT INTO system_stations (
                market_id, body_id, name, station_type, primary_economy,
                source, updated_at
            ) VALUES (4249691395, NULL, 'Shore Refinery Prime', 'CraterOutpost', 'Refinery', 'local_journal', '2026-12-14T00:00:00Z')
            "#,
            [],
        )
        .expect("insert journal station");

        let sp = parse_spansh_dump(&spansh_json, "2026-12-14T22:00:00Z");
        let ar = parse_ardent_stations(&ardent_json, "2026-12-14T22:00:00Z");
        assert_eq!(ar.len(), 1, "FleetCarrier must be filtered out");

        let merged = merge_public_records(sp, ar);
        let (upserted, bodies_matched) =
            persist_public_station_records(&conn, &merged, "2026-12-14T22:00:00Z")
                .expect("persist");
        assert_eq!(upserted, 3);
        assert_eq!(bodies_matched, 1);

        let snap = db::load_system_snapshot(&conn, Some("local".into())).expect("snapshot");
        let shore = snap
            .stations
            .iter()
            .find(|s| s.market_id == 4249691395)
            .expect("shore");
        // Local journal name & source preserved, while body_id & coords were backfilled!
        assert_eq!(shore.name, "Shore Refinery Prime");
        assert_eq!(shore.source, "local_journal");
        assert_eq!(shore.body_id, Some(7));
        assert!(shore.latitude_deg.is_some());

        let seidel = snap
            .stations
            .iter()
            .find(|s| s.market_id == 4250137347)
            .expect("seidel");
        assert_eq!(seidel.station_type, "PlanetaryConstructionDepot");
        assert_eq!(seidel.body_id, Some(7));
        assert_eq!(seidel.source, "spansh");
    }
}
