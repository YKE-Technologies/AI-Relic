//! Plan 45: Colonization Timeline (journal side).
//!
//! Records `ColonisationSystemClaim` and `ColonisationBeaconDeployed` milestones,
//! derives `depot_first_seen` / `depot_complete` / `depot_failed` from
//! `ColonisationConstructionDepot` snapshots, and stores changed
//! `Statistics.Squadron` counters as cumulative squadron-bank snapshots.
//!
//! The beacon event carries no system, so it is bound to the system the commander is in.
//! Live ingest reads that from `pilot_state` (already updated by earlier Location /
//! FSDJump / Docked / SupercruiseExit events). The backfill tracks its own location
//! context while replaying and never reads or writes `pilot_state`.
//!
//! Existing depot progress handling in `parser.rs` is untouched; this module only adds
//! milestone rows beside it. The backfill writes the timeline tables only and never
//! touches `journal_cursor`, `pilot_state`, `active_depots`, `depot_contributions`,
//! or finance tables.

use crate::db;
use crate::journal::models::PilotState;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::fs;
use std::path::Path;

const BACKFILL_CTX_KEY: &str = "colonization_timeline_backfill_ctx";

pub fn is_colonization_timeline_event(name: &str) -> bool {
    matches!(
        name,
        "ColonisationSystemClaim"
            | "ColonisationBeaconDeployed"
            | "ColonisationConstructionDepot"
            | "Statistics"
    )
}

