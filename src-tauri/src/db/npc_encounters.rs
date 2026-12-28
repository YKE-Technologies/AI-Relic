//! Plan 41: Global NPC Ship Encounter Registry — local SQLite storage and queries.
//!
//! Only NPC pilots are ever stored here. The journal classifier
//! (crate::journal::npc_encounters) fails closed on player CMDRs, multicrew
//! "Crew CMDR" tokens, and unknown token formats before any row is written.

use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const NPC_SHARE_KEY: &str = "npc_registry_share";
pub const NPC_ROLE_KEY: &str = "npc_registry_include_role_npcs";
pub const NPC_COOLDOWN_KEY: &str = "npc_registry_cooldown_min";
pub const NPC_LAST_PULL_KEY: &str = "npc_registry_last_pull_at";
pub const NPC_UNKNOWN_COUNT_KEY: &str = "npc_registry_unknown_token_count";
pub const NPC_BACKFILL_KEY: &str = "npc_registry_backfill_done";
pub const NPC_LAST_FLUSH_KEY: &str = "npc_registry_last_flush_at";
pub const DEFAULT_COOLDOWN_MIN: i64 = 15;

pub fn ensure_npc_encounters_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS npc_encounters (
            encounter_id TEXT PRIMARY KEY,
            npc_key TEXT NOT NULL,
            npc_kind TEXT NOT NULL,
            pilot_name_token TEXT NOT NULL,
            npc_name TEXT NOT NULL,
            pilot_rank TEXT,
            ship TEXT,
            ship_localised TEXT,
            faction TEXT,
            legal_status TEXT,
            bounty INTEGER NOT NULL DEFAULT 0,
            max_scan_stage INTEGER NOT NULL DEFAULT 3,
            scan_count INTEGER NOT NULL DEFAULT 1,
            observer_user_id TEXT,
            observer_cmdr TEXT NOT NULL,
            system_name TEXT,
            system_address INTEGER,
            body_name TEXT,
            body_id INTEGER,
            station_name TEXT,
            first_seen_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            outcome TEXT,
            bounty_reward INTEGER,
            comms_lines_json TEXT NOT NULL DEFAULT '[]',
            source TEXT NOT NULL DEFAULT 'local',
            sync_state TEXT NOT NULL DEFAULT 'pending',
            journal_file TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_npc_enc_name ON npc_encounters (npc_name COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_npc_enc_seen ON npc_encounters (first_seen_at DESC);
        CREATE INDEX IF NOT EXISTS idx_npc_enc_sys ON npc_encounters (system_address, first_seen_at DESC);
        CREATE INDEX IF NOT EXISTS idx_npc_enc_sync ON npc_encounters (sync_state);
        CREATE INDEX IF NOT EXISTS idx_npc_enc_key ON npc_encounters (npc_key, observer_cmdr, last_seen_at DESC);
        "#,
    )
    .map_err(|e| format!("ensure npc_encounters schema: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpcEncounter {
    pub encounter_id: String,
    pub npc_key: String,
    pub npc_kind: String,
    pub pilot_name_token: String,
    pub npc_name: String,
    pub pilot_rank: Option<String>,
    pub ship: Option<String>,
    pub ship_localised: Option<String>,
    pub faction: Option<String>,
    pub legal_status: Option<String>,
    pub bounty: i64,
    pub max_scan_stage: i64,
    pub scan_count: i64,
    pub observer_user_id: Option<String>,
    pub observer_cmdr: String,
    pub system_name: Option<String>,
    pub system_address: Option<i64>,
    pub body_name: Option<String>,
    pub body_id: Option<i64>,
    pub station_name: Option<String>,
    pub first_seen_at: String,
    pub last_seen_at: String,
    pub outcome: Option<String>,
    pub bounty_reward: Option<i64>,
    pub comms_lines: Vec<String>,
    pub source: String,
    pub sync_state: String,
    /// Plan 58: identity-proven count of `Died` incidents naming this NPC as killer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub killed_commander_count: Option<i64>,
    /// Plan 58: timestamps of `Died` incidents naming this NPC as killer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub killed_commander_at: Vec<String>,
}

const SELECT_COLS: &str = "encounter_id, npc_key, npc_kind, pilot_name_token, npc_name, pilot_rank, ship, ship_localised, faction, legal_status, bounty, max_scan_stage, scan_count, observer_user_id, observer_cmdr, system_name, system_address, body_name, body_id, station_name, first_seen_at, last_seen_at, outcome, bounty_reward, comms_lines_json, source, sync_state";

fn row_to_encounter(r: &rusqlite::Row<'_>) -> rusqlite::Result<NpcEncounter> {
    let comms_raw: String = r.get(24)?;
    let comms_lines: Vec<String> = serde_json::from_str(&comms_raw).unwrap_or_default();
    Ok(NpcEncounter {
        encounter_id: r.get(0)?,
        npc_key: r.get(1)?,
        npc_kind: r.get(2)?,
        pilot_name_token: r.get(3)?,
        npc_name: r.get(4)?,
        pilot_rank: r.get(5)?,
        ship: r.get(6)?,
        ship_localised: r.get(7)?,
        faction: r.get(8)?,
        legal_status: r.get(9)?,
        bounty: r.get(10)?,
        max_scan_stage: r.get(11)?,
        scan_count: r.get(12)?,
        observer_user_id: r.get(13)?,
        observer_cmdr: r.get(14)?,
        system_name: r.get(15)?,
        system_address: r.get(16)?,
        body_name: r.get(17)?,
        body_id: r.get(18)?,
        station_name: r.get(19)?,
        first_seen_at: r.get(20)?,
        last_seen_at: r.get(21)?,
        outcome: r.get(22)?,
        bounty_reward: r.get(23)?,
        comms_lines,
        source: r.get(25)?,
        sync_state: r.get(26)?,
        killed_commander_count: None,
        killed_commander_at: Vec::new(),
    })
}

fn collect_rows(
    stmt: &mut rusqlite::Statement<'_>,
    args: Vec<SqlValue>,
) -> Result<Vec<NpcEncounter>, String> {
    let rows = stmt
        .query_map(params_from_iter(args.iter()), row_to_encounter)
        .map_err(|e| format!("query npc_encounters: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read npc_encounters row: {e}"))?);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpcRegistryPrefs {
    pub share: bool,
    pub include_role_npcs: bool,
    pub cooldown_min: i64,
    pub local_only_mode: bool,
    pub backfill_done: bool,
    pub unknown_token_count: i64,
    pub last_pull_at: Option<String>,
}

fn raw_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value_json FROM app_settings WHERE key = ?1",
        params![key],
        |r| r.get::<_, String>(0),
    )
    .ok()
}

