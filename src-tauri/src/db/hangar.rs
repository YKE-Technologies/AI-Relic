//! Plan 43: Ship Hangar & Stored Modules registry (SQLite).
//!
//! `hangar_ships` holds one row per ship the commander owns (or sold), including the
//! last known `Loadout` modules with their full `Engineering` blocks. `hangar_stored_modules`
//! holds the module storage snapshot. Plan 47 (Engineering Bench) reads engineered modules
//! straight from these two tables, so engineering metadata is stored verbatim:
//! - fitted modules: `hangar_ships.modules_json` keeps each Loadout module object as written
//!   by the game (`Engineering.BlueprintName`, `Level`, `Quality`, `ExperimentalEffect`, `Modifiers`),
//!   plus `Power` merged from ModulesInfo.json for the current ship.
//! - stored modules: `engineering_json` = {"blueprintName","level","quality"} when engineered,
//!   with `level` / `quality` mirrored into their own columns.
//!
//! Everything here is local. No network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const HANGAR_BACKFILL_KEY: &str = "hangar_backfill_v1";

pub fn ensure_hangar_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS hangar_ships (
          ship_id INTEGER PRIMARY KEY,
          ship_type TEXT NOT NULL,
          ship_type_localised TEXT,
          ship_name TEXT, ship_ident TEXT,
          location_system TEXT, location_station TEXT, location_market_id INTEGER,
          state TEXT NOT NULL,
          max_jump_range REAL, cargo_capacity INTEGER, rebuy INTEGER,
          hull_value INTEGER, modules_value INTEGER, unladen_mass REAL,
          ship_value INTEGER,
          modules_json TEXT NOT NULL DEFAULT '[]',
          loadout_at TEXT,
          transfer_arrival_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS hangar_stored_modules (
          storage_key TEXT PRIMARY KEY,
          storage_slot INTEGER,
          item TEXT NOT NULL, item_localised TEXT,
          star_system TEXT, station_name TEXT, market_id INTEGER,
          engineering_json TEXT, level INTEGER, quality REAL,
          buy_price INTEGER,
          in_transit INTEGER NOT NULL DEFAULT 0,
          hot INTEGER NOT NULL DEFAULT 0,
          transfer_arrival_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS hangar_stations (
          market_id INTEGER PRIMARY KEY,
          station_name TEXT,
          star_system TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_hangar_ships_state ON hangar_ships (state);
        CREATE INDEX IF NOT EXISTS idx_hangar_modules_market ON hangar_stored_modules (market_id);
        "#,
    )
    .map_err(|e| format!("ensure hangar schema: {e}"))
}

/// One fitted module, normalised for the UI. Engineering fields are lifted from the
/// Loadout `Engineering` block; `engineering` keeps the raw block for Plan 47 consumers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct HangarFittedModule {
    pub slot: String,
    pub item: String,
    pub on: Option<bool>,
    pub priority: Option<i64>,
    pub power: Option<f64>,
    pub health: Option<f64>,
    pub value: Option<i64>,
    pub engineered: bool,
    pub blueprint_name: Option<String>,
    pub engineer: Option<String>,
    pub level: Option<i64>,
    pub quality: Option<f64>,
    pub experimental_effect: Option<String>,
    pub engineering: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HangarShip {
    pub ship_id: i64,
    pub ship_type: String,
    pub ship_type_localised: Option<String>,
    pub ship_name: Option<String>,
    pub ship_ident: Option<String>,
    pub location_system: Option<String>,
    pub location_station: Option<String>,
    pub location_market_id: Option<i64>,
    /// 'current' | 'stored' | 'in_transit' | 'sold'
    pub state: String,
    pub max_jump_range: Option<f64>,
    pub cargo_capacity: Option<i64>,
    pub rebuy: Option<i64>,
    pub hull_value: Option<i64>,
    pub modules_value: Option<i64>,
    pub unladen_mass: Option<f64>,
    pub ship_value: Option<i64>,
    pub modules: Vec<HangarFittedModule>,
    pub engineered_module_count: usize,
    pub loadout_at: Option<String>,
    pub transfer_arrival_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HangarStoredModule {
    pub storage_key: String,
    pub storage_slot: Option<i64>,
    pub item: String,
    pub item_localised: Option<String>,
    pub star_system: Option<String>,
    pub station_name: Option<String>,
    pub market_id: Option<i64>,
    pub blueprint_name: Option<String>,
    pub level: Option<i64>,
    pub quality: Option<f64>,
    pub engineered: bool,
    pub buy_price: Option<i64>,
    pub in_transit: bool,
    pub hot: bool,
    pub transfer_arrival_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HangarSummary {
    pub ships: Vec<HangarShip>,
    pub stored_modules: Vec<HangarStoredModule>,
    pub current_ship_id: Option<i64>,
    pub backfill_done: bool,
}

/// Converts a Loadout module object (PascalCase journal keys) into the UI shape.
pub fn fitted_module_from_json(m: &Value) -> HangarFittedModule {
    let eng = m.get("Engineering").filter(|e| e.is_object()).cloned();
    let s = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).map(str::to_string);
    HangarFittedModule {
        slot: s(m, "Slot").unwrap_or_default(),
        item: s(m, "Item").unwrap_or_default(),
        on: m.get("On").and_then(Value::as_bool),
        priority: m.get("Priority").and_then(Value::as_i64),
        power: m.get("Power").and_then(Value::as_f64),
        health: m.get("Health").and_then(Value::as_f64),
        value: m.get("Value").and_then(Value::as_i64),
        engineered: eng.is_some(),
        blueprint_name: eng.as_ref().and_then(|e| s(e, "BlueprintName")),
        engineer: eng.as_ref().and_then(|e| s(e, "Engineer")),
        level: eng.as_ref().and_then(|e| e.get("Level").and_then(Value::as_i64)),
        quality: eng.as_ref().and_then(|e| e.get("Quality").and_then(Value::as_f64)),
        experimental_effect: eng.as_ref().and_then(|e| {
            s(e, "ExperimentalEffect_Localised").or_else(|| s(e, "ExperimentalEffect"))
        }),
        engineering: eng,
    }
}

const SHIP_COLS: &str = "ship_id, ship_type, ship_type_localised, ship_name, ship_ident, \
    location_system, location_station, location_market_id, state, max_jump_range, cargo_capacity, \
    rebuy, hull_value, modules_value, unladen_mass, ship_value, modules_json, loadout_at, \
    transfer_arrival_at, updated_at";

fn row_to_ship(r: &rusqlite::Row<'_>) -> rusqlite::Result<HangarShip> {
    let modules_json: String = r.get(16)?;
    let raw: Vec<Value> = serde_json::from_str(&modules_json).unwrap_or_default();
    let modules: Vec<HangarFittedModule> = raw.iter().map(fitted_module_from_json).collect();
    let engineered_module_count = modules.iter().filter(|m| m.engineered).count();
    Ok(HangarShip {
        ship_id: r.get(0)?,
        ship_type: r.get(1)?,
        ship_type_localised: r.get(2)?,
        ship_name: r.get(3)?,
        ship_ident: r.get(4)?,
        location_system: r.get(5)?,
        location_station: r.get(6)?,
        location_market_id: r.get(7)?,
        state: r.get(8)?,
        max_jump_range: r.get(9)?,
        cargo_capacity: r.get(10)?,
        rebuy: r.get(11)?,
        hull_value: r.get(12)?,
        modules_value: r.get(13)?,
        unladen_mass: r.get(14)?,
        ship_value: r.get(15)?,
        modules,
        engineered_module_count,
        loadout_at: r.get(17)?,
        transfer_arrival_at: r.get(18)?,
        updated_at: r.get(19)?,
    })
}

/// All ships, current first, then stored / in transit, sold last.
pub fn list_hangar_ships(conn: &Connection) -> Result<Vec<HangarShip>, String> {
    let sql = format!(
        "SELECT {SHIP_COLS} FROM hangar_ships ORDER BY CASE state WHEN 'current' THEN 0 WHEN 'in_transit' THEN 1 WHEN 'stored' THEN 2 ELSE 3 END, \
         COALESCE(location_system, ''), COALESCE(location_station, ''), ship_id"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare hangar ships: {e}"))?;
    let rows = stmt
        .query_map([], row_to_ship)
        .map_err(|e| format!("query hangar ships: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read hangar ship: {e}"))?);
    }
    Ok(out)
}

pub fn get_hangar_ship(conn: &Connection, ship_id: i64) -> Result<Option<HangarShip>, String> {
    let sql = format!("SELECT {SHIP_COLS} FROM hangar_ships WHERE ship_id = ?1");
    conn.query_row(&sql, params![ship_id], row_to_ship)
        .optional()
        .map_err(|e| format!("read hangar ship {ship_id}: {e}"))
}

fn station_name_for(conn: &Connection, market_id: i64) -> Option<String> {
    if let Some(name) = conn
        .query_row(
            "SELECT station_name FROM hangar_stations WHERE market_id = ?1",
            params![market_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten()
    {
        return Some(name);
    }
    conn.query_row(
        "SELECT name FROM system_stations WHERE market_id = ?1",
        params![market_id],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn list_hangar_stored_modules(conn: &Connection) -> Result<Vec<HangarStoredModule>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT storage_key, storage_slot, item, item_localised, star_system, station_name, market_id, \
             engineering_json, level, quality, buy_price, in_transit, hot, transfer_arrival_at, updated_at \
             FROM hangar_stored_modules ORDER BY in_transit DESC, COALESCE(star_system, ''), storage_slot",
        )
        .map_err(|e| format!("prepare stored modules: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            let engineering_json: Option<String> = r.get(7)?;
            let blueprint_name = engineering_json
                .as_deref()
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                .and_then(|v| {
                    v.get("blueprintName")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                });
            Ok(HangarStoredModule {
                storage_key: r.get(0)?,
                storage_slot: r.get(1)?,
                item: r.get(2)?,
                item_localised: r.get(3)?,
                star_system: r.get(4)?,
                station_name: r.get(5)?,
                market_id: r.get(6)?,
                engineered: blueprint_name.is_some(),
                blueprint_name,
                level: r.get(8)?,
                quality: r.get(9)?,
                buy_price: r.get(10)?,
                in_transit: r.get::<_, i64>(11)? != 0,
                hot: r.get::<_, i64>(12)? != 0,
                transfer_arrival_at: r.get(13)?,
                updated_at: r.get(14)?,
            })
        })
        .map_err(|e| format!("query stored modules: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        let mut m = row.map_err(|e| format!("read stored module: {e}"))?;
        if m.station_name.is_none() {
            if let Some(mid) = m.market_id {
                m.station_name = station_name_for(conn, mid);
            }
        }
        out.push(m);
    }
    Ok(out)
}

pub fn hangar_summary(conn: &Connection) -> Result<HangarSummary, String> {
    let ships = list_hangar_ships(conn)?;
    let stored_modules = list_hangar_stored_modules(conn)?;
    let current_ship_id = ships
        .iter()
        .find(|s| s.state == "current")
        .map(|s| s.ship_id);
    Ok(HangarSummary {
        ships,
        stored_modules,
        current_ship_id,
        backfill_done: crate::db::get_setting_bool(conn, HANGAR_BACKFILL_KEY).unwrap_or(false),
    })
}
