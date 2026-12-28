//! Plan 59: Squadron/Fleet Carrier jump schedule & countdown from `CarrierJumpRequest`.
//!
//! Verified journal fields only (local-only SQLite, no cAPI or network dependency):
//! - `CarrierJumpRequest`: `CarrierID`, `CarrierType`, `SystemName`, `SystemAddress`,
//!   `Body`, `BodyID`, `DepartureTime`, `timestamp`.
//! - Completion: `CarrierLocation` (and `CarrierJump`) for the same `CarrierID` at or after
//!   `DepartureTime`, or matching destination `SystemAddress`/`BodyID` after the request.
//! - Cancellation: `CarrierJumpCancelled` only when `CarrierID` is present.

use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;

pub const CARRIER_JUMP_BACKFILL_KEY: &str = "carrier_jump_schedule_backfill_v1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CarrierJumpScheduleEntry {
    pub carrier_id: i64,
    pub carrier_type: Option<String>,
    pub destination_system: Option<String>,
    pub destination_system_address: Option<i64>,
    pub destination_body: Option<String>,
    pub destination_body_id: Option<i64>,
    pub requested_at: String,
    pub departure_time: String,
    pub status: String,
    pub completed_at: Option<String>,
}

pub fn is_carrier_jump_event(name: &str) -> bool {
    matches!(
        name,
        "CarrierJumpRequest" | "CarrierLocation" | "CarrierJump" | "CarrierJumpCancelled"
    )
}

pub fn ensure_carrier_jump_schedule_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS carrier_jump_schedule (
            carrier_id INTEGER NOT NULL,
            carrier_type TEXT,
            destination_system TEXT,
            destination_system_address INTEGER,
            destination_body TEXT,
            destination_body_id INTEGER,
            requested_at TEXT NOT NULL,
            departure_time TEXT NOT NULL,
            status TEXT NOT NULL,
            completed_at TEXT,
            PRIMARY KEY (carrier_id, requested_at)
        );
        CREATE INDEX IF NOT EXISTS idx_carrier_jump_schedule_carrier_status
            ON carrier_jump_schedule (carrier_id, status, requested_at DESC);
        "#,
    )
    .map_err(|e| format!("create carrier_jump_schedule schema: {e}"))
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

pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    if !is_carrier_jump_event(event_name) {
        return Ok(false);
    }
    ensure_carrier_jump_schedule_schema(conn)?;

    match event_name {
        "CarrierJumpRequest" => handle_jump_request(conn, ev, ts),
        "CarrierLocation" | "CarrierJump" => handle_jump_completion(conn, ev, ts),
        "CarrierJumpCancelled" => handle_jump_cancelled(conn, ev),
        _ => Ok(false),
    }
}

fn handle_jump_request(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(carrier_id) = ev.get("CarrierID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let Some(departure_time) = ev
        .get("DepartureTime")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Ok(false);
    };
    let requested_at = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(ts);
    if requested_at.is_empty() {
        return Ok(false);
    }

    // Idempotent replay: if (carrier_id, requested_at) already exists, do not duplicate
    // or overwrite a completed/superseded/cancelled status.
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM carrier_jump_schedule WHERE carrier_id = ?1 AND requested_at = ?2",
            params![carrier_id, requested_at],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("check existing carrier_jump_schedule row: {e}"))?;
    if exists.is_some() {
        return Ok(false);
    }

    let carrier_type = ev
        .get("CarrierType")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let dest_system = ev
        .get("SystemName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let dest_system_address = ev.get("SystemAddress").and_then(Value::as_i64);
    let dest_body = ev
        .get("Body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let dest_body_id = ev.get("BodyID").and_then(Value::as_i64);

    // Mark any older scheduled requests for this carrier as superseded.
    conn.execute(
        r#"
        UPDATE carrier_jump_schedule
        SET status = 'superseded'
        WHERE carrier_id = ?1 AND status = 'scheduled' AND requested_at < ?2
        "#,
        params![carrier_id, requested_at],
    )
    .map_err(|e| format!("supersede prior carrier jump requests: {e}"))?;

    // If a newer request already exists (out-of-order replay), record this older one as superseded.
    let newer_exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM carrier_jump_schedule WHERE carrier_id = ?1 AND requested_at > ?2 LIMIT 1",
            params![carrier_id, requested_at],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("check newer carrier_jump_schedule row: {e}"))?;
    let initial_status = if newer_exists.is_some() {
        "superseded"
    } else {
        "scheduled"
    };

    let inserted = conn
        .execute(
            r#"
            INSERT OR IGNORE INTO carrier_jump_schedule (
                carrier_id, carrier_type, destination_system, destination_system_address,
                destination_body, destination_body_id, requested_at, departure_time,
                status, completed_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)
            "#,
            params![
                carrier_id,
                carrier_type,
                dest_system,
                dest_system_address,
                dest_body,
                dest_body_id,
                requested_at,
                departure_time,
                initial_status
            ],
        )
        .map_err(|e| format!("insert carrier_jump_schedule: {e}"))?;

    Ok(inserted > 0)
}