pub fn npc_share_enabled(conn: &Connection) -> bool {
    crate::db::get_setting_bool(conn, NPC_SHARE_KEY).unwrap_or(false)
}

pub fn npc_include_role_npcs(conn: &Connection) -> bool {
    crate::db::get_setting_bool(conn, NPC_ROLE_KEY).unwrap_or(false)
}

pub fn npc_cooldown_min(conn: &Connection) -> i64 {
    raw_setting(conn, NPC_COOLDOWN_KEY)
        .and_then(|s| {
            let t = s.trim().trim_matches('"').to_string();
            t.parse::<i64>().ok()
        })
        .unwrap_or(DEFAULT_COOLDOWN_MIN)
        .clamp(1, 240)
}

pub fn load_npc_registry_prefs(conn: &Connection) -> NpcRegistryPrefs {
    NpcRegistryPrefs {
        share: npc_share_enabled(conn),
        include_role_npcs: npc_include_role_npcs(conn),
        cooldown_min: npc_cooldown_min(conn),
        local_only_mode: crate::db::get_setting_bool(conn, "local_only_mode").unwrap_or(false),
        backfill_done: crate::db::get_setting_bool(conn, NPC_BACKFILL_KEY).unwrap_or(false),
        unknown_token_count: raw_setting(conn, NPC_UNKNOWN_COUNT_KEY)
            .and_then(|s| s.trim().trim_matches('"').parse::<i64>().ok())
            .unwrap_or(0),
        last_pull_at: crate::db::get_setting_str(conn, NPC_LAST_PULL_KEY).filter(|s| !s.is_empty()),
    }
}

/// Saves provided preference fields. Turning sharing on releases held rows to
/// pending (they still upload only when Local-Only Mode is off). Turning it
/// off marks unsent local rows held.
pub fn save_npc_registry_prefs(
    conn: &Connection,
    share: Option<bool>,
    include_role_npcs: Option<bool>,
    cooldown_min: Option<i64>,
) -> Result<NpcRegistryPrefs, String> {
    if let Some(v) = share {
        crate::db::set_setting_bool(conn, NPC_SHARE_KEY, v)?;
        if v {
            conn.execute(
                "UPDATE npc_encounters SET sync_state = 'pending' WHERE source = 'local' AND sync_state = 'held'",
                [],
            )
            .map_err(|e| format!("release held npc encounters: {e}"))?;
        } else {
            conn.execute(
                "UPDATE npc_encounters SET sync_state = 'held' WHERE source = 'local' AND sync_state = 'pending'",
                [],
            )
            .map_err(|e| format!("hold npc encounters: {e}"))?;
        }
    }
    if let Some(v) = include_role_npcs {
        crate::db::set_setting_bool(conn, NPC_ROLE_KEY, v)?;
    }
    if let Some(v) = cooldown_min {
        crate::db::set_setting_str(conn, NPC_COOLDOWN_KEY, &v.clamp(1, 240).to_string())?;
    }
    Ok(load_npc_registry_prefs(conn))
}

