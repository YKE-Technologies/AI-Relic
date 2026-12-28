use super::types::{MinorFactionStatus, SurfacePoi, SystemBgsSnapshot, SystemConflict};
use crate::journal::models::HIP_88323_ADDRESS;
use rusqlite::{params, Connection, Result as SqlResult};

pub fn record_surface_poi(
    conn: &Connection,
    body_id: i64,
    poi_name: &str,
    category: &str,
    latitude_deg: Option<f64>,
    longitude_deg: Option<f64>,
    ts: &str,
) -> Result<(), String> {
    record_surface_poi_for_system(
        conn,
        HIP_88323_ADDRESS,
        body_id,
        poi_name,
        category,
        latitude_deg,
        longitude_deg,
        ts,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn record_surface_poi_for_system(
    conn: &Connection,
    system_address: i64,
    body_id: i64,
    poi_name: &str,
    category: &str,
    latitude_deg: Option<f64>,
    longitude_deg: Option<f64>,
    ts: &str,
) -> Result<(), String> {
    let clean = poi_name.trim();
    if clean.is_empty() {
        return Ok(());
    }
    let key = format!("{}::{}", body_id, clean.to_ascii_lowercase());
    let day = if ts.len() >= 10 { &ts[..10] } else { ts };

    conn.execute(
        r#"
        INSERT INTO surface_pois (
            system_address, poi_key, body_id, poi_name, category, latitude_deg, longitude_deg,
            first_seen_at, last_seen_at, last_seen_day, sightings_count, distinct_days
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, 1, 1)
        ON CONFLICT(system_address, poi_key) DO UPDATE SET
            poi_name = excluded.poi_name,
            category = CASE WHEN surface_pois.category = 'settlement' THEN 'settlement' ELSE excluded.category END,
            latitude_deg = COALESCE(excluded.latitude_deg, surface_pois.latitude_deg),
            longitude_deg = COALESCE(excluded.longitude_deg, surface_pois.longitude_deg),
            last_seen_at = excluded.last_seen_at,
            sightings_count = surface_pois.sightings_count + 1,
            distinct_days = CASE
                WHEN surface_pois.last_seen_day != excluded.last_seen_day
                THEN surface_pois.distinct_days + 1
                ELSE surface_pois.distinct_days
            END,
            last_seen_day = excluded.last_seen_day
        "#,
        params![system_address, key, body_id, clean, category, latitude_deg, longitude_deg, ts, day],
    )
    .map_err(|e| format!("record surface poi {clean}: {e}"))?;
    Ok(())
}

pub fn load_surface_pois(conn: &Connection) -> Result<Vec<SurfacePoi>, String> {
    load_surface_pois_for_system(conn, HIP_88323_ADDRESS)
}

pub fn load_surface_pois_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<SurfacePoi>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT poi_key, body_id, poi_name, category, latitude_deg, longitude_deg,
                   first_seen_at, last_seen_at, sightings_count, distinct_days
            FROM surface_pois
            WHERE system_address = ?1
            ORDER BY distinct_days DESC, sightings_count DESC, poi_name ASC
            "#,
        )
        .map_err(|e| format!("prepare surface_pois: {e}"))?;

    let rows: SqlResult<Vec<SurfacePoi>> = stmt
        .query_map(params![system_address], |r| {
            Ok(SurfacePoi {
                poi_key: r.get(0)?,
                body_id: r.get(1)?,
                poi_name: r.get(2)?,
                category: r.get(3)?,
                latitude_deg: r.get(4)?,
                longitude_deg: r.get(5)?,
                first_seen_at: r.get(6)?,
                last_seen_at: r.get(7)?,
                sightings_count: r.get(8)?,
                distinct_days: r.get(9)?,
            })
        })
        .map_err(|e| format!("query surface_pois: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect surface_pois: {e}"))
}

pub fn upsert_system_bgs_snapshot(
    conn: &Connection,
    snap: &SystemBgsSnapshot,
) -> Result<(), String> {
    upsert_system_bgs_snapshot_for_system(conn, HIP_88323_ADDRESS, snap)
}

