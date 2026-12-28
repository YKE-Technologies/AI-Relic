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
    parse_spansh_dump_for_system(payload, Some(HIP_88323_ADDRESS), fallback_ts)
}

pub fn parse_spansh_dump_for_system(
    payload: &Value,
    expected_address: Option<i64>,
    fallback_ts: &str,
) -> Vec<PublicStationRecord> {
    let root = payload.get("system").unwrap_or(payload);
    if let (Some(expected), Some(addr)) = (expected_address, root.get("id64").and_then(Value::as_i64)) {
        if addr != expected {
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
    persist_public_station_records_for_system(conn, HIP_88323_ADDRESS, records, synced_at)
}

pub fn persist_public_station_records_for_system(
    conn: &Connection,
    system_address: i64,
    records: &[PublicStationRecord],
    synced_at: &str,
) -> Result<(usize, usize), String> {
    // Load body name -> body_id map for this specific system so Ardent bodyName strings resolve cleanly
    let mut body_id_by_name: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT body_id, name FROM system_bodies WHERE system_address = ?1")
            .map_err(|e| format!("prepare body lookup: {e}"))?;
        let rows = stmt
            .query_map(params![system_address], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(|e| format!("query body lookup: {e}"))?;
        for row in rows.flatten() {
            body_id_by_name.insert(row.1.to_ascii_lowercase(), row.0);
        }
    }

    let mut open_depot_ids: HashSet<i64> = HashSet::new();
    {
        let mut stmt = conn
            .prepare("SELECT market_id FROM active_depots WHERE system_address = ?1 AND complete = 0 AND failed = 0")
            .map_err(|e| format!("prepare open depots: {e}"))?;
        let rows = stmt
            .query_map(params![system_address], |r| r.get::<_, i64>(0))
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
                    market_id, system_address, body_id, name, station_type, controlling_faction, primary_economy,
                    economies_json, services_json, distance_to_arrival_ls, landing_pads_json,
                    state, latitude_deg, longitude_deg, source, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
                ON CONFLICT(market_id) DO UPDATE SET
                    system_address = excluded.system_address,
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
                    system_address,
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
                "UPDATE system_signals SET body_id = ?1 WHERE system_address = ?2 AND LOWER(signal_name) = LOWER(?3) AND body_id IS NULL",
                params![bid, system_address, rec.name],
            );
        }
        upserted += 1;
    }

    if system_address == HIP_88323_ADDRESS {
        db::set_setting_str(conn, "hip_88323_public_assets_synced_at", synced_at)?;
    }
    Ok((upserted, bodies_matched.len()))
}

const AU_M: f64 = 149_597_870_700.0;
const DAY_S: f64 = 86_400.0;
const SOLAR_RADIUS_M: f64 = 695_700_000.0;

fn parse_parent_pair(entry: &Value) -> Option<(i64, String)> {
    let obj = entry.as_object()?;
    for (k, v) in obj {
        if let Some(id) = v.as_i64() {
            return Some((id, k.clone()));
        }
    }
    None
}

/// Dynamically ingests ANY star system from a read-only Spansh `/api/dump/<id64>` payload
/// (plus optional Ardent stations JSON) into `managed_systems`, `system_bodies`,
/// `system_stations`, and `system_bgs_snapshots` with zero hardcoded system baselines.
///
/// Reconstructs Barycentre parent links using the exact parent-chain rule verified on HIP 88323
/// and normalizes all orbital mechanics into SI `f64` units (`m`, `s`, `rad`).
pub fn ingest_spansh_system_dump(
    conn: &Connection,
    spansh_payload: &Value,
    ardent_payload: Option<&Value>,
    overseen_faction_hint: Option<&str>,
) -> Result<db::ManagedSystem, String> {
    ingest_spansh_system_dump_opts(conn, spansh_payload, ardent_payload, overseen_faction_hint, true)
}