fn handle_jump_completion(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(carrier_id) = ev.get("CarrierID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let event_ts = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(ts);
    if event_ts.is_empty() {
        return Ok(false);
    }

    let scheduled: Option<(String, String, Option<i64>, Option<i64>)> = conn
        .query_row(
            r#"
            SELECT requested_at, departure_time, destination_system_address, destination_body_id
            FROM carrier_jump_schedule
            WHERE carrier_id = ?1 AND status = 'scheduled'
            ORDER BY requested_at DESC
            LIMIT 1
            "#,
            params![carrier_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(|e| format!("query scheduled carrier jump: {e}"))?;

    let Some((requested_at, departure_time, dest_sys_addr, dest_body_id)) = scheduled else {
        return Ok(false);
    };

    let arrival_sys_addr = ev.get("SystemAddress").and_then(Value::as_i64);
    let arrival_body_id = ev.get("BodyID").and_then(Value::as_i64);

    let at_or_after_departure = ts_ge(event_ts, &departure_time);
    let after_request = ts_gt(event_ts, &requested_at);
    let matches_destination = after_request
        && match (dest_sys_addr, arrival_sys_addr, dest_body_id, arrival_body_id) {
            (Some(ds), Some(es), Some(db), Some(eb)) => ds == es && db == eb,
            (Some(ds), Some(es), None, _) => ds == es,
            (None, _, Some(db), Some(eb)) => db == eb,
            _ => false,
        };

    if !at_or_after_departure && !matches_destination {
        return Ok(false);
    }

    let updated = conn
        .execute(
            r#"
            UPDATE carrier_jump_schedule
            SET status = 'completed', completed_at = ?1
            WHERE carrier_id = ?2 AND requested_at = ?3 AND status = 'scheduled'
            "#,
            params![event_ts, carrier_id, requested_at],
        )
        .map_err(|e| format!("complete carrier jump: {e}"))?;

    Ok(updated > 0)
}

fn handle_jump_cancelled(conn: &Connection, ev: &Value) -> Result<bool, String> {
    // Only act if CarrierID is present; do not assume any other unverified fields.
    let Some(carrier_id) = ev.get("CarrierID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let updated = conn
        .execute(
            r#"
            UPDATE carrier_jump_schedule
            SET status = 'cancelled'
            WHERE carrier_id = ?1 AND status = 'scheduled'
            "#,
            params![carrier_id],
        )
        .map_err(|e| format!("cancel carrier jump: {e}"))?;
    Ok(updated > 0)
}

/// Returns the latest `carrier_jump_schedule` row per carrier.
pub fn load_latest_carrier_jump_schedule(
    conn: &Connection,
) -> Result<Vec<CarrierJumpScheduleEntry>, String> {
    ensure_carrier_jump_schedule_schema(conn)?;
    let mut stmt = conn
        .prepare(
            r#"
            SELECT s.carrier_id, s.carrier_type, s.destination_system, s.destination_system_address,
                   s.destination_body, s.destination_body_id, s.requested_at, s.departure_time,
                   s.status, s.completed_at
            FROM carrier_jump_schedule s
            INNER JOIN (
                SELECT carrier_id, MAX(requested_at) AS max_requested_at
                FROM carrier_jump_schedule
                GROUP BY carrier_id
            ) latest
              ON s.carrier_id = latest.carrier_id
             AND s.requested_at = latest.max_requested_at
            ORDER BY s.departure_time DESC
            "#,
        )
        .map_err(|e| format!("prepare load_latest_carrier_jump_schedule: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(CarrierJumpScheduleEntry {
                carrier_id: row.get(0)?,
                carrier_type: row.get(1)?,
                destination_system: row.get(2)?,
                destination_system_address: row.get(3)?,
                destination_body: row.get(4)?,
                destination_body_id: row.get(5)?,
                requested_at: row.get(6)?,
                departure_time: row.get(7)?,
                status: row.get(8)?,
                completed_at: row.get(9)?,
            })
        })
        .map_err(|e| format!("query load_latest_carrier_jump_schedule: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("read carrier_jump_schedule row: {e}"))?);
    }
    Ok(out)
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Replays every `Journal.*.log` on disk for carrier jump events only, without touching
/// `journal_cursor` or `pilot_state`. Returns the number of events processed.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    ensure_carrier_jump_schedule_schema(conn)?;
    let mut processed = 0usize;
    if !dir.exists() {
        return Ok(0);
    }

    let mut files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir for carrier jump backfill: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_journal_log(n))
        .collect();
    files.sort();

    for name in files {
        let Ok(file) = fs::File::open(dir.join(&name)) else {
            continue;
        };
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| format!("begin carrier jump backfill tx ({name}): {e}"))?;
        let mut reader = BufReader::new(file);
        let mut line = String::new();
        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            let trimmed = line.trim();
            if !trimmed.is_empty()
                && (trimmed.contains("\"CarrierJumpRequest\"")
                    || trimmed.contains("\"CarrierLocation\"")
                    || trimmed.contains("\"CarrierJump\"")
                    || trimmed.contains("\"CarrierJumpCancelled\""))
            {
                if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                    if let Some(ev_name) = ev.get("event").and_then(Value::as_str) {
                        if is_carrier_jump_event(ev_name) {
                            let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                            if handle_event(&tx, ev_name, &ev, ts)? {
                                processed += 1;
                            }
                        }
                    }
                }
            }
            line.clear();
        }
        tx.commit()
            .map_err(|e| format!("commit carrier jump backfill tx ({name}): {e}"))?;
    }

    Ok(processed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    const REAL_REQ_1: &str = r#"{ "timestamp":"2026-12-21T16:32:09Z", "event":"CarrierJumpRequest", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "SystemName":"HIP 88323", "Body":"HIP 88323 BC 2", "SystemAddress":560182888811, "BodyID":54, "DepartureTime":"2026-12-21T16:48:10Z" }"#;
    const REAL_LOC_1: &str = r#"{ "timestamp":"2026-12-21T16:48:10Z", "event":"CarrierLocation", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "BodyID":54 }"#;
    const REAL_REQ_2: &str = r#"{ "timestamp":"2026-12-21T18:47:58Z", "event":"CarrierJumpRequest", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "SystemName":"HIP 88323", "Body":"HIP 88323 A 2", "SystemAddress":560182888811, "BodyID":6, "DepartureTime":"2026-12-21T19:03:10Z" }"#;
    const REAL_LOC_2: &str = r#"{ "timestamp":"2026-12-21T19:03:10Z", "event":"CarrierLocation", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "BodyID":6 }"#;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    fn count_rows(conn: &Connection) -> i64 {
        conn.query_row("SELECT COUNT(*) FROM carrier_jump_schedule", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn real_payloads_and_completion_at_departure_time() {
        let conn = setup_db();

        let req1: Value = serde_json::from_str(REAL_REQ_1).unwrap();
        assert!(handle_event(&conn, "CarrierJumpRequest", &req1, "2026-12-21T16:32:09Z").unwrap());

        let latest = load_latest_carrier_jump_schedule(&conn).unwrap();
        assert_eq!(latest.len(), 1);
        assert_eq!(latest[0].carrier_id, 3715220224);
        assert_eq!(latest[0].carrier_type.as_deref(), Some("SquadronCarrier"));
        assert_eq!(latest[0].destination_system.as_deref(), Some("HIP 88323"));
        assert_eq!(latest[0].destination_body.as_deref(), Some("HIP 88323 BC 2"));
        assert_eq!(latest[0].destination_body_id, Some(54));
        assert_eq!(latest[0].departure_time, "2026-12-21T16:48:10Z");
        assert_eq!(latest[0].status, "scheduled");
        assert_eq!(latest[0].completed_at, None);

        // Pre-departure CarrierLocation at a different body must not complete the jump.
        let pre_loc: Value = serde_json::from_str(
            r#"{ "timestamp":"2026-12-21T16:35:00Z", "event":"CarrierLocation", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "BodyID":6 }"#,
        )
        .unwrap();
        assert!(!handle_event(&conn, "CarrierLocation", &pre_loc, "2026-12-21T16:35:00Z").unwrap());

        let loc1: Value = serde_json::from_str(REAL_LOC_1).unwrap();
        assert!(handle_event(&conn, "CarrierLocation", &loc1, "2026-12-21T16:48:10Z").unwrap());

        let latest = load_latest_carrier_jump_schedule(&conn).unwrap();
        assert_eq!(latest[0].status, "completed");
        assert_eq!(latest[0].completed_at.as_deref(), Some("2026-12-21T16:48:10Z"));

        // Second real request + completion.
        let req2: Value = serde_json::from_str(REAL_REQ_2).unwrap();
        assert!(handle_event(&conn, "CarrierJumpRequest", &req2, "2026-12-21T18:47:58Z").unwrap());
        let loc2: Value = serde_json::from_str(REAL_LOC_2).unwrap();
        assert!(handle_event(&conn, "CarrierLocation", &loc2, "2026-12-21T19:03:10Z").unwrap());

        assert_eq!(count_rows(&conn), 2);
        let latest = load_latest_carrier_jump_schedule(&conn).unwrap();
        assert_eq!(latest.len(), 1);
        assert_eq!(latest[0].destination_body.as_deref(), Some("HIP 88323 A 2"));
        assert_eq!(latest[0].destination_body_id, Some(6));
        assert_eq!(latest[0].status, "completed");
        assert_eq!(latest[0].completed_at.as_deref(), Some("2026-12-21T19:03:10Z"));
    }

    #[test]
    fn early_arrival_at_destination_body_marks_completed() {
        let conn = setup_db();
        let req1: Value = serde_json::from_str(REAL_REQ_1).unwrap();
        assert!(handle_event(&conn, "CarrierJumpRequest", &req1, "2026-12-21T16:32:09Z").unwrap());

        let early_loc: Value = serde_json::from_str(
            r#"{ "timestamp":"2026-12-21T16:48:05Z", "event":"CarrierLocation", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "BodyID":54 }"#,
        )
        .unwrap();
        assert!(handle_event(&conn, "CarrierLocation", &early_loc, "2026-12-21T16:48:05Z").unwrap());

        let latest = load_latest_carrier_jump_schedule(&conn).unwrap();
        assert_eq!(latest[0].status, "completed");
        assert_eq!(latest[0].completed_at.as_deref(), Some("2026-12-21T16:48:05Z"));
    }

    #[test]
    fn newer_request_supersedes_older_scheduled_request() {
        let conn = setup_db();
        let req1: Value = serde_json::from_str(REAL_REQ_1).unwrap();
        let req2: Value = serde_json::from_str(REAL_REQ_2).unwrap();

        assert!(handle_event(&conn, "CarrierJumpRequest", &req1, "2026-12-21T16:32:09Z").unwrap());
        assert!(handle_event(&conn, "CarrierJumpRequest", &req2, "2026-12-21T18:47:58Z").unwrap());

        let old_status: String = conn
            .query_row(
                "SELECT status FROM carrier_jump_schedule WHERE carrier_id = 3715220224 AND requested_at = '2026-12-21T16:32:09Z'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(old_status, "superseded");

        let latest = load_latest_carrier_jump_schedule(&conn).unwrap();
        assert_eq!(latest.len(), 1);
        assert_eq!(latest[0].requested_at, "2026-12-21T18:47:58Z");
        assert_eq!(latest[0].status, "scheduled");
    }

    #[test]
    fn cancelled_event_requires_carrier_id() {
        let conn = setup_db();
        let req1: Value = serde_json::from_str(REAL_REQ_1).unwrap();
        assert!(handle_event(&conn, "CarrierJumpRequest", &req1, "2026-12-21T16:32:09Z").unwrap());

        // Missing CarrierID -> ignored.
        let no_id: Value = serde_json::from_str(
            r#"{ "timestamp":"2026-12-21T16:35:00Z", "event":"CarrierJumpCancelled" }"#,
        )
        .unwrap();
        assert!(!handle_event(&conn, "CarrierJumpCancelled", &no_id, "2026-12-21T16:35:00Z").unwrap());
        assert_eq!(load_latest_carrier_jump_schedule(&conn).unwrap()[0].status, "scheduled");

        // With CarrierID -> cancelled.
        let with_id: Value = serde_json::from_str(
            r#"{ "timestamp":"2026-12-21T16:36:00Z", "event":"CarrierJumpCancelled", "CarrierID":3715220224 }"#,
        )
        .unwrap();
        assert!(handle_event(&conn, "CarrierJumpCancelled", &with_id, "2026-12-21T16:36:00Z").unwrap());
        assert_eq!(load_latest_carrier_jump_schedule(&conn).unwrap()[0].status, "cancelled");
    }

    #[test]
    fn backfill_is_idempotent_and_preserves_journal_cursor() {
        let conn = setup_db();
        let tmp_dir = std::env::temp_dir().join(format!(
            "relic_carrier_jumps_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp_dir);
        fs::create_dir_all(&tmp_dir).unwrap();

        let journal_content = format!(
            "{REAL_REQ_1}\n{REAL_LOC_1}\n{REAL_REQ_2}\n{REAL_LOC_2}\n"
        );
        fs::write(tmp_dir.join("Journal.2026-12-21T160000.01.log"), journal_content).unwrap();

        // First backfill: stores both requests and marks both completed.
        let processed1 = backfill_history(&conn, &tmp_dir).unwrap();
        assert_eq!(processed1, 4);
        assert_eq!(count_rows(&conn), 2);

        let completed_times: Vec<(String, String, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT requested_at, status, completed_at FROM carrier_jump_schedule ORDER BY requested_at ASC")
                .unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect()
        };
        assert_eq!(
            completed_times,
            vec![
                (
                    "2026-12-21T16:32:09Z".to_string(),
                    "completed".to_string(),
                    Some("2026-12-21T16:48:10Z".to_string()),
                ),
                (
                    "2026-12-21T18:47:58Z".to_string(),
                    "completed".to_string(),
                    Some("2026-12-21T19:03:10Z".to_string()),
                ),
            ]
        );

        // Second backfill replay: no duplicates, no status resets, 0 new changes.
        let processed2 = backfill_history(&conn, &tmp_dir).unwrap();
        assert_eq!(processed2, 0);
        assert_eq!(count_rows(&conn), 2);

        // journal_cursor must remain untouched.
        let cursor_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cursor_count, 0);

        // Unified run_pending_backfills sets the one-shot app_settings flag without duplicating rows.
        crate::journal::parser::run_pending_backfills(&conn, &tmp_dir).unwrap();
        assert_eq!(count_rows(&conn), 2);
        assert_eq!(
            db::get_setting_bool(&conn, CARRIER_JUMP_BACKFILL_KEY),
            Some(true)
        );

        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
