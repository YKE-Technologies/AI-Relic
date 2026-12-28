//! Plan 47: Engineering Bench (SQLite).
//!
//! - 'engineer_progress': latest known state per engineer (EngineerProgress list or single form).
//! - 'engineering_crafts': one row per EngineerCraft roll, with ingredients and modifiers
//!   (including 'OriginalValue') stored verbatim as JSON.
//! - 'synthesis_log': one row per Synthesis event.
//!
//! Dedup: crafts are UNIQUE (timestamp, blueprint_name, module, slot) and synthesis rows are
//! UNIQUE (timestamp, name). SQLite treats NULLs as distinct inside UNIQUE constraints, so the
//! key columns are NOT NULL DEFAULT '' and writers store '' instead of NULL. Replays and
//! backfills therefore never double-count.
//!
//! Engineered modules are read from Plan 43's hangar tables ('hangar_ships.modules_json' and
//! 'hangar_stored_modules'); this module never writes hangar tables.
//!
//! Everything here is local. No network calls.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const ENGINEERING_BACKFILL_KEY: &str = "engineering_backfill_v1";

pub fn ensure_engineering_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS engineer_progress (
          engineer_id INTEGER PRIMARY KEY,
          engineer TEXT NOT NULL,
          progress TEXT,                   -- 'Known' | 'Invited' | 'Unlocked'
          rank INTEGER,
          rank_progress INTEGER,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS engineering_crafts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          engineer TEXT,
          blueprint_name TEXT NOT NULL DEFAULT '',
          level INTEGER,
          quality REAL,
          module TEXT NOT NULL DEFAULT '',
          slot TEXT NOT NULL DEFAULT '',
          ingredients_json TEXT,
          modifiers_json TEXT,
          experimental_effect TEXT,
          UNIQUE (timestamp, blueprint_name, module, slot)
        );
        CREATE TABLE IF NOT EXISTS synthesis_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          name TEXT NOT NULL,
          materials_json TEXT,
          UNIQUE (timestamp, name)
        );
        CREATE INDEX IF NOT EXISTS idx_engineering_crafts_time ON engineering_crafts (timestamp);
        CREATE INDEX IF NOT EXISTS idx_synthesis_log_time ON synthesis_log (timestamp);
        "#,
    )
    .map_err(|e| format!("ensure engineering schema: {e}"))
}

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------