pub fn ingest_spansh_system_dump_opts(
    conn: &Connection,
    spansh_payload: &Value,
    ardent_payload: Option<&Value>,
    overseen_faction_hint: Option<&str>,
    recluster: bool,
) -> Result<db::ManagedSystem, String> {
    let sys = spansh_payload.get("system").unwrap_or(spansh_payload);
    let system_address = sys
        .get("id64")
        .and_then(Value::as_i64)
        .filter(|&a| a > 0)
        .ok_or_else(|| "Spansh dump missing valid id64".to_string())?;
    let name = sys
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Spansh dump missing system name".to_string())?
        .to_string();

    let coords = sys.get("coords");
    let star_pos_ly = [
        coords.and_then(|c| c.get("x")).and_then(Value::as_f64).unwrap_or(0.0),
        coords.and_then(|c| c.get("y")).and_then(Value::as_f64).unwrap_or(0.0),
        coords.and_then(|c| c.get("z")).and_then(Value::as_f64).unwrap_or(0.0),
    ];

    let now = Utc::now().to_rfc3339();
    let now_epoch = Utc::now().timestamp();
    let raw_bodies = sys
        .get("bodies")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    // Pass 1: Reconstruct explicit Barycentre parent links by reading the entry after
    // `{"Null": bary_id}` in any child's `parents[]` array.
    let mut bary_parent: HashMap<i64, (i64, String)> = HashMap::new();
    for b in &raw_bodies {
        if let Some(parents) = b.get("parents").and_then(Value::as_array) {
            for (idx, p) in parents.iter().enumerate() {
                if let Some((pid, ptype)) = parse_parent_pair(p) {
                    if ptype == "Null" && pid != 0 && !bary_parent.contains_key(&pid) {
                        let next_parent = parents
                            .get(idx + 1)
                            .and_then(parse_parent_pair)
                            .unwrap_or((0, "Null".to_string()));
                        bary_parent.insert(pid, next_parent);
                    }
                }
            }
        }
    }

    // Pass 2: Normalize every star, planet, moon, and barycentre to SI f64 SystemBody
    let mut physical_count = 0i64;
    let mut seen_body_ids: HashSet<i64> = HashSet::new();
    for b in &raw_bodies {
        let Some(body_id) = b.get("bodyId").and_then(Value::as_i64) else {
            continue;
        };
        seen_body_ids.insert(body_id);
        let body_type = b
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("Planet")
            .to_string();
        let is_bary = body_type.eq_ignore_ascii_case("Barycentre");
        let is_star = body_type.eq_ignore_ascii_case("Star");
        if !is_bary {
            physical_count += 1;
        }
        let bname = b
            .get("name")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("{name} barycentre {body_id}"));

        let (parent_id, parent_type) = if is_bary {
            bary_parent
                .get(&body_id)
                .cloned()
                .unwrap_or((0, "Null".to_string()))
        } else {
            b.get("parents")
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .and_then(parse_parent_pair)
                .unwrap_or((0, "Null".to_string()))
        };

        let radius_m = if is_star {
            b.get("solarRadius")
                .and_then(Value::as_f64)
                .map(|r| r * SOLAR_RADIUS_M)
                .or_else(|| b.get("radius").and_then(Value::as_f64).map(|km| km * 1000.0))
        } else {
            b.get("radius").and_then(Value::as_f64).map(|km| km * 1000.0)
        };

        let (mass, mass_unit) = if is_star {
            (
                b.get("solarMasses").and_then(Value::as_f64),
                Some("solar".to_string()),
            )
        } else {
            (
                b.get("earthMasses").and_then(Value::as_f64),
                Some("earth".to_string()),
            )
        };

        let mut ring_hotspots: Vec<db::RingHotspotEntry> = Vec::new();
        let rings: Vec<db::RingInfo> = b
            .get("rings")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|r| {
                        let rname = r.get("name").and_then(Value::as_str)?.to_string();
                        let rtype = r.get("type").and_then(Value::as_str).unwrap_or("Rocky").to_string();
                        let inner = r.get("innerRadius").and_then(Value::as_f64)?;
                        let outer = r.get("outerRadius").and_then(Value::as_f64)?;
                        if let Some(sig_obj) = r
                            .get("signals")
                            .and_then(|s| s.get("signals"))
                            .and_then(Value::as_object)
                        {
                            let ring_label = rname
                                .rsplitn(3, ' ')
                                .take(2)
                                .collect::<Vec<_>>()
                                .into_iter()
                                .rev()
                                .collect::<Vec<_>>()
                                .join(" ");
                            for (mat, cnt) in sig_obj {
                                if let Some(count) = cnt.as_i64() {
                                    ring_hotspots.push(db::RingHotspotEntry {
                                        ring_name: if ring_label.is_empty() {
                                            rname.clone()
                                        } else {
                                            ring_label.clone()
                                        },
                                        name: mat.clone(),
                                        count,
                                    });
                                }
                            }
                        }
                        Some(db::RingInfo {
                            name: rname,
                            ring_type: rtype,
                            inner_radius_m: inner,
                            outer_radius_m: outer,
                            mass_mt: r.get("mass").and_then(Value::as_f64),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        ring_hotspots.sort_by(|a, b| a.ring_name.cmp(&b.ring_name).then(a.name.cmp(&b.name)));

        let composition: Vec<db::CompositionEntry> = b
            .get("solidComposition")
            .and_then(Value::as_object)
            .map(|obj| {
                obj.iter()
                    .filter_map(|(k, v)| {
                        Some(db::CompositionEntry {
                            name: k.clone(),
                            percent: v.as_f64()?,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let materials: Vec<db::MaterialEntry> = b
            .get("materials")
            .and_then(Value::as_object)
            .map(|obj| {
                obj.iter()
                    .filter_map(|(k, v)| {
                        Some(db::MaterialEntry {
                            name: k.clone(),
                            percent: v.as_f64()?,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let surface_signals: Vec<db::SurfaceSignalEntry> = b
            .get("signals")
            .and_then(|s| s.get("signals"))
            .and_then(Value::as_object)
            .map(|obj| {
                obj.iter()
                    .filter_map(|(k, v)| {
                        Some(db::SurfaceSignalEntry {
                            name: k.clone(),
                            count: v.as_i64()?,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let mut surface_genuses: Vec<String> = b
            .get("signals")
            .and_then(|s| s.get("genuses"))
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        surface_genuses.sort();
        surface_genuses.dedup();

        let epoch_utc = b
            .get("updateTime")
            .and_then(Value::as_str)
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.timestamp())
            .unwrap_or(now_epoch);

        let body_rec = db::SystemBody {
            body_id,
            name: bname,
            body_type,
            sub_type: b.get("subType").and_then(Value::as_str).map(str::to_string),
            parent_id,
            parent_type,
            distance_to_arrival_ls: b.get("distanceToArrival").and_then(Value::as_f64),
            radius_m,
            mass,
            mass_unit: if mass.is_some() { mass_unit } else { None },
            surface_temp_k: b.get("surfaceTemperature").and_then(Value::as_f64),
            gravity_g: b.get("gravity").and_then(Value::as_f64),
            landable: b.get("isLandable").and_then(Value::as_bool).unwrap_or(false),
            atmosphere_type: b
                .get("atmosphereType")
                .and_then(Value::as_str)
                .map(str::to_string),
            volcanism_type: b
                .get("volcanismType")
                .and_then(Value::as_str)
                .map(str::to_string),
            semi_major_axis_m: b
                .get("semiMajorAxis")
                .and_then(Value::as_f64)
                .map(|au| au * AU_M),
            eccentricity: b
                .get("orbitalEccentricity")
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            inclination_rad: b
                .get("orbitalInclination")
                .and_then(Value::as_f64)
                .map(f64::to_radians)
                .unwrap_or(0.0),
            periapsis_rad: b
                .get("argOfPeriapsis")
                .and_then(Value::as_f64)
                .map(f64::to_radians)
                .unwrap_or(0.0),
            ascending_node_rad: b
                .get("ascendingNode")
                .and_then(Value::as_f64)
                .map(f64::to_radians)
                .unwrap_or(0.0),
            mean_anomaly_rad: b
                .get("meanAnomaly")
                .and_then(Value::as_f64)
                .map(f64::to_radians)
                .unwrap_or(0.0),
            orbital_period_s: b
                .get("orbitalPeriod")
                .and_then(Value::as_f64)
                .map(|d| d * DAY_S),
            rotation_period_s: b
                .get("rotationalPeriod")
                .and_then(Value::as_f64)
                .map(|d| d * DAY_S),
            axial_tilt_rad: b
                .get("axialTilt")
                .and_then(Value::as_f64)
                .map(f64::to_radians),
            epoch_utc,
            rings,
            composition,
            materials,
            surface_signals,
            surface_genuses,
            ring_hotspots,
            orbital_slots: None,
            surface_slots: None,
            source: "spansh_dynamic".to_string(),
        };
        db::upsert_system_body(conn, system_address, &body_rec, "spansh_dynamic")?;
    }

    // Pass 2.5: Synthesize any referenced Barycentre IDs omitted by Spansh so the scene-graph tree is always closed
    for (&bary_id, (parent_id, parent_type)) in &bary_parent {
        if seen_body_ids.contains(&bary_id) {
            continue;
        }
        let synth = db::SystemBody {
            body_id: bary_id,
            name: format!("{name} barycentre {bary_id}"),
            body_type: "Barycentre".to_string(),
            sub_type: None,
            parent_id: *parent_id,
            parent_type: parent_type.clone(),
            distance_to_arrival_ls: None,
            radius_m: None,
            mass: None,
            mass_unit: None,
            surface_temp_k: None,
            gravity_g: None,
            landable: false,
            atmosphere_type: None,
            volcanism_type: None,
            semi_major_axis_m: None,
            eccentricity: 0.0,
            inclination_rad: 0.0,
            periapsis_rad: 0.0,
            ascending_node_rad: 0.0,
            mean_anomaly_rad: 0.0,
            orbital_period_s: None,
            rotation_period_s: None,
            axial_tilt_rad: None,
            epoch_utc: now_epoch,
            rings: Vec::new(),
            composition: Vec::new(),
            materials: Vec::new(),
            surface_signals: Vec::new(),
            surface_genuses: Vec::new(),
            ring_hotspots: Vec::new(),
            orbital_slots: None,
            surface_slots: None,
            source: "spansh_dynamic".to_string(),
        };
        db::upsert_system_body(conn, system_address, &synth, "spansh_dynamic")?;
    }

    // Pass 3: Persist Spansh + optional Ardent stations scoped to this system
    let spansh_stations = parse_spansh_dump_for_system(spansh_payload, Some(system_address), &now);
    let ardent_stations = ardent_payload
        .map(|a| parse_ardent_stations(a, &now))
        .unwrap_or_default();
    let merged_stations = merge_public_records(spansh_stations, ardent_stations);
    persist_public_station_records_for_system(conn, system_address, &merged_stations, &now)?;

    // Pass 4: Seed an initial BGS snapshot from Spansh system factions so Overview/Factions populate immediately
    let controlling_faction = sys
        .get("controllingFaction")
        .and_then(|v| v.get("name").and_then(Value::as_str).or_else(|| v.as_str()))
        .map(str::to_string);
    let sq_factions: HashSet<String> = db::load_squadron_profile(conn)
        .ok()
        .and_then(|sq| db::load_squadron_factions(conn, &sq.id).ok())
        .map(|list| {
            list.into_iter()
                .filter(|f| f.is_active)
                .map(|f| f.faction_name.to_lowercase())
                .collect()
        })
        .unwrap_or_default();

    let mut matched_overseen = overseen_faction_hint
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_default();

    let mut factions: Vec<db::MinorFactionStatus> = Vec::new();
    if let Some(arr) = sys.get("factions").and_then(Value::as_array) {
        for f in arr {
            let fname = f.get("name").and_then(Value::as_str).unwrap_or("").to_string();
            if fname.is_empty() {
                continue;
            }
            let is_sq = sq_factions.contains(&fname.to_lowercase());
            if matched_overseen.is_empty() && is_sq {
                matched_overseen = fname.clone();
            }
            factions.push(db::MinorFactionStatus {
                is_controlling: controlling_faction
                    .as_deref()
                    .map(|c| c.eq_ignore_ascii_case(&fname))
                    .unwrap_or(false),
                name: fname,
                influence: f.get("influence").and_then(Value::as_f64).unwrap_or(0.0),
                faction_state: f.get("state").and_then(Value::as_str).unwrap_or("None").to_string(),
                government: f.get("government").and_then(Value::as_str).unwrap_or("").to_string(),
                allegiance: f.get("allegiance").and_then(Value::as_str).unwrap_or("").to_string(),
                happiness: None,
                active_states: Vec::new(),
                pending_states: Vec::new(),
                recovering_states: Vec::new(),
                squadron_faction: is_sq,
            });
        }
    }
    let has_presence_match = factions.iter().any(|f| f.squadron_faction);
    if !factions.is_empty() {
        let day_key = now[..10].to_string();
        let snap = db::SystemBgsSnapshot {
            recorded_at: now.clone(),
            day_key,
            population: sys.get("population").and_then(Value::as_i64).unwrap_or(0),
            allegiance: sys.get("allegiance").and_then(Value::as_str).unwrap_or("None").to_string(),
            government: sys.get("government").and_then(Value::as_str).unwrap_or("None").to_string(),
            security: sys.get("security").and_then(Value::as_str).unwrap_or("None").to_string(),
            economy: sys.get("primaryEconomy").and_then(Value::as_str).unwrap_or("None").to_string(),
            second_economy: sys.get("secondaryEconomy").and_then(Value::as_str).map(str::to_string),
            controlling_faction: controlling_faction.clone(),
            factions,
            conflicts: Vec::new(),
        };
        db::upsert_system_bgs_snapshot_for_system(conn, system_address, &snap)?;
    }

    let existing_meta = db::get_managed_system(conn, system_address).ok().flatten();
    let has_controlled_match = controlling_faction
        .as_deref()
        .map(|ctrl| sq_factions.iter().any(|sf| sf.eq_ignore_ascii_case(ctrl)))
        .unwrap_or(false);
    let derived_control_status = if system_address == HIP_88323_ADDRESS || has_controlled_match {
        "controlled".to_string()
    } else if has_presence_match {
        "presence".to_string()
    } else if let Some(prev) = existing_meta.as_ref().filter(|m| !m.control_status.is_empty()) {
        prev.control_status.clone()
    } else {
        "watched".to_string()
    };

    if matched_overseen.is_empty() {
        matched_overseen = controlling_faction.unwrap_or_default();
    }

    let managed = db::ManagedSystem {
        system_address,
        name,
        star_pos_ly,
        overseen_faction: matched_overseen,
        is_home: system_address == HIP_88323_ADDRESS,
        body_count: physical_count,
        region_id: None,
        control_status: derived_control_status,
        population: sys.get("population").and_then(Value::as_i64).unwrap_or(0),
        primary_economy: sys
            .get("primaryEconomy")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        hydrated: true,
        adopted_at: now,
    };
    db::upsert_managed_system(conn, &managed)?;
    if recluster {
        let _ = crate::sourcing::regions::assign_spatial_regions(conn, 15.0);
    }
    let refreshed = db::get_managed_system(conn, system_address)?.unwrap_or(managed);
    Ok(refreshed)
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

    let client = crate::shared_http_client();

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

    #[test]
    fn dynamically_ingests_multi_star_barycentre_system_without_static_baseline() {
        let conn = Connection::open_in_memory().expect("in-memory db");
        initialize_schema_and_seed(&conn).expect("seed");

        let hip_88536_addr = 560182999888i64;
        let spansh_dump = json!({
            "system": {
                "id64": hip_88536_addr,
                "name": "HIP 88536",
                "coords": { "x": -250.5, "y": 141.25, "z": 49.0 },
                "population": 125000,
                "allegiance": "Independent",
                "government": "Corporate",
                "security": "Low",
                "primaryEconomy": "Colony",
                "controllingFaction": { "name": "Xenological Protection Agency" },
                "factions": [
                    {
                        "name": "Xenological Protection Agency",
                        "influence": 0.78,
                        "state": "Boom",
                        "government": "Corporate",
                        "allegiance": "Independent"
                    }
                ],
                "bodies": [
                    {
                        "bodyId": 1,
                        "name": "HIP 88536 A",
                        "type": "Star",
                        "subType": "K (Yellow-Orange) Star",
                        "parents": [{ "Null": 0 }],
                        "distanceToArrival": 0.0,
                        "solarRadius": 0.72,
                        "solarMasses": 0.68,
                        "surfaceTemperature": 4700.0,
                        "semiMajorAxis": 0.12,
                        "orbitalPeriod": 50.0,
                        "orbitalEccentricity": 0.02,
                        "orbitalInclination": 5.0
                    },
                    {
                        "bodyId": 2,
                        "name": "HIP 88536 B",
                        "type": "Star",
                        "subType": "M (Red dwarf) Star",
                        "parents": [{ "Null": 3 }, { "Null": 0 }],
                        "distanceToArrival": 1250.0,
                        "solarRadius": 0.41,
                        "solarMasses": 0.35,
                        "surfaceTemperature": 3100.0,
                        "semiMajorAxis": 0.08,
                        "orbitalPeriod": 24.0
                    },
                    {
                        "bodyId": 4,
                        "name": "HIP 88536 B 1",
                        "type": "Planet",
                        "subType": "Rocky body",
                        "parents": [{ "Star": 2 }, { "Null": 3 }, { "Null": 0 }],
                        "distanceToArrival": 1280.0,
                        "radius": 2400.0,
                        "earthMasses": 0.32,
                        "gravity": 0.55,
                        "surfaceTemperature": 245.0,
                        "isLandable": true,
                        "semiMajorAxis": 0.5,
                        "orbitalPeriod": 120.0,
                        "stations": [
                            {
                                "id": 4288536001i64,
                                "name": "XPA Frontier Hub",
                                "type": "Coriolis Starport",
                                "controllingFaction": "Xenological Protection Agency",
                                "primaryEconomy": "Colony",
                                "distanceToArrival": 1280.0
                            }
                        ]
                    }
                ]
            }
        });

        let managed = ingest_spansh_system_dump(
            &conn,
            &spansh_dump,
            None,
            Some("Xenological Protection Agency"),
        )
        .expect("dynamic ingest");
        assert_eq!(managed.system_address, hip_88536_addr);
        assert_eq!(managed.name, "HIP 88536");
        assert!(!managed.is_home);
        assert_eq!(managed.body_count, 3);

        // Switch active system to HIP 88536 and verify SI f64 normalization + barycentre reconstruction
        db::set_active_system_address(&conn, hip_88536_addr).unwrap();
        let snap = db::load_system_snapshot(&conn, None).unwrap();
        assert_eq!(snap.system_address, hip_88536_addr);
        assert_eq!(snap.system_name, "HIP 88536");
        assert!(snap.bodies.iter().any(|b| b.body_id == 3 && b.body_type == "Barycentre" && b.parent_id == 0));
        let b1 = snap.bodies.iter().find(|b| b.body_id == 4).expect("HIP 88536 B 1");
        assert_eq!(b1.parent_id, 2);
        assert!((b1.radius_m.unwrap() - 2_400_000.0).abs() < 1.0);
        assert!((b1.semi_major_axis_m.unwrap() - 0.5 * 149_597_870_700.0).abs() < 10.0);
        assert!((b1.orbital_period_s.unwrap() - 120.0 * 86_400.0).abs() < 1.0);
        assert_eq!(snap.stations.len(), 1);
        assert_eq!(snap.stations[0].body_id, Some(4));
        assert_eq!(snap.system_bgs.as_ref().unwrap().population, 125_000);

        // Verify Primary Home HIP 88323 is completely untouched
        db::set_active_system_address(&conn, HIP_88323_ADDRESS).unwrap();
        let home = db::load_system_snapshot(&conn, None).unwrap();
        assert_eq!(home.system_name, HIP_88323_NAME);
        assert!(home.bodies.len() >= 38);
        assert!(!home.stations.iter().any(|s| s.market_id == 4288536001));
    }

    #[test]
    fn ingests_real_hip_88536_nested_triple_barycentres_and_ring_hotspots() {
        let conn = Connection::open_in_memory().expect("in-memory db");
        initialize_schema_and_seed(&conn).expect("seed");

        let addr = 628902365547_i64;
        let dump = json!({
            "system": {
                "id64": addr,
                "name": "HIP 88536",
                "coords": { "x": -258.0, "y": 138.53125, "z": 46.625 },
                "bodies": [
                    { "bodyId": 0, "name": "HIP 88536", "type": "Star", "subType": "F (White) Star", "distanceToArrival": 0.0, "solarRadius": 1.233, "solarMasses": 1.371 },
                    { "bodyId": 18, "name": "HIP 88536 barycentre 18", "type": "Barycentre", "semiMajorAxis": 7.497, "orbitalPeriod": 6390.5 },
                    {
                        "bodyId": 19, "name": "HIP 88536 1", "type": "Planet", "subType": "Gas giant with water-based life",
                        "parents": [{ "Null": 18 }, { "Star": 0 }], "radius": 71346.7, "semiMajorAxis": 0.000476, "orbitalPeriod": 74.73,
                        "rings": [{
                            "name": "HIP 88536 1 A Ring", "type": "Metal Rich",
                            "innerRadius": 109780000.0, "outerRadius": 252790000.0,
                            "signals": { "signals": { "Painite": 5, "Platinum": 1 } }
                        }]
                    },
                    { "bodyId": 24, "name": "HIP 88536 barycentre 24", "type": "Barycentre", "semiMajorAxis": 11.234, "orbitalPeriod": 11722.8 },
                    { "bodyId": 25, "name": "HIP 88536 barycentre 25", "type": "Barycentre", "semiMajorAxis": 0.00303, "orbitalPeriod": 202.58 },
                    { "bodyId": 26, "name": "HIP 88536 3", "type": "Planet", "parents": [{ "Null": 25 }, { "Null": 24 }, { "Star": 0 }], "radius": 74922.7, "semiMajorAxis": 0.000424, "orbitalPeriod": 70.79 },
                    { "bodyId": 29, "name": "HIP 88536 3 a", "type": "Planet", "parents": [{ "Planet": 26 }, { "Null": 25 }, { "Null": 24 }, { "Star": 0 }], "radius": 1911.7, "semiMajorAxis": 0.00342, "orbitalPeriod": 1.207 }
                ]
            }
        });

        ingest_spansh_system_dump(&conn, &dump, None, Some("Xenological Protection Agency")).unwrap();
        db::set_active_system_address(&conn, addr).unwrap();
        let snap = db::load_system_snapshot(&conn, None).unwrap();

        let b18 = snap.bodies.iter().find(|b| b.body_id == 18).unwrap();
        let b24 = snap.bodies.iter().find(|b| b.body_id == 24).unwrap();
        let b25 = snap.bodies.iter().find(|b| b.body_id == 25).unwrap();
        assert_eq!((b18.parent_id, b18.parent_type.as_str()), (0, "Star"));
        assert_eq!((b24.parent_id, b24.parent_type.as_str()), (0, "Star"));
        assert_eq!((b25.parent_id, b25.parent_type.as_str()), (24, "Null"));

        let p1 = snap.bodies.iter().find(|b| b.body_id == 19).unwrap();
        assert_eq!(p1.ring_hotspots.len(), 2);
        assert!(p1.ring_hotspots.iter().any(|h| h.ring_name == "A Ring" && h.name == "Painite" && h.count == 5));
    }
}