pub fn is_location_event(name: &str) -> bool {
    matches!(
        name,
        "Location" | "FSDJump" | "Docked" | "SupercruiseExit" | "ApproachBody" | "CarrierJump"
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

#[derive(Default, Clone)]
pub struct LocationCtx {
    system: Option<String>,
    address: Option<i64>,
}

fn system_name_for_address(conn: &Connection, address: i64) -> Option<String> {
    conn.query_row(
        "SELECT name FROM managed_systems WHERE system_address = ?1",
        params![address],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn address_for_system_name(conn: &Connection, name: &str) -> Option<i64> {
    conn.query_row(
        "SELECT system_address FROM managed_systems WHERE LOWER(name) = LOWER(?1) LIMIT 1",
        params![name.trim()],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
    .or_else(|| {
        conn.query_row(
            "SELECT system_address FROM colonization_events
             WHERE LOWER(system_name) = LOWER(?1) AND system_address IS NOT NULL LIMIT 1",
            params![name.trim()],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .ok()
        .flatten()
    })
}

fn depot_row(conn: &Connection, market_id: i64) -> Option<(Option<i64>, Option<String>)> {
    conn.query_row(
        "SELECT system_address, station_name FROM active_depots WHERE market_id = ?1",
        params![market_id],
        |r| Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, Option<String>>(1)?)),
    )
    .optional()
    .ok()
    .flatten()
}

fn apply_claim(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let name = s(ev, "StarSystem");
    let mut address = i(ev, "SystemAddress");
    if address.is_none() {
        address = name.as_deref().and_then(|n| address_for_system_name(conn, n));
    }
    if name.is_none() && address.is_none() {
        return Ok(false);
    }
    let name = name.or_else(|| address.and_then(|a| system_name_for_address(conn, a)));
    db::insert_colonization_event(conn, "claim", name.as_deref(), address, None, ts, None)
}

fn apply_beacon(conn: &Connection, ctx: &LocationCtx, ts: &str) -> Result<bool, String> {
    let mut address = ctx.address;
    if address.is_none() {
        address = ctx
            .system
            .as_deref()
            .and_then(|n| address_for_system_name(conn, n));
    }
    let name = ctx
        .system
        .clone()
        .or_else(|| address.and_then(|a| system_name_for_address(conn, a)));
    let detail = if address.is_none() && name.is_none() {
        Some(r#"{"unplaced":true}"#)
    } else {
        None
    };
    db::insert_colonization_event(conn, "beacon", name.as_deref(), address, None, ts, detail)
}

fn depot_milestone(
    conn: &Connection,
    kind: &str,
    market_id: i64,
    system_name: Option<&str>,
    system_address: Option<i64>,
    ts: &str,
    detail: Option<&str>,
) -> Result<bool, String> {
    if db::depot_milestone_exists(conn, kind, market_id) {
        return Ok(false);
    }
    db::insert_colonization_event(
        conn,
        kind,
        system_name,
        system_address,
        Some(market_id),
        ts,
        detail,
    )
}

fn apply_depot(conn: &Connection, ev: &Value, ctx: &LocationCtx, ts: &str) -> Result<bool, String> {
    let Some(market_id) = i(ev, "MarketID") else {
        return Ok(false);
    };
    let known = depot_row(conn, market_id);
    let mut address = i(ev, "SystemAddress");
    if address.is_none() {
        address = known.as_ref().and_then(|(a, _)| *a);
    }
    if address.is_none() {
        address = ctx.address;
    }
    let name = s(ev, "StarSystem")
        .or_else(|| address.and_then(|a| system_name_for_address(conn, a)))
        .or_else(|| {
            if ctx.address.is_none() || ctx.address == address {
                ctx.system.clone()
            } else {
                None
            }
        });

    let progress = ev
        .get("ConstructionProgress")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let complete = ev
        .get("ConstructionComplete")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let failed = ev
        .get("ConstructionFailed")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let mut changed = false;
    let detail = serde_json::json!({ "progress": progress }).to_string();
    changed |= depot_milestone(
        conn,
        "depot_first_seen",
        market_id,
        name.as_deref(),
        address,
        ts,
        Some(&detail),
    )?;
    if complete {
        changed |= depot_milestone(
            conn,
            "depot_complete",
            market_id,
            name.as_deref(),
            address,
            ts,
            None,
        )?;
    }
    if failed {
        changed |= depot_milestone(
            conn,
            "depot_failed",
            market_id,
            name.as_deref(),
            address,
            ts,
            None,
        )?;
    }
    Ok(changed)
}

fn apply_statistics(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(sq) = ev.get("Squadron") else {
        return Ok(false);
    };
    db::record_squadron_bank_snapshot(
        conn,
        ts,
        sq.get("Squadron_Bank_Commodities_Deposited_Num")
            .and_then(Value::as_i64),
        sq.get("Squadron_Bank_Credits_Deposited")
            .and_then(Value::as_i64),
        sq.get("Squadron_Leaderboard_colonisation_contribution_highestcontribution")
            .and_then(Value::as_i64),
    )
}

/// Live ingest hook. `pilot` is the in-memory pilot state maintained by the parser.
pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    if !is_colonization_timeline_event(event_name) {
        return Ok(false);
    }
    db::ensure_colonization_timeline_schema(conn)?;
    let ctx = LocationCtx {
        system: pilot.current_system.clone(),
        address: pilot.current_system_address,
    };
    dispatch(conn, event_name, ev, &ctx, ts)
}

pub fn reset_for_backfill(conn: &Connection) -> Result<(), String> {
    db::ensure_colonization_timeline_schema(conn)?;
    conn.execute_batch("DELETE FROM colonization_events; DELETE FROM squadron_bank_snapshots;")
        .map_err(|e| format!("reset colonization timeline for backfill: {e}"))?;
    db::set_setting_str(conn, BACKFILL_CTX_KEY, "")
}

pub fn dispatch_pub(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ctx: &LocationCtx,
    ts: &str,
) -> Result<bool, String> {
    dispatch(conn, event_name, ev, ctx, ts)
}

pub fn track_location_pub(ctx: &mut LocationCtx, ev: &Value) {
    track_location(ctx, ev);
}

fn dispatch(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ctx: &LocationCtx,
    ts: &str,
) -> Result<bool, String> {
    match event_name {
        "ColonisationSystemClaim" => apply_claim(conn, ev, ts),
        "ColonisationBeaconDeployed" => apply_beacon(conn, ctx, ts),
        "ColonisationConstructionDepot" => apply_depot(conn, ev, ctx, ts),
        "Statistics" => apply_statistics(conn, ev, ts),
        _ => Ok(false),
    }
}

fn track_location(ctx: &mut LocationCtx, ev: &Value) {
    if let Some(sys) = s(ev, "StarSystem") {
        let addr = i(ev, "SystemAddress");
        if addr.is_none() && ctx.system.as_deref() != Some(sys.as_str()) {
            ctx.address = None;
        }
        ctx.system = Some(sys);
        if addr.is_some() {
            ctx.address = addr;
        }
    } else if let Some(addr) = i(ev, "SystemAddress") {
        ctx.address = Some(addr);
    }
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Rebuilds the colonization timeline from every journal on disk (timeline tables only).
/// Every milestone write is keyed deterministically, so a rebuild reproduces live rows
/// without duplicates. Never touches journal_cursor, pilot_state, active_depots,
/// depot_contributions, or finance tables.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_colonization_timeline_schema(conn)?;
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
                .map_err(|e| format!("begin colonization backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_location_event(ev_name) || is_colonization_timeline_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                if is_location_event(ev_name) {
                                    track_location(&mut ctx, &ev);
                                } else {
                                    let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                    if !ts.is_empty() {
                                        dispatch(&tx, ev_name, &ev, &ctx, ts)?;
                                    }
                                }
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit colonization backfill tx: {e}"))?;
        }
    }
    db::set_setting_bool(conn, db::COLONIZATION_TIMELINE_BACKFILL_KEY, true)?;
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM colonization_events", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(count.max(0) as usize)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::COLONIZATION_TIMELINE_BACKFILL_KEY).unwrap_or(false) {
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

    const HIP_88536: i64 = 628902365547;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_colonization_timeline_schema(&conn).unwrap();
        // Mark the one-time backfill done so ingest tests control their own input.
        db::set_setting_bool(&conn, db::COLONIZATION_TIMELINE_BACKFILL_KEY, true).unwrap();
        conn
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "relic_colonization_{tag}_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn journal_lines() -> Vec<&'static str> {
        vec![
            r#"{"timestamp":"2026-12-12T08:19:24Z","event":"Statistics","Squadron":{"Squadron_Bank_Credits_Deposited":27042000432,"Squadron_Bank_Commodities_Deposited_Num":368,"Squadron_Leaderboard_colonisation_contribution_highestcontribution":43670}}"#,
            r#"{"timestamp":"2026-12-13T11:00:00Z","event":"Location","StarSystem":"HIP 88323","SystemAddress":560182888811,"Docked":true}"#,
            r#"{"timestamp":"2026-12-13T22:28:35Z","event":"ColonisationConstructionDepot","MarketID":3963589890,"ConstructionProgress":0.0,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[]}"#,
            r#"{"timestamp":"2026-12-13T22:28:50Z","event":"ColonisationConstructionDepot","MarketID":3963589890,"ConstructionProgress":0.0,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[]}"#,
            r#"{"timestamp":"2026-12-15T00:26:55Z","event":"ColonisationContribution","MarketID":3963589890,"Contributions":[{"Name":"$steel_name;","Name_Localised":"Steel","Amount":40},{"Name":"$titanium_name;","Name_Localised":"Titanium","Amount":10}]}"#,
            r#"{"timestamp":"2026-12-15T03:00:00Z","event":"ColonisationContribution","MarketID":3963589890,"Contributions":[{"Name":"$steel_name;","Name_Localised":"Steel","Amount":25}]}"#,
            r#"{"timestamp":"2026-12-18T19:01:13Z","event":"ColonisationConstructionDepot","MarketID":3963589890,"ConstructionProgress":1.0,"ConstructionComplete":true,"ConstructionFailed":false,"ResourcesRequired":[]}"#,
            r#"{"timestamp":"2026-12-18T19:01:18Z","event":"ColonisationConstructionDepot","MarketID":3963589890,"ConstructionProgress":1.0,"ConstructionComplete":true,"ConstructionFailed":false,"ResourcesRequired":[]}"#,
            r#"{"timestamp":"2026-12-20T08:19:24Z","event":"Statistics","Squadron":{"Squadron_Bank_Credits_Deposited":27042000432,"Squadron_Bank_Commodities_Deposited_Num":368,"Squadron_Leaderboard_colonisation_contribution_highestcontribution":43670}}"#,
            r#"{"timestamp":"2026-12-23T12:19:16Z","event":"ColonisationSystemClaim","StarSystem":"HIP 88536","SystemAddress":628902365547}"#,
            r#"{"timestamp":"2026-12-23T13:14:50Z","event":"FSDJump","StarSystem":"HIP 88536","SystemAddress":628902365547,"Body":"HIP 88536","BodyID":0}"#,
            r#"{"timestamp":"2026-12-23T13:17:01Z","event":"ColonisationBeaconDeployed"}"#,
            r#"{"timestamp":"2026-12-23T13:24:22Z","event":"ColonisationConstructionDepot","MarketID":3967712514,"ConstructionProgress":0.0,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[]}"#,
            r#"{"timestamp":"2026-12-28T02:16:04Z","event":"Statistics","Squadron":{"Squadron_Bank_Credits_Deposited":27042000432,"Squadron_Bank_Commodities_Deposited_Num":1453,"Squadron_Leaderboard_colonisation_contribution_highestcontribution":117647}}"#,
        ]
    }

    fn write_journal(dir: &Path, lines: &[&str]) {
        let mut body = lines.join("\n");
        body.push('\n');
        fs::write(dir.join("Journal.2026-12-12T031228.01.log"), body).unwrap();
    }

    #[test]
    fn claim_beacon_and_depot_milestones_from_live_ingest() {
        let conn = test_conn();
        let dir = temp_dir("live");
        write_journal(&dir, &journal_lines());
        ingest_directory(&conn, &dir).unwrap();

        let claim: (Option<String>, Option<i64>) = conn
            .query_row(
                "SELECT system_name, system_address FROM colonization_events WHERE kind = 'claim'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(claim.0.as_deref(), Some("HIP 88536"));
        assert_eq!(claim.1, Some(HIP_88536));

        let beacon: (Option<String>, Option<i64>) = conn
            .query_row(
                "SELECT system_name, system_address FROM colonization_events WHERE kind = 'beacon'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(beacon.1, Some(HIP_88536), "beacon bound to current system");

        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM colonization_events WHERE kind = 'depot_first_seen'"),
            2
        );
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM colonization_events WHERE kind = 'depot_complete'"),
            1
        );
        let depot_sys: Option<i64> = conn
            .query_row(
                "SELECT system_address FROM colonization_events WHERE kind = 'depot_first_seen' AND market_id = 3967712514",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(depot_sys, Some(HIP_88536));

        // Unchanged Statistics do not add snapshots: 368 -> 1453 gives two rows.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM squadron_bank_snapshots"), 2);
        let first: i64 = conn
            .query_row(
                "SELECT commodities_deposited FROM squadron_bank_snapshots ORDER BY recorded_at ASC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let last: i64 = conn
            .query_row(
                "SELECT commodities_deposited FROM squadron_bank_snapshots ORDER BY recorded_at DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!((first, last), (368, 1453));

        let tl = db::colonization_timeline(&conn, None).unwrap();
        let hip = tl
            .colonies
            .iter()
            .find(|c| c.system_address == Some(HIP_88536))
            .expect("HIP 88536 colony");
        assert!(hip.claim_known);
        assert!(hip.beacon_at.is_some());
        let home = tl
            .colonies
            .iter()
            .find(|c| c.system_address == Some(560182888811))
            .expect("HIP 88323 colony");
        assert!(!home.claim_known, "claim before journal span stays unknown");
        let steel_day: i64 = home
            .daily_contributions
            .iter()
            .filter(|d| d.day == "2026-12-15" && d.commodity_symbol == "steel")
            .map(|d| d.amount)
            .sum();
        assert_eq!(steel_day, 65);
        assert_eq!(home.contributed_tons, 75);
        assert_eq!(db::list_claimed_systems(&conn).unwrap().len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backfill_matches_live_and_replays_do_not_duplicate() {
        let conn = test_conn();
        let dir = temp_dir("backfill");
        write_journal(&dir, &journal_lines());
        ingest_directory(&conn, &dir).unwrap();

        let events_live = count(&conn, "SELECT COUNT(*) FROM colonization_events");
        let snaps_live = count(&conn, "SELECT COUNT(*) FROM squadron_bank_snapshots");
        let contrib_live = count(&conn, "SELECT COUNT(*) FROM depot_contributions");
        let depots_live = count(&conn, "SELECT COUNT(*) FROM active_depots");
        let cursor_before = count(&conn, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor");
        assert!(events_live >= 5);

        backfill_history(&conn, &dir).unwrap();
        backfill_history(&conn, &dir).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM colonization_events"), events_live);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM squadron_bank_snapshots"), snaps_live);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM depot_contributions"), contrib_live);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM active_depots"), depots_live);
        assert_eq!(
            count(&conn, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor"),
            cursor_before
        );

        // Cursor reset replay through live ingest stays idempotent too.
        conn.execute("DELETE FROM journal_cursor", []).unwrap();
        ingest_directory(&conn, &dir).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM colonization_events"), events_live);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM squadron_bank_snapshots"), snaps_live);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM depot_contributions"), contrib_live);

        let beacon_addr: Option<i64> = conn
            .query_row(
                "SELECT system_address FROM colonization_events WHERE kind = 'beacon'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(beacon_addr, Some(HIP_88536));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn beacon_without_location_is_kept_unplaced_and_null_keys_dedupe() {
        let conn = test_conn();
        let pilot = PilotState::default();
        let ev: Value = serde_json::from_str(r#"{"timestamp":"2026-12-23T13:17:01Z","event":"ColonisationBeaconDeployed"}"#).unwrap();
        assert!(handle_event(&conn, "ColonisationBeaconDeployed", &ev, &pilot, "2026-12-23T13:17:01Z").unwrap());
        assert!(!handle_event(&conn, "ColonisationBeaconDeployed", &ev, &pilot, "2026-12-23T13:17:01Z").unwrap());
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM colonization_events WHERE kind = 'beacon'"), 1);
    }
}
