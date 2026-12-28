//! Plan 41: Global NPC Ship Encounter Registry — journal capture.
//!
//! Parses ShipTargeted (NPC pilots only), collapses scan stages and rapid
//! re-targets into one encounter, and optionally enriches encounters from
//! Bounty and NPC ReceiveText lines. Real player CMDRs, multicrew members and
//! unknown token formats are never written (fail closed).

use crate::db::{self, NpcEncounter};
use crate::journal::models::PilotState;
use chrono::{DateTime, Duration, Utc};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PilotClass {
    NamedNpc,
    RoleNpc,
    Player,
    Unknown,
}

/// Strict NPC-only classifier on the raw PilotName token. Fails closed.
pub fn classify_pilot(token: Option<&str>, localised: Option<&str>) -> PilotClass {
    let Some(token) = token.map(str::trim).filter(|t| !t.is_empty()) else {
        return PilotClass::Unknown;
    };
    let lower = token.to_ascii_lowercase();
    if lower.contains("cmdr_decorate") {
        return PilotClass::Player;
    }
    if let Some(loc) = localised {
        let l = loc.trim().to_ascii_lowercase();
        if l.starts_with("cmdr ") || l.starts_with("crew cmdr") || l == "cmdr" {
            return PilotClass::Player;
        }
    }
    if lower.starts_with("$npc_name_decorate:") {
        return PilotClass::NamedNpc;
    }
    if lower.starts_with("$shipname_") {
        return PilotClass::RoleNpc;
    }
    PilotClass::Unknown
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PendingTarget {
    ship: Option<String>,
    ship_localised: Option<String>,
    faction: Option<String>,
    legal_status: Option<String>,
    max_stage: i64,
    first_seen_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct OpenEncounter {
    encounter_id: String,
    pilot_name_token: String,
    ship: Option<String>,
    faction: Option<String>,
    last_seen_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct CaptureState {
    pending: Option<PendingTarget>,
    open: Option<OpenEncounter>,
    /// Timestamp of the most recent FSDJump; sightings before it never merge
    /// with sightings after it (a system change ends the cooldown window).
    last_jump_at: Option<String>,
}

const STATE_KEY: &str = "npc_registry_capture_state";

thread_local! {
    static CURRENT_FILE: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// Records which journal file is being ingested so encounters keep a source label.
pub fn set_current_journal_file(name: Option<&str>) {
    CURRENT_FILE.with(|c| *c.borrow_mut() = name.map(str::to_string));
}

/// Plan 52 F-07: RAII guard ensuring `CURRENT_FILE` always resets to `None` on scope exit or error.
pub struct CurrentFileGuard;

impl CurrentFileGuard {
    pub fn set(name: &str) -> Self {
        set_current_journal_file(Some(name));
        Self
    }
}

impl Drop for CurrentFileGuard {
    fn drop(&mut self) {
        set_current_journal_file(None);
    }
}

pub fn is_backfill_event(name: &str) -> bool {
    matches!(
        name,
        "Commander"
            | "LoadGame"
            | "Location"
            | "FSDJump"
            | "Docked"
            | "Undocked"
            | "SupercruiseExit"
            | "ApproachBody"
            | "ShipTargeted"
            | "Bounty"
            | "ReceiveText"
    )
}

pub fn reset_capture_state(conn: &Connection) {
    save_state(conn, &CaptureState::default());
}

pub fn replay_line_for_backfill_pub(
    conn: &Connection,
    ev: &Value,
    pilot: &mut PilotState,
) -> Result<(), String> {
    replay_line_for_backfill(conn, ev, pilot)
}

fn current_journal_file() -> Option<String> {
    CURRENT_FILE.with(|c| c.borrow().clone())
}

fn load_state(conn: &Connection) -> CaptureState {
    db::get_setting_str(conn, STATE_KEY)
        .and_then(|raw| serde_json::from_str::<CaptureState>(&raw).ok())
        .unwrap_or_default()
}

fn save_state(conn: &Connection, state: &CaptureState) {
    if let Ok(encoded) = serde_json::to_string(state) {
        let _ = db::set_setting_str(conn, STATE_KEY, &encoded);
    }
}

fn parse_ts(ts: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(ts)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}

fn str_field(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn encounter_id(
    observer: &str,
    npc_key: &str,
    system_address: Option<i64>,
    first_seen_at: &str,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(observer.to_lowercase().as_bytes());
    hasher.update(b"|");
    hasher.update(npc_key.as_bytes());
    hasher.update(b"|");
    hasher.update(system_address.map(|a| a.to_string()).unwrap_or_default().as_bytes());
    hasher.update(b"|");
    hasher.update(first_seen_at.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(32);
    for b in digest.iter().take(16) {
        hex.push_str(&format!("{b:02x}"));
    }
    format!("npc-{hex}")
}

fn initial_sync_state(conn: &Connection) -> &'static str {
    let local_only = db::get_setting_bool(conn, "local_only_mode").unwrap_or(false);
    if local_only || !db::npc_share_enabled(conn) {
        "held"
    } else {
        "pending"
    }
}

/// Entry point from the journal parser. Errors are swallowed by the caller so a
/// registry problem never blocks normal journal ingest.
pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<(), String> {
    match event_name {
        "ShipTargeted" => handle_ship_targeted(conn, ev, pilot, ts),
        "Bounty" => handle_bounty(conn, ev, ts),
        "ReceiveText" => handle_receive_text(conn, ev, ts),
        "FSDJump" => {
            let mut state = load_state(conn);
            state.pending = None;
            state.open = None;
            state.last_jump_at = Some(ts.to_string());
            save_state(conn, &state);
            Ok(())
        }
        "LoadGame" => {
            let mut state = load_state(conn);
            state.pending = None;
            state.open = None;
            save_state(conn, &state);
            Ok(())
        }
        _ => Ok(()),
    }
}

fn handle_ship_targeted(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<(), String> {
    let mut state = load_state(conn);
    let locked = ev
        .get("TargetLocked")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !locked {
        state.pending = None;
        save_state(conn, &state);
        return Ok(());
    }
    let stage = ev.get("ScanStage").and_then(Value::as_i64).unwrap_or(0);
    let token = str_field(ev, "PilotName");

    // Stages 0-2 (or any line without a pilot token) only enrich the pending target.
    if stage < 3 || token.is_none() {
        let mut pending = state.pending.take().unwrap_or(PendingTarget {
            first_seen_at: ts.to_string(),
            ..Default::default()
        });
        let ship = str_field(ev, "Ship");
        if pending.ship.is_some() && ship.is_some() && pending.ship != ship {
            // Target switched without an unlock line: start a fresh pending target.
            pending = PendingTarget {
                first_seen_at: ts.to_string(),
                ..Default::default()
            };
        }
        if ship.is_some() {
            pending.ship = ship;
        }
        if let Some(s) = str_field(ev, "Ship_Localised") {
            pending.ship_localised = Some(s);
        }
        if let Some(f) = str_field(ev, "Faction") {
            pending.faction = Some(f);
        }
        if let Some(l) = str_field(ev, "LegalStatus") {
            pending.legal_status = Some(l);
        }
        pending.max_stage = pending.max_stage.max(stage);
        state.pending = Some(pending);
        save_state(conn, &state);
        return Ok(());
    }

    let token = token.unwrap_or_default();
    let localised = str_field(ev, "PilotName_Localised");
    let class = classify_pilot(Some(&token), localised.as_deref());
    let pending = state.pending.take();
    match class {
        PilotClass::Player => {
            save_state(conn, &state);
            return Ok(());
        }
        PilotClass::Unknown => {
            db::increment_unknown_token_count(conn);
            save_state(conn, &state);
            return Ok(());
        }
        PilotClass::RoleNpc if !db::npc_include_role_npcs(conn) => {
            save_state(conn, &state);
            return Ok(());
        }
        _ => {}
    }

    let ship = str_field(ev, "Ship").or_else(|| pending.as_ref().and_then(|p| p.ship.clone()));
    let ship_localised = str_field(ev, "Ship_Localised")
        .or_else(|| pending.as_ref().and_then(|p| p.ship_localised.clone()));
    let faction =
        str_field(ev, "Faction").or_else(|| pending.as_ref().and_then(|p| p.faction.clone()));
    let legal_status = str_field(ev, "LegalStatus")
        .or_else(|| pending.as_ref().and_then(|p| p.legal_status.clone()));
    let pilot_rank = str_field(ev, "PilotRank");
    let bounty = ev.get("GlobalBounty").and_then(Value::as_i64).unwrap_or(0);
    let npc_kind = if class == PilotClass::RoleNpc {
        "role_npc"
    } else {
        "named_npc"
    };
    let npc_name = localised.clone().unwrap_or_else(|| token.clone());
    let npc_key = if class == PilotClass::RoleNpc {
        format!(
            "{}|{}|{}",
            token,
            npc_name,
            ship.clone().unwrap_or_default().to_ascii_lowercase()
        )
    } else {
        format!("{token}|{npc_name}")
    };

    let observer_cmdr = pilot
        .cmdr_name
        .clone()
        .filter(|c| !c.trim().is_empty())
        .unwrap_or_else(|| "Unknown CMDR".to_string());
    let observer_user_id = crate::auth::discord_ytec::load_session().map(|s| s.user_id);
    let system_address = pilot.current_system_address;
    let cooldown = Duration::minutes(db::npc_cooldown_min(conn));
    let window_start = parse_ts(ts)
        .map(|t| (t - cooldown).to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_else(|| ts.to_string());
    let window_start = match &state.last_jump_at {
        Some(jump) if *jump > window_start => jump.clone(),
        _ => window_start,
    };

    let sync_state = initial_sync_state(conn);
    let existing = db::find_mergeable_encounter(
        conn,
        &observer_cmdr,
        &npc_key,
        system_address,
        &window_start,
        ts,
    )?;

    let encounter_id_used = if let Some(prev) = existing {
        // Exact replay of an already-recorded sighting (e.g. backfill after live
        // ingest) must not inflate scan_count.
        if prev.last_seen_at != ts {
            db::merge_npc_encounter(
                conn,
                &prev.encounter_id,
                ts,
                stage,
                pilot_rank.as_deref(),
                faction.as_deref(),
                legal_status.as_deref(),
                bounty,
                ship_localised.as_deref(),
                sync_state,
            )?;
        }
        prev.encounter_id
    } else {
        let id = encounter_id(&observer_cmdr, &npc_key, system_address, ts);
        let row = NpcEncounter {
            encounter_id: id.clone(),
            npc_key: npc_key.clone(),
            npc_kind: npc_kind.to_string(),
            pilot_name_token: token.clone(),
            npc_name,
            pilot_rank,
            ship: ship.clone(),
            ship_localised,
            faction: faction.clone(),
            legal_status,
            bounty,
            max_scan_stage: stage,
            scan_count: 1,
            observer_user_id,
            observer_cmdr,
            system_name: pilot.current_system.clone(),
            system_address,
            body_name: pilot.current_body_name.clone(),
            body_id: pilot.current_body_id,
            station_name: if pilot.docked {
                pilot.docked_station.clone()
            } else {
                None
            },
            first_seen_at: ts.to_string(),
            last_seen_at: ts.to_string(),
            outcome: None,
            bounty_reward: None,
            comms_lines: Vec::new(),
            source: "local".to_string(),
            sync_state: sync_state.to_string(),
            killed_commander_count: None,
            killed_commander_at: Vec::new(),
        };
        let file = current_journal_file();
        db::insert_npc_encounter(conn, &row, file.as_deref())?;
        id
    };

    state.open = Some(OpenEncounter {
        encounter_id: encounter_id_used,
        pilot_name_token: token,
        ship,
        faction,
        last_seen_at: ts.to_string(),
    });
    save_state(conn, &state);
    Ok(())
}

fn within_minutes(earlier: &str, later: &str, minutes: i64) -> bool {
    match (parse_ts(earlier), parse_ts(later)) {
        (Some(a), Some(b)) => b >= a && b - a <= Duration::minutes(minutes),
        _ => false,
    }
}

fn handle_bounty(conn: &Connection, ev: &Value, ts: &str) -> Result<(), String> {
    let target = str_field(ev, "Target").map(|s| s.to_ascii_lowercase());
    let victim_faction = str_field(ev, "VictimFaction");
    let Some(target) = target else { return Ok(()) };
    let cooldown = db::npc_cooldown_min(conn);
    let candidates: Vec<NpcEncounter> = db::recent_local_encounters_since(conn, "0")?
        .into_iter()
        .filter(|e| within_minutes(&e.last_seen_at, ts, cooldown))
        .filter(|e| {
            e.ship
                .as_deref()
                .map(|s| s.eq_ignore_ascii_case(&target))
                .unwrap_or(false)
        })
        .filter(|e| match (&victim_faction, &e.faction) {
            (Some(v), Some(f)) => v.eq_ignore_ascii_case(f),
            (None, _) => true,
            (Some(_), None) => false,
        })
        .collect();
    // Ambiguous matches leave every encounter unchanged.
    if candidates.len() == 1 {
        let reward = ev.get("TotalReward").and_then(Value::as_i64);
        db::mark_encounter_killed(conn, &candidates[0].encounter_id, reward)?;
    }
    Ok(())
}

fn handle_receive_text(conn: &Connection, ev: &Value, ts: &str) -> Result<(), String> {
    let channel = str_field(ev, "Channel").unwrap_or_default();
    if channel != "npc" {
        return Ok(());
    }
    let Some(from) = str_field(ev, "From") else {
        return Ok(());
    };
    if classify_pilot(Some(&from), str_field(ev, "From_Localised").as_deref()) == PilotClass::Player
    {
        return Ok(());
    }
    let Some(line) = str_field(ev, "Message_Localised").or_else(|| str_field(ev, "Message")) else {
        return Ok(());
    };
    if line.starts_with('$') {
        return Ok(());
    }
    if let Some(enc) = db::latest_local_encounter_for_token(conn, &from)? {
        if within_minutes(&enc.last_seen_at, ts, 2) || within_minutes(&enc.first_seen_at, ts, 2) {
            db::append_comms_line(conn, &enc.encounter_id, &line)?;
        }
    }
    Ok(())
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Applies only the events needed to rebuild location context plus the NPC
/// encounter events. Used by the one-time history backfill.
fn replay_line_for_backfill(
    conn: &Connection,
    ev: &Value,
    pilot: &mut PilotState,
) -> Result<(), String> {
    let Some(event_name) = ev.get("event").and_then(Value::as_str) else {
        return Ok(());
    };
    let ts = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    match event_name {
        "Commander" => {
            if let Some(n) = str_field(ev, "Name") {
                pilot.cmdr_name = Some(n);
            }
        }
        "LoadGame" => {
            if let Some(c) = str_field(ev, "Commander") {
                pilot.cmdr_name = Some(c);
            }
            handle_event(conn, "LoadGame", ev, pilot, &ts)?;
        }
        "Location" | "FSDJump" | "Docked" => {
            if let Some(s) = str_field(ev, "StarSystem") {
                pilot.current_system = Some(s);
            }
            if let Some(a) = ev.get("SystemAddress").and_then(Value::as_i64) {
                pilot.current_system_address = Some(a);
            }
            if let Some(b) = str_field(ev, "Body") {
                pilot.current_body_name = Some(b);
            }
            if let Some(b) = ev.get("BodyID").and_then(Value::as_i64) {
                pilot.current_body_id = Some(b);
            }
            if event_name == "Docked" {
                pilot.docked = true;
                pilot.docked_station = str_field(ev, "StationName");
            } else if let Some(d) = ev.get("Docked").and_then(Value::as_bool) {
                pilot.docked = d;
                if d {
                    if let Some(st) = str_field(ev, "StationName") {
                        pilot.docked_station = Some(st);
                    }
                } else {
                    pilot.docked_station = None;
                }
            }
            if event_name == "FSDJump" {
                handle_event(conn, "FSDJump", ev, pilot, &ts)?;
            }
        }
        "Undocked" => {
            pilot.docked = false;
            pilot.docked_station = None;
        }
        "SupercruiseExit" | "ApproachBody" => {
            if let Some(b) = str_field(ev, "Body") {
                pilot.current_body_name = Some(b);
            }
            if let Some(b) = ev.get("BodyID").and_then(Value::as_i64) {
                pilot.current_body_id = Some(b);
            }
        }
        "ShipTargeted" | "Bounty" | "ReceiveText" => {
            handle_event(conn, event_name, ev, pilot, &ts)?;
        }
        _ => {}
    }
    Ok(())
}

/// One-time history backfill (D6): reads every journal from byte 0 into the
/// encounter tables only. Never touches journal_cursor or pilot_state.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if !dir.exists() {
        return Ok(0);
    }
    let mut files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_journal_log(n))
        .collect();
    files.sort();

    use std::io::{BufRead, BufReader};
    let mut pilot = PilotState::default();
    save_state(conn, &CaptureState::default());
    let before = count_rows(conn);
    for name in files {
        let Ok(file) = fs::File::open(dir.join(&name)) else {
            continue;
        };
        let _file_guard = CurrentFileGuard::set(&name);
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| format!("begin npc backfill tx: {e}"))?;
        let mut reader = BufReader::new(file);
        let mut line = String::new();
        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                    if is_backfill_event(ev_name) {
                        if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                            replay_line_for_backfill(&tx, &ev, &mut pilot)?;
                        }
                    }
                }
            }
            line.clear();
        }
        tx.commit().map_err(|e| format!("commit npc backfill tx: {e}"))?;
    }
    save_state(conn, &CaptureState::default());
    db::set_setting_bool(conn, db::NPC_BACKFILL_KEY, true)?;
    let after = count_rows(conn);
    Ok(after.saturating_sub(before) as usize)
}