fn str_field(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Upserts one engineer entry. An older timestamp never overwrites a newer state.
/// Returns true when a row was inserted or changed.
pub fn upsert_engineer_progress(conn: &Connection, entry: &Value, ts: &str) -> Result<bool, String> {
    let Some(engineer_id) = entry.get("EngineerID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let engineer = str_field(entry, "Engineer").unwrap_or_else(|| format!("Engineer {engineer_id}"));
    let progress = str_field(entry, "Progress");
    let rank = entry.get("Rank").and_then(Value::as_i64);
    let rank_progress = entry.get("RankProgress").and_then(Value::as_i64);
    let changed = conn
        .execute(
            "INSERT INTO engineer_progress (engineer_id, engineer, progress, rank, rank_progress, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(engineer_id) DO UPDATE SET
               engineer = excluded.engineer,
               progress = excluded.progress,
               rank = excluded.rank,
               rank_progress = excluded.rank_progress,
               updated_at = excluded.updated_at
             WHERE excluded.updated_at >= engineer_progress.updated_at
               AND (engineer_progress.engineer IS NOT excluded.engineer
                 OR engineer_progress.progress IS NOT excluded.progress
                 OR engineer_progress.rank IS NOT excluded.rank
                 OR engineer_progress.rank_progress IS NOT excluded.rank_progress)",
            params![engineer_id, engineer, progress, rank, rank_progress, ts],
        )
        .map_err(|e| format!("upsert engineer {engineer_id}: {e}"))?;
    Ok(changed > 0)
}

/// EngineerProgress arrives as a full 'Engineers' list (session start) or as a single
/// engineer update (top-level Engineer / EngineerID / Progress). Handle both.
pub fn record_engineer_progress(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    if ts.trim().is_empty() {
        return Ok(false);
    }
    let mut changed = false;
    if let Some(list) = ev.get("Engineers").and_then(Value::as_array) {
        for entry in list {
            changed |= upsert_engineer_progress(conn, entry, ts)?;
        }
    } else if ev.get("EngineerID").is_some() {
        changed |= upsert_engineer_progress(conn, ev, ts)?;
    }
    Ok(changed)
}

pub fn record_engineering_craft(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    if ts.trim().is_empty() {
        return Ok(false);
    }
    let engineer = str_field(ev, "Engineer");
    let blueprint = str_field(ev, "BlueprintName").unwrap_or_default();
    let module = str_field(ev, "Module").unwrap_or_default();
    let slot = str_field(ev, "Slot").unwrap_or_default();
    let level = ev.get("Level").and_then(Value::as_i64);
    let quality = ev.get("Quality").and_then(Value::as_f64);
    let ingredients = ev
        .get("Ingredients")
        .filter(|v| v.is_array())
        .map(|v| v.to_string());
    let modifiers = ev
        .get("Modifiers")
        .filter(|v| v.is_array())
        .map(|v| v.to_string());
    let experimental = str_field(ev, "ExperimentalEffect_Localised")
        .or_else(|| str_field(ev, "ExperimentalEffect"));
    let inserted = conn
        .execute(
            "INSERT OR IGNORE INTO engineering_crafts
               (timestamp, engineer, blueprint_name, level, quality, module, slot,
                ingredients_json, modifiers_json, experimental_effect)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                ts,
                engineer,
                blueprint,
                level,
                quality,
                module,
                slot,
                ingredients,
                modifiers,
                experimental
            ],
        )
        .map_err(|e| format!("insert engineering craft: {e}"))?;
    Ok(inserted > 0)
}

pub fn record_synthesis(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    if ts.trim().is_empty() {
        return Ok(false);
    }
    let Some(name) = str_field(ev, "Name_Localised").or_else(|| str_field(ev, "Name")) else {
        return Ok(false);
    };
    let materials = ev
        .get("Materials")
        .filter(|v| v.is_array())
        .map(|v| v.to_string());
    let inserted = conn
        .execute(
            "INSERT OR IGNORE INTO synthesis_log (timestamp, name, materials_json) VALUES (?1, ?2, ?3)",
            params![ts, name, materials],
        )
        .map_err(|e| format!("insert synthesis: {e}"))?;
    Ok(inserted > 0)
}

/// Clears engineering-owned tables only (manual / one-time rebuild).
pub fn reset_engineering_history(conn: &Connection) -> Result<(), String> {
    ensure_engineering_schema(conn)?;
    conn.execute_batch(
        "DELETE FROM engineer_progress; DELETE FROM engineering_crafts; DELETE FROM synthesis_log;",
    )
    .map_err(|e| format!("reset engineering history: {e}"))
}

// ---------------------------------------------------------------------------
// Query types (camelCase over IPC)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EngineerProgressRow {
    pub engineer_id: i64,
    pub engineer: String,
    pub progress: Option<String>,
    pub rank: Option<i64>,
    pub rank_progress: Option<i64>,
    pub updated_at: String,
}

/// One material / ingredient line. Names are shown as the journal wrote them.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EngineeringMaterialLine {
    pub name: String,
    pub name_localised: Option<String>,
    pub count: Option<i64>,
}

