//! Plan 37: colony asset planned names & ARX rename calculator persistence (local-only).

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const HIP_88323_ADDRESS: i64 = 560_182_888_811;
pub const DEFAULT_ARX_PER_RENAME: i64 = 5_000;
pub const MAX_PLANNED_NAME_LEN: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetPlannedName {
    pub system_address: i64,
    pub asset_key: String,
    #[serde(default)]
    pub market_id: Option<i64>,
    #[serde(default)]
    pub body_id: Option<i64>,
    pub asset_kind: String,
    #[serde(default)]
    pub original_name: String,
    pub planned_name: String,
    #[serde(default)]
    pub excluded: bool,
    #[serde(default)]
    pub applied_at: Option<String>,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ArxRenameCalcState {
    #[serde(default)]
    pub unlocked_keys: Vec<String>,
    #[serde(default)]
    pub excluded_keys: Vec<String>,
    #[serde(default)]
    pub extra_sites: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArxRenameSettings {
    pub arx_per_rename: i64,
    pub legacy_migrated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColonyRenameSystemAssets {
    pub system_address: i64,
    pub system_name: String,
    pub hydrated: bool,
    pub stations: Vec<crate::db::StationInfo>,
    pub depots: Vec<crate::journal::models::ActiveDepot>,
    pub signals: Vec<crate::journal::models::SystemSignal>,
    pub surface_pois: Vec<crate::db::SurfacePoi>,
    pub plans: Vec<crate::db::ConstructionPlanItem>,
}

pub fn ensure_planned_names_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS asset_planned_names (
            system_address INTEGER NOT NULL,
            asset_key TEXT NOT NULL,
            market_id INTEGER,
            body_id INTEGER,
            asset_kind TEXT NOT NULL,
            original_name TEXT NOT NULL,
            planned_name TEXT NOT NULL,
            excluded INTEGER NOT NULL DEFAULT 0,
            applied_at TEXT,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (system_address, asset_key)
        );
        CREATE INDEX IF NOT EXISTS idx_asset_planned_names_market
            ON asset_planned_names (market_id);
        "#,
    )
    .map_err(|e| format!("ensure asset_planned_names schema: {e}"))
}

fn row_to_planned(r: &rusqlite::Row<'_>) -> rusqlite::Result<AssetPlannedName> {
    Ok(AssetPlannedName {
        system_address: r.get(0)?,
        asset_key: r.get(1)?,
        market_id: r.get(2)?,
        body_id: r.get(3)?,
        asset_kind: r.get(4)?,
        original_name: r.get(5)?,
        planned_name: r.get(6)?,
        excluded: r.get::<_, i64>(7)? != 0,
        applied_at: r.get(8)?,
        updated_at: r.get(9)?,
    })
}

const SELECT_COLS: &str = "system_address, asset_key, market_id, body_id, asset_kind, original_name, planned_name, excluded, applied_at, updated_at";

pub fn list_asset_planned_names(
    conn: &Connection,
    system_address: Option<i64>,
) -> Result<Vec<AssetPlannedName>, String> {
    let sql = match system_address {
        Some(_) => format!(
            "SELECT {SELECT_COLS} FROM asset_planned_names WHERE system_address = ?1 ORDER BY asset_key"
        ),
        None => format!(
            "SELECT {SELECT_COLS} FROM asset_planned_names ORDER BY system_address, asset_key"
        ),
    };
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare planned names: {e}"))?;
    let rows = match system_address {
        Some(addr) => stmt.query_map(params![addr], row_to_planned),
        None => stmt.query_map([], row_to_planned),
    }
    .map_err(|e| format!("query planned names: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read planned name: {e}"))?);
    }
    Ok(out)
}

