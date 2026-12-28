//! Plan 60: Local-only SQLite persistence for hired NPC crew wages,
//! Odyssey on-foot suit loadouts, and latest backpack snapshot.

use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const ON_FOOT_CREW_BACKFILL_KEY: &str = "on_foot_crew_backfill_v1";
pub const CURRENT_SUIT_LOADOUT_ID_KEY: &str = "current_suit_loadout_id";
const CURRENT_SUIT_LOADOUT_TS_KEY: &str = "current_suit_loadout_updated_at";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NpcCrewMemberRow {
    pub crew_id: i64,
    pub name: String,
    pub role: Option<String>,
    pub status: String,
    pub first_seen_at: String,
    pub last_seen_at: String,
    pub fired_at: Option<String>,
    pub wages_paid_total: i64,
    pub wage_payment_count: i64,
    pub wage_event_count: i64,
    pub last_wage_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SuitLoadoutModule {
    pub slot_name: String,
    pub suit_module_id: Option<i64>,
    pub module_name: String,
    pub module_name_localised: Option<String>,
    pub display_name: String,
    pub class: Option<i64>,
    pub weapon_mods: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SuitLoadoutRow {
    pub loadout_id: i64,
    pub loadout_name: String,
    pub suit_id: i64,
    pub suit_name: String,
    pub suit_name_localised: Option<String>,
    pub suit_display_name: String,
    pub suit_mods: Vec<String>,
    pub modules: Vec<SuitLoadoutModule>,
    pub last_event: String,
    pub updated_at: String,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackpackItemRow {
    pub name: String,
    pub name_localised: Option<String>,
    pub display_name: String,
    pub owner_id: Option<i64>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackpackSnapshotRow {
    pub timestamp: String,
    pub items: Vec<BackpackItemRow>,
    pub components: Vec<BackpackItemRow>,
    pub consumables: Vec<BackpackItemRow>,
    pub data: Vec<BackpackItemRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OnFootCrewLedger {
    pub crew: Vec<NpcCrewMemberRow>,
    pub total_wages_paid: i64,
    pub suit_loadouts: Vec<SuitLoadoutRow>,
    pub current_suit_loadout_id: Option<i64>,
    pub backpack: Option<BackpackSnapshotRow>,
    pub backfill_done: bool,
}

/// Resolves a suit, module, or backpack display name.
/// Falls back to the raw symbol when the localised value is absent, blank,
/// or an unresolved Frontier token starting with `$` (e.g. `$ExplorationSuit_Class1_Name;`).
pub fn resolve_localised_display_name(raw_name: &str, localised: Option<&str>) -> String {
    if let Some(loc) = localised.map(str::trim).filter(|s| !s.is_empty()) {
        if !loc.starts_with('$') {
            return loc.to_string();
        }
    }
    raw_name.trim().to_string()
}

pub fn ensure_on_foot_crew_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS npc_crew_members (
            crew_id INTEGER PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '',
            role TEXT,
            status TEXT NOT NULL DEFAULT 'unknown',
            first_seen_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            fired_at TEXT,
            wages_paid_total INTEGER NOT NULL DEFAULT 0,
            wage_payment_count INTEGER NOT NULL DEFAULT 0,
            wage_event_count INTEGER NOT NULL DEFAULT 0,
            last_wage_at TEXT
        );

        CREATE TABLE IF NOT EXISTS npc_crew_wage_events (
            timestamp TEXT NOT NULL,
            crew_id INTEGER NOT NULL,
            amount INTEGER NOT NULL,
            UNIQUE (timestamp, crew_id, amount)
        );

        CREATE INDEX IF NOT EXISTS idx_npc_crew_wage_events_crew
            ON npc_crew_wage_events (crew_id, timestamp DESC);

        CREATE TABLE IF NOT EXISTS suit_loadouts (
            loadout_id INTEGER PRIMARY KEY,
            loadout_name TEXT NOT NULL DEFAULT '',
            suit_id INTEGER NOT NULL DEFAULT 0,
            suit_name TEXT NOT NULL DEFAULT '',
            suit_name_localised TEXT,
            suit_mods_json TEXT NOT NULL DEFAULT '[]',
            modules_json TEXT NOT NULL DEFAULT '[]',
            last_event TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS backpack_snapshot (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            timestamp TEXT NOT NULL,
            items_json TEXT NOT NULL DEFAULT '[]',
            components_json TEXT NOT NULL DEFAULT '[]',
            consumables_json TEXT NOT NULL DEFAULT '[]',
            data_json TEXT NOT NULL DEFAULT '[]'
        );
        "#,
    )
    .map_err(|e| format!("create on_foot_crew schema: {e}"))
}

fn ts_ge(a: &str, b: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(a),
        DateTime::parse_from_rfc3339(b),
    ) {
        (Ok(ta), Ok(tb)) => ta >= tb,
        _ => a >= b,
    }
}

fn ts_gt(a: &str, b: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(a),
        DateTime::parse_from_rfc3339(b),
    ) {
        (Ok(ta), Ok(tb)) => ta > tb,
        _ => a > b,
    }
}

fn ts_lt(a: &str, b: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(a),
        DateTime::parse_from_rfc3339(b),
    ) {
        (Ok(ta), Ok(tb)) => ta < tb,
        _ => a < b,
    }
}

fn read_setting_str(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    Ok(crate::db::get_setting_str(conn, key))
}

fn write_setting_str(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    crate::db::set_setting_str(conn, key, value)
}

fn ensure_crew_member_row(
    conn: &Connection,
    crew_id: i64,
    name: &str,
    ts: &str,
) -> Result<(), String> {
    let trimmed_name = name.trim();
    let existing: Option<(String, String, String)> = conn
        .query_row(
            "SELECT name, first_seen_at, last_seen_at FROM npc_crew_members WHERE crew_id = ?1",
            params![crew_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|e| format!("query npc_crew_members {crew_id}: {e}"))?;

    match existing {
        None => {
            conn.execute(
                "INSERT INTO npc_crew_members (
                    crew_id, name, status, first_seen_at, last_seen_at
                ) VALUES (?1, ?2, 'unknown', ?3, ?3)",
                params![crew_id, trimmed_name, ts],
            )
            .map_err(|e| format!("insert npc_crew_members {crew_id}: {e}"))?;
        }
        Some((cur_name, cur_first, cur_last)) => {
            let next_name = if !trimmed_name.is_empty() {
                trimmed_name
            } else {
                cur_name.as_str()
            };
            let next_first = if !ts.is_empty() && (cur_first.is_empty() || ts_lt(ts, &cur_first)) {
                ts
            } else {
                cur_first.as_str()
            };
            let next_last = if !ts.is_empty() && (cur_last.is_empty() || ts_gt(ts, &cur_last)) {
                ts
            } else {
                cur_last.as_str()
            };
            conn.execute(
                "UPDATE npc_crew_members
                 SET name = ?2, first_seen_at = ?3, last_seen_at = ?4
                 WHERE crew_id = ?1",
                params![crew_id, next_name, next_first, next_last],
            )
            .map_err(|e| format!("update npc_crew_members {crew_id}: {e}"))?;
        }
    }
    Ok(())
}

/// Records an `NpcCrewPaidWage` event idempotently via `UNIQUE (timestamp, crew_id, amount)`.
/// Returns `true` if a new wage event was inserted.
pub fn record_npc_crew_wage(
    conn: &Connection,
    crew_id: i64,
    name: &str,
    amount: i64,
    ts: &str,
) -> Result<bool, String> {
    ensure_crew_member_row(conn, crew_id, name, ts)?;

    let inserted = conn
        .execute(
            "INSERT OR IGNORE INTO npc_crew_wage_events (timestamp, crew_id, amount)
             VALUES (?1, ?2, ?3)",
            params![ts, crew_id, amount],
        )
        .map_err(|e| format!("insert npc_crew_wage_events: {e}"))?;

    if inserted == 0 {
        return Ok(false);
    }

    let add_amount = amount.max(0);
    let add_paid_count: i64 = if amount > 0 { 1 } else { 0 };

    let cur_last_wage: Option<String> = conn
        .query_row(
            "SELECT last_wage_at FROM npc_crew_members WHERE crew_id = ?1",
            params![crew_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("query last_wage_at: {e}"))?
        .flatten();

    let next_last_wage: Option<String> = if amount > 0 && !ts.is_empty() {
        match cur_last_wage {
            Some(ref prev) if !ts_gt(ts, prev) => Some(prev.clone()),
            _ => Some(ts.to_string()),
        }
    } else {
        cur_last_wage
    };

    conn.execute(
        "UPDATE npc_crew_members
         SET wages_paid_total = wages_paid_total + ?2,
             wage_payment_count = wage_payment_count + ?3,
             wage_event_count = wage_event_count + 1,
             last_wage_at = ?4
         WHERE crew_id = ?1",
        params![crew_id, add_amount, add_paid_count, next_last_wage],
    )
    .map_err(|e| format!("update npc_crew_members wage totals: {e}"))?;

    Ok(true)
}

/// Records a `CrewAssign` event.
pub fn record_npc_crew_assign(
    conn: &Connection,
    crew_id: i64,
    name: &str,
    role: Option<&str>,
    ts: &str,
) -> Result<bool, String> {
    ensure_crew_member_row(conn, crew_id, name, ts)?;

    let (cur_status, cur_fired_at): (String, Option<String>) = conn
        .query_row(
            "SELECT status, fired_at FROM npc_crew_members WHERE crew_id = ?1",
            params![crew_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| format!("query crew status: {e}"))?;

    let clean_role = role.map(str::trim).filter(|s| !s.is_empty());
    let should_mark_active = match cur_fired_at.as_deref() {
        Some(fired_ts) if !ts.is_empty() => ts_ge(ts, fired_ts),
        Some(_) => false,
        None => true,
    };
    let next_status = if should_mark_active {
        "active"
    } else {
        cur_status.as_str()
    };

    conn.execute(
        "UPDATE npc_crew_members
         SET role = COALESCE(?2, role),
             status = ?3
         WHERE crew_id = ?1",
        params![crew_id, clean_role, next_status],
    )
    .map_err(|e| format!("update npc_crew_members assign: {e}"))?;

    Ok(true)
}

/// Records a `CrewFire` event, marking the crew member as `fired`.
pub fn record_npc_crew_fire(
    conn: &Connection,
    crew_id: i64,
    name: &str,
    ts: &str,
) -> Result<bool, String> {
    ensure_crew_member_row(conn, crew_id, name, ts)?;

    let cur_fired_at: Option<String> = conn
        .query_row(
            "SELECT fired_at FROM npc_crew_members WHERE crew_id = ?1",
            params![crew_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("query crew fired_at: {e}"))?
        .flatten();

    let next_fired_at = match cur_fired_at {
        Some(ref prev) if !ts.is_empty() && !ts_gt(ts, prev) => Some(prev.clone()),
        _ if !ts.is_empty() => Some(ts.to_string()),
        other => other,
    };

    conn.execute(
        "UPDATE npc_crew_members
         SET status = 'fired',
             fired_at = ?2
         WHERE crew_id = ?1",
        params![crew_id, next_fired_at],
    )
    .map_err(|e| format!("update npc_crew_members fire: {e}"))?;

    Ok(true)
}

/// Upserts a `SuitLoadout` or `SwitchSuitLoadout` snapshot and updates `current_suit_loadout_id`.
#[allow(clippy::too_many_arguments)]
pub fn upsert_suit_loadout(
    conn: &Connection,
    loadout_id: i64,
    loadout_name: &str,
    suit_id: i64,
    suit_name: &str,
    suit_name_localised: Option<&str>,
    suit_mods: &[String],
    modules: &[SuitLoadoutModule],
    last_event: &str,
    ts: &str,
) -> Result<bool, String> {
    let suit_mods_json =
        serde_json::to_string(suit_mods).map_err(|e| format!("serialize suit_mods: {e}"))?;
    let modules_json =
        serde_json::to_string(modules).map_err(|e| format!("serialize suit modules: {e}"))?;

    let existing_ts: Option<String> = conn
        .query_row(
            "SELECT updated_at FROM suit_loadouts WHERE loadout_id = ?1",
            params![loadout_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("query suit_loadouts {loadout_id}: {e}"))?;

    let should_write_row = match existing_ts.as_deref() {
        Some(prev) if !ts.is_empty() => ts_ge(ts, prev),
        Some(_) => false,
        None => true,
    };

    if should_write_row {
        conn.execute(
            "INSERT INTO suit_loadouts (
                loadout_id, loadout_name, suit_id, suit_name, suit_name_localised,
                suit_mods_json, modules_json, last_event, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(loadout_id) DO UPDATE SET
                loadout_name = excluded.loadout_name,
                suit_id = excluded.suit_id,
                suit_name = excluded.suit_name,
                suit_name_localised = excluded.suit_name_localised,
                suit_mods_json = excluded.suit_mods_json,
                modules_json = excluded.modules_json,
                last_event = excluded.last_event,
                updated_at = excluded.updated_at",
            params![
                loadout_id,
                loadout_name.trim(),
                suit_id,
                suit_name.trim(),
                suit_name_localised.map(str::trim).filter(|s| !s.is_empty()),
                suit_mods_json,
                modules_json,
                last_event,
                ts
            ],
        )
        .map_err(|e| format!("upsert suit_loadouts {loadout_id}: {e}"))?;
    }

    // Update current_suit_loadout_id in app_settings:
    // SwitchSuitLoadout takes precedence on equal timestamps; SuitLoadout updates only as last-seen.
    let prev_current_ts = read_setting_str(conn, CURRENT_SUIT_LOADOUT_TS_KEY)?;
    let should_update_current = match prev_current_ts.as_deref() {
        None => true,
        Some(prev) if last_event == "SwitchSuitLoadout" => ts_ge(ts, prev),
        Some(prev) => ts_gt(ts, prev),
    };
    if should_update_current {
        write_setting_str(conn, CURRENT_SUIT_LOADOUT_ID_KEY, &loadout_id.to_string())?;
        write_setting_str(conn, CURRENT_SUIT_LOADOUT_TS_KEY, ts)?;
    }

    Ok(should_write_row || should_update_current)
}

/// Upserts the single latest `Backpack` snapshot row.
pub fn upsert_backpack_snapshot(
    conn: &Connection,
    ts: &str,
    items: &[BackpackItemRow],
    components: &[BackpackItemRow],
    consumables: &[BackpackItemRow],
    data: &[BackpackItemRow],
) -> Result<bool, String> {
    let existing_ts: Option<String> = conn
        .query_row(
            "SELECT timestamp FROM backpack_snapshot WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("query backpack_snapshot: {e}"))?;

    let should_write = match existing_ts.as_deref() {
        Some(prev) if !ts.is_empty() => ts_ge(ts, prev),
        Some(_) => false,
        None => true,
    };
    if !should_write {
        return Ok(false);
    }

    let items_json = serde_json::to_string(items).map_err(|e| format!("serialize items: {e}"))?;
    let components_json =
        serde_json::to_string(components).map_err(|e| format!("serialize components: {e}"))?;
    let consumables_json =
        serde_json::to_string(consumables).map_err(|e| format!("serialize consumables: {e}"))?;
    let data_json = serde_json::to_string(data).map_err(|e| format!("serialize data: {e}"))?;

    conn.execute(
        "INSERT INTO backpack_snapshot (id, timestamp, items_json, components_json, consumables_json, data_json)
         VALUES (1, ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
            timestamp = excluded.timestamp,
            items_json = excluded.items_json,
            components_json = excluded.components_json,
            consumables_json = excluded.consumables_json,
            data_json = excluded.data_json",
        params![ts, items_json, components_json, consumables_json, data_json],
    )
    .map_err(|e| format!("upsert backpack_snapshot: {e}"))?;

    Ok(true)
}

/// Reads the full On-Foot Kit & Hired Crew Ledger for the Profile UI.
pub fn load_on_foot_crew_ledger(conn: &Connection) -> Result<OnFootCrewLedger, String> {
    ensure_on_foot_crew_schema(conn)?;

    let mut crew_stmt = conn
        .prepare(
            "SELECT crew_id, name, role, status, first_seen_at, last_seen_at, fired_at,
                    wages_paid_total, wage_payment_count, wage_event_count, last_wage_at
             FROM npc_crew_members
             ORDER BY wages_paid_total DESC, name ASC, crew_id ASC",
        )
        .map_err(|e| format!("prepare npc_crew_members query: {e}"))?;

    let crew: Vec<NpcCrewMemberRow> = crew_stmt
        .query_map([], |row| {
            Ok(NpcCrewMemberRow {
                crew_id: row.get(0)?,
                name: row.get(1)?,
                role: row.get(2)?,
                status: row.get(3)?,
                first_seen_at: row.get(4)?,
                last_seen_at: row.get(5)?,
                fired_at: row.get(6)?,
                wages_paid_total: row.get(7)?,
                wage_payment_count: row.get(8)?,
                wage_event_count: row.get(9)?,
                last_wage_at: row.get(10)?,
            })
        })
        .map_err(|e| format!("query npc_crew_members: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("collect npc_crew_members: {e}"))?;

    let total_wages_paid: i64 = crew.iter().map(|c| c.wages_paid_total).sum();

    let current_suit_loadout_id: Option<i64> = read_setting_str(conn, CURRENT_SUIT_LOADOUT_ID_KEY)?
        .and_then(|raw| raw.trim().parse::<i64>().ok());

    let mut suit_stmt = conn
        .prepare(
            "SELECT loadout_id, loadout_name, suit_id, suit_name, suit_name_localised,
                    suit_mods_json, modules_json, last_event, updated_at
             FROM suit_loadouts
             ORDER BY updated_at DESC, loadout_name ASC, loadout_id ASC",
        )
        .map_err(|e| format!("prepare suit_loadouts query: {e}"))?;

    let suit_loadouts: Vec<SuitLoadoutRow> = suit_stmt
        .query_map([], |row| {
            let loadout_id: i64 = row.get(0)?;
            let loadout_name: String = row.get(1)?;
            let suit_id: i64 = row.get(2)?;
            let suit_name: String = row.get(3)?;
            let suit_name_localised: Option<String> = row.get(4)?;
            let suit_mods_json: String = row.get(5)?;
            let modules_json: String = row.get(6)?;
            let last_event: String = row.get(7)?;
            let updated_at: String = row.get(8)?;

            let suit_mods: Vec<String> =
                serde_json::from_str(&suit_mods_json).unwrap_or_default();
            let mut modules: Vec<SuitLoadoutModule> =
                serde_json::from_str(&modules_json).unwrap_or_default();
            for m in &mut modules {
                m.display_name =
                    resolve_localised_display_name(&m.module_name, m.module_name_localised.as_deref());
            }
            let suit_display_name =
                resolve_localised_display_name(&suit_name, suit_name_localised.as_deref());

            Ok(SuitLoadoutRow {
                loadout_id,
                loadout_name,
                suit_id,
                suit_name,
                suit_name_localised,
                suit_display_name,
                suit_mods,
                modules,
                last_event,
                updated_at,
                is_current: current_suit_loadout_id == Some(loadout_id),
            })
        })
        .map_err(|e| format!("query suit_loadouts: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("collect suit_loadouts: {e}"))?;

    let backpack: Option<BackpackSnapshotRow> = conn
        .query_row(
            "SELECT timestamp, items_json, components_json, consumables_json, data_json
             FROM backpack_snapshot
             WHERE id = 1",
            [],
            |row| {
                let timestamp: String = row.get(0)?;
                let items_json: String = row.get(1)?;
                let components_json: String = row.get(2)?;
                let consumables_json: String = row.get(3)?;
                let data_json: String = row.get(4)?;
                Ok(BackpackSnapshotRow {
                    timestamp,
                    items: serde_json::from_str(&items_json).unwrap_or_default(),
                    components: serde_json::from_str(&components_json).unwrap_or_default(),
                    consumables: serde_json::from_str(&consumables_json).unwrap_or_default(),
                    data: serde_json::from_str(&data_json).unwrap_or_default(),
                })
            },
        )
        .optional()
        .map_err(|e| format!("query backpack_snapshot: {e}"))?;

    let backfill_done = crate::db::get_setting_bool(conn, ON_FOOT_CREW_BACKFILL_KEY).unwrap_or(false);

    Ok(OnFootCrewLedger {
        crew,
        total_wages_paid,
        suit_loadouts,
        current_suit_loadout_id,
        backpack,
        backfill_done,
    })
}
