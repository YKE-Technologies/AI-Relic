//! Plan 44: BGS Mission Influence Ledger (journal side).
//!
//! Captures `MissionAccepted`, `Missions` (Active / Complete / Failed reconciliation),
//! `CargoDepot` delivery progress, `MissionCompleted.FactionEffects`, and
//! `MissionFailed` / `MissionAbandoned` / `MissionRedirected` when they appear.
//! Location context (`Location`, `FSDJump`, `CarrierJump`) supplies each mission's
//! origin system and resolves `SystemAddress` values to names.
//!
//! The existing `MissionCompleted` finance write in `parser.rs` is untouched; this
//! module only adds ledger rows beside it. The one-time backfill replays journals into
//! the mission tables only and never touches `journal_cursor`, `pilot_state`, or
//! `pilot_finance_events`.

use crate::db;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::fs;
use std::path::Path;

const CTX_KEY: &str = "bgs_missions_location_ctx";

pub fn is_bgs_mission_event(name: &str) -> bool {
    matches!(
        name,
        "MissionAccepted"
            | "MissionCompleted"
            | "Missions"
            | "CargoDepot"
            | "MissionFailed"
            | "MissionAbandoned"
            | "MissionRedirected"
            | "Location"
            | "FSDJump"
            | "CarrierJump"
    )
}