pub fn upsert_asset_planned_name(
    conn: &Connection,
    mut entry: AssetPlannedName,
) -> Result<AssetPlannedName, String> {
    if !crate::db::is_managed_system(conn, entry.system_address) {
        return Err(format!(
            "SystemAddress {} is not registered in managed_systems.",
            entry.system_address
        ));
    }
    entry.asset_key = entry.asset_key.trim().to_string();
    if entry.asset_key.is_empty() {
        return Err("Asset key is required.".to_string());
    }
    let planned = entry
        .planned_name
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if planned.is_empty() {
        return Err("Planned name cannot be empty.".to_string());
    }
    if planned.chars().count() > MAX_PLANNED_NAME_LEN {
        return Err(format!(
            "Planned name is longer than {MAX_PLANNED_NAME_LEN} characters."
        ));
    }
    entry.planned_name = planned;
    if entry.asset_kind.trim().is_empty() {
        entry.asset_kind = "station".to_string();
    }
    entry.updated_at = chrono::Utc::now().to_rfc3339();
    conn.execute(
        r#"
        INSERT INTO asset_planned_names (
            system_address, asset_key, market_id, body_id, asset_kind,
            original_name, planned_name, excluded, applied_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(system_address, asset_key) DO UPDATE SET
            market_id = excluded.market_id,
            body_id = excluded.body_id,
            asset_kind = excluded.asset_kind,
            original_name = excluded.original_name,
            planned_name = excluded.planned_name,
            excluded = excluded.excluded,
            applied_at = excluded.applied_at,
            updated_at = excluded.updated_at
        "#,
        params![
            entry.system_address,
            entry.asset_key,
            entry.market_id,
            entry.body_id,
            entry.asset_kind,
            entry.original_name,
            entry.planned_name,
            if entry.excluded { 1i64 } else { 0i64 },
            entry.applied_at,
            entry.updated_at,
        ],
    )
    .map_err(|e| format!("upsert planned name: {e}"))?;
    Ok(entry)
}

pub fn delete_asset_planned_name(
    conn: &Connection,
    system_address: i64,
    asset_key: &str,
) -> Result<(), String> {
    conn.execute(
        "DELETE FROM asset_planned_names WHERE system_address = ?1 AND asset_key = ?2",
        params![system_address, asset_key],
    )
    .map_err(|e| format!("delete planned name: {e}"))?;
    Ok(())
}

fn calc_key(system_address: i64) -> String {
    format!("arx_rename_calc:{system_address}")
}

pub fn get_arx_rename_settings(conn: &Connection) -> ArxRenameSettings {
    let rate = crate::db::get_setting_str(conn, "arx_per_rename")
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|v| *v > 0)
        .unwrap_or(DEFAULT_ARX_PER_RENAME);
    let legacy_migrated = crate::db::get_setting_str(conn, "arx_rename_legacy_migrated_v1")
        .map(|v| v == "1")
        .unwrap_or(false);
    ArxRenameSettings {
        arx_per_rename: rate,
        legacy_migrated,
    }
}

pub fn set_arx_rename_rate(
    conn: &Connection,
    rate: Option<i64>,
) -> Result<ArxRenameSettings, String> {
    match rate {
        Some(r) if r > 0 => crate::db::set_setting_str(conn, "arx_per_rename", &r.to_string())?,
        Some(_) => return Err("ARX per rename must be positive.".to_string()),
        None => {
            conn.execute("DELETE FROM app_settings WHERE key = 'arx_per_rename'", [])
                .map_err(|e| format!("clear arx rate: {e}"))?;
        }
    }
    Ok(get_arx_rename_settings(conn))
}

pub fn mark_arx_rename_legacy_migrated(conn: &Connection) -> Result<(), String> {
    crate::db::set_setting_str(conn, "arx_rename_legacy_migrated_v1", "1")
}

pub fn get_arx_rename_calc_state(
    conn: &Connection,
    system_address: i64,
) -> Result<Option<String>, String> {
    Ok(crate::db::get_setting_str(conn, &calc_key(system_address)))
}