/// One modifier. Values stay as JSON so string-valued modifiers display as given.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EngineeringModifier {
    pub label: String,
    pub label_localised: Option<String>,
    pub value: Option<Value>,
    pub original_value: Option<Value>,
    pub less_is_good: Option<bool>,
    pub value_str: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EngineeringCraftRow {
    pub id: i64,
    pub timestamp: String,
    pub engineer: Option<String>,
    pub blueprint_name: String,
    pub level: Option<i64>,
    pub quality: Option<f64>,
    pub module: String,
    pub slot: String,
    pub ingredients: Vec<EngineeringMaterialLine>,
    pub modifiers: Vec<EngineeringModifier>,
    pub experimental_effect: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SynthesisRow {
    pub id: i64,
    pub timestamp: String,
    pub name: String,
    pub materials: Vec<EngineeringMaterialLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EngineeringHistory {
    pub crafts: Vec<EngineeringCraftRow>,
    pub synthesis: Vec<SynthesisRow>,
    pub backfill_done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EngineeredModuleRow {
    /// Stable UI key.
    pub key: String,
    /// 'fitted' | 'stored'
    pub source: String,
    pub item: String,
    pub item_localised: Option<String>,
    pub slot: Option<String>,
    pub blueprint_name: Option<String>,
    pub engineer: Option<String>,
    pub level: Option<i64>,
    pub quality: Option<f64>,
    /// D2: experimental effect when present in the Engineering block.
    pub experimental_effect: Option<String>,
    pub modifiers: Vec<EngineeringModifier>,
    pub ship_id: Option<i64>,
    pub ship_name: Option<String>,
    pub ship_type: Option<String>,
    pub ship_state: Option<String>,
    pub location_system: Option<String>,
    pub location_station: Option<String>,
    pub in_transit: bool,
    /// Human-readable location, e.g. "Fitted: The Harbinger (current)" or "Stored: YTEC, HIP 88323".
    pub location_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EngineeredModules {
    pub modules: Vec<EngineeredModuleRow>,
    pub fitted_count: usize,
    pub stored_count: usize,
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

pub fn parse_material_lines(json: Option<&str>) -> Vec<EngineeringMaterialLine> {
    let Some(raw) = json else {
        return Vec::new();
    };
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|m| {
            let name = str_field(m, "Name")?;
            Some(EngineeringMaterialLine {
                name,
                name_localised: str_field(m, "Name_Localised"),
                count: m.get("Count").and_then(Value::as_i64),
            })
        })
        .collect()
}

fn less_is_good(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_i64().map(|i| i != 0),
        _ => None,
    }
}

pub fn parse_modifiers(list: Option<&Value>) -> Vec<EngineeringModifier> {
    let Some(Value::Array(items)) = list else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|m| {
            let label = str_field(m, "Label")?;
            let keep = |k: &str| m.get(k).filter(|v| !v.is_null()).cloned();
            Some(EngineeringModifier {
                label,
                label_localised: str_field(m, "Label_Localised"),
                value: keep("Value"),
                original_value: keep("OriginalValue"),
                less_is_good: less_is_good(m.get("LessIsGood")),
                value_str: str_field(m, "ValueStr").or_else(|| str_field(m, "ValueStr_Localised")),
            })
        })
        .collect()
}

pub fn parse_modifiers_json(json: Option<&str>) -> Vec<EngineeringModifier> {
    let parsed = json.and_then(|s| serde_json::from_str::<Value>(s).ok());
    parse_modifiers(parsed.as_ref())
}

/// Engineers ordered Unlocked (highest rank first), then Invited, then Known.
pub fn list_engineer_progress(conn: &Connection) -> Result<Vec<EngineerProgressRow>, String> {
    ensure_engineering_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT engineer_id, engineer, progress, rank, rank_progress, updated_at
             FROM engineer_progress
             ORDER BY CASE progress WHEN 'Unlocked' THEN 0 WHEN 'Invited' THEN 1 WHEN 'Known' THEN 2 ELSE 3 END,
                      COALESCE(rank, -1) DESC, engineer COLLATE NOCASE",
        )
        .map_err(|e| format!("prepare engineer progress: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(EngineerProgressRow {
                engineer_id: r.get(0)?,
                engineer: r.get(1)?,
                progress: r.get(2)?,
                rank: r.get(3)?,
                rank_progress: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|e| format!("query engineer progress: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read engineer progress: {e}"))?);
    }
    Ok(out)
}

/// Roll history (newest first) plus synthesis log (newest first).
pub fn engineering_history(conn: &Connection) -> Result<EngineeringHistory, String> {
    ensure_engineering_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, timestamp, engineer, blueprint_name, level, quality, module, slot,
                    ingredients_json, modifiers_json, experimental_effect
             FROM engineering_crafts ORDER BY timestamp DESC, id DESC",
        )
        .map_err(|e| format!("prepare engineering crafts: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            let ingredients: Option<String> = r.get(8)?;
            let modifiers: Option<String> = r.get(9)?;
            Ok(EngineeringCraftRow {
                id: r.get(0)?,
                timestamp: r.get(1)?,
                engineer: r.get(2)?,
                blueprint_name: r.get(3)?,
                level: r.get(4)?,
                quality: r.get(5)?,
                module: r.get(6)?,
                slot: r.get(7)?,
                ingredients: parse_material_lines(ingredients.as_deref()),
                modifiers: parse_modifiers_json(modifiers.as_deref()),
                experimental_effect: r.get(10)?,
            })
        })
        .map_err(|e| format!("query engineering crafts: {e}"))?;
    let mut crafts = Vec::new();
    for row in rows {
        crafts.push(row.map_err(|e| format!("read engineering craft: {e}"))?);
    }

    let mut stmt = conn
        .prepare("SELECT id, timestamp, name, materials_json FROM synthesis_log ORDER BY timestamp DESC, id DESC")
        .map_err(|e| format!("prepare synthesis log: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            let materials: Option<String> = r.get(3)?;
            Ok(SynthesisRow {
                id: r.get(0)?,
                timestamp: r.get(1)?,
                name: r.get(2)?,
                materials: parse_material_lines(materials.as_deref()),
            })
        })
        .map_err(|e| format!("query synthesis log: {e}"))?;
    let mut synthesis = Vec::new();
    for row in rows {
        synthesis.push(row.map_err(|e| format!("read synthesis row: {e}"))?);
    }

    Ok(EngineeringHistory {
        crafts,
        synthesis,
        backfill_done: crate::db::get_setting_bool(conn, ENGINEERING_BACKFILL_KEY).unwrap_or(false),
    })
}

