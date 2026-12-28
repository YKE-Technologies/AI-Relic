//! Plan 49: Live Cockpit & Incident Log (journal side).
//!
//! Parses 'HeatWarning', 'HeatDamage', 'ShieldState', 'HullDamage', 'UnderAttack',
//! 'SystemsShutdown', 'DockingDenied', 'Died' and 'Resurrect' into 'cockpit_incidents'.
//! Location on the live path comes from pilot_state (read only).
//!
//! The backfill replays every journal on disk with its own location tracker and writes the
//! incident tables and the incident backfill flag only. It never touches journal_cursor,
//! pilot_state, finance, or tables owned by other plans.

use crate::db::{self, IncidentLocation};
use crate::journal::models::PilotState;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;
use std::path::Path;

pub fn is_incident_event(name: &str) -> bool {
    matches!(
        name,
        "HeatWarning"
            | "HeatDamage"
            | "ShieldState"
            | "HullDamage"
            | "UnderAttack"
            | "SystemsShutdown"
            | "DockingDenied"
            | "Died"
            | "Resurrect"
    )
}

fn location_from_pilot(pilot: &PilotState) -> IncidentLocation {
    IncidentLocation {
        system_name: pilot.current_system.clone(),
        body_name: pilot.current_body_name.clone(),
        station_name: if pilot.docked {
            pilot.docked_station.clone()
        } else {
            None
        },
    }
}

/// Live ingest hook. Returns true when an incident row was inserted or a burst count grew.
pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    if !is_incident_event(event_name) {
        return Ok(false);
    }
    db::ensure_incidents_schema(conn)?;
    let loc = location_from_pilot(pilot);
    db::record_incident(conn, event_name, ev, ts, &loc)
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

