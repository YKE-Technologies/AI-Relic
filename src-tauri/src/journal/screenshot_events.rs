//! Plan 57: Journal `Screenshot` event geotagging & one-shot history backfill.
//!
//! Parses the Elite Dangerous journal `Screenshot` event using verified fields only:
//! `Filename`, `System`, `Body`, `Latitude`, `Longitude`, `Heading`, `Altitude`, `timestamp`.
//!
//! The backfill replays every `Journal.*.log` on disk without touching `journal_cursor`
//! or `pilot_state`, following the Plan 49 incidents backfill pattern.

use crate::db;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;
use std::path::Path;

pub const SCREENSHOT_GEOTAG_BACKFILL_KEY: &str = "screenshot_geotag_backfill_v1";

pub fn is_screenshot_event(name: &str) -> bool {
    name == "Screenshot"
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedScreenshotEvent {
    pub file_name: String,
    pub system_name: Option<String>,
    pub body_name: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub heading_deg: Option<f64>,
    pub altitude_m: Option<f64>,
    pub timestamp: String,
}

fn str_field(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn f64_field(ev: &Value, key: &str) -> Option<f64> {
    ev.get(key)
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite())
}

/// Extracts the final path segment from an Elite journal `Filename`
/// (e.g. `"\\ED_Pictures\\Screenshot_0001.bmp"` -> `"Screenshot_0001.bmp"`).
pub fn extract_file_name(raw_filename: &str) -> Option<String> {
    let trimmed = raw_filename.trim();
    if trimmed.is_empty() {
        return None;
    }
    let seg = trimmed
        .rsplit(|c| c == '\\' || c == '/')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    Some(seg.to_string())
}

pub fn parse_screenshot_event(ev: &Value, fallback_ts: &str) -> Option<ParsedScreenshotEvent> {
    let raw_filename = str_field(ev, "Filename")?;
    let file_name = extract_file_name(&raw_filename)?;
    let timestamp = str_field(ev, "timestamp").unwrap_or_else(|| fallback_ts.to_string());

    Some(ParsedScreenshotEvent {
        file_name,
        system_name: str_field(ev, "System"),
        body_name: str_field(ev, "Body"),
        latitude_deg: f64_field(ev, "Latitude"),
        longitude_deg: f64_field(ev, "Longitude"),
        heading_deg: f64_field(ev, "Heading"),
        altitude_m: f64_field(ev, "Altitude"),
        timestamp,
    })
}

/// Live ingest and backfill hook for journal `Screenshot` events.
/// Returns `Ok(true)` when a `planet_captures` row was updated or inserted.
pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    if !is_screenshot_event(event_name) {
        return Ok(false);
    }
    let Some(parsed) = parse_screenshot_event(ev, ts) else {
        return Ok(false);
    };

    let resolved_system_address = parsed
        .system_name
        .as_deref()
        .and_then(|sys| db::resolve_system_address_by_name(conn, sys));

    let resolved_body_id = match (resolved_system_address, parsed.body_name.as_deref()) {
        (Some(sys_addr), Some(body_name)) => {
            db::resolve_body_id_by_name(conn, sys_addr, body_name)
        }
        _ => None,
    };

    let fallback_path = crate::journal::screenshots::default_ed_screenshots_dir()
        .map(|d| d.join(&parsed.file_name).to_string_lossy().to_string())
        .unwrap_or_else(|| parsed.file_name.clone());

    db::upsert_journal_screenshot_geotag(
        conn,
        &db::JournalScreenshotGeotag {
            file_name: parsed.file_name,
            fallback_file_path: fallback_path,
            system_name: parsed.system_name,
            system_address: resolved_system_address,
            body_id: resolved_body_id,
            body_name: parsed.body_name,
            latitude_deg: parsed.latitude_deg,
            longitude_deg: parsed.longitude_deg,
            altitude_m: parsed.altitude_m,
            heading_deg: parsed.heading_deg,
            captured_at: parsed.timestamp,
        },
    )?;

    Ok(true)
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Replays every `Journal.*.log` on disk for `Screenshot` events only, without touching
/// `journal_cursor` or `pilot_state`. Returns the number of `Screenshot` events processed.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    let mut processed = 0usize;
    if dir.exists() {
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir for screenshot backfill: {e}"))?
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
                .map_err(|e| format!("begin screenshot backfill tx ({name}): {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_screenshot_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev
                                    .get("timestamp")
                                    .and_then(Value::as_str)
                                    .unwrap_or("");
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
                .map_err(|e| format!("commit screenshot backfill tx ({name}): {e}"))?;
        }
    }
    db::set_setting_bool(conn, SCREENSHOT_GEOTAG_BACKFILL_KEY, true)?;
    Ok(processed)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, SCREENSHOT_GEOTAG_BACKFILL_KEY).unwrap_or(false) {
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
    use crate::db::{
        build_gallery_photo_pins_for_body, initialize_schema_and_seed, insert_comms_message,
        upsert_planet_capture, CommsMessageRecord, PlanetCaptureRecord,
    };
    use rusqlite::params;
    use std::collections::HashMap;

    const HIP_88323_ADDR: i64 = 560182888811;
    const HIP_89822_ADDR: i64 = 999888777666;

    const SHOT_0001: &str = r#"{ "timestamp":"2026-12-20T18:01:00Z", "event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0001.bmp", "Width":1920, "Height":1080, "System":"HIP 88323", "Body":"HIP 88323 BC 1 b", "Latitude":27.195911, "Longitude":-55.977501, "Heading":0 }"#;
    const SHOT_0003: &str = r#"{ "timestamp":"2026-12-20T18:05:00Z", "event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0003.bmp", "Width":1920, "Height":1080, "System":"HIP 88323", "Body":"HIP 88323 A 2", "Latitude":44.346203, "Longitude":80.554016, "Heading":12, "Altitude":1112.235596 }"#;
    const SHOT_0000_NO_COORDS: &str = r#"{ "timestamp":"2026-12-20T18:00:00Z", "event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0000.bmp", "Width":1920, "Height":1080, "System":"HIP 88323", "Body":"HIP 88323 A" }"#;
    const SHOT_0012_NO_SYS: &str = r#"{ "timestamp":"2026-12-21T10:00:00Z", "event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0012.bmp", "Width":1920, "Height":1080 }"#;
    const SHOT_0014_HIP89822: &str = r#"{ "timestamp":"2026-12-22T14:15:00Z", "event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0014.bmp", "Width":1920, "Height":1080, "System":"HIP 89822", "Body":"HIP 89822 A 3 a", "Latitude":12.222867, "Longitude":79.051804, "Heading":3, "Altitude":2783.350098 }"#;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "relic_screenshot_events_{tag}_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_real_journal_screenshot_shapes() {
        let v1: Value = serde_json::from_str(SHOT_0001).unwrap();
        let p1 = parse_screenshot_event(&v1, "").unwrap();
        assert_eq!(p1.file_name, "Screenshot_0001.bmp");
        assert_eq!(p1.system_name.as_deref(), Some("HIP 88323"));
        assert_eq!(p1.body_name.as_deref(), Some("HIP 88323 BC 1 b"));
        assert!((p1.latitude_deg.unwrap() - 27.195911).abs() < 1e-6);
        assert!((p1.longitude_deg.unwrap() - (-55.977501)).abs() < 1e-6);
        assert_eq!(p1.heading_deg, Some(0.0));
        assert_eq!(p1.altitude_m, None);

        let v3: Value = serde_json::from_str(SHOT_0003).unwrap();
        let p3 = parse_screenshot_event(&v3, "").unwrap();
        assert_eq!(p3.file_name, "Screenshot_0003.bmp");
        assert!((p3.altitude_m.unwrap() - 1112.235596).abs() < 1e-6);

        let v0: Value = serde_json::from_str(SHOT_0000_NO_COORDS).unwrap();
        let p0 = parse_screenshot_event(&v0, "").unwrap();
        assert_eq!(p0.file_name, "Screenshot_0000.bmp");
        assert_eq!(p0.system_name.as_deref(), Some("HIP 88323"));
        assert_eq!(p0.body_name.as_deref(), Some("HIP 88323 A"));
        assert_eq!(p0.latitude_deg, None);
        assert_eq!(p0.longitude_deg, None);
        assert_eq!(p0.heading_deg, None);

        let v12: Value = serde_json::from_str(SHOT_0012_NO_SYS).unwrap();
        let p12 = parse_screenshot_event(&v12, "").unwrap();
        assert_eq!(p12.file_name, "Screenshot_0012.bmp");
        assert_eq!(p12.system_name, None);
        assert_eq!(p12.body_name, None);
        assert_eq!(p12.latitude_deg, None);
    }

    #[test]
    fn corrects_screenshot_0014_fallback_system_address_when_unresolved_or_known() {
        let conn = test_conn();
        upsert_planet_capture(
            &conn,
            &PlanetCaptureRecord {
                file_path: "C:\\Pics\\Screenshot_0014.bmp".to_string(),
                file_name: "Screenshot_0014.bmp".to_string(),
                system_address: Some(HIP_88323_ADDR),
                body_id: None,
                body_name: None,
                latitude_deg: None,
                longitude_deg: None,
                altitude_m: None,
                heading_deg: None,
                planet_radius_m: None,
                captured_at: "2026-12-22T14:15:01Z".to_string(),
            },
        )
        .unwrap();

        let v14: Value = serde_json::from_str(SHOT_0014_HIP89822).unwrap();
        assert!(handle_event(&conn, "Screenshot", &v14, "2026-12-22T14:15:00Z").unwrap());

        let (sys_addr, body_name, lat, lon, alt, hdg): (
            Option<i64>,
            Option<String>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
        ) = conn
            .query_row(
                "SELECT system_address, body_name, latitude_deg, longitude_deg, altitude_m, heading_deg
                 FROM planet_captures WHERE file_name = 'Screenshot_0014.bmp'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .unwrap();
        assert_eq!(sys_addr, None, "fallback HIP 88323 address must be cleared");
        assert_eq!(body_name.as_deref(), Some("HIP 89822 A 3 a"));
        assert!((lat.unwrap() - 12.222867).abs() < 1e-6);
        assert!((lon.unwrap() - 79.051804).abs() < 1e-6);
        assert!((alt.unwrap() - 2783.350098).abs() < 1e-6);
        assert_eq!(hdg, Some(3.0));

        conn.execute(
            "INSERT INTO managed_systems (system_address, name, adopted_at) VALUES (?1, 'HIP 89822', '2026-12-22T00:00:00Z')",
            params![HIP_89822_ADDR],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO system_bodies (body_id, system_address, name, body_type, parent_id, parent_type, landable, epoch_utc, updated_at)
             VALUES (8, ?1, 'HIP 89822 A 3 a', 'Planet', 0, 'Star', 1, 0, '2026-12-22T00:00:00Z')",
            params![HIP_89822_ADDR],
        )
        .unwrap();

        assert!(handle_event(&conn, "Screenshot", &v14, "2026-12-22T14:15:00Z").unwrap());
        let (sys_addr2, body_id2): (Option<i64>, Option<i64>) = conn
            .query_row(
                "SELECT system_address, body_id FROM planet_captures WHERE file_name = 'Screenshot_0014.bmp'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(sys_addr2, Some(HIP_89822_ADDR));
        assert_eq!(body_id2, Some(8));
    }

    #[test]
    fn never_overwrites_non_null_watcher_values_with_null() {
        let conn = test_conn();
        upsert_planet_capture(
            &conn,
            &PlanetCaptureRecord {
                file_path: "C:\\Pics\\Screenshot_0000.bmp".to_string(),
                file_name: "Screenshot_0000.bmp".to_string(),
                system_address: Some(HIP_88323_ADDR),
                body_id: Some(1),
                body_name: Some("HIP 88323 A".to_string()),
                latitude_deg: Some(10.5),
                longitude_deg: Some(-20.25),
                altitude_m: Some(500.0),
                heading_deg: Some(90.0),
                planet_radius_m: Some(1200000.0),
                captured_at: "2026-12-20T18:00:01Z".to_string(),
            },
        )
        .unwrap();

        let v0: Value = serde_json::from_str(SHOT_0000_NO_COORDS).unwrap();
        handle_event(&conn, "Screenshot", &v0, "2026-12-20T18:00:00Z").unwrap();

        let (lat, lon, radius): (Option<f64>, Option<f64>, Option<f64>) = conn
            .query_row(
                "SELECT latitude_deg, longitude_deg, planet_radius_m FROM planet_captures WHERE file_name = 'Screenshot_0000.bmp'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(lat, Some(10.5));
        assert_eq!(lon, Some(-20.25));
        assert_eq!(radius, Some(1200000.0));
    }

    #[test]
    fn backfill_is_idempotent_and_does_not_touch_cursor_or_pilot_state() {
        let conn = test_conn();
        let dir = temp_dir("idempotent");
        let log_path = dir.join("Journal.2026-12-22T140000.01.log");
        fs::write(
            &log_path,
            format!("{SHOT_0001}\n{SHOT_0000_NO_COORDS}\n{SHOT_0012_NO_SYS}\n{SHOT_0014_HIP89822}\n"),
        )
        .unwrap();

        let cursor_before: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        let pilot_before = db::load_pilot_state(&conn).unwrap();

        let n1 = backfill_history_once(&conn, &dir).unwrap();
        assert_eq!(n1, 4);
        assert!(db::get_setting_bool(&conn, SCREENSHOT_GEOTAG_BACKFILL_KEY).unwrap_or(false));

        let n2 = backfill_history_once(&conn, &dir).unwrap();
        assert_eq!(n2, 0);

        let n3 = backfill_history(&conn, &dir).unwrap();
        assert_eq!(n3, 4);
        let row_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM planet_captures", [], |r| r.get(0))
            .unwrap();
        assert_eq!(row_count, 4);

        let cursor_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        let pilot_after = db::load_pilot_state(&conn).unwrap();
        assert_eq!(cursor_before, cursor_after);
        assert_eq!(pilot_before.current_system, pilot_after.current_system);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn gallery_photo_pins_join_captures_and_exclude_missing_coords() {
        let conn = test_conn();
        let a2_body_id: i64 = conn
            .query_row(
                "SELECT body_id FROM system_bodies WHERE system_address = ?1 AND name = 'HIP 88323 A 2' LIMIT 1",
                params![HIP_88323_ADDR],
                |r| r.get(0),
            )
            .unwrap_or_else(|_| {
                conn.execute(
                    "INSERT INTO system_bodies (body_id, system_address, name, body_type, parent_id, parent_type, landable, epoch_utc, updated_at)
                     VALUES (4, ?1, 'HIP 88323 A 2', 'Planet', 1, 'Star', 1, 0, '2026-12-22T00:00:00Z')",
                    params![HIP_88323_ADDR],
                )
                .unwrap();
                4
            });

        insert_comms_message(
            &conn,
            &CommsMessageRecord {
                id: "msg-0006".to_string(),
                room_id: "channel:gallery".to_string(),
                room_kind: "channel".to_string(),
                sender_id: "u1".to_string(),
                sender_cmdr: "CMDR Tester".to_string(),
                sender_handle: Some("@tester".to_string()),
                recipient_id: None,
                body_text: Some("Ridge view over A 2".to_string()),
                ciphertext_b64: None,
                nonce_b64: None,
                sender_pubkey_b64: None,
                recipient_pubkey_b64: None,
                key_epoch: None,
                attachment_json: Some(
                    serde_json::json!({
                        "kind": "screenshot",
                        "dataUrl": "data:image/webp;base64,AAAA",
                        "fileName": "Screenshot_0006.bmp",
                        "width": 1280,
                        "height": 720,
                        "bodyId": a2_body_id,
                        "bodyName": "HIP 88323 A 2",
                        "systemName": "HIP 88323",
                        "latitudeDeg": 44.346203,
                        "longitudeDeg": 80.554016,
                    })
                    .to_string(),
                ),
                created_at: "2026-12-22T12:00:00Z".to_string(),
            },
        )
        .unwrap();

        insert_comms_message(
            &conn,
            &CommsMessageRecord {
                id: "msg-0000".to_string(),
                room_id: "channel:gallery".to_string(),
                room_kind: "channel".to_string(),
                sender_id: "u1".to_string(),
                sender_cmdr: "CMDR Tester".to_string(),
                sender_handle: None,
                recipient_id: None,
                body_text: Some("No coords".to_string()),
                ciphertext_b64: None,
                nonce_b64: None,
                sender_pubkey_b64: None,
                recipient_pubkey_b64: None,
                key_epoch: None,
                attachment_json: Some(
                    serde_json::json!({
                        "kind": "screenshot",
                        "dataUrl": "data:image/webp;base64,BBBB",
                        "fileName": "Screenshot_0000.bmp",
                        "width": 1280,
                        "height": 720,
                        "bodyId": a2_body_id,
                        "bodyName": "HIP 88323 A 2",
                        "systemName": "HIP 88323",
                        "latitudeDeg": null,
                        "longitudeDeg": null,
                    })
                    .to_string(),
                ),
                created_at: "2026-12-22T12:05:00Z".to_string(),
            },
        )
        .unwrap();

        conn.execute(
            "INSERT INTO managed_systems (system_address, name, adopted_at) VALUES (?1, 'HIP 89822', '2026-12-22T00:00:00Z')",
            params![HIP_89822_ADDR],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO system_bodies (body_id, system_address, name, body_type, parent_id, parent_type, landable, epoch_utc, updated_at)
             VALUES (8, ?1, 'HIP 89822 A 3 a', 'Planet', 0, 'Star', 1, 0, '2026-12-22T00:00:00Z')",
            params![HIP_89822_ADDR],
        )
        .unwrap();
        let v14: Value = serde_json::from_str(SHOT_0014_HIP89822).unwrap();
        handle_event(&conn, "Screenshot", &v14, "2026-12-22T14:15:00Z").unwrap();

        insert_comms_message(
            &conn,
            &CommsMessageRecord {
                id: "msg-0014".to_string(),
                room_id: "channel:gallery".to_string(),
                room_kind: "channel".to_string(),
                sender_id: "u1".to_string(),
                sender_cmdr: "CMDR Tester".to_string(),
                sender_handle: None,
                recipient_id: None,
                body_text: Some("Distant moon".to_string()),
                ciphertext_b64: None,
                nonce_b64: None,
                sender_pubkey_b64: None,
                recipient_pubkey_b64: None,
                key_epoch: None,
                attachment_json: Some(
                    serde_json::json!({
                        "kind": "screenshot",
                        "dataUrl": "data:image/webp;base64,CCCC",
                        "fileName": "Screenshot_0014.bmp",
                        "width": 1280,
                        "height": 720,
                        "bodyId": 8,
                        "bodyName": "HIP 89822 A 3 a",
                        "systemName": "HIP 89822",
                        "latitudeDeg": null,
                        "longitudeDeg": null,
                    })
                    .to_string(),
                ),
                created_at: "2026-12-22T14:20:00Z".to_string(),
            },
        )
        .unwrap();

        let captions = HashMap::new();
        let hip88323_pins =
            build_gallery_photo_pins_for_body(&conn, HIP_88323_ADDR, a2_body_id, &captions)
                .unwrap();
        assert_eq!(hip88323_pins.len(), 1);
        assert_eq!(hip88323_pins[0].file_name, "Screenshot_0006.bmp");
        assert!((hip88323_pins[0].latitude_deg - 44.346203).abs() < 1e-6);

        let hip89822_pins =
            build_gallery_photo_pins_for_body(&conn, HIP_89822_ADDR, 8, &captions).unwrap();
        assert_eq!(hip89822_pins.len(), 1);
        assert_eq!(hip89822_pins[0].file_name, "Screenshot_0014.bmp");
        assert!((hip89822_pins[0].latitude_deg - 12.222867).abs() < 1e-6);
        assert!((hip89822_pins[0].longitude_deg - 79.051804).abs() < 1e-6);
    }
}