pub fn increment_unknown_token_count(conn: &Connection) {
    let next = load_npc_registry_prefs(conn).unknown_token_count + 1;
    let _ = crate::db::set_setting_str(conn, NPC_UNKNOWN_COUNT_KEY, &next.to_string());
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/// Finds the most recent local encounter for the same observer + NPC + system
/// whose last sighting is at or after window_start (cooldown window) and whose
/// first sighting is at or before seen_at.
pub fn find_mergeable_encounter(
    conn: &Connection,
    observer_cmdr: &str,
    npc_key: &str,
    system_address: Option<i64>,
    window_start: &str,
    seen_at: &str,
) -> Result<Option<NpcEncounter>, String> {
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters
         WHERE source = 'local' AND observer_cmdr = ?1 AND npc_key = ?2
           AND ((system_address IS NULL AND ?3 IS NULL) OR system_address = ?3)
           AND last_seen_at >= ?4 AND first_seen_at <= ?5
         ORDER BY last_seen_at DESC LIMIT 1"
    );
    conn.query_row(
        &sql,
        params![observer_cmdr, npc_key, system_address, window_start, seen_at],
        row_to_encounter,
    )
    .optional()
    .map_err(|e| format!("find mergeable npc encounter: {e}"))
}

pub fn insert_npc_encounter(
    conn: &Connection,
    e: &NpcEncounter,
    journal_file: Option<&str>,
) -> Result<(), String> {
    let comms = serde_json::to_string(&e.comms_lines).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        r#"
        INSERT OR IGNORE INTO npc_encounters (
            encounter_id, npc_key, npc_kind, pilot_name_token, npc_name, pilot_rank, ship,
            ship_localised, faction, legal_status, bounty, max_scan_stage, scan_count,
            observer_user_id, observer_cmdr, system_name, system_address, body_name, body_id,
            station_name, first_seen_at, last_seen_at, outcome, bounty_reward, comms_lines_json,
            source, sync_state, journal_file
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
                  ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28)
        "#,
        params![
            e.encounter_id,
            e.npc_key,
            e.npc_kind,
            e.pilot_name_token,
            e.npc_name,
            e.pilot_rank,
            e.ship,
            e.ship_localised,
            e.faction,
            e.legal_status,
            e.bounty,
            e.max_scan_stage,
            e.scan_count,
            e.observer_user_id,
            e.observer_cmdr,
            e.system_name,
            e.system_address,
            e.body_name,
            e.body_id,
            e.station_name,
            e.first_seen_at,
            e.last_seen_at,
            e.outcome,
            e.bounty_reward,
            comms,
            e.source,
            e.sync_state,
            journal_file,
        ],
    )
    .map_err(|e| format!("insert npc encounter: {e}"))?;
    Ok(())
}

/// Merges a repeat sighting into an existing row: raises max stage, fills
/// missing fields, bumps last_seen_at and scan_count, and re-queues upload.
#[allow(clippy::too_many_arguments)]
pub fn merge_npc_encounter(
    conn: &Connection,
    encounter_id: &str,
    seen_at: &str,
    scan_stage: i64,
    pilot_rank: Option<&str>,
    faction: Option<&str>,
    legal_status: Option<&str>,
    bounty: i64,
    ship_localised: Option<&str>,
    sync_state: &str,
) -> Result<(), String> {
    conn.execute(
        r#"
        UPDATE npc_encounters SET
            max_scan_stage = MAX(max_scan_stage, ?2),
            pilot_rank = COALESCE(pilot_rank, ?3),
            faction = COALESCE(faction, ?4),
            legal_status = COALESCE(legal_status, ?5),
            bounty = CASE WHEN ?6 > bounty THEN ?6 ELSE bounty END,
            ship_localised = COALESCE(ship_localised, ?7),
            last_seen_at = CASE WHEN ?8 > last_seen_at THEN ?8 ELSE last_seen_at END,
            scan_count = scan_count + 1,
            sync_state = ?9
        WHERE encounter_id = ?1
        "#,
        params![
            encounter_id,
            scan_stage,
            pilot_rank,
            faction,
            legal_status,
            bounty,
            ship_localised,
            seen_at,
            sync_state
        ],
    )
    .map_err(|e| format!("merge npc encounter: {e}"))?;
    Ok(())
}

pub fn latest_local_encounter_for_token(
    conn: &Connection,
    pilot_name_token: &str,
) -> Result<Option<NpcEncounter>, String> {
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters WHERE source = 'local' AND pilot_name_token = ?1 ORDER BY last_seen_at DESC LIMIT 1"
    );
    conn.query_row(&sql, params![pilot_name_token], row_to_encounter)
        .optional()
        .map_err(|e| format!("latest npc encounter: {e}"))
}

pub fn recent_local_encounters_since(
    conn: &Connection,
    since: &str,
) -> Result<Vec<NpcEncounter>, String> {
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters WHERE source = 'local' AND last_seen_at >= ?1 ORDER BY last_seen_at DESC LIMIT 20"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare npc recent: {e}"))?;
    collect_rows(&mut stmt, vec![SqlValue::Text(since.to_string())])
}