pub fn save_arx_rename_calc_state(
    conn: &Connection,
    system_address: i64,
    state: &ArxRenameCalcState,
) -> Result<(), String> {
    if !crate::db::is_managed_system(conn, system_address) {
        return Err(format!(
            "SystemAddress {system_address} is not registered in managed_systems."
        ));
    }
    let json = serde_json::to_string(state).map_err(|e| format!("encode calc state: {e}"))?;
    crate::db::set_setting_str(conn, &calc_key(system_address), &json)
}

/// Imports the legacy unscoped calculator JSON into HIP 88323 once.
/// Returns true when an import happened.
pub fn import_legacy_arx_calc_state(
    conn: &Connection,
    legacy_json: &str,
) -> Result<bool, String> {
    if get_arx_rename_settings(conn).legacy_migrated {
        return Ok(false);
    }
    let existing = get_arx_rename_calc_state(conn, HIP_88323_ADDRESS)?;
    let mut imported = false;
    if existing.is_none() && !legacy_json.trim().is_empty() {
        let parsed: ArxRenameCalcState = serde_json::from_str(legacy_json).unwrap_or_default();
        save_arx_rename_calc_state(conn, HIP_88323_ADDRESS, &parsed)?;
        imported = true;
    }
    mark_arx_rename_legacy_migrated(conn)?;
    Ok(imported)
}

fn managed_systems_brief(conn: &Connection) -> Result<Vec<(i64, String, bool)>, String> {
    let mut stmt = conn
        .prepare("SELECT system_address, name, hydrated FROM managed_systems ORDER BY is_home DESC, name ASC")
        .map_err(|e| format!("prepare managed systems: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)? != 0,
            ))
        })
        .map_err(|e| format!("query managed systems: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read managed system: {e}"))?);
    }
    Ok(out)
}

pub fn list_colony_rename_assets(
    conn: &Connection,
) -> Result<Vec<ColonyRenameSystemAssets>, String> {
    let mut out = Vec::new();
    for (system_address, system_name, hydrated) in managed_systems_brief(conn)? {
        if !hydrated {
            out.push(ColonyRenameSystemAssets {
                system_address,
                system_name,
                hydrated,
                stations: Vec::new(),
                depots: Vec::new(),
                signals: Vec::new(),
                surface_pois: Vec::new(),
                plans: Vec::new(),
            });
            continue;
        }
        let stations = load_stations_for_system(conn, system_address).unwrap_or_default();
        let signals = crate::db::load_system_signals_for_system(conn, system_address).unwrap_or_default();
        let surface_pois =
            crate::db::load_surface_pois_for_system(conn, system_address).unwrap_or_default();
        let depots = load_depots_for_system(conn, system_address)?;
        let plans = load_plans_for_system(conn, system_address)?;
        out.push(ColonyRenameSystemAssets {
            system_address,
            system_name,
            hydrated,
            stations,
            depots,
            signals,
            surface_pois,
            plans,
        });
    }
    Ok(out)
}

fn load_stations_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<crate::db::StationInfo>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT market_id, body_id, name, station_type, controlling_faction, primary_economy,
                   economies_json, services_json, distance_to_arrival_ls, landing_pads_json, state,
                   latitude_deg, longitude_deg, source, updated_at
            FROM system_stations
            WHERE system_address = ?1
            ORDER BY name ASC
            "#,
        )
        .map_err(|e| format!("prepare stations: {e}"))?;
    let rows = stmt
        .query_map(params![system_address], |row| {
            let econ_raw: String = row.get(6)?;
            let svc_raw: String = row.get(7)?;
            let pads_raw: Option<String> = row.get(9)?;
            Ok(crate::db::StationInfo {
                market_id: row.get(0)?,
                body_id: row.get(1)?,
                name: row.get(2)?,
                station_type: row.get(3)?,
                controlling_faction: row.get(4)?,
                primary_economy: row.get(5)?,
                economies: serde_json::from_str(&econ_raw).unwrap_or_default(),
                services: serde_json::from_str(&svc_raw).unwrap_or_default(),
                distance_to_arrival_ls: row.get(8)?,
                landing_pads: pads_raw.and_then(|s| serde_json::from_str(&s).ok()),
                state: row.get(10)?,
                latitude_deg: row.get(11)?,
                longitude_deg: row.get(12)?,
                source: row.get(13)?,
                updated_at: row.get(14)?,
            })
        })
        .map_err(|e| format!("query stations: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read station: {e}"))?);
    }
    Ok(out)
}