pub fn upsert_system_bgs_snapshot_for_system(
    conn: &Connection,
    system_address: i64,
    snap: &SystemBgsSnapshot,
) -> Result<(), String> {
    let factions_json = serde_json::to_string(&snap.factions).unwrap_or_else(|_| "[]".to_string());
    let conflicts_json =
        serde_json::to_string(&snap.conflicts).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        r#"
        INSERT INTO system_bgs_snapshots (
            system_address, day_key, recorded_at, population, allegiance, government, security,
            economy, second_economy, controlling_faction, factions_json, conflicts_json
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(system_address, day_key) DO UPDATE SET
            recorded_at = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.recorded_at ELSE system_bgs_snapshots.recorded_at END,
            population = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.population ELSE system_bgs_snapshots.population END,
            allegiance = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.allegiance ELSE system_bgs_snapshots.allegiance END,
            government = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.government ELSE system_bgs_snapshots.government END,
            security = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.security ELSE system_bgs_snapshots.security END,
            economy = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.economy ELSE system_bgs_snapshots.economy END,
            second_economy = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.second_economy ELSE system_bgs_snapshots.second_economy END,
            controlling_faction = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.controlling_faction ELSE system_bgs_snapshots.controlling_faction END,
            factions_json = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.factions_json ELSE system_bgs_snapshots.factions_json END,
            conflicts_json = CASE WHEN excluded.recorded_at >= system_bgs_snapshots.recorded_at THEN excluded.conflicts_json ELSE system_bgs_snapshots.conflicts_json END
        "#,
        params![
            system_address,
            snap.day_key,
            snap.recorded_at,
            snap.population,
            snap.allegiance,
            snap.government,
            snap.security,
            snap.economy,
            snap.second_economy,
            snap.controlling_faction,
            factions_json,
            conflicts_json,
        ],
    )
    .map_err(|e| format!("upsert system_bgs_snapshot {}: {e}", snap.day_key))?;
    Ok(())
}

pub fn load_system_bgs_history(
    conn: &Connection,
    limit: i64,
) -> Result<Vec<SystemBgsSnapshot>, String> {
    load_system_bgs_history_for_system(conn, HIP_88323_ADDRESS, limit)
}

pub fn load_system_bgs_history_for_system(
    conn: &Connection,
    system_address: i64,
    limit: i64,
) -> Result<Vec<SystemBgsSnapshot>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT day_key, recorded_at, population, allegiance, government, security,
                   economy, second_economy, controlling_faction, factions_json, conflicts_json
            FROM system_bgs_snapshots
            WHERE system_address = ?1
            ORDER BY day_key DESC
            LIMIT ?2
            "#,
        )
        .map_err(|e| format!("prepare bgs_history: {e}"))?;

    let rows: SqlResult<Vec<SystemBgsSnapshot>> = stmt
        .query_map(params![system_address, limit], |r| {
            let fac_raw: String = r.get(9)?;
            let conf_raw: String = r.get(10)?;
            let factions: Vec<MinorFactionStatus> =
                serde_json::from_str(&fac_raw).unwrap_or_default();
            let conflicts: Vec<SystemConflict> =
                serde_json::from_str(&conf_raw).unwrap_or_default();
            Ok(SystemBgsSnapshot {
                day_key: r.get(0)?,
                recorded_at: r.get(1)?,
                population: r.get(2)?,
                allegiance: r.get(3)?,
                government: r.get(4)?,
                security: r.get(5)?,
                economy: r.get(6)?,
                second_economy: r.get(7)?,
                controlling_faction: r.get(8)?,
                factions,
                conflicts,
            })
        })
        .map_err(|e| format!("query bgs_history: {e}"))?
        .collect();
    let mut list = rows.map_err(|e| format!("collect bgs_history: {e}"))?;
    list.reverse();
    Ok(list)
}