fn join_location(station: Option<&str>, system: Option<&str>) -> String {
    match (station, system) {
        (Some(st), Some(sy)) => format!("{st}, {sy}"),
        (Some(st), None) => st.to_string(),
        (None, Some(sy)) => sy.to_string(),
        (None, None) => "unknown location".to_string(),
    }
}

/// Engineered modules read from Plan 43 hangar tables (read only).
/// Fitted modules come from each non-sold ship's stored Loadout modules; stored modules
/// come from module storage. Sold ships are skipped because their modules left the fleet.
pub fn engineered_modules(conn: &Connection) -> Result<EngineeredModules, String> {
    crate::db::ensure_hangar_schema(conn)?;
    let mut modules = Vec::new();

    let ships = crate::db::list_hangar_ships(conn)?;
    for ship in ships.iter().filter(|s| s.state != "sold") {
        for m in ship.modules.iter().filter(|m| m.engineered) {
            let eng = m.engineering.as_ref();
            let ship_label = ship
                .ship_name
                .clone()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| ship.ship_ident.clone())
                .unwrap_or_else(|| ship.ship_type_localised.clone().unwrap_or_else(|| ship.ship_type.clone()));
            let state_label = ship.state.replace('_', " ");
            let place = join_location(ship.location_station.as_deref(), ship.location_system.as_deref());
            let location_label = if ship.location_station.is_some() || ship.location_system.is_some() {
                format!("Fitted: {ship_label} ({state_label}) at {place}")
            } else {
                format!("Fitted: {ship_label} ({state_label})")
            };
            modules.push(EngineeredModuleRow {
                key: format!("fit:{}:{}", ship.ship_id, m.slot),
                source: "fitted".to_string(),
                item: m.item.clone(),
                item_localised: None,
                slot: Some(m.slot.clone()),
                blueprint_name: m.blueprint_name.clone(),
                engineer: m.engineer.clone(),
                level: m.level,
                quality: m.quality,
                experimental_effect: m.experimental_effect.clone(),
                modifiers: parse_modifiers(eng.and_then(|e| e.get("Modifiers"))),
                ship_id: Some(ship.ship_id),
                ship_name: ship.ship_name.clone(),
                ship_type: ship.ship_type_localised.clone().or_else(|| Some(ship.ship_type.clone())),
                ship_state: Some(ship.state.clone()),
                location_system: ship.location_system.clone(),
                location_station: ship.location_station.clone(),
                in_transit: ship.state == "in_transit",
                location_label,
            });
        }
    }
    let fitted_count = modules.len();

    let stored = crate::db::list_hangar_stored_modules(conn)?;
    for m in stored.iter().filter(|m| m.engineered) {
        let place = join_location(m.station_name.as_deref(), m.star_system.as_deref());
        let location_label = if m.in_transit {
            format!("Stored (in transit): {place}")
        } else {
            format!("Stored: {place}")
        };
        modules.push(EngineeredModuleRow {
            key: format!("store:{}", m.storage_key),
            source: "stored".to_string(),
            item: m.item.clone(),
            item_localised: m.item_localised.clone(),
            slot: m.storage_slot.map(|s| format!("Storage slot {s}")),
            blueprint_name: m.blueprint_name.clone(),
            engineer: None,
            level: m.level,
            quality: m.quality,
            experimental_effect: None,
            modifiers: Vec::new(),
            ship_id: None,
            ship_name: None,
            ship_type: None,
            ship_state: None,
            location_system: m.star_system.clone(),
            location_station: m.station_name.clone(),
            in_transit: m.in_transit,
            location_label,
        });
    }
    let stored_count = modules.len() - fitted_count;

    Ok(EngineeredModules {
        modules,
        fitted_count,
        stored_count,
    })
}