fn s(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

fn i(ev: &Value, key: &str) -> Option<i64> {
    ev.get(key).and_then(Value::as_i64)
}

fn text_or_num(ev: &Value, key: &str) -> Option<String> {
    match ev.get(key) {
        Some(Value::String(v)) if !v.trim().is_empty() => Some(v.trim().to_string()),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

fn array_json(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .filter(|v| v.is_array() && !v.as_array().map(|a| a.is_empty()).unwrap_or(true))
        .map(|v| v.to_string())
}

/// Mission ids are stored as decimal text (see db::bgs_missions).
fn mission_id(ev: &Value) -> Option<String> {
    match ev.get("MissionID") {
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::String(v)) if !v.trim().is_empty() => Some(v.trim().to_string()),
        _ => None,
    }
}

fn id_of(v: &Value) -> Option<String> {
    match v.get("MissionID") {
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
        _ => None,
    }
}

#[derive(Default, Clone, serde::Serialize, serde::Deserialize)]
pub struct LocationCtx {
    system: Option<String>,
    address: Option<i64>,
}

fn load_ctx(conn: &Connection) -> LocationCtx {
    db::get_setting_str(conn, CTX_KEY)
        .and_then(|raw| serde_json::from_str::<LocationCtx>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_ctx_pub(conn: &Connection, ctx: &LocationCtx) -> Result<(), String> {
    save_ctx(conn, ctx)
}

pub fn reset_for_backfill(conn: &Connection) -> Result<(), String> {
    db::ensure_bgs_missions_schema(conn)?;
    conn.execute_batch(
        "DELETE FROM pilot_missions; DELETE FROM mission_faction_effects; DELETE FROM bgs_mission_systems;",
    )
    .map_err(|e| format!("reset mission tables for backfill: {e}"))?;
    db::set_setting_str(conn, CTX_KEY, "")
}

fn save_ctx(conn: &Connection, ctx: &LocationCtx) -> Result<(), String> {
    let raw = serde_json::to_string(ctx).map_err(|e| format!("encode mission location: {e}"))?;
    db::set_setting_str(conn, CTX_KEY, &raw)
}

fn remember_system(conn: &Connection, addr: Option<i64>, name: Option<&str>, ts: &str) -> Result<(), String> {
    if let (Some(a), Some(n)) = (addr, name) {
        if a != 0 && !n.trim().is_empty() {
            conn.execute(
                "INSERT INTO bgs_mission_systems (system_address, name, updated_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(system_address) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at",
                params![a, n.trim(), ts],
            )
            .map_err(|e| format!("remember mission system: {e}"))?;
        }
    }
    Ok(())
}

fn current_status(conn: &Connection, id: &str) -> Option<String> {
    conn.query_row(
        "SELECT status FROM pilot_missions WHERE mission_id = ?1",
        params![id],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn ensure_mission_row(conn: &Connection, id: &str, ts: &str) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO pilot_missions (mission_id, status, last_seen_at, updated_at)
         VALUES (?1, 'active', ?2, ?2)",
        params![id, ts],
    )
    .map_err(|e| format!("ensure mission row: {e}"))?;
    Ok(())
}

fn apply_location_with_ctx(
    conn: &Connection,
    ev: &Value,
    ts: &str,
    ctx: &mut LocationCtx,
    persist_ctx: bool,
) -> Result<bool, String> {
    let system = s(ev, "StarSystem");
    let address = i(ev, "SystemAddress");
    if system.is_none() && address.is_none() {
        return Ok(false);
    }
    remember_system(conn, address, system.as_deref(), ts)?;
    if system.is_some() {
        ctx.system = system;
    }
    if address.is_some() {
        ctx.address = address;
    }
    if persist_ctx {
        save_ctx(conn, ctx)?;
    }
    Ok(false)
}

fn apply_accepted_with_ctx(
    conn: &Connection,
    ev: &Value,
    ts: &str,
    ctx: &LocationCtx,
) -> Result<bool, String> {
    let Some(id) = mission_id(ev) else {
        return Ok(false);
    };
    let expiry = s(ev, "Expiry");
    let donation = text_or_num(ev, "Donation");
    conn.execute(
        r#"
        INSERT INTO pilot_missions (
          mission_id, name, localised_name, faction, target_faction, influence, reputation,
          destination_system, destination_station, commodity, commodity_count, reward, donation,
          expiry, wing, status, accepted_at, origin_system, origin_system_address,
          last_seen_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'active', ?16, ?17, ?18, ?16, ?16)
        ON CONFLICT(mission_id) DO UPDATE SET
          name = COALESCE(excluded.name, pilot_missions.name),
          localised_name = COALESCE(excluded.localised_name, pilot_missions.localised_name),
          faction = COALESCE(excluded.faction, pilot_missions.faction),
          target_faction = COALESCE(excluded.target_faction, pilot_missions.target_faction),
          influence = COALESCE(excluded.influence, pilot_missions.influence),
          reputation = COALESCE(excluded.reputation, pilot_missions.reputation),
          destination_system = COALESCE(excluded.destination_system, pilot_missions.destination_system),
          destination_station = COALESCE(excluded.destination_station, pilot_missions.destination_station),
          commodity = COALESCE(excluded.commodity, pilot_missions.commodity),
          commodity_count = COALESCE(excluded.commodity_count, pilot_missions.commodity_count),
          reward = COALESCE(excluded.reward, pilot_missions.reward),
          donation = COALESCE(excluded.donation, pilot_missions.donation),
          expiry = COALESCE(excluded.expiry, pilot_missions.expiry),
          wing = excluded.wing,
          accepted_at = COALESCE(pilot_missions.accepted_at, excluded.accepted_at),
          origin_system = COALESCE(pilot_missions.origin_system, excluded.origin_system),
          origin_system_address = COALESCE(pilot_missions.origin_system_address, excluded.origin_system_address),
          status = CASE WHEN pilot_missions.status IN ('complete', 'failed', 'abandoned')
                        THEN pilot_missions.status ELSE 'active' END,
          last_seen_at = excluded.last_seen_at,
          updated_at = excluded.updated_at
        "#,
        params![
            id,
            s(ev, "Name"),
            s(ev, "LocalisedName"),
            s(ev, "Faction"),
            s(ev, "TargetFaction"),
            s(ev, "Influence"),
            s(ev, "Reputation"),
            s(ev, "DestinationSystem"),
            s(ev, "DestinationStation"),
            s(ev, "Commodity_Localised").or_else(|| s(ev, "Commodity")),
            i(ev, "Count"),
            i(ev, "Reward"),
            donation,
            expiry,
            if ev.get("Wing").and_then(Value::as_bool).unwrap_or(false) { 1 } else { 0 },
            ts,
            ctx.system,
            ctx.address,
        ],
    )
    .map_err(|e| format!("record MissionAccepted: {e}"))?;
    Ok(true)
}

fn close_mission(conn: &Connection, id: &str, status: &str, ts: &str) -> Result<(), String> {
    ensure_mission_row(conn, id, ts)?;
    conn.execute(
        "UPDATE pilot_missions SET status = ?2,
            closed_at = COALESCE(closed_at, ?3),
            last_seen_at = ?3, updated_at = ?3
         WHERE mission_id = ?1",
        params![id, status, ts],
    )
    .map_err(|e| format!("close mission: {e}"))?;
    Ok(())
}

fn apply_completed(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(id) = mission_id(ev) else {
        return Ok(false);
    };
    ensure_mission_row(conn, &id, ts)?;
    let donation = text_or_num(ev, "Donation");
    let donated = i(ev, "Donated");
    let materials_reward_json = array_json(ev, "MaterialsReward");
    let commodity_reward_json = array_json(ev, "CommodityReward");
    conn.execute(
        r#"
        UPDATE pilot_missions SET
          status = 'complete',
          closed_at = COALESCE(closed_at, ?2),
          name = COALESCE(name, ?3),
          localised_name = COALESCE(localised_name, ?4),
          faction = COALESCE(faction, ?5),
          target_faction = COALESCE(target_faction, ?6),
          destination_system = COALESCE(destination_system, ?7),
          destination_station = COALESCE(destination_station, ?8),
          reward = COALESCE(reward, ?9),
          donation = COALESCE(?10, donation),
          donated = COALESCE(?11, donated),
          materials_reward_json = COALESCE(?12, materials_reward_json),
          commodity_reward_json = COALESCE(?13, commodity_reward_json),
          last_seen_at = ?2,
          updated_at = ?2
        WHERE mission_id = ?1
        "#,
        params![
            id,
            ts,
            s(ev, "Name"),
            s(ev, "LocalisedName"),
            s(ev, "Faction"),
            s(ev, "TargetFaction"),
            s(ev, "DestinationSystem"),
            s(ev, "DestinationStation"),
            i(ev, "Reward"),
            donation,
            donated,
            materials_reward_json,
            commodity_reward_json,
        ],
    )
    .map_err(|e| format!("record MissionCompleted: {e}"))?;

    let Some(effects) = ev.get("FactionEffects").and_then(Value::as_array) else {
        return Ok(true);
    };
    for fe in effects {
        let Some(faction) = s(fe, "Faction") else {
            continue;
        };
        let reputation = s(fe, "Reputation");
        let reputation_trend = s(fe, "ReputationTrend");
        let state_json = fe
            .get("Effects")
            .filter(|v| v.is_array())
            .map(|v| v.to_string());
        let influences: Vec<&Value> = fe
            .get("Influence")
            .and_then(Value::as_array)
            .map(|a| a.iter().collect())
            .unwrap_or_default();

        let mut rows: Vec<(i64, Option<String>, Option<String>)> = Vec::new();
        for inf in influences {
            let addr = i(inf, "SystemAddress").unwrap_or(0);
            rows.push((addr, s(inf, "Influence"), s(inf, "Trend")));
        }
        if rows.is_empty() {
            // Reputation-only effect: keep it under system_address 0.
            rows.push((0, None, None));
        }
        for (addr, influence, trend) in rows {
            conn.execute(
                r#"
                INSERT INTO mission_faction_effects (
                  mission_id, faction, system_address, influence, influence_trend,
                  reputation, reputation_trend, state_effects_json, completed_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                ON CONFLICT(mission_id, faction, system_address) DO UPDATE SET
                  influence = excluded.influence,
                  influence_trend = excluded.influence_trend,
                  reputation = excluded.reputation,
                  reputation_trend = excluded.reputation_trend,
                  state_effects_json = excluded.state_effects_json,
                  completed_at = excluded.completed_at
                "#,
                params![
                    id,
                    faction,
                    addr,
                    influence,
                    trend,
                    reputation,
                    reputation_trend,
                    state_json,
                    ts
                ],
            )
            .map_err(|e| format!("record faction effect: {e}"))?;
        }
    }
    Ok(true)
}

fn snapshot_ids(
    ev: &Value,
    key: &str,
) -> Vec<(String, Option<String>, Option<String>, Option<i64>)> {
    ev.get(key)
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    id_of(m).map(|id| {
                        let name = s(m, "Name");
                        let loc = s(m, "Name_Localised").or_else(|| s(m, "LocalisedName"));
                        let passenger = m
                            .get("PassengerMission")
                            .and_then(Value::as_bool)
                            .map(|b| if b { 1 } else { 0 });
                        (id, name, loc, passenger)
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Reconciles the session-start `Missions` snapshot. Missions listed Active become (or stay)
/// active unless already closed; Complete / Failed close their rows. Missions that were active
/// but are absent from every list are treated as abandoned, since the game dropped them.
fn apply_missions_snapshot(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let active = snapshot_ids(ev, "Active");
    let complete = snapshot_ids(ev, "Complete");
    let failed = snapshot_ids(ev, "Failed");
    let mut listed: Vec<String> = Vec::new();

    for (id, name, loc, passenger) in &active {
        ensure_mission_row(conn, id, ts)?;
        conn.execute(
            "UPDATE pilot_missions SET
                name = COALESCE(name, ?2),
                localised_name = COALESCE(localised_name, ?3),
                passenger_mission = COALESCE(?4, passenger_mission),
                status = CASE WHEN status IN ('complete', 'failed') THEN status ELSE 'active' END,
                last_seen_at = ?5, updated_at = ?5
             WHERE mission_id = ?1",
            params![id, name, loc, passenger, ts],
        )
        .map_err(|e| format!("reconcile active mission: {e}"))?;
        listed.push(id.clone());
    }
    for (id, name, loc, passenger) in &complete {
        ensure_mission_row(conn, id, ts)?;
        conn.execute(
            "UPDATE pilot_missions SET
                name = COALESCE(name, ?2),
                localised_name = COALESCE(localised_name, ?3),
                passenger_mission = COALESCE(?4, passenger_mission)
             WHERE mission_id = ?1",
            params![id, name, loc, passenger],
        )
        .map_err(|e| format!("reconcile complete mission name: {e}"))?;
        if current_status(conn, id).as_deref() != Some("complete") {
            close_mission(conn, id, "complete", ts)?;
        }
        listed.push(id.clone());
    }
    for (id, name, loc, passenger) in &failed {
        ensure_mission_row(conn, id, ts)?;
        conn.execute(
            "UPDATE pilot_missions SET
                name = COALESCE(name, ?2),
                localised_name = COALESCE(localised_name, ?3),
                passenger_mission = COALESCE(?4, passenger_mission)
             WHERE mission_id = ?1",
            params![id, name, loc, passenger],
        )
        .map_err(|e| format!("reconcile failed mission name: {e}"))?;
        if current_status(conn, id).as_deref() != Some("failed") {
            close_mission(conn, id, "failed", ts)?;
        }
        listed.push(id.clone());
    }

    if ev.get("Active").map(Value::is_array).unwrap_or(false) {
        let mut stmt = conn
            .prepare("SELECT mission_id FROM pilot_missions WHERE status = 'active'")
            .map_err(|e| format!("prepare stale missions: {e}"))?;
        let stale: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| format!("query stale missions: {e}"))?
            .filter_map(|r| r.ok())
            .filter(|id| !listed.contains(id))
            .collect();
        drop(stmt);
        for id in stale {
            close_mission(conn, &id, "abandoned", ts)?;
        }
    }
    Ok(true)
}

fn apply_cargo_depot(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(id) = mission_id(ev) else {
        return Ok(false);
    };
    ensure_mission_row(conn, &id, ts)?;
    let collected = i(ev, "ItemsCollected");
    let delivered = i(ev, "ItemsDelivered");
    let total = i(ev, "TotalItemsToDeliver");
    // The journal's Progress field resets to 0 on delivery, so derive progress from the
    // delivered count when anything has been delivered, otherwise from the collected count.
    let progress = match total {
        Some(t) if t > 0 => {
            let done = match delivered {
                Some(d) if d > 0 => d,
                _ => collected.unwrap_or(0),
            };
            Some((done as f64 / t as f64).clamp(0.0, 1.0))
        }
        _ => ev.get("Progress").and_then(Value::as_f64),
    };
    conn.execute(
        "UPDATE pilot_missions SET
            cargo_update_type = COALESCE(?2, cargo_update_type),
            cargo_collected = COALESCE(?3, cargo_collected),
            cargo_delivered = COALESCE(?4, cargo_delivered),
            cargo_total = COALESCE(?5, cargo_total),
            cargo_progress = COALESCE(?6, cargo_progress),
            commodity = COALESCE(commodity, ?7),
            cargo_updated_at = ?8,
            last_seen_at = ?8,
            updated_at = ?8
         WHERE mission_id = ?1",
        params![
            id,
            s(ev, "UpdateType"),
            collected,
            delivered,
            total,
            progress,
            s(ev, "CargoType_Localised").or_else(|| s(ev, "CargoType")),
            ts
        ],
    )
    .map_err(|e| format!("record CargoDepot: {e}"))?;
    Ok(true)
}

fn apply_redirected(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(id) = mission_id(ev) else {
        return Ok(false);
    };
    ensure_mission_row(conn, &id, ts)?;
    conn.execute(
        "UPDATE pilot_missions SET
            destination_system = COALESCE(?2, destination_system),
            destination_station = COALESCE(?3, destination_station),
            last_seen_at = ?4, updated_at = ?4
         WHERE mission_id = ?1",
        params![id, s(ev, "NewDestinationSystem"), s(ev, "NewDestinationStation"), ts],
    )
    .map_err(|e| format!("record MissionRedirected: {e}"))?;
    Ok(true)
}

pub fn handle_event(conn: &Connection, event_name: &str, ev: &Value, ts: &str) -> Result<bool, String> {
    if !is_bgs_mission_event(event_name) {
        return Ok(false);
    }
    let mut ctx = load_ctx(conn);
    handle_event_with_ctx(conn, event_name, ev, ts, &mut ctx, true)
}

pub fn handle_event_with_ctx(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
    ctx: &mut LocationCtx,
    persist_ctx: bool,
) -> Result<bool, String> {
    if !is_bgs_mission_event(event_name) {
        return Ok(false);
    }
    db::ensure_bgs_missions_schema(conn)?;
    match event_name {
        "Location" | "FSDJump" | "CarrierJump" => apply_location_with_ctx(conn, ev, ts, ctx, persist_ctx),
        "MissionAccepted" => apply_accepted_with_ctx(conn, ev, ts, ctx),
        "MissionCompleted" => apply_completed(conn, ev, ts),
        "Missions" => apply_missions_snapshot(conn, ev, ts),
        "CargoDepot" => apply_cargo_depot(conn, ev, ts),
        "MissionFailed" => match mission_id(ev) {
            Some(id) => {
                close_mission(conn, &id, "failed", ts)?;
                Ok(true)
            }
            None => Ok(false),
        },
        "MissionAbandoned" => match mission_id(ev) {
            Some(id) => {
                close_mission(conn, &id, "abandoned", ts)?;
                Ok(true)
            }
            None => Ok(false),
        },
        "MissionRedirected" => apply_redirected(conn, ev, ts),
        _ => Ok(false),
    }
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Rebuilds the mission ledger from every journal on disk (mission tables only).
/// Replaying is deterministic and every write is an upsert keyed by mission id, so a
/// rebuild reproduces live-ingest rows without duplicates. Never touches journal_cursor,
/// pilot_state, or pilot_finance_events.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_bgs_missions_schema(conn)?;
    if dir.exists() {
        reset_for_backfill(conn)?;
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        let mut ctx = LocationCtx::default();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin bgs missions backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_bgs_mission_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                handle_event_with_ctx(&tx, ev_name, &ev, ts, &mut ctx, false)?;
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit bgs missions backfill tx: {e}"))?;
        }
        save_ctx(conn, &ctx)?;
    }
    db::set_setting_bool(conn, db::BGS_MISSIONS_BACKFILL_KEY, true)?;
    db::set_setting_bool(conn, db::MISSIONS_REWARDS_BACKFILL_KEY, true)?;
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM pilot_missions", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(count.max(0) as usize)
}

/// Plan 76 M76.1: One-time in-place replay filling `donation`, `donated`,
/// `materials_reward_json`, `commodity_reward_json`, and `passenger_mission` without
/// deleting existing rows or overwriting `squadron_visible`, `journal_cursor`, or
/// `pilot_finance_events`.
pub fn backfill_rewards_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_bgs_missions_schema(conn)?;
    if db::get_setting_bool(conn, db::MISSIONS_REWARDS_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    let mut updated_events = 0usize;
    if dir.exists() {
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        let mut ctx = LocationCtx::default();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin mission rewards backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_bgs_mission_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                if handle_event_with_ctx(&tx, ev_name, &ev, ts, &mut ctx, false)? {
                                    updated_events += 1;
                                }
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit mission rewards backfill tx: {e}"))?;
        }
        save_ctx(conn, &ctx)?;
    }
    db::set_setting_bool(conn, db::MISSIONS_REWARDS_BACKFILL_KEY, true)?;
    Ok(updated_events)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::BGS_MISSIONS_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{self, initialize_schema_and_seed};
    use crate::journal::parser::ingest_directory;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_bgs_missions_schema(&conn).unwrap();
        conn
    }

    fn apply(conn: &Connection, raw: &str) {
        let v: Value = serde_json::from_str(raw).unwrap();
        let name = v.get("event").and_then(Value::as_str).unwrap().to_string();
        let ts = v.get("timestamp").and_then(Value::as_str).unwrap_or("").to_string();
        handle_event(conn, &name, &v, &ts).unwrap();
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    const LOCATION_HIP: &str = r#"{ "timestamp":"2026-12-15T05:00:00Z", "event":"Location", "StarSystem":"HIP 88323", "SystemAddress":560182888811 }"#;
    const ACCEPT_UNION: &str = r#"{ "timestamp":"2026-12-15T05:30:00Z", "event":"MissionAccepted", "Faction":"HIP 69738 Independent Union", "Name":"Mission_AltruismCredits_name", "LocalisedName":"Donate 1,000,000 Cr to the cause", "Reward":0, "MissionID":1073824536 }"#;
    const COMPLETE_UNION: &str = r#"{ "timestamp":"2026-12-15T05:35:38Z", "event":"MissionCompleted", "Faction":"HIP 69738 Independent Union", "Name":"Mission_AltruismCredits_name", "LocalisedName":"Donate 1,000,000 Cr to the cause", "MissionID":1073824536, "Donation":"1000000", "Donated":1000000, "FactionEffects":[ { "Faction":"HIP 69738 Independent Union", "Effects":[ { "Effect":"$MISSIONUTIL_Interaction_Summary_EP_up;", "Trend":"UpGood" } ], "Influence":[ { "SystemAddress":560182888811, "Trend":"UpGood", "Influence":"+++" } ], "ReputationTrend":"UpGood", "Reputation":"++" } ] }"#;
    const ACCEPT_COURIER: &str = r#"{ "timestamp":"2026-12-15T05:34:39Z", "event":"MissionAccepted", "Faction":"YKE Technologies", "Name":"Mission_Courier_Expansion", "LocalisedName":"Expansion Data Couriering", "TargetFaction":"Xenological Protection Agency", "DestinationSystem":"Col 285 Sector SS-U b18-2", "DestinationStation":"Coddington Vision", "Expiry":"2026-12-16T05:34:22Z", "Wing":false, "Influence":"++", "Reputation":"+", "Reward":148270, "MissionID":1073824476 }"#;
    const COMPLETE_COURIER: &str = r#"{ "timestamp":"2026-12-15T05:47:07Z", "event":"MissionCompleted", "Faction":"YKE Technologies", "Name":"Mission_Courier_Expansion_name", "MissionID":1073824514, "Reward":14131, "FactionEffects":[ { "Faction":"Xenological Protection Agency", "Influence":[ { "SystemAddress":7264535061953, "Trend":"UpGood", "Influence":"+" } ], "ReputationTrend":"UpGood", "Reputation":"+" }, { "Faction":"YKE Technologies", "Influence":[ { "SystemAddress":560182888811, "Trend":"UpGood", "Influence":"+++++" }, { "SystemAddress":5065511806393, "Trend":"DownBad", "Influence":"++" } ], "ReputationTrend":"DownBad", "Reputation":"-" } ] }"#;

    fn all_filter() -> db::MissionLedgerFilter {
        db::MissionLedgerFilter {
            window: Some("all".into()),
            ..Default::default()
        }
    }

    #[test]
    fn completed_faction_effects_keep_raw_steps_and_trends() {
        let conn = test_conn();
        apply(&conn, LOCATION_HIP);
        apply(&conn, ACCEPT_UNION);
        apply(&conn, COMPLETE_UNION);
        apply(&conn, COMPLETE_COURIER);

        let status: String = conn
            .query_row("SELECT status FROM pilot_missions WHERE mission_id = '1073824536'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(status, "complete");
        let origin: Option<String> = conn
            .query_row("SELECT origin_system FROM pilot_missions WHERE mission_id = '1073824536'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(origin.as_deref(), Some("HIP 88323"));

        // 1 row for the donation + 3 rows for the courier (one faction with two systems).
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM mission_faction_effects"), 4);
        let (inf, trend): (String, String) = conn
            .query_row(
                "SELECT influence, influence_trend FROM mission_faction_effects WHERE mission_id = '1073824536'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(inf, "+++");
        assert_eq!(trend, "UpGood");

        let ledger = db::mission_ledger(&conn, &all_filter()).unwrap();
        let union = ledger
            .influence_tallies
            .iter()
            .find(|t| t.faction == "HIP 69738 Independent Union")
            .unwrap();
        assert_eq!(union.system_name.as_deref(), Some("HIP 88323"));
        assert_eq!(union.positive_steps, vec![db::StepCount { step: "+++".into(), count: 1 }]);
        assert_eq!(union.estimated_weight, 3);

        let yke_home = ledger
            .influence_tallies
            .iter()
            .find(|t| t.faction == "YKE Technologies" && t.system_address == Some(560182888811))
            .unwrap();
        assert_eq!(yke_home.positive_steps, vec![db::StepCount { step: "+++++".into(), count: 1 }]);

        // DownBad on a "+" step counts as a negative push, raw step preserved.
        let yke_other = ledger
            .influence_tallies
            .iter()
            .find(|t| t.faction == "YKE Technologies" && t.system_address == Some(5065511806393))
            .unwrap();
        assert!(yke_other.positive_steps.is_empty());
        assert_eq!(yke_other.negative_steps, vec![db::StepCount { step: "++".into(), count: 1 }]);
        assert_eq!(yke_other.estimated_weight, -2);

        let xpa = ledger
            .influence_tallies
            .iter()
            .find(|t| t.faction == "Xenological Protection Agency")
            .unwrap();
        assert_eq!(xpa.positive_steps, vec![db::StepCount { step: "+".into(), count: 1 }]);

        // Reputation counted once per faction even when the faction lists two systems.
        let yke_rep = ledger.reputation_tallies.iter().find(|t| t.faction == "YKE Technologies").unwrap();
        assert_eq!(yke_rep.pushes, 1);
        assert_eq!(yke_rep.negative_steps, vec![db::StepCount { step: "-".into(), count: 1 }]);
    }

    #[test]
    fn accepted_missions_and_cargo_depot_progress() {
        let conn = test_conn();
        apply(&conn, LOCATION_HIP);
        apply(&conn, ACCEPT_COURIER);
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-15T21:50:00Z", "event":"MissionAccepted", "Faction":"HIP 69738 Crimson Gang", "Name":"Mission_Delivery", "LocalisedName":"Deliver Silver", "Commodity":"Silver", "Count":49, "Reward":50000, "MissionID":1073824579 }"#,
        );
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-15T21:53:06Z", "event":"CargoDepot", "MissionID":1073824579, "UpdateType":"Collect", "CargoType":"Silver", "Count":17, "ItemsCollected":49, "ItemsDelivered":0, "TotalItemsToDeliver":49, "Progress":1.000000 }"#,
        );
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-15T22:06:37Z", "event":"CargoDepot", "MissionID":1073824579, "UpdateType":"Deliver", "CargoType":"Silver", "Count":20, "ItemsCollected":49, "ItemsDelivered":20, "TotalItemsToDeliver":49, "Progress":0.000000 }"#,
        );

        let ledger = db::mission_ledger(&conn, &all_filter()).unwrap();
        assert_eq!(ledger.active_missions.len(), 2);
        let courier = ledger.active_missions.iter().find(|m| m.mission_id == "1073824476").unwrap();
        assert_eq!(courier.faction.as_deref(), Some("YKE Technologies"));
        assert_eq!(courier.influence.as_deref(), Some("++"));
        assert_eq!(courier.origin_system.as_deref(), Some("HIP 88323"));
        let delivery = ledger.active_missions.iter().find(|m| m.mission_id == "1073824579").unwrap();
        assert_eq!(delivery.cargo_delivered, Some(20));
        assert_eq!(delivery.cargo_total, Some(49));
        let p = delivery.cargo_progress.unwrap();
        assert!((p - 20.0 / 49.0).abs() < 1e-9, "progress was {p}");

        // Session-start snapshot: courier still active, delivery missing -> abandoned.
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-16T01:00:00Z", "event":"Missions", "Active":[ { "MissionID":1073824476, "Name":"Mission_Courier_Expansion" }, { "MissionID":18446744073709551615, "Name":"$Mission_Colonisation_Initial_Name;", "Name_Localised":"Construct primary port" } ], "Failed":[ { "MissionID":1073824999, "Name":"Mission_X" } ], "Complete":[] }"#,
        );
        let ledger = db::mission_ledger(&conn, &all_filter()).unwrap();
        let ids: Vec<&str> = ledger.active_missions.iter().map(|m| m.mission_id.as_str()).collect();
        assert!(ids.contains(&"1073824476"));
        assert!(ids.contains(&"18446744073709551615"));
        let delivery_status: String = conn
            .query_row("SELECT status FROM pilot_missions WHERE mission_id = '1073824579'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(delivery_status, "abandoned");
        let failed_status: String = conn
            .query_row("SELECT status FROM pilot_missions WHERE mission_id = '1073824999'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(failed_status, "failed");

        apply(&conn, r#"{ "timestamp":"2026-12-16T02:00:00Z", "event":"MissionAbandoned", "MissionID":1073824476 }"#);
        let abandoned: String = conn
            .query_row("SELECT status FROM pilot_missions WHERE mission_id = '1073824476'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(abandoned, "abandoned");
    }

    #[test]
    fn replay_and_backfill_do_not_duplicate_or_touch_finance_or_cursor() {
        let conn = test_conn();
        let dir = std::env::temp_dir().join(format!("airelic_plan44_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let lines = [LOCATION_HIP, ACCEPT_UNION, COMPLETE_UNION, ACCEPT_COURIER, COMPLETE_COURIER].join("\n");
        fs::write(dir.join("Journal.2026-12-15T050000.01.log"), format!("{lines}\n")).unwrap();

        ingest_directory(&conn, &dir).unwrap();
        let finance_before = count(&conn, "SELECT COUNT(*) FROM pilot_finance_events WHERE event_kind = 'mission_completed'");
        let missions_before = count(&conn, "SELECT COUNT(*) FROM pilot_missions");
        let effects_before = count(&conn, "SELECT COUNT(*) FROM mission_faction_effects");
        let cursor_before: i64 = conn
            .query_row("SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        assert_eq!(finance_before, 1, "only the courier completion carries a Reward");
        assert_eq!(missions_before, 3);
        assert_eq!(effects_before, 4);

        // Live replay of the same events (e.g. cursor reset) stays idempotent.
        for raw in [LOCATION_HIP, ACCEPT_UNION, COMPLETE_UNION, ACCEPT_COURIER, COMPLETE_COURIER, COMPLETE_UNION] {
            apply(&conn, raw);
        }
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pilot_missions"), missions_before);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM mission_faction_effects"), effects_before);

        // Manual rebuild twice.
        backfill_history(&conn, &dir).unwrap();
        backfill_history(&conn, &dir).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pilot_missions"), missions_before);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM mission_faction_effects"), effects_before);
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM pilot_finance_events WHERE event_kind = 'mission_completed'"),
            finance_before
        );
        let cursor_after: i64 = conn
            .query_row("SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cursor_after, cursor_before);
        let status: String = conn
            .query_row("SELECT status FROM pilot_missions WHERE mission_id = '1073824536'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(status, "complete");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn plan76_rewards_passenger_visibility_replay_and_summary() {
        let conn = test_conn();
        let dir = std::env::temp_dir().join(format!("airelic_plan76_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let accept_donate = r#"{ "timestamp":"2026-12-15T05:30:00Z", "event":"MissionAccepted", "Faction":"HIP 69738 Independent Union", "Name":"Mission_AltruismCredits_name", "LocalisedName":"Donate 1,000,000 Cr to the cause", "Donation":"1000000", "MissionID":2001 }"#;
        let complete_donate = r#"{ "timestamp":"2026-12-15T05:35:00Z", "event":"MissionCompleted", "Faction":"HIP 69738 Independent Union", "Name":"Mission_AltruismCredits_name", "MissionID":2001, "Donation":"1000000", "Donated":1000000, "FactionEffects":[] }"#;
        let accept_mat = r#"{ "timestamp":"2026-12-15T06:00:00Z", "event":"MissionAccepted", "Faction":"YKE Technologies", "Name":"Mission_Courier", "LocalisedName":"Data Delivery", "Reward":150000, "MissionID":2002 }"#;
        let complete_mat = r#"{ "timestamp":"2026-12-15T06:10:00Z", "event":"MissionCompleted", "Faction":"YKE Technologies", "Name":"Mission_Courier", "MissionID":2002, "Reward":150000, "MaterialsReward":[ { "Name":"ScanDatabanks", "Name_Localised":"Classified Scan Databanks", "Category":"$MICRORESOURCE_CATEGORY_Encoded;", "Category_Localised":"Encoded", "Count":12 } ], "CommodityReward":[ { "Name":"ModularTerminals", "Name_Localised":"Modular Terminals", "Count":4 } ], "FactionEffects":[] }"#;
        let snapshot_passenger = r#"{ "timestamp":"2026-12-15T07:00:00Z", "event":"Missions", "Active":[ { "MissionID":2003, "Name":"Mission_PassengerVIP", "Name_Localised":"Sightseeing Adventure", "PassengerMission":true }, { "MissionID":2004, "Name":"Mission_Courier_Standard" } ], "Complete":[], "Failed":[] }"#;
        let non_mission = r#"{ "timestamp":"2026-12-15T07:05:00Z", "event":"Scan", "BodyName":"HIP 88323 A 1" }"#;

        let lines = [
            LOCATION_HIP,
            accept_donate,
            complete_donate,
            accept_mat,
            complete_mat,
            snapshot_passenger,
            non_mission,
        ]
        .join("\n");
        fs::write(dir.join("Journal.2026-12-15T050000.01.log"), format!("{lines}\n")).unwrap();

        // Simulate a pre-Plan-76 row with user visibility already set to true.
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, faction, status, squadron_visible, updated_at)
             VALUES ('2002', 'YKE Technologies', 'complete', 1, '2026-12-15T06:10:00Z')",
            [],
        )
        .unwrap();

        // First replay runs once, populates rewards/passenger, leaves squadron_visible intact.
        let ran1 = backfill_rewards_once(&conn, &dir).unwrap();
        assert!(ran1 > 0);
        let ran2 = backfill_rewards_once(&conn, &dir).unwrap();
        assert_eq!(ran2, 0, "reward replay must run only once");

        // Non-mission event did not create extra rows (only 2001..2004).
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pilot_missions"), 4);

        let ledger = db::mission_ledger(&conn, &all_filter()).unwrap();
        assert!(!ledger.squadron_visible_master, "master visibility defaults to hidden");

        let m_donate = ledger.missions.iter().find(|m| m.mission_id == "2001").unwrap();
        assert_eq!(m_donate.donation.as_deref(), Some("1000000"));
        assert_eq!(m_donate.donated, Some(1_000_000));
        assert_eq!(m_donate.squadron_visible, None);

        let m_mat = ledger.missions.iter().find(|m| m.mission_id == "2002").unwrap();
        assert_eq!(m_mat.squadron_visible, Some(true), "replay must never overwrite squadron_visible");
        assert_eq!(m_mat.materials_reward.len(), 1);
        assert_eq!(
            m_mat.materials_reward[0].localised_name.as_deref(),
            Some("Classified Scan Databanks")
        );
        assert_eq!(
            m_mat.materials_reward[0].category_localised.as_deref(),
            Some("Encoded")
        );
        assert_eq!(m_mat.materials_reward[0].count, 12);
        assert_eq!(m_mat.commodity_reward.len(), 1);
        assert_eq!(m_mat.commodity_reward[0].count, 4);

        let m_pax = ledger.active_missions.iter().find(|m| m.mission_id == "2003").unwrap();
        assert_eq!(m_pax.passenger_mission, Some(true));
        let m_std = ledger.active_missions.iter().find(|m| m.mission_id == "2004").unwrap();
        assert_eq!(m_std.passenger_mission, None);

        // Summary totals match stored rows.
        assert_eq!(ledger.summary.active_count, 2);
        assert_eq!(ledger.summary.completed_count, 2);
        assert_eq!(ledger.summary.failed_count, 0);
        assert_eq!(ledger.summary.abandoned_count, 0);
        assert_eq!(ledger.summary.total_reward_credits, 150_000);
        assert_eq!(ledger.summary.total_donated_credits, 1_000_000);

        // Status filter returns only requested status.
        let only_complete = db::mission_ledger(
            &conn,
            &db::MissionLedgerFilter {
                window: Some("all".into()),
                status: Some("complete".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(only_complete.missions.len(), 2);
        assert!(only_complete.missions.iter().all(|m| m.status == "complete"));

        // Local visibility toggles persist cleanly.
        db::set_missions_master_visible(&conn, true).unwrap();
        db::set_mission_squadron_visible(&conn, "2001", true).unwrap();
        let after = db::mission_ledger(&conn, &all_filter()).unwrap();
        assert!(after.squadron_visible_master);
        assert_eq!(
            after.missions.iter().find(|m| m.mission_id == "2001").unwrap().squadron_visible,
            Some(true)
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