pub fn append_comms_line(conn: &Connection, encounter_id: &str, line: &str) -> Result<(), String> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT comms_lines_json FROM npc_encounters WHERE encounter_id = ?1",
            params![encounter_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("read npc comms: {e}"))?;
    let Some(raw) = raw else { return Ok(()) };
    let mut lines: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    let clipped: String = line.chars().take(200).collect();
    if lines.iter().any(|l| l == &clipped) || lines.len() >= 5 {
        return Ok(());
    }
    lines.push(clipped);
    let encoded = serde_json::to_string(&lines).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "UPDATE npc_encounters SET comms_lines_json = ?2, sync_state = CASE WHEN sync_state = 'synced' THEN 'pending' ELSE sync_state END WHERE encounter_id = ?1",
        params![encounter_id, encoded],
    )
    .map_err(|e| format!("append npc comms: {e}"))?;
    Ok(())
}

pub fn mark_encounter_killed(
    conn: &Connection,
    encounter_id: &str,
    reward: Option<i64>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE npc_encounters SET outcome = 'killed', bounty_reward = COALESCE(?2, bounty_reward), sync_state = CASE WHEN sync_state = 'synced' THEN 'pending' ELSE sync_state END WHERE encounter_id = ?1",
        params![encounter_id, reward],
    )
    .map_err(|e| format!("mark npc killed: {e}"))?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NpcEncounterFilter {
    pub query: Option<String>,
    pub npc_name: Option<String>,
    pub system: Option<String>,
    pub commander: Option<String>,
    pub faction: Option<String>,
    pub ship: Option<String>,
    pub rank: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub include_role_npcs: Option<bool>,
}

fn like_pattern(raw: &str) -> String {
    let escaped = raw
        .trim()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn push_like(
    clauses: &mut Vec<String>,
    args: &mut Vec<SqlValue>,
    expr: &str,
    value: &Option<String>,
) {
    if let Some(v) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        let idx = args.len() + 1;
        clauses.push(format!("{expr} LIKE ?{idx} ESCAPE '\\'"));
        args.push(SqlValue::Text(like_pattern(v)));
    }
}

/// Lists encounters newest first. scope = "mine" restricts to rows recorded on
/// this machine (source = 'local'); anything else returns local + global.
pub fn list_npc_encounters(
    conn: &Connection,
    filter: &NpcEncounterFilter,
    scope: &str,
    limit: i64,
    offset: i64,
) -> Result<Vec<NpcEncounter>, String> {
    let mut clauses: Vec<String> = Vec::new();
    let mut args: Vec<SqlValue> = Vec::new();

    if scope.eq_ignore_ascii_case("mine") {
        clauses.push("source = 'local'".to_string());
    }
    let include_roles = filter
        .include_role_npcs
        .unwrap_or_else(|| npc_include_role_npcs(conn));
    if !include_roles {
        clauses.push("npc_kind = 'named_npc'".to_string());
    }
    if let Some(q) = filter
        .query
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty())
    {
        let idx = args.len() + 1;
        clauses.push(format!(
            "(npc_name LIKE ?{idx} ESCAPE '\\' OR observer_cmdr LIKE ?{idx} ESCAPE '\\' OR COALESCE(system_name, '') LIKE ?{idx} ESCAPE '\\' OR COALESCE(faction, '') LIKE ?{idx} ESCAPE '\\' OR COALESCE(ship_localised, ship, '') LIKE ?{idx} ESCAPE '\\')"
        ));
        args.push(SqlValue::Text(like_pattern(q)));
    }
    push_like(&mut clauses, &mut args, "npc_name", &filter.npc_name);
    push_like(
        &mut clauses,
        &mut args,
        "COALESCE(system_name, '')",
        &filter.system,
    );
    push_like(&mut clauses, &mut args, "observer_cmdr", &filter.commander);
    push_like(
        &mut clauses,
        &mut args,
        "COALESCE(faction, '')",
        &filter.faction,
    );
    push_like(
        &mut clauses,
        &mut args,
        "COALESCE(ship_localised, ship, '')",
        &filter.ship,
    );
    push_like(
        &mut clauses,
        &mut args,
        "COALESCE(pilot_rank, '')",
        &filter.rank,
    );
    if let Some(from) = filter.from.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        let idx = args.len() + 1;
        clauses.push(format!("first_seen_at >= ?{idx}"));
        args.push(SqlValue::Text(from.to_string()));
    }
    if let Some(to) = filter.to.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        let idx = args.len() + 1;
        clauses.push(format!("first_seen_at <= ?{idx}"));
        args.push(SqlValue::Text(to.to_string()));
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    let limit_idx = args.len() + 1;
    let offset_idx = args.len() + 2;
    args.push(SqlValue::Integer(limit.clamp(1, 2000)));
    args.push(SqlValue::Integer(offset.max(0)));
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters {where_sql} ORDER BY first_seen_at DESC, encounter_id ASC LIMIT ?{limit_idx} OFFSET ?{offset_idx}"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare npc list: {e}"))?;
    let mut rows = collect_rows(&mut stmt, args)?;
    attach_killer_links(conn, &mut rows)?;
    Ok(rows)
}

pub fn list_recent_npc_encounters(
    conn: &Connection,
    limit: i64,
) -> Result<Vec<NpcEncounter>, String> {
    list_npc_encounters(conn, &NpcEncounterFilter::default(), "global", limit, 0)
}

/// Plan 58: Read-only identity-proven link between an NPC and `died` rows in `cockpit_incidents`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NpcKillerLink {
    pub sightings: i64,
    pub killed_commander_count: i64,
    pub killed_commander_at: Vec<String>,
}