fn load_depots_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<crate::journal::models::ActiveDepot>, String> {
    let all = crate::db::load_all_active_depots_with_system(conn)?;
    Ok(all
        .into_iter()
        .filter(|(addr, _)| *addr == system_address)
        .map(|(_, d)| d)
        .collect())
}

fn load_plans_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<crate::db::ConstructionPlanItem>, String> {
    // Reuse the snapshot loader for the active system only when it matches; otherwise query directly.
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, layer, body_id, slot_kind, slot_index, facility_key, custom_name,
                   status, priority, notes, owner_user_id, updated_by, updated_at
            FROM construction_plans
            WHERE system_address = ?1
            "#,
        )
        .map_err(|e| format!("prepare plans: {e}"))?;
    let rows = stmt
        .query_map(params![system_address], |r| {
            Ok(crate::db::ConstructionPlanItem {
                id: r.get(0)?,
                layer: r.get(1)?,
                body_id: r.get(2)?,
                slot_kind: r.get(3)?,
                slot_index: r.get(4)?,
                facility_key: r.get(5)?,
                custom_name: r.get(6)?,
                status: r.get(7)?,
                priority: r.get(8)?,
                notes: r.get(9)?,
                owner_user_id: r.get(10)?,
                updated_by: r.get(11)?,
                updated_at: r.get(12)?,
            })
        })
        .map_err(|e| format!("query plans: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read plan: {e}"))?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().expect("mem db");
        crate::db::initialize_schema_and_seed(&conn).expect("schema");
        conn
    }

    fn entry(addr: i64, key: &str, name: &str) -> AssetPlannedName {
        AssetPlannedName {
            system_address: addr,
            asset_key: key.to_string(),
            market_id: None,
            body_id: Some(1),
            asset_kind: "station".to_string(),
            original_name: "Old".to_string(),
            planned_name: name.to_string(),
            excluded: false,
            applied_at: None,
            updated_at: String::new(),
        }
    }

    #[test]
    fn planned_names_schema_is_idempotent_and_scoped() {
        let conn = mem();
        ensure_planned_names_schema(&conn).expect("second create");
        upsert_asset_planned_name(&conn, entry(HIP_88323_ADDRESS, "market:1", "Prime")).unwrap();
        assert_eq!(list_asset_planned_names(&conn, Some(HIP_88323_ADDRESS)).unwrap().len(), 1);
        assert!(upsert_asset_planned_name(&conn, entry(42, "market:2", "Nope")).is_err());
        assert!(upsert_asset_planned_name(&conn, entry(HIP_88323_ADDRESS, "market:3", "   ")).is_err());
        delete_asset_planned_name(&conn, HIP_88323_ADDRESS, "market:1").unwrap();
        assert!(list_asset_planned_names(&conn, Some(HIP_88323_ADDRESS)).unwrap().is_empty());
    }

    #[test]
    fn legacy_calc_state_imports_once_into_hip() {
        let conn = mem();
        let legacy = r#"{"unlockedKeys":["depot:1"],"excludedKeys":[],"extraSites":2}"#;
        assert!(import_legacy_arx_calc_state(&conn, legacy).unwrap());
        assert!(!import_legacy_arx_calc_state(&conn, legacy).unwrap());
        let stored = get_arx_rename_calc_state(&conn, HIP_88323_ADDRESS).unwrap().unwrap();
        assert!(stored.contains("depot:1"));
    }
}