fn str_field(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Mirrors how parser.rs updates pilot_state location, without writing pilot_state.
fn track_location(loc: &mut IncidentLocation, event_name: &str, ev: &Value) {
    match event_name {
        "Location" | "FSDJump" => {
            if let Some(sys) = str_field(ev, "StarSystem") {
                loc.system_name = Some(sys);
            }
            if let Some(body) = str_field(ev, "Body") {
                loc.body_name = Some(body);
            }
            if let Some(docked) = ev.get("Docked").and_then(Value::as_bool) {
                if !docked {
                    loc.station_name = None;
                }
            }
            if let Some(st) = str_field(ev, "StationName") {
                loc.station_name = Some(st);
            }
        }
        "SupercruiseExit" | "ApproachBody" => {
            if let Some(body) = str_field(ev, "Body") {
                loc.body_name = Some(body);
            }
        }
        "Docked" => {
            if let Some(sys) = str_field(ev, "StarSystem") {
                loc.system_name = Some(sys);
            }
            loc.station_name = Some(
                str_field(ev, "StationName").unwrap_or_else(|| "Unknown Station".to_string()),
            );
        }
        "Undocked" => {
            loc.station_name = None;
        }
        _ => {}
    }
}

pub fn is_location_event(name: &str) -> bool {
    matches!(
        name,
        "Location" | "FSDJump" | "CarrierJump" | "SupercruiseExit" | "ApproachBody" | "Docked" | "Undocked"
    )
}

pub fn track_location_pub(loc: &mut IncidentLocation, event_name: &str, ev: &Value) {
    track_location(loc, event_name, ev);
}

/// Rebuilds the incident log from every journal on disk. Returns the number of incident rows.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_incidents_schema(conn)?;
    if dir.exists() {
        db::reset_incidents(conn)?;
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        let mut loc = IncidentLocation::default();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin incidents backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_incident_event(ev_name) || is_location_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                if is_incident_event(ev_name) {
                                    let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                    if !ts.is_empty() {
                                        db::record_incident(&tx, ev_name, &ev, ts, &loc)?;
                                    }
                                }
                                track_location(&mut loc, ev_name, &ev);
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit incidents backfill tx: {e}"))?;
        }
    }
    db::set_setting_bool(conn, db::INCIDENTS_BACKFILL_KEY, true)?;
    db::count_incidents(conn)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::INCIDENTS_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    if !dir.exists() {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use crate::journal::parser::ingest_directory;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_incidents_schema(&conn).unwrap();
        db::set_setting_bool(&conn, db::INCIDENTS_BACKFILL_KEY, true).unwrap();
        conn
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("relic_incidents_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    const LOCATION: &str = r#"{ "timestamp":"2026-12-18T16:00:00Z", "event":"Location", "Docked":false, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "Body":"HIP 88323 A", "BodyID":1 }"#;
    const DENIED_HOSTILE: &str = r#"{ "timestamp":"2026-12-18T16:35:54Z", "event":"DockingDenied", "Reason":"Hostile", "MarketID":3954568706, "StationName":"Orbital Construction Site: North Terminal", "StationType":"SpaceConstructionDepot" }"#;
    const ATTACK_1: &str = r#"{ "timestamp":"2026-12-18T16:35:55Z", "event":"UnderAttack", "Target":"You" }"#;
    const SHIELDS_DOWN: &str = r#"{ "timestamp":"2026-12-18T16:35:58Z", "event":"ShieldState", "ShieldsUp":false }"#;
    const HULL_1: &str = r#"{ "timestamp":"2026-12-18T16:35:59Z", "event":"HullDamage", "Health":0.736555, "PlayerPilot":true, "Fighter":false }"#;
    const HULL_2: &str = r#"{ "timestamp":"2026-12-18T16:35:59Z", "event":"HullDamage", "Health":0.526738, "PlayerPilot":true, "Fighter":false }"#;
    const DIED: &str = r#"{ "timestamp":"2026-12-18T16:35:59Z", "event":"Died", "KillerShip":"outpost_weaponsplatform_depot" }"#;
    const RESURRECT: &str = r#"{ "timestamp":"2026-12-18T16:36:49Z", "event":"Resurrect", "Option":"rebuy", "Cost":2902999, "Bankrupt":false }"#;
    const HEAT_1: &str = r#"{ "timestamp":"2026-12-18T16:39:09Z", "event":"HeatWarning" }"#;
    const HEAT_2: &str = r#"{ "timestamp":"2026-12-18T16:39:20Z", "event":"HeatWarning" }"#;
    const HEAT_3: &str = r#"{ "timestamp":"2026-12-18T16:39:39Z", "event":"HeatWarning" }"#;
    const HEAT_LATE: &str = r#"{ "timestamp":"2026-12-18T16:44:05Z", "event":"HeatWarning" }"#;
    const HEAT_DAMAGE: &str = r#"{ "timestamp":"2026-12-15T22:01:52Z", "event":"HeatDamage" }"#;
    const SHUTDOWN: &str = r#"{ "timestamp":"2026-12-13T07:17:50Z", "event":"SystemsShutdown" }"#;
    const DENIED_DISTANCE: &str = r#"{ "timestamp":"2026-12-15T23:48:35Z", "event":"DockingDenied", "Reason":"Distance", "MarketID":4249691395, "StationName":"Shore Refinery", "StationType":"CraterOutpost" }"#;
    const SHIELDS_UP: &str = r#"{ "timestamp":"2026-12-14T11:28:09Z", "event":"ShieldState", "ShieldsUp":true }"#;
    const SRV_HULL: &str = r#"{ "timestamp":"2026-12-21T10:00:00Z", "event":"HullDamage", "Health":0.5, "PlayerPilot":false, "Fighter":false }"#;

    fn all_lines() -> Vec<&'static str> {
        vec![
            LOCATION,
            DENIED_HOSTILE,
            ATTACK_1,
            SHIELDS_DOWN,
            HULL_1,
            HULL_2,
            DIED,
            RESURRECT,
            HEAT_1,
            HEAT_2,
            HEAT_3,
            HEAT_LATE,
            HEAT_DAMAGE,
            SHUTDOWN,
            DENIED_DISTANCE,
            SHIELDS_UP,
            SRV_HULL,
        ]
    }

    #[test]
    fn incident_events_store_kind_detail_and_location() {
        let dir = temp_dir("live");
        fs::write(
            dir.join("Journal.2026-12-18T160000.01.log"),
            all_lines().join("\n") + "\n",
        )
        .unwrap();
        let conn = test_conn();
        ingest_directory(&conn, &dir).unwrap();

        let feed = db::list_incidents(&conn, None, None, true, None).unwrap();
        let kinds: Vec<&str> = feed.incidents.iter().map(|r| r.kind.as_str()).collect();
        for k in [
            "docking_denied",
            "under_attack",
            "shields_down",
            "hull_damage",
            "died",
            "resurrect",
            "heat_warning",
            "heat_damage",
            "systems_shutdown",
            "shields_up",
        ] {
            assert!(kinds.contains(&k), "missing {k}");
        }

        let died = feed.incidents.iter().find(|r| r.kind == "died").unwrap();
        assert_eq!(died.system_name.as_deref(), Some("HIP 88323"));
        assert_eq!(died.body_name.as_deref(), Some("HIP 88323 A"));
        assert_eq!(died.severity, "high");
        assert_eq!(
            died.detail.get("killerShip").and_then(Value::as_str),
            Some("outpost_weaponsplatform_depot")
        );

        let denied = feed
            .incidents
            .iter()
            .find(|r| r.kind == "docking_denied" && r.detail.get("reason").and_then(Value::as_str) == Some("Hostile"))
            .unwrap();
        assert_eq!(
            denied.station_name.as_deref(),
            Some("Orbital Construction Site: North Terminal")
        );

        let resurrect = feed.incidents.iter().find(|r| r.kind == "resurrect").unwrap();
        assert_eq!(resurrect.detail.get("cost").and_then(Value::as_i64), Some(2902999));

        let srv = feed
            .incidents
            .iter()
            .find(|r| r.kind == "hull_damage" && r.timestamp == "2026-12-21T10:00:00Z")
            .unwrap();
        assert_eq!(srv.detail.get("source").and_then(Value::as_str), Some("srv"));

        // Two hull hits in the same second with different health are both kept.
        let hull_same_second = feed
            .incidents
            .iter()
            .filter(|r| r.kind == "hull_damage" && r.timestamp == "2026-12-18T16:35:59Z")
            .count();
        assert_eq!(hull_same_second, 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn heat_warning_bursts_collapse_within_sixty_seconds() {
        let dir = temp_dir("burst");
        fs::write(
            dir.join("Journal.2026-12-18T160000.01.log"),
            all_lines().join("\n") + "\n",
        )
        .unwrap();
        let conn = test_conn();
        ingest_directory(&conn, &dir).unwrap();

        let feed = db::list_incidents(&conn, None, Some("heat_warning"), true, None).unwrap();
        // 16:39:09, :20, :39 collapse (gaps 11s and 19s); 16:44:05 is 266s later, new row.
        assert_eq!(feed.incidents.len(), 2);
        let burst = feed
            .incidents
            .iter()
            .find(|r| r.timestamp == "2026-12-18T16:39:09Z")
            .unwrap();
        assert_eq!(burst.repeat_count, 3);
        assert_eq!(burst.last_timestamp, "2026-12-18T16:39:39Z");
        let later = feed
            .incidents
            .iter()
            .find(|r| r.timestamp == "2026-12-18T16:44:05Z")
            .unwrap();
        assert_eq!(later.repeat_count, 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn distance_denials_and_shields_restored_are_hidden_by_default() {
        let dir = temp_dir("low");
        fs::write(
            dir.join("Journal.2026-12-18T160000.01.log"),
            all_lines().join("\n") + "\n",
        )
        .unwrap();
        let conn = test_conn();
        ingest_directory(&conn, &dir).unwrap();

        let shown = db::list_incidents(&conn, None, None, false, None).unwrap();
        assert!(shown.hidden_low_priority >= 2);
        assert!(shown.incidents.iter().all(|r| !r.low_priority));
        assert!(shown
            .incidents
            .iter()
            .any(|r| r.kind == "docking_denied" && r.detail.get("reason").and_then(Value::as_str) == Some("Hostile")));

        let all = db::list_incidents(&conn, None, None, true, None).unwrap();
        assert_eq!(all.hidden_low_priority, 0);
        assert!(all.incidents.iter().any(|r| r.low_priority && r.kind == "shields_up"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backfill_reproduces_live_rows_and_replays_do_not_double_count() {
        let dir = temp_dir("backfill");
        fs::write(
            dir.join("Journal.2026-12-18T160000.01.log"),
            all_lines().join("\n") + "\n",
        )
        .unwrap();

        let live = test_conn();
        ingest_directory(&live, &dir).unwrap();
        let before = db::list_incidents(&live, None, None, true, None).unwrap();
        let rows_before = count(&live, "SELECT COUNT(*) FROM cockpit_incidents");
        let burst_before = count(
            &live,
            "SELECT COALESCE(SUM(repeat_count), 0) FROM cockpit_incidents WHERE kind = 'heat_warning'",
        );
        assert_eq!(burst_before, 4);
        let cursor_before = count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor");
        let pilot_before = count(&live, "SELECT COUNT(*) FROM pilot_state");

        let rebuilt = backfill_history(&live, &dir).unwrap();
        assert_eq!(rebuilt as i64, rows_before);
        backfill_history(&live, &dir).unwrap();
        let after = db::list_incidents(&live, None, None, true, None).unwrap();
        assert_eq!(after.incidents.len(), before.incidents.len());
        for (a, b) in after.incidents.iter().zip(before.incidents.iter()) {
            assert_eq!(a.timestamp, b.timestamp);
            assert_eq!(a.kind, b.kind);
            assert_eq!(a.repeat_count, b.repeat_count);
            assert_eq!(a.system_name, b.system_name);
            assert_eq!(a.body_name, b.body_name);
            assert_eq!(a.station_name, b.station_name);
            assert_eq!(a.detail, b.detail);
        }
        assert_eq!(
            count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor"),
            cursor_before
        );
        assert_eq!(count(&live, "SELECT COUNT(*) FROM pilot_state"), pilot_before);

        // Cursor reset replay through live ingest stays idempotent, counts included.
        live.execute("DELETE FROM journal_cursor", []).unwrap();
        ingest_directory(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM cockpit_incidents"), rows_before);
        assert_eq!(
            count(
                &live,
                "SELECT COALESCE(SUM(repeat_count), 0) FROM cockpit_incidents WHERE kind = 'heat_warning'"
            ),
            4
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