/// Extracts identity-proven killer names from a `died` incident's `detail_json`.
/// Never uses `killerShip` alone (a ship type is not an identity).
fn extract_died_killer_names(detail_json: &str) -> Vec<String> {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(detail_json) else {
        return Vec::new();
    };
    let mut names = Vec::new();
    if let Some(k) = val.get("killerName").and_then(|v| v.as_str()) {
        let trimmed = k.trim();
        if !trimmed.is_empty() {
            names.push(trimmed.to_lowercase());
        }
    }
    if let Some(killers) = val.get("killers").and_then(|v| v.as_array()) {
        for entry in killers {
            for field in ["Name", "Name_Localised"] {
                if let Some(k) = entry.get(field).and_then(|v| v.as_str()) {
                    let trimmed = k.trim();
                    if !trimmed.is_empty() {
                        names.push(trimmed.to_lowercase());
                    }
                }
            }
        }
    }
    names
}

/// Loads all `died` rows from `cockpit_incidents` as `(timestamp, lowercased_killer_names)`.
/// Returns an empty vec if `cockpit_incidents` has not been created yet (e.g. isolated tests).
fn load_died_incidents(conn: &Connection) -> Result<Vec<(String, Vec<String>)>, String> {
    let mut stmt = match conn.prepare(
        "SELECT timestamp, detail_json FROM cockpit_incidents WHERE kind = 'died' ORDER BY timestamp ASC, id ASC",
    ) {
        Ok(s) => s,
        Err(rusqlite::Error::SqliteFailure(_, Some(ref msg)))
            if msg.contains("no such table") =>
        {
            return Ok(Vec::new());
        }
        Err(e) => return Err(format!("prepare died incident lookup: {e}")),
    };
    let rows = stmt
        .query_map([], |r| {
            let ts: String = r.get(0)?;
            let detail: String = r.get(1)?;
            Ok((ts, detail))
        })
        .map_err(|e| format!("query died incidents: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        let (ts, detail) = row.map_err(|e| format!("read died incident row: {e}"))?;
        let names = extract_died_killer_names(&detail);
        if !names.is_empty() {
            out.push((ts, names));
        }
    }
    Ok(out)
}

fn match_died_timestamps(
    died_rows: &[(String, Vec<String>)],
    target_names_lower: &[String],
) -> Vec<String> {
    if target_names_lower.is_empty() {
        return Vec::new();
    }
    died_rows
        .iter()
        .filter(|(_, names)| {
            names
                .iter()
                .any(|n| target_names_lower.iter().any(|t| t == n))
        })
        .map(|(ts, _)| ts.clone())
        .collect()
}

fn attach_killer_links(conn: &Connection, rows: &mut [NpcEncounter]) -> Result<(), String> {
    if rows.is_empty() {
        return Ok(());
    }
    let died_rows = load_died_incidents(conn)?;
    if died_rows.is_empty() {
        return Ok(());
    }
    for row in rows.iter_mut() {
        let needle = row.npc_name.trim().to_lowercase();
        if needle.is_empty() {
            continue;
        }
        let matches = match_died_timestamps(&died_rows, &[needle]);
        if !matches.is_empty() {
            row.killed_commander_count = Some(matches.len() as i64);
            row.killed_commander_at = matches;
        }
    }
    Ok(())
}

/// Plan 58 M58.1: Read-only cross-reference of one NPC (`npc_key` or `npc_name`)
/// against `died` incidents in `cockpit_incidents`. Never modifies any table.
pub fn query_npc_killer_incidents(
    conn: &Connection,
    npc_key_or_name: &str,
) -> Result<NpcKillerLink, String> {
    let needle = npc_key_or_name.trim();
    let mut stmt = conn
        .prepare(
            "SELECT npc_name, scan_count FROM npc_encounters WHERE npc_key = ?1 OR npc_name = ?2 COLLATE NOCASE",
        )
        .map_err(|e| format!("prepare npc killer lookup: {e}"))?;
    let rows = stmt
        .query_map(params![needle, needle], |r| {
            let name: String = r.get(0)?;
            let scans: i64 = r.get(1)?;
            Ok((name, scans))
        })
        .map_err(|e| format!("query npc killer lookup: {e}"))?;

    let mut sightings = 0i64;
    let mut target_names: Vec<String> = Vec::new();
    for row in rows {
        let (name, scans) = row.map_err(|e| format!("read npc killer lookup: {e}"))?;
        sightings += scans.max(1);
        let lower = name.trim().to_lowercase();
        if !lower.is_empty() && !target_names.contains(&lower) {
            target_names.push(lower);
        }
    }
    if target_names.is_empty() && !needle.is_empty() {
        target_names.push(needle.to_lowercase());
    }

    let died_rows = load_died_incidents(conn)?;
    let killed_commander_at = match_died_timestamps(&died_rows, &target_names);
    let killed_commander_count = killed_commander_at.len() as i64;
    Ok(NpcKillerLink {
        sightings,
        killed_commander_count,
        killed_commander_at,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpcDossier {
    pub npc_name: String,
    pub npc_keys: Vec<String>,
    pub sightings: i64,
    pub distinct_commanders: i64,
    pub distinct_systems: i64,
    pub first_seen_at: Option<String>,
    pub last_seen_at: Option<String>,
    pub ships: Vec<String>,
    pub factions: Vec<String>,
    pub timeline: Vec<NpcEncounter>,
    /// Plan 58: identity-proven count of `Died` incidents naming this NPC as killer.
    pub killed_commander_count: Option<i64>,
    /// Plan 58: timestamps of `Died` incidents naming this NPC as killer.
    pub killed_commander_at: Vec<String>,
}

/// All sightings of one NPC across commanders and systems, ordered by time.
/// npc_key_or_name matches the raw key exactly or the display name
/// case-insensitively.
pub fn get_npc_dossier(conn: &Connection, npc_key_or_name: &str) -> Result<NpcDossier, String> {
    let needle = npc_key_or_name.trim();
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters WHERE npc_key = ?1 OR npc_name = ?2 COLLATE NOCASE ORDER BY first_seen_at ASC, encounter_id ASC LIMIT 5000"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare npc dossier: {e}"))?;
    let mut timeline = collect_rows(
        &mut stmt,
        vec![
            SqlValue::Text(needle.to_string()),
            SqlValue::Text(needle.to_string()),
        ],
    )?;
    attach_killer_links(conn, &mut timeline)?;

    let mut commanders: Vec<String> = Vec::new();
    let mut systems: Vec<String> = Vec::new();
    let mut ships: Vec<String> = Vec::new();
    let mut factions: Vec<String> = Vec::new();
    let mut keys: Vec<String> = Vec::new();
    let mut sightings = 0i64;
    for e in &timeline {
        sightings += e.scan_count.max(1);
        let c = e.observer_cmdr.to_lowercase();
        if !commanders.contains(&c) {
            commanders.push(c);
        }
        let sys = e
            .system_name
            .clone()
            .or_else(|| e.system_address.map(|a| a.to_string()));
        if let Some(s) = sys {
            let s = s.to_lowercase();
            if !systems.contains(&s) {
                systems.push(s);
            }
        }
        if let Some(s) = e.ship_localised.as_deref().or(e.ship.as_deref()) {
            if !ships.iter().any(|x| x.eq_ignore_ascii_case(s)) {
                ships.push(s.to_string());
            }
        }
        if let Some(f) = e.faction.as_deref() {
            if !factions.iter().any(|x| x.eq_ignore_ascii_case(f)) {
                factions.push(f.to_string());
            }
        }
        if !keys.contains(&e.npc_key) {
            keys.push(e.npc_key.clone());
        }
    }
    let npc_name = timeline
        .first()
        .map(|e| e.npc_name.clone())
        .unwrap_or_else(|| needle.to_string());
    let first_seen_at = timeline.first().map(|e| e.first_seen_at.clone());
    let last_seen_at = timeline.iter().map(|e| e.last_seen_at.clone()).max();
    let killer_link = query_npc_killer_incidents(conn, needle)?;
    Ok(NpcDossier {
        npc_name,
        npc_keys: keys,
        sightings,
        distinct_commanders: commanders.len() as i64,
        distinct_systems: systems.len() as i64,
        first_seen_at,
        last_seen_at,
        ships,
        factions,
        timeline,
        killed_commander_count: Some(killer_link.killed_commander_count),
        killed_commander_at: killer_link.killed_commander_at,
    })
}

// ---------------------------------------------------------------------------
// Sync helpers
// ---------------------------------------------------------------------------

pub fn pending_npc_uploads(conn: &Connection, limit: i64) -> Result<Vec<NpcEncounter>, String> {
    let sql = format!(
        "SELECT {SELECT_COLS} FROM npc_encounters WHERE source = 'local' AND sync_state = 'pending' AND pilot_name_token NOT LIKE '%cmdr_decorate%' ORDER BY first_seen_at ASC LIMIT ?1"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare npc pending: {e}"))?;
    collect_rows(&mut stmt, vec![SqlValue::Integer(limit.max(1))])
}

pub fn mark_npc_uploads_synced(conn: &Connection, ids: &[String]) -> Result<(), String> {
    for id in ids {
        conn.execute(
            "UPDATE npc_encounters SET sync_state = 'synced' WHERE encounter_id = ?1 AND source = 'local'",
            params![id],
        )
        .map_err(|e| format!("mark npc synced: {e}"))?;
    }
    Ok(())
}

/// Local-Only Mode: unsent local rows are held and never uploaded.
pub fn hold_unsent_npc_uploads(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "UPDATE npc_encounters SET sync_state = 'held' WHERE source = 'local' AND sync_state = 'pending'",
        [],
    )
    .map_err(|e| format!("hold npc uploads: {e}"))?;
    Ok(())
}

/// When Local-Only Mode is off and sharing is on, previously held rows become pending.
pub fn release_held_npc_uploads_if_allowed(conn: &Connection) -> Result<(), String> {
    let local_only = crate::db::get_setting_bool(conn, "local_only_mode").unwrap_or(false);
    if !local_only && npc_share_enabled(conn) {
        conn.execute(
            "UPDATE npc_encounters SET sync_state = 'pending' WHERE source = 'local' AND sync_state = 'held'",
            [],
        )
        .map_err(|e| format!("release npc uploads: {e}"))?;
    }
    Ok(())
}

/// Merges a remote row. Never overwrites a local row recorded on this machine
/// (its own sync_state stays authoritative).
pub fn merge_remote_npc_encounter(conn: &Connection, e: &NpcEncounter) -> Result<bool, String> {
    let existing_source: Option<String> = conn
        .query_row(
            "SELECT source FROM npc_encounters WHERE encounter_id = ?1",
            params![e.encounter_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("lookup remote npc encounter: {e}"))?;
    if existing_source.as_deref() == Some("local") {
        return Ok(false);
    }
    let comms = serde_json::to_string(&e.comms_lines).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        r#"
        INSERT INTO npc_encounters (
            encounter_id, npc_key, npc_kind, pilot_name_token, npc_name, pilot_rank, ship,
            ship_localised, faction, legal_status, bounty, max_scan_stage, scan_count,
            observer_user_id, observer_cmdr, system_name, system_address, body_name, body_id,
            station_name, first_seen_at, last_seen_at, outcome, bounty_reward, comms_lines_json,
            source, sync_state
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
                  ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, 'global_ytec', 'synced')
        ON CONFLICT(encounter_id) DO UPDATE SET
            pilot_rank = excluded.pilot_rank,
            faction = excluded.faction,
            legal_status = excluded.legal_status,
            bounty = excluded.bounty,
            scan_count = excluded.scan_count,
            last_seen_at = excluded.last_seen_at,
            outcome = excluded.outcome,
            bounty_reward = excluded.bounty_reward,
            comms_lines_json = excluded.comms_lines_json
        "#,
        params![
            e.encounter_id,
            e.npc_key,
            e.npc_kind,
            e.pilot_name_token,
            e.npc_name,
            e.pilot_rank,
            e.ship,
            e.ship_localised,
            e.faction,
            e.legal_status,
            e.bounty,
            e.max_scan_stage,
            e.scan_count,
            e.observer_user_id,
            e.observer_cmdr,
            e.system_name,
            e.system_address,
            e.body_name,
            e.body_id,
            e.station_name,
            e.first_seen_at,
            e.last_seen_at,
            e.outcome,
            e.bounty_reward,
            comms,
        ],
    )
    .map_err(|e| format!("merge remote npc encounter: {e}"))?;
    Ok(true)
}

#[cfg(test)]
mod plan58_npc_incident_tests {
    use super::*;
    use crate::db::incidents::{ensure_incidents_schema, record_incident, IncidentLocation};
    use serde_json::json;

    fn record_incident_from_event(
        conn: &Connection,
        ev: &serde_json::Value,
        loc: &IncidentLocation,
    ) -> Result<bool, String> {
        let name = ev.get("event").and_then(|v| v.as_str()).unwrap_or("");
        let ts = ev.get("timestamp").and_then(|v| v.as_str()).unwrap_or("");
        record_incident(conn, name, ev, ts, loc)
    }

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        ensure_npc_encounters_schema(&conn).expect("npc schema");
        ensure_incidents_schema(&conn).expect("incidents schema");
        conn
    }

    fn seed_npc(conn: &Connection, id: &str, key: &str, name: &str, outcome: Option<&str>) {
        let row = NpcEncounter {
            encounter_id: id.to_string(),
            npc_key: key.to_string(),
            npc_kind: "named_npc".to_string(),
            pilot_name_token: format!("$npc_name_decorate:#name={name};"),
            npc_name: name.to_string(),
            pilot_rank: Some("Deadly".to_string()),
            ship: Some("ferdelance".to_string()),
            ship_localised: Some("Fer-de-Lance".to_string()),
            faction: Some("Pirate Raiders".to_string()),
            legal_status: Some("Wanted".to_string()),
            bounty: 120_000,
            max_scan_stage: 3,
            scan_count: 2,
            observer_user_id: None,
            observer_cmdr: "Tester".to_string(),
            system_name: Some("HIP 88323".to_string()),
            system_address: Some(560182888811),
            body_name: None,
            body_id: None,
            station_name: None,
            first_seen_at: "2026-12-18T16:30:00Z".to_string(),
            last_seen_at: "2026-12-18T16:31:00Z".to_string(),
            outcome: outcome.map(str::to_string),
            bounty_reward: None,
            comms_lines: Vec::new(),
            source: "local".to_string(),
            sync_state: "pending".to_string(),
            killed_commander_count: None,
            killed_commander_at: Vec::new(),
        };
        insert_npc_encounter(conn, &row, None).expect("insert npc");
    }

    #[test]
    fn died_with_matching_killer_name_links_dossier_and_rows() {
        let conn = test_conn();
        seed_npc(&conn, "enc-1", "npc:dread_roberts", "Dread Pirate Roberts", None);

        let died_ev = json!({
            "timestamp": "2026-12-18T16:35:59Z",
            "event": "Died",
            "KillerName": "Dread Pirate Roberts",
            "KillerShip": "ferdelance",
            "KillerRank": "Deadly"
        });
        record_incident_from_event(&conn, &died_ev, &IncidentLocation::default()).expect("record died");

        let link = query_npc_killer_incidents(&conn, "npc:dread_roberts").expect("query link");
        assert_eq!(link.sightings, 2);
        assert_eq!(link.killed_commander_count, 1);
        assert_eq!(link.killed_commander_at, vec!["2026-12-18T16:35:59Z"]);

        let dossier = get_npc_dossier(&conn, "npc:dread_roberts").expect("dossier");
        assert_eq!(dossier.killed_commander_count, Some(1));
        assert_eq!(dossier.killed_commander_at, vec!["2026-12-18T16:35:59Z"]);

        let rows = list_npc_encounters(&conn, &NpcEncounterFilter::default(), "mine", 50, 0).expect("list");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].killed_commander_count, Some(1));
        assert_eq!(rows[0].killed_commander_at, vec!["2026-12-18T16:35:59Z"]);
    }

    #[test]
    fn died_with_only_killer_ship_real_payload_produces_no_link() {
        let conn = test_conn();
        seed_npc(&conn, "enc-1", "npc:depot", "outpost_weaponsplatform_depot", None);

        // Exact 2026-12-18 real journal payload: only KillerShip, no KillerName or Killers.
        let died_ev = json!({
            "timestamp": "2026-12-18T16:35:59Z",
            "event": "Died",
            "KillerShip": "outpost_weaponsplatform_depot"
        });
        record_incident_from_event(&conn, &died_ev, &IncidentLocation::default()).expect("record died");

        let link = query_npc_killer_incidents(&conn, "npc:depot").expect("query link");
        assert_eq!(link.killed_commander_count, 0);
        assert!(link.killed_commander_at.is_empty());

        let dossier = get_npc_dossier(&conn, "npc:depot").expect("dossier");
        assert_eq!(dossier.killed_commander_count, Some(0));
        assert!(dossier.killed_commander_at.is_empty());
    }

    #[test]
    fn died_with_killers_array_name_and_localised_links_npc() {
        let conn = test_conn();
        seed_npc(&conn, "enc-1", "npc:alpha", "Wingman Alpha", None);
        seed_npc(&conn, "enc-2", "npc:beta", "Wingman Beta", None);

        let died_ev = json!({
            "timestamp": "2026-12-19T12:00:00Z",
            "event": "Died",
            "Killers": [
                { "Name": "Wingman Alpha", "Ship": "viper", "Rank": "Master" },
                { "Name": "$npc_name_decorate:#name=Wingman Beta;", "Name_Localised": "Wingman Beta", "Ship": "cobra", "Rank": "Expert" }
            ]
        });
        record_incident_from_event(&conn, &died_ev, &IncidentLocation::default()).expect("record died");

        let d_alpha = get_npc_dossier(&conn, "Wingman Alpha").expect("alpha dossier");
        assert_eq!(d_alpha.killed_commander_count, Some(1));
        assert_eq!(d_alpha.killed_commander_at, vec!["2026-12-19T12:00:00Z"]);

        let d_beta = get_npc_dossier(&conn, "Wingman Beta").expect("beta dossier");
        assert_eq!(d_beta.killed_commander_count, Some(1));
        assert_eq!(d_beta.killed_commander_at, vec!["2026-12-19T12:00:00Z"]);
    }

    #[test]
    fn died_killer_name_match_is_case_insensitive() {
        let conn = test_conn();
        seed_npc(&conn, "enc-1", "npc:vance", "Captain Vance", None);

        let died_ev = json!({
            "timestamp": "2026-12-20T09:15:00Z",
            "event": "Died",
            "KillerName": "cApTaIn VaNcE"
        });
        record_incident_from_event(&conn, &died_ev, &IncidentLocation::default()).expect("record died");

        let dossier = get_npc_dossier(&conn, "npc:vance").expect("dossier");
        assert_eq!(dossier.killed_commander_count, Some(1));
        assert_eq!(dossier.killed_commander_at, vec!["2026-12-20T09:15:00Z"]);
    }

    #[test]
    fn under_attack_and_outcome_killed_never_produce_killer_link() {
        let conn = test_conn();
        seed_npc(&conn, "enc-1", "npc:bounty_target", "You", Some("killed"));

        let ua_ev = json!({
            "timestamp": "2026-12-18T16:35:50Z",
            "event": "UnderAttack",
            "Target": "You"
        });
        record_incident_from_event(&conn, &ua_ev, &IncidentLocation::default()).expect("record under_attack");

        let dossier = get_npc_dossier(&conn, "npc:bounty_target").expect("dossier");
        assert_eq!(dossier.killed_commander_count, Some(0));
        assert!(dossier.killed_commander_at.is_empty());
        assert_eq!(dossier.timeline[0].outcome.as_deref(), Some("killed"));
        assert_eq!(dossier.timeline[0].killed_commander_count, None);
    }
}