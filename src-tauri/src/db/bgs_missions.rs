//! Plan 44: BGS Mission Influence Ledger (SQLite).
//!
//! `pilot_missions` holds one row per mission (accepted, seen in a `Missions` snapshot,
//! or completed). `mission_faction_effects` holds one row per faction + system listed in
//! `MissionCompleted.FactionEffects`. Influence and reputation are stored exactly as the
//! journal writes them (`+`, `++`, `+++`, `+++++`, `-`, ...) together with their trend
//! (`UpGood` / `DownBad`). Tallies count pushes per step; nothing here converts steps
//! into influence percentages.
//!
//! `mission_id` is TEXT so the colonisation placeholder id (u64::MAX, which overflows a
//! signed SQLite INTEGER and JavaScript's safe integer range) round-trips exactly.
//!
//! Everything here is local. No network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const BGS_MISSIONS_BACKFILL_KEY: &str = "bgs_missions_backfill_v1";
pub const MISSIONS_REWARDS_BACKFILL_KEY: &str = "missions_rewards_backfill_v1";
pub const MISSIONS_SQUADRON_VISIBLE_KEY: &str = "missions_squadron_visible";

pub fn ensure_bgs_missions_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS pilot_missions (
          mission_id TEXT PRIMARY KEY,
          name TEXT, localised_name TEXT,
          faction TEXT, target_faction TEXT,
          influence TEXT, reputation TEXT,
          destination_system TEXT, destination_station TEXT,
          commodity TEXT, commodity_count INTEGER,
          reward INTEGER, expiry TEXT,
          wing INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL,
          accepted_at TEXT, closed_at TEXT,
          origin_system TEXT, origin_system_address INTEGER,
          cargo_update_type TEXT,
          cargo_collected INTEGER, cargo_delivered INTEGER, cargo_total INTEGER,
          cargo_progress REAL,
          cargo_updated_at TEXT,
          last_seen_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS mission_faction_effects (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mission_id TEXT NOT NULL,
          faction TEXT NOT NULL,
          system_address INTEGER NOT NULL DEFAULT 0,
          influence TEXT,
          influence_trend TEXT,
          reputation TEXT, reputation_trend TEXT,
          state_effects_json TEXT,
          completed_at TEXT NOT NULL,
          UNIQUE (mission_id, faction, system_address)
        );
        CREATE TABLE IF NOT EXISTS bgs_mission_systems (
          system_address INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pilot_missions_status ON pilot_missions (status);
        CREATE INDEX IF NOT EXISTS idx_mission_effects_faction ON mission_faction_effects (faction);
        CREATE INDEX IF NOT EXISTS idx_mission_effects_completed ON mission_faction_effects (completed_at);
        "#,
    )
    .map_err(|e| format!("ensure bgs missions schema: {e}"))?;

    // Plan 76 M76.1: additive local-only columns for rewards, passenger split, and squadron visibility.
    crate::db::ensure_column(conn, "pilot_missions", "donation", "TEXT")?;
    crate::db::ensure_column(conn, "pilot_missions", "donated", "INTEGER")?;
    crate::db::ensure_column(conn, "pilot_missions", "materials_reward_json", "TEXT")?;
    crate::db::ensure_column(conn, "pilot_missions", "commodity_reward_json", "TEXT")?;
    crate::db::ensure_column(conn, "pilot_missions", "passenger_mission", "INTEGER")?;
    crate::db::ensure_column(conn, "pilot_missions", "squadron_visible", "INTEGER")?;

    // Plan 97 M97.2: local cache of owner-partitioned collective faction donations.
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS squadron_faction_donations (
          user_id TEXT NOT NULL,
          window_key TEXT NOT NULL,
          faction TEXT NOT NULL,
          cmdr_name TEXT NOT NULL,
          credit_donation_count INTEGER NOT NULL DEFAULT 0,
          total_credits_donated INTEGER NOT NULL DEFAULT 0,
          commodity_donation_count INTEGER NOT NULL DEFAULT 0,
          total_commodity_tons INTEGER NOT NULL DEFAULT 0,
          last_donated_at TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, window_key, faction)
        );
        "#,
    )
    .map_err(|e| format!("ensure squadron_faction_donations: {e}"))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MissionLedgerFilter {
    /// "24h" | "7d" | "30d" | "all". Missing or unknown falls back to "7d".
    pub window: Option<String>,
    pub faction: Option<String>,
    /// System name or numeric SystemAddress.
    pub system: Option<String>,
    /// Mission status filter for the mission list: active | complete | failed | abandoned.
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StepCount {
    pub step: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InfluenceTally {
    pub faction: String,
    pub system_address: Option<i64>,
    pub system_name: Option<String>,
    pub pushes: i64,
    pub positive_steps: Vec<StepCount>,
    pub negative_steps: Vec<StepCount>,
    /// Sum of step lengths (+ = 1 ... +++++ = 5), negatives subtracted. An estimate only.
    pub estimated_weight: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReputationTally {
    pub faction: String,
    pub pushes: i64,
    pub positive_steps: Vec<StepCount>,
    pub negative_steps: Vec<StepCount>,
    pub estimated_weight: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MissionEffect {
    pub faction: String,
    pub system_address: Option<i64>,
    pub system_name: Option<String>,
    pub influence: Option<String>,
    pub influence_trend: Option<String>,
    pub reputation: Option<String>,
    pub reputation_trend: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MissionMaterialReward {
    pub name: String,
    pub localised_name: Option<String>,
    pub category: Option<String>,
    pub category_localised: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MissionCommodityReward {
    pub name: String,
    pub localised_name: Option<String>,
    pub count: i64,
}

/// Plan 76 M76.6: flat local per-pilot mission counts and totals in the same shape as
/// `MultiDisciplineStats`, reused by Plan 78's unified contribution summary.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PilotMissionSummary {
    pub active_count: i64,
    pub completed_count: i64,
    pub failed_count: i64,
    pub abandoned_count: i64,
    pub total_reward_credits: i64,
    pub total_donated_credits: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MissionRecord {
    pub mission_id: String,
    pub name: Option<String>,
    pub localised_name: Option<String>,
    pub faction: Option<String>,
    pub target_faction: Option<String>,
    pub influence: Option<String>,
    pub reputation: Option<String>,
    pub destination_system: Option<String>,
    pub destination_station: Option<String>,
    pub commodity: Option<String>,
    pub commodity_count: Option<i64>,
    pub reward: Option<i64>,
    pub donation: Option<String>,
    pub donated: Option<i64>,
    pub materials_reward: Vec<MissionMaterialReward>,
    pub commodity_reward: Vec<MissionCommodityReward>,
    pub passenger_mission: Option<bool>,
    pub squadron_visible: Option<bool>,
    pub expiry: Option<String>,
    pub wing: bool,
    pub status: String,
    pub accepted_at: Option<String>,
    pub closed_at: Option<String>,
    pub origin_system: Option<String>,
    pub origin_system_address: Option<i64>,
    pub cargo_update_type: Option<String>,
    pub cargo_collected: Option<i64>,
    pub cargo_delivered: Option<i64>,
    pub cargo_total: Option<i64>,
    pub cargo_progress: Option<f64>,
    pub cargo_updated_at: Option<String>,
    pub effects: Vec<MissionEffect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LedgerSystemOption {
    pub system_address: i64,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MissionLedger {
    pub window: String,
    pub since: Option<String>,
    pub influence_tallies: Vec<InfluenceTally>,
    pub reputation_tallies: Vec<ReputationTally>,
    pub active_missions: Vec<MissionRecord>,
    pub recent_completions: Vec<MissionRecord>,
    pub missions: Vec<MissionRecord>,
    pub factions: Vec<String>,
    pub systems: Vec<LedgerSystemOption>,
    pub total_missions: i64,
    pub completed_missions: i64,
    pub completions_in_window: i64,
    pub backfill_done: bool,
    pub summary: PilotMissionSummary,
    pub squadron_visible_master: bool,
}

/// Normalised window key.
pub fn normalise_window(window: Option<&str>) -> &'static str {
    match window.map(|w| w.trim().to_ascii_lowercase()).as_deref() {
        Some("24h") => "24h",
        Some("30d") => "30d",
        Some("all") => "all",
        _ => "7d",
    }
}

fn window_since(window: &str) -> Option<String> {
    let hours = match window {
        "24h" => 24,
        "7d" => 24 * 7,
        "30d" => 24 * 30,
        _ => return None,
    };
    Some((chrono::Utc::now() - chrono::Duration::hours(hours)).to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
}

/// Resolves a SystemAddress to a name: systems seen in Location/FSDJump first, then
/// managed_systems, then ytec_systems. None when the system was never visited or registered.
pub fn system_name_for_address(conn: &Connection, addr: i64) -> Option<String> {
    if addr == 0 {
        return None;
    }
    for sql in [
        "SELECT name FROM bgs_mission_systems WHERE system_address = ?1",
        "SELECT name FROM managed_systems WHERE system_address = ?1",
        "SELECT name FROM ytec_systems WHERE system_address = ?1",
    ] {
        let found: Option<String> = conn
            .query_row(sql, params![addr], |r| r.get::<_, Option<String>>(0))
            .optional()
            .ok()
            .flatten()
            .flatten();
        if let Some(n) = found {
            if !n.trim().is_empty() {
                return Some(n);
            }
        }
    }
    None
}

fn step_len(step: &str) -> i64 {
    step.chars().filter(|c| *c == '+' || *c == '-').count() as i64
}

fn is_negative(step: &str, trend: Option<&str>) -> bool {
    step.contains('-')
        || trend
            .map(|t| t.eq_ignore_ascii_case("DownBad") || t.eq_ignore_ascii_case("DownGood"))
            .unwrap_or(false)
}

fn bump(list: &mut Vec<StepCount>, step: &str) {
    if let Some(s) = list.iter_mut().find(|s| s.step == step) {
        s.count += 1;
    } else {
        list.push(StepCount {
            step: step.to_string(),
            count: 1,
        });
    }
}

fn sort_steps(list: &mut Vec<StepCount>) {
    list.sort_by(|a, b| step_len(&a.step).cmp(&step_len(&b.step)).then(a.step.cmp(&b.step)));
}

fn clean(s: Option<&str>) -> Option<String> {
    s.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

/// Effect rows joined with their completion, filtered by window / faction / system.
struct EffectRow {
    mission_id: String,
    faction: String,
    system_address: i64,
    influence: Option<String>,
    influence_trend: Option<String>,
    reputation: Option<String>,
    reputation_trend: Option<String>,
}

fn load_effects(conn: &Connection, since: Option<&str>) -> Result<Vec<EffectRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT mission_id, faction, system_address, influence, influence_trend,
                    reputation, reputation_trend
             FROM mission_faction_effects
             WHERE (?1 IS NULL OR completed_at >= ?1)
             ORDER BY completed_at ASC, id ASC",
        )
        .map_err(|e| format!("prepare mission effects: {e}"))?;
    let rows = stmt
        .query_map(params![since], |r| {
            Ok(EffectRow {
                mission_id: r.get(0)?,
                faction: r.get(1)?,
                system_address: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                influence: r.get(3)?,
                influence_trend: r.get(4)?,
                reputation: r.get(5)?,
                reputation_trend: r.get(6)?,
            })
        })
        .map_err(|e| format!("query mission effects: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read mission effect: {e}"))?);
    }
    Ok(out)
}

fn parse_materials_reward(raw: Option<String>) -> Vec<MissionMaterialReward> {
    let Some(text) = raw else {
        return Vec::new();
    };
    let Ok(serde_json::Value::Array(arr)) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    arr.into_iter()
        .filter_map(|v| {
            let name = v
                .get("Name")
                .or_else(|| v.get("name"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())?
                .to_string();
            let localised_name = v
                .get("Name_Localised")
                .or_else(|| v.get("localisedName"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let category = v
                .get("Category")
                .or_else(|| v.get("category"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let category_localised = v
                .get("Category_Localised")
                .or_else(|| v.get("categoryLocalised"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let count = v
                .get("Count")
                .or_else(|| v.get("count"))
                .and_then(|x| x.as_i64())
                .unwrap_or(0);
            Some(MissionMaterialReward {
                name,
                localised_name,
                category,
                category_localised,
                count,
            })
        })
        .collect()
}

fn parse_commodity_reward(raw: Option<String>) -> Vec<MissionCommodityReward> {
    let Some(text) = raw else {
        return Vec::new();
    };
    let Ok(serde_json::Value::Array(arr)) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    arr.into_iter()
        .filter_map(|v| {
            let name = v
                .get("Name")
                .or_else(|| v.get("name"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())?
                .to_string();
            let localised_name = v
                .get("Name_Localised")
                .or_else(|| v.get("localisedName"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let count = v
                .get("Count")
                .or_else(|| v.get("count"))
                .and_then(|x| x.as_i64())
                .unwrap_or(0);
            Some(MissionCommodityReward {
                name,
                localised_name,
                count,
            })
        })
        .collect()
}

fn row_to_mission(r: &rusqlite::Row<'_>) -> rusqlite::Result<MissionRecord> {
    let mat_json: Option<String> = r.get(27)?;
    let com_json: Option<String> = r.get(28)?;
    let passenger_raw: Option<i64> = r.get(29)?;
    let visible_raw: Option<i64> = r.get(30)?;
    Ok(MissionRecord {
        mission_id: r.get(0)?,
        name: r.get(1)?,
        localised_name: r.get(2)?,
        faction: r.get(3)?,
        target_faction: r.get(4)?,
        influence: r.get(5)?,
        reputation: r.get(6)?,
        destination_system: r.get(7)?,
        destination_station: r.get(8)?,
        commodity: r.get(9)?,
        commodity_count: r.get(10)?,
        reward: r.get(11)?,
        expiry: r.get(12)?,
        wing: r.get::<_, Option<i64>>(13)?.unwrap_or(0) != 0,
        status: r.get(14)?,
        accepted_at: r.get(15)?,
        closed_at: r.get(16)?,
        origin_system: r.get(17)?,
        origin_system_address: r.get(18)?,
        cargo_update_type: r.get(19)?,
        cargo_collected: r.get(20)?,
        cargo_delivered: r.get(21)?,
        cargo_total: r.get(22)?,
        cargo_progress: r.get(23)?,
        cargo_updated_at: r.get(24)?,
        donation: r.get(25)?,
        donated: r.get(26)?,
        materials_reward: parse_materials_reward(mat_json),
        commodity_reward: parse_commodity_reward(com_json),
        passenger_mission: passenger_raw.map(|v| v != 0),
        squadron_visible: visible_raw.map(|v| v != 0),
        effects: Vec::new(),
    })
}

const MISSION_COLS: &str = "mission_id, name, localised_name, faction, target_faction, influence, reputation,
    destination_system, destination_station, commodity, commodity_count, reward, expiry, wing, status,
    accepted_at, closed_at, origin_system, origin_system_address, cargo_update_type, cargo_collected,
    cargo_delivered, cargo_total, cargo_progress, cargo_updated_at, donation, donated,
    materials_reward_json, commodity_reward_json, passenger_mission, squadron_visible";

fn load_missions(
    conn: &Connection,
    where_sql: &str,
    bind_values: &[rusqlite::types::Value],
    order_sql: &str,
    limit: i64,
) -> Result<Vec<MissionRecord>, String> {
    let sql = format!("SELECT {MISSION_COLS} FROM pilot_missions {where_sql} {order_sql} LIMIT {limit}");
    let mut stmt = conn.prepare(&sql).map_err(|e| format!("prepare missions: {e}"))?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(bind_values.iter()), row_to_mission)
        .map_err(|e| format!("query missions: {e}"))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("read mission: {e}"))?);
    }
    Ok(out)
}

fn attach_effects(conn: &Connection, missions: &mut [MissionRecord]) -> Result<(), String> {
    let mut stmt = conn
        .prepare(
            "SELECT faction, system_address, influence, influence_trend, reputation, reputation_trend
             FROM mission_faction_effects WHERE mission_id = ?1 ORDER BY id ASC",
        )
        .map_err(|e| format!("prepare mission effect attach: {e}"))?;
    for m in missions.iter_mut() {
        let rows = stmt
            .query_map(params![m.mission_id], |r| {
                Ok(MissionEffect {
                    faction: r.get(0)?,
                    system_address: r.get::<_, Option<i64>>(1)?.filter(|a| *a != 0),
                    system_name: None,
                    influence: r.get(2)?,
                    influence_trend: r.get(3)?,
                    reputation: r.get(4)?,
                    reputation_trend: r.get(5)?,
                })
            })
            .map_err(|e| format!("query mission effect attach: {e}"))?;
        let mut effects = Vec::new();
        for row in rows {
            let mut e = row.map_err(|e| format!("read mission effect attach: {e}"))?;
            e.system_name = e.system_address.and_then(|a| system_name_for_address(conn, a));
            effects.push(e);
        }
        m.effects = effects;
    }
    Ok(())
}



/// Plan 76 M76.6: Computes local per-pilot mission counts and reward/donation totals.
/// When `since` is provided, closed missions are filtered by `COALESCE(closed_at, updated_at) >= since`;
/// active missions always reflect the current active set.
pub fn pilot_mission_summary(
    conn: &Connection,
    since: Option<&str>,
) -> Result<PilotMissionSummary, String> {
    ensure_bgs_missions_schema(conn)?;
    let active_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_missions WHERE status = 'active'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let (completed_count, total_reward_credits, total_donated_credits): (i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN reward > 0 THEN reward ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN donated > 0 THEN donated ELSE 0 END), 0)
             FROM pilot_missions
             WHERE status = 'complete'
               AND (?1 IS NULL OR COALESCE(closed_at, updated_at) >= ?1)",
            params![since],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap_or((0, 0, 0));
    let failed_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_missions
             WHERE status = 'failed'
               AND (?1 IS NULL OR COALESCE(closed_at, updated_at) >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let abandoned_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_missions
             WHERE status = 'abandoned'
               AND (?1 IS NULL OR COALESCE(closed_at, updated_at) >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);
    Ok(PilotMissionSummary {
        active_count,
        completed_count,
        failed_count,
        abandoned_count,
        total_reward_credits,
        total_donated_credits,
    })
}

/// Plan 76 M76.7: Local-only per-mission squadron visibility flag (hidden by default).
pub fn set_mission_squadron_visible(
    conn: &Connection,
    mission_id: &str,
    visible: bool,
) -> Result<(), String> {
    ensure_bgs_missions_schema(conn)?;
    conn.execute(
        "UPDATE pilot_missions SET squadron_visible = ?2 WHERE mission_id = ?1",
        params![mission_id, if visible { 1 } else { 0 }],
    )
    .map_err(|e| format!("set mission squadron_visible: {e}"))?;
    Ok(())
}

/// Plan 76 M76.7: Local-only per-pilot master squadron visibility flag (hidden by default).
pub fn set_missions_master_visible(conn: &Connection, visible: bool) -> Result<(), String> {
    crate::db::set_setting_bool(conn, MISSIONS_SQUADRON_VISIBLE_KEY, visible)
}

pub fn get_missions_master_visible(conn: &Connection) -> bool {
    crate::db::get_setting_bool(conn, MISSIONS_SQUADRON_VISIBLE_KEY).unwrap_or(false)
}

pub fn mission_ledger(conn: &Connection, filter: &MissionLedgerFilter) -> Result<MissionLedger, String> {
    ensure_bgs_missions_schema(conn)?;
    let window = normalise_window(filter.window.as_deref()).to_string();
    let since = window_since(&window);
    let faction_filter = clean(filter.faction.as_deref());
    let system_filter = clean(filter.system.as_deref());
    let status_filter = clean(filter.status.as_deref()).map(|s| s.to_ascii_lowercase());

    let effects = load_effects(conn, since.as_deref())?;

    // System filter matches a resolved name (case-insensitive) or a raw address.
    let system_matches = |addr: i64| -> bool {
        let Some(ref want) = system_filter else {
            return true;
        };
        if want.parse::<i64>().ok() == Some(addr) {
            return true;
        }
        system_name_for_address(conn, addr)
            .map(|n| n.eq_ignore_ascii_case(want))
            .unwrap_or(false)
    };
    let faction_matches = |f: &str| -> bool {
        faction_filter
            .as_ref()
            .map(|w| w.eq_ignore_ascii_case(f))
            .unwrap_or(true)
    };

    let mut influence: Vec<InfluenceTally> = Vec::new();
    let mut reputation: Vec<ReputationTally> = Vec::new();
    let mut rep_seen: std::collections::HashSet<(String, String)> = std::collections::HashSet::new();
    let mut completions: std::collections::HashSet<String> = std::collections::HashSet::new();

    for e in &effects {
        let faction_ok = faction_matches(&e.faction);
        let system_ok = system_matches(e.system_address);
        if faction_ok && system_ok {
            completions.insert(e.mission_id.clone());
        }
        if let Some(ref step) = e.influence {
            if !step.trim().is_empty() && faction_ok && system_ok {
                let idx = influence.iter().position(|t| {
                    t.faction == e.faction && t.system_address.unwrap_or(0) == e.system_address
                });
                let idx = match idx {
                    Some(i) => i,
                    None => {
                        influence.push(InfluenceTally {
                            faction: e.faction.clone(),
                            system_address: if e.system_address == 0 { None } else { Some(e.system_address) },
                            system_name: system_name_for_address(conn, e.system_address),
                            ..Default::default()
                        });
                        influence.len() - 1
                    }
                };
                let t = &mut influence[idx];
                t.pushes += 1;
                let mag = step_len(step);
                if is_negative(step, e.influence_trend.as_deref()) {
                    bump(&mut t.negative_steps, step);
                    t.estimated_weight -= mag;
                } else {
                    bump(&mut t.positive_steps, step);
                    t.estimated_weight += mag;
                }
            }
        }
        // Reputation is per faction per mission, not per system: count each (mission, faction) once.
        if let Some(ref step) = e.reputation {
            if !step.trim().is_empty() && faction_ok && (system_filter.is_none() || system_ok) {
                if rep_seen.insert((e.mission_id.clone(), e.faction.clone())) {
                    let idx = match reputation.iter().position(|t| t.faction == e.faction) {
                        Some(i) => i,
                        None => {
                            reputation.push(ReputationTally {
                                faction: e.faction.clone(),
                                ..Default::default()
                            });
                            reputation.len() - 1
                        }
                    };
                    let t = &mut reputation[idx];
                    t.pushes += 1;
                    let mag = step_len(step);
                    if is_negative(step, e.reputation_trend.as_deref()) {
                        bump(&mut t.negative_steps, step);
                        t.estimated_weight -= mag;
                    } else {
                        bump(&mut t.positive_steps, step);
                        t.estimated_weight += mag;
                    }
                }
            }
        }
    }
    for t in influence.iter_mut() {
        sort_steps(&mut t.positive_steps);
        sort_steps(&mut t.negative_steps);
    }
    for t in reputation.iter_mut() {
        sort_steps(&mut t.positive_steps);
        sort_steps(&mut t.negative_steps);
    }
    influence.sort_by(|a, b| b.pushes.cmp(&a.pushes).then(a.faction.cmp(&b.faction)));
    reputation.sort_by(|a, b| b.pushes.cmp(&a.pushes).then(a.faction.cmp(&b.faction)));

    let mut active = load_missions(
        conn,
        "WHERE status = 'active'",
        &[],
        "ORDER BY COALESCE(accepted_at, last_seen_at, updated_at) DESC",
        200,
    )?;

    let mut recent = load_missions(
        conn,
        "WHERE status = 'complete'",
        &[],
        "ORDER BY COALESCE(closed_at, updated_at) DESC",
        60,
    )?;
    if let Some(ref s) = since {
        recent.retain(|m| m.closed_at.as_deref().map(|c| c >= s.as_str()).unwrap_or(false));
    }
    if faction_filter.is_some() || system_filter.is_some() {
        attach_effects(conn, &mut recent)?;
        recent.retain(|m| {
            let issuer_ok = faction_filter.is_none()
                || m.faction.as_deref().map(|f| faction_matches(f)).unwrap_or(false)
                || m.effects.iter().any(|e| faction_matches(&e.faction));
            let sys_ok = system_filter.is_none()
                || m.effects
                    .iter()
                    .any(|e| system_matches(e.system_address.unwrap_or(0)));
            issuer_ok && sys_ok
        });
    }
    recent.truncate(30);

    // Plan 52 F-06: strictly parameterized SQL bindings (no string interpolation).
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(ref st) = status_filter {
        bind_values.push(rusqlite::types::Value::Text(st.clone()));
        let idx = bind_values.len();
        clauses.push(format!("status = ?{idx}"));
    }
    if let Some(ref f) = faction_filter {
        bind_values.push(rusqlite::types::Value::Text(f.to_lowercase()));
        let idx = bind_values.len();
        clauses.push(format!(
            "(LOWER(COALESCE(faction, '')) = ?{idx} OR mission_id IN (SELECT mission_id FROM mission_faction_effects WHERE LOWER(faction) = ?{idx}))"
        ));
    }
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    let mut missions = load_missions(
        conn,
        &where_sql,
        &bind_values,
        "ORDER BY COALESCE(closed_at, accepted_at, last_seen_at, updated_at) DESC",
        300,
    )?;
    // Plan 76 D14 / M76.2: Closed history respects the selected window; active missions ignore it.
    if let Some(ref s) = since {
        missions.retain(|m| {
            m.status == "active"
                || m.closed_at
                    .as_deref()
                    .or(m.accepted_at.as_deref())
                    .map(|ts| ts >= s.as_str())
                    .unwrap_or(false)
        });
    }
    attach_effects(conn, &mut missions)?;
    if system_filter.is_some() {
        missions.retain(|m| {
            m.effects
                .iter()
                .any(|e| system_matches(e.system_address.unwrap_or(0)))
                || m.origin_system
                    .as_deref()
                    .zip(system_filter.as_deref())
                    .map(|(a, b)| a.eq_ignore_ascii_case(b))
                    .unwrap_or(false)
                || m.destination_system
                    .as_deref()
                    .zip(system_filter.as_deref())
                    .map(|(a, b)| a.eq_ignore_ascii_case(b))
                    .unwrap_or(false)
        });
    }
    attach_effects(conn, &mut active)?;
    attach_effects(conn, &mut recent)?;

    // Filter option lists (unfiltered).
    let mut factions: Vec<String> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT faction FROM mission_faction_effects
                 UNION SELECT faction FROM pilot_missions WHERE faction IS NOT NULL
                 ORDER BY faction",
            )
            .map_err(|e| format!("prepare ledger factions: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get::<_, Option<String>>(0))
            .map_err(|e| format!("query ledger factions: {e}"))?;
        for row in rows {
            if let Some(f) = row.ok().flatten() {
                if !f.trim().is_empty() && !factions.contains(&f) {
                    factions.push(f);
                }
            }
        }
    }
    let mut systems: Vec<LedgerSystemOption> = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT DISTINCT system_address FROM mission_faction_effects WHERE system_address != 0")
            .map_err(|e| format!("prepare ledger systems: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .map_err(|e| format!("query ledger systems: {e}"))?;
        for row in rows {
            if let Ok(addr) = row {
                systems.push(LedgerSystemOption {
                    system_address: addr,
                    name: system_name_for_address(conn, addr),
                });
            }
        }
    }
    systems.sort_by(|a, b| {
        a.name
            .clone()
            .unwrap_or_else(|| a.system_address.to_string())
            .cmp(&b.name.clone().unwrap_or_else(|| b.system_address.to_string()))
    });

    let total_missions: i64 = conn
        .query_row("SELECT COUNT(*) FROM pilot_missions", [], |r| r.get(0))
        .unwrap_or(0);
    let completed_missions: i64 = conn
        .query_row("SELECT COUNT(*) FROM pilot_missions WHERE status = 'complete'", [], |r| r.get(0))
        .unwrap_or(0);
    let summary = pilot_mission_summary(conn, None)?;
    let squadron_visible_master = get_missions_master_visible(conn);

    Ok(MissionLedger {
        window,
        since,
        influence_tallies: influence,
        reputation_tallies: reputation,
        active_missions: active,
        recent_completions: recent,
        missions,
        factions,
        systems,
        total_missions,
        completed_missions,
        completions_in_window: completions.len() as i64,
        backfill_done: crate::db::get_setting_bool(conn, BGS_MISSIONS_BACKFILL_KEY).unwrap_or(false),
        summary,
        squadron_visible_master,
    })
}

// ---------------------------------------------------------------------------
// Plan 97: Faction Support & Donation Mission Ledger
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionDonationSummary {
    pub faction: String,
    pub credit_donation_count: i64,
    pub total_credits_donated: i64,
    pub commodity_donation_count: i64,
    pub total_commodity_tons: i64,
    pub top_commodities: Vec<(String, i64)>,
    pub systems: Vec<String>,
    pub last_donated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionDonationLedger {
    pub window: String,
    pub scope: String,
    pub total_credits_donated: i64,
    pub total_credit_missions: i64,
    pub total_commodity_tons: i64,
    pub total_commodity_missions: i64,
    pub factions: Vec<FactionDonationSummary>,
}

/// Redacts credit donation amounts when a pilot has `corp_share_payouts = false`.
pub fn redact_donation_for_cloud_push(
    summary: &FactionDonationSummary,
    share_payouts: bool,
) -> (i64, i64, i64, i64) {
    (
        summary.credit_donation_count,
        if share_payouts { summary.total_credits_donated } else { 0 },
        summary.commodity_donation_count,
        summary.total_commodity_tons,
    )
}

/// Builds owner-partitioned Supabase upsert payloads across `24h`, `7d`, `30d`, `all` windows.
pub fn build_local_faction_donations_for_push(
    conn: &Connection,
    user_id: &str,
    cmdr_name: &str,
) -> Vec<serde_json::Value> {
    let share_payouts = crate::db::get_setting_bool(conn, "corp_share_payouts").unwrap_or(false);
    let now = chrono::Utc::now().to_rfc3339();
    let mut out = Vec::new();
    for win in ["24h", "7d", "30d", "all"] {
        let Ok(ledger) = load_faction_donation_ledger(conn, Some(win), false) else {
            continue;
        };
        for f in &ledger.factions {
            let (cr_cnt, cr_tot, co_cnt, co_tons) = redact_donation_for_cloud_push(f, share_payouts);
            out.push(serde_json::json!({
                "user_id": user_id,
                "window_key": win,
                "faction": f.faction,
                "cmdr_name": cmdr_name,
                "credit_donation_count": cr_cnt,
                "total_credits_donated": cr_tot,
                "commodity_donation_count": co_cnt,
                "total_commodity_tons": co_tons,
                "last_donated_at": f.last_donated_at,
                "updated_at": now,
            }));
        }
    }
    out
}

/// Replaces local `squadron_faction_donations` cache with pulled Supabase rows.
pub fn merge_remote_faction_donations_into_sqlite(
    conn: &Connection,
    rows: &[serde_json::Value],
) -> Result<(), String> {
    ensure_bgs_missions_schema(conn)?;
    let now = chrono::Utc::now().to_rfc3339();
    for v in rows {
        let Some(uid) = v.get("user_id").and_then(|x| x.as_str()) else { continue };
        let Some(win) = v.get("window_key").and_then(|x| x.as_str()) else { continue };
        let Some(fac) = v.get("faction").and_then(|x| x.as_str()) else { continue };
        let cmdr = v.get("cmdr_name").and_then(|x| x.as_str()).unwrap_or("Commander");
        let cr_cnt = v.get("credit_donation_count").and_then(|x| x.as_i64()).unwrap_or(0);
        let cr_tot = v.get("total_credits_donated").and_then(|x| x.as_i64()).unwrap_or(0);
        let co_cnt = v.get("commodity_donation_count").and_then(|x| x.as_i64()).unwrap_or(0);
        let co_tons = v.get("total_commodity_tons").and_then(|x| x.as_i64()).unwrap_or(0);
        let last_at = v.get("last_donated_at").and_then(|x| x.as_str());
        let upd = v.get("updated_at").and_then(|x| x.as_str()).unwrap_or(&now);
        let _ = conn.execute(
            "INSERT INTO squadron_faction_donations (
                user_id, window_key, faction, cmdr_name,
                credit_donation_count, total_credits_donated,
                commodity_donation_count, total_commodity_tons,
                last_donated_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(user_id, window_key, faction) DO UPDATE SET
                cmdr_name = excluded.cmdr_name,
                credit_donation_count = excluded.credit_donation_count,
                total_credits_donated = excluded.total_credits_donated,
                commodity_donation_count = excluded.commodity_donation_count,
                total_commodity_tons = excluded.total_commodity_tons,
                last_donated_at = excluded.last_donated_at,
                updated_at = excluded.updated_at",
            params![uid, win, fac, cmdr, cr_cnt, cr_tot, co_cnt, co_tons, last_at, upd],
        );
    }
    Ok(())
}

fn resolve_donation_window(raw: Option<&str>) -> (String, Option<String>) {
    let now = chrono::Utc::now();
    match raw.map(str::trim).unwrap_or("30d") {
        "24h" => ("24h".to_string(), Some((now - chrono::Duration::hours(24)).to_rfc3339())),
        "7d" => ("7d".to_string(), Some((now - chrono::Duration::days(7)).to_rfc3339())),
        "30d" => ("30d".to_string(), Some((now - chrono::Duration::days(30)).to_rfc3339())),
        "all" => ("all".to_string(), None),
        _ => ("30d".to_string(), Some((now - chrono::Duration::days(30)).to_rfc3339())),
    }
}

pub fn load_faction_donation_ledger(
    conn: &Connection,
    window_raw: Option<&str>,
    include_global: bool,
) -> Result<FactionDonationLedger, String> {
    ensure_bgs_missions_schema(conn)?;
    let (window, since) = resolve_donation_window(window_raw);

    let mut by_faction: std::collections::BTreeMap<
        String,
        (
            i64,
            i64,
            i64,
            i64,
            std::collections::BTreeMap<String, i64>,
            std::collections::BTreeSet<String>,
            Option<String>,
        ),
    > = std::collections::BTreeMap::new();

    if include_global {
        let mut stmt = conn
            .prepare(
                "SELECT faction, credit_donation_count, total_credits_donated,
                        commodity_donation_count, total_commodity_tons, last_donated_at
                 FROM squadron_faction_donations
                 WHERE window_key = ?1",
            )
            .map_err(|e| format!("prepare global faction donations: {e}"))?;
        let rows = stmt
            .query_map(params![&window], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, Option<String>>(5)?,
                ))
            })
            .map_err(|e| format!("query global faction donations: {e}"))?;

        for row in rows.flatten() {
            let entry = by_faction.entry(row.0).or_insert_with(|| {
                (0, 0, 0, 0, std::collections::BTreeMap::new(), std::collections::BTreeSet::new(), None)
            });
            entry.0 += row.1.max(0);
            entry.1 += row.2.max(0);
            entry.2 += row.3.max(0);
            entry.3 += row.4.max(0);
            if let Some(ts) = row.5 {
                if entry.6.as_deref().map(|prev| ts.as_str() > prev).unwrap_or(true) {
                    entry.6 = Some(ts);
                }
            }
        }
    }

    if !include_global || by_faction.is_empty() {
        let mut stmt = conn
            .prepare(
                "SELECT COALESCE(NULLIF(TRIM(faction), ''), 'Unknown Faction'),
                        COALESCE(name, ''),
                        COALESCE(donated, 0),
                        COALESCE(donation, ''),
                        COALESCE(commodity, ''),
                        COALESCE(commodity_count, 0),
                        COALESCE(cargo_delivered, 0),
                        COALESCE(origin_system, ''),
                        COALESCE(closed_at, updated_at, '')
                 FROM pilot_missions
                 WHERE status = 'complete'
                   AND (?1 IS NULL OR COALESCE(closed_at, updated_at, '') >= ?1)",
            )
            .map_err(|e| format!("prepare local faction donations: {e}"))?;
        let rows = stmt
            .query_map(params![since.as_deref()], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                ))
            })
            .map_err(|e| format!("query local faction donations: {e}"))?;

        for row in rows.flatten() {
            let (faction, name, donated_int, donation_str, comm, comm_cnt, cargo_deliv, origin_sys, ts) = row;
            let parsed_str_cr = donation_str
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<i64>()
                .unwrap_or(0);
            let credits = donated_int.max(parsed_str_cr);
            let lower_name = name.to_ascii_lowercase();
            let is_credit_mission = credits > 0 || lower_name.starts_with("mission_altruismcredits");
            let tons = cargo_deliv.max(comm_cnt);
            let is_commodity_mission =
                !is_credit_mission && lower_name.starts_with("mission_altruism") && tons > 0;

            if !is_credit_mission && !is_commodity_mission {
                continue;
            }

            let entry = by_faction.entry(faction).or_insert_with(|| {
                (0, 0, 0, 0, std::collections::BTreeMap::new(), std::collections::BTreeSet::new(), None)
            });
            if is_credit_mission {
                entry.0 += 1;
                entry.1 += credits.max(0);
            } else if is_commodity_mission {
                entry.2 += 1;
                entry.3 += tons.max(0);
                let cname = comm.trim();
                if !cname.is_empty() {
                    *entry.4.entry(cname.to_string()).or_insert(0) += tons.max(0);
                }
            }
            if !origin_sys.trim().is_empty() {
                entry.5.insert(origin_sys.trim().to_string());
            }
            if !ts.is_empty() && entry.6.as_deref().map(|prev| ts.as_str() > prev).unwrap_or(true) {
                entry.6 = Some(ts);
            }
        }
    }

    let mut total_credits_donated = 0i64;
    let mut total_credit_missions = 0i64;
    let mut total_commodity_tons = 0i64;
    let mut total_commodity_missions = 0i64;

    let mut factions: Vec<FactionDonationSummary> = by_faction
        .into_iter()
        .map(|(faction, (cr_cnt, cr_tot, co_cnt, co_tons, comm_map, sys_set, last_ts))| {
            total_credit_missions += cr_cnt;
            total_credits_donated += cr_tot;
            total_commodity_missions += co_cnt;
            total_commodity_tons += co_tons;

            let mut top_commodities: Vec<(String, i64)> = comm_map.into_iter().collect();
            top_commodities.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            top_commodities.truncate(5);

            FactionDonationSummary {
                faction,
                credit_donation_count: cr_cnt,
                total_credits_donated: cr_tot,
                commodity_donation_count: co_cnt,
                total_commodity_tons: co_tons,
                top_commodities,
                systems: sys_set.into_iter().collect(),
                last_donated_at: last_ts,
            }
        })
        .collect();

    factions.sort_by(|a, b| {
        b.total_credits_donated
            .cmp(&a.total_credits_donated)
            .then_with(|| b.total_commodity_tons.cmp(&a.total_commodity_tons))
            .then_with(|| a.faction.cmp(&b.faction))
    });

    Ok(FactionDonationLedger {
        window,
        scope: if include_global { "global".to_string() } else { "local".to_string() },
        total_credits_donated,
        total_credit_missions,
        total_commodity_tons,
        total_commodity_missions,
        factions,
    })
}

#[cfg(test)]
mod plan97_donation_tests {
    use super::*;

    #[test]
    fn groups_credit_and_commodity_donations_without_double_counting_and_respects_privacy() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_bgs_missions_schema(&conn).unwrap();

        conn.execute(
            "INSERT INTO pilot_missions (mission_id, name, faction, status, donated, origin_system, closed_at, updated_at)
             VALUES ('m1', 'Mission_AltruismCredits_name', 'YKE Technologies', 'complete', 1000000, 'HIP 88323', '2027-01-02T01:00:00Z', '2027-01-02T01:00:00Z')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, name, faction, status, commodity, commodity_count, origin_system, closed_at, updated_at)
             VALUES ('m2', 'Mission_Altruism_name', 'YKE Technologies', 'complete', 'Silver', 48, 'HIP 88323', '2027-01-02T02:00:00Z', '2027-01-02T02:00:00Z')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, name, faction, status, reward, origin_system, closed_at, updated_at)
             VALUES ('m3', 'Mission_Delivery_name', 'YKE Technologies', 'complete', 500000, 'HIP 88323', '2027-01-02T03:00:00Z', '2027-01-02T03:00:00Z')",
            [],
        ).unwrap();

        let ledger = load_faction_donation_ledger(&conn, Some("all"), false).unwrap();
        assert_eq!(ledger.factions.len(), 1);
        assert_eq!(ledger.total_credits_donated, 1_000_000);
        assert_eq!(ledger.total_credit_missions, 1);
        assert_eq!(ledger.total_commodity_tons, 48);
        assert_eq!(ledger.total_commodity_missions, 1);

        let redacted = redact_donation_for_cloud_push(&ledger.factions[0], false);
        assert_eq!(redacted, (1, 0, 1, 48));
        let shared = redact_donation_for_cloud_push(&ledger.factions[0], true);
        assert_eq!(shared, (1, 1_000_000, 1, 48));
    }
}

#[cfg(test)]
mod plan52_sql_tests {
    use super::*;

    #[test]
    fn plan52_parameterized_mission_ledger_handles_quotes_and_special_chars() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_bgs_missions_schema(&conn).unwrap();
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, faction, status, accepted_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)",
            params!["m-quote-1", "O'Brien's \"Free\" Pilots; DROP TABLE pilot_missions;--", "complete", "2026-12-28T00:00:00Z"],
        )
        .unwrap();

        let filter = MissionLedgerFilter {
            window: Some("all".to_string()),
            faction: Some("O'Brien's \"Free\" Pilots; DROP TABLE pilot_missions;--".to_string()),
            system: None,
            status: Some("complete".to_string()),
        };
        let ledger = mission_ledger(&conn, &filter).expect("parameterized query must succeed");
        assert_eq!(ledger.missions.len(), 1);
        assert_eq!(ledger.missions[0].mission_id, "m-quote-1");
    }
}