fn count_rows(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM npc_encounters", [], |r| r.get(0))
        .unwrap_or(0)
}

/// Runs the backfill once, the first time the registry is opened or journals ingest.
pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::NPC_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    fn pilot_in(system: &str, address: i64) -> PilotState {
        PilotState {
            cmdr_name: Some("Dylan".to_string()),
            current_system: Some(system.to_string()),
            current_system_address: Some(address),
            ..Default::default()
        }
    }

    fn feed(conn: &Connection, pilot: &PilotState, line: &str) {
        let ev: Value = serde_json::from_str(line).unwrap();
        let name = ev.get("event").and_then(Value::as_str).unwrap().to_string();
        let ts = ev.get("timestamp").and_then(Value::as_str).unwrap().to_string();
        handle_event(conn, &name, &ev, pilot, &ts).unwrap();
    }

    fn rows(conn: &Connection) -> Vec<(String, i64, String)> {
        let mut stmt = conn
            .prepare("SELECT npc_name, scan_count, npc_kind FROM npc_encounters ORDER BY first_seen_at")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn classifier_accepts_named_npcs_and_rejects_players_and_unknowns() {
        assert_eq!(
            classify_pilot(Some("$npc_name_decorate:#name=Shane Newton;"), Some("Shane Newton")),
            PilotClass::NamedNpc
        );
        assert_eq!(
            classify_pilot(Some("$ShipName_Police_Independent;"), Some("System Authority Vessel")),
            PilotClass::RoleNpc
        );
        assert_eq!(
            classify_pilot(Some("$cmdr_decorate:#name=SomePlayer;"), Some("SomePlayer")),
            PilotClass::Player
        );
        assert_eq!(
            classify_pilot(
                Some("$RolePanel2_crew; $cmdr_decorate:#name=WingMate;"),
                Some("Crew CMDR WingMate")
            ),
            PilotClass::Player
        );
        assert_eq!(
            classify_pilot(Some("$npc_name_decorate:#name=Odd;"), Some("CMDR Odd")),
            PilotClass::Player
        );
        assert_eq!(classify_pilot(Some("Plain Name"), Some("Plain Name")), PilotClass::Unknown);
        assert_eq!(classify_pilot(Some("$Future_token;"), None), PilotClass::Unknown);
        assert_eq!(classify_pilot(None, None), PilotClass::Unknown);
        assert_eq!(classify_pilot(Some("   "), None), PilotClass::Unknown);
    }

    #[test]
    fn players_stage_two_and_unlocks_never_write_rows() {
        let conn = test_conn();
        let pilot = pilot_in("HIP 88323", 560182888811);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:19:50Z","event":"ShipTargeted","TargetLocked":true,"Ship":"panthermkii","ScanStage":2,"Faction":"X"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:19:55Z","event":"ShipTargeted","TargetLocked":true,"Ship":"panthermkii","ScanStage":3,"PilotName":"$cmdr_decorate:#name=RealGuy;","PilotName_Localised":"RealGuy","PilotRank":"Elite"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:20:10Z","event":"ShipTargeted","TargetLocked":true,"Ship":"orca","ScanStage":3,"PilotName":"$RolePanel2_crew; $cmdr_decorate:#name=CrewGuy;","PilotName_Localised":"Crew CMDR CrewGuy"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:20:20Z","event":"ShipTargeted","TargetLocked":true,"Ship":"eagle","ScanStage":2,"PilotName":"$ShipName_Police_Independent;","PilotName_Localised":"System Authority Vessel"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:20:25Z","event":"ShipTargeted","TargetLocked":true,"Ship":"eagle","ScanStage":3,"PilotName":"$Mystery_New_Token;","PilotName_Localised":"Mystery"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:20:30Z","event":"ShipTargeted","TargetLocked":false}"#);
        assert!(rows(&conn).is_empty());
        assert_eq!(db::load_npc_registry_prefs(&conn).unknown_token_count, 1);
    }

    #[test]
    fn named_npc_logged_and_rapid_retarget_collapses_within_cooldown() {
        let conn = test_conn();
        let pilot = pilot_in("HIP 88323", 560182888811);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:19:50Z","event":"ShipTargeted","TargetLocked":true,"Ship":"type9","ScanStage":2,"Faction":"Xenological Protection Agency"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:19:55Z","event":"ShipTargeted","TargetLocked":true,"Ship":"type9","Ship_Localised":"Type-9 Heavy","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Shane Newton;","PilotName_Localised":"Shane Newton","PilotRank":"Competent","Faction":"Xenological Protection Agency","LegalStatus":"Clean","GlobalBounty":0}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:20:18Z","event":"ShipTargeted","TargetLocked":true,"Ship":"type9","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Shane Newton;","PilotName_Localised":"Shane Newton","PilotRank":"Competent"}"#);
        let r = rows(&conn);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].0, "Shane Newton");
        assert_eq!(r[0].1, 2);

        // Same NPC again after the 15-minute cooldown opens a new encounter.
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-28T07:40:00Z","event":"ShipTargeted","TargetLocked":true,"Ship":"type9","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Shane Newton;","PilotName_Localised":"Shane Newton"}"#);
        assert_eq!(rows(&conn).len(), 2);
    }

    #[test]
    fn different_npcs_and_system_change_create_separate_rows() {
        let conn = test_conn();
        let pilot = pilot_in("HIP 88323", 560182888811);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-15T00:13:16Z","event":"ShipTargeted","TargetLocked":true,"Ship":"cobramkiii","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Arch Stanton;","PilotName_Localised":"Arch Stanton"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-15T00:13:25Z","event":"ShipTargeted","TargetLocked":true,"Ship":"empire_eagle","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Paul Groom;","PilotName_Localised":"Paul Groom"}"#);
        assert_eq!(rows(&conn).len(), 2);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-15T00:14:00Z","event":"FSDJump","StarSystem":"Sol"}"#);
        feed(&conn, &pilot, r#"{"timestamp":"2026-12-15T00:14:30Z","event":"ShipTargeted","TargetLocked":true,"Ship":"cobramkiii","ScanStage":3,"PilotName":"$npc_name_decorate:#name=Arch Stanton;","PilotName_Localised":"Arch Stanton"}"#);
        assert_eq!(rows(&conn).len(), 3);
    }

    #[test]
    fn role_npcs_are_off_by_default_and_optional() {
        let conn = test_conn();
        let pilot = pilot_in("HIP 88323", 560182888811);
        let line = r#"{"timestamp":"2026-12-17T01:59:25Z","event":"ShipTargeted","TargetLocked":true,"Ship":"eagle","ScanStage":3,"PilotName":"$ShipName_Police_Independent;","PilotName_Localised":"System Authority Vessel","PilotRank":"Deadly"}"#;
        feed(&conn, &pilot, line);
        assert!(rows(&conn).is_empty());
        db::save_npc_registry_prefs(&conn, None, Some(true), None).unwrap();
        feed(&conn, &pilot, line);
        let r = rows(&conn);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].2, "role_npc");
    }
}
