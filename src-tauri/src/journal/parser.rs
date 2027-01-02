use crate::db::{
    self, CompositionEntry, ConflictSide, FactionStateEntry, LandingPads, MaterialEntry,
    MinorFactionStatus, RingHotspotEntry, RingInfo, StationEconomyShare, SurfaceSignalEntry,
    SystemBgsSnapshot, SystemConflict,
};
use crate::journal::models::{
    normalize_commodity_symbol, CargoItem, CarrierCargoItem, DepotResource, IngestReport,
    PilotState,
};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

fn parse_rfc3339_unix(ts: &str) -> i64 {
    DateTime::parse_from_rfc3339(ts)
        .map(|d| d.timestamp())
        .unwrap_or_else(|_| Utc::now().timestamp())
}

fn is_journal_log_filename(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Plan 52 F-02: fast zero-allocation extractor for `"event":"Name"` in Elite Dangerous
/// journal JSONL lines so backfills skip ~85-90% of lines without invoking `serde_json`.
pub fn extract_event_name(line: &str) -> Option<&str> {
    let idx = line.find("\"event\"")?;
    let bytes = line.as_bytes();
    let mut i = idx + 7;
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    if i >= bytes.len() || bytes[i] != b':' {
        return None;
    }
    i += 1;
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    if i >= bytes.len() || bytes[i] != b'"' {
        return None;
    }
    i += 1;
    let start = i;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            return Some(&line[start..i]);
        }
        if bytes[i] == b'\\' {
            return None;
        }
        i += 1;
    }
    None
}

/// Returns how many of the 8 journal history backfill modules are still pending.
pub fn count_pending_backfills(conn: &Connection) -> usize {
    let nav_done = conn
        .query_row(
            "SELECT 1 FROM app_settings WHERE key = ?1",
            params![crate::journal::nav_route::NAV_ROUTE_BACKFILL_KEY],
            |_| Ok(()),
        )
        .optional()
        .ok()
        .flatten()
        .is_some();
    let flags = [
        nav_done,
        db::get_setting_bool(conn, db::HANGAR_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::BGS_MISSIONS_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::COLONIZATION_TIMELINE_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::CAREER_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::ENGINEERING_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::INCIDENTS_BACKFILL_KEY).unwrap_or(false),
        db::get_setting_bool(conn, db::NPC_BACKFILL_KEY).unwrap_or(false),
    ];
    flags.iter().filter(|&&done| !done).count()
}

/// Plan 52 F-02: Unified single-pass transactional backfill coordinator across all 8 modules
/// (nav_route, hangar, bgs_missions, colonization_timeline, career, engineering, incidents,
/// npc_encounters). Reads each `Journal.*.log` file once via `BufReader`, pre-filters by
/// event name before JSON parsing, keeps contexts in memory, and commits one transaction per file.
pub fn run_pending_backfills(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};

    if !dir.exists() {
        return Ok(0);
    }

    let need_nav = conn
        .query_row(
            "SELECT 1 FROM app_settings WHERE key = ?1",
            params![crate::journal::nav_route::NAV_ROUTE_BACKFILL_KEY],
            |_| Ok(()),
        )
        .optional()
        .ok()
        .flatten()
        .is_none();
    let need_hangar = !db::get_setting_bool(conn, db::HANGAR_BACKFILL_KEY).unwrap_or(false);
    let need_bgs = !db::get_setting_bool(conn, db::BGS_MISSIONS_BACKFILL_KEY).unwrap_or(false);
    let need_mission_rewards =
        !db::get_setting_bool(conn, db::MISSIONS_REWARDS_BACKFILL_KEY).unwrap_or(false);
    let need_col =
        !db::get_setting_bool(conn, db::COLONIZATION_TIMELINE_BACKFILL_KEY).unwrap_or(false);
    let need_career = !db::get_setting_bool(conn, db::CAREER_BACKFILL_KEY).unwrap_or(false);
    let need_eng = !db::get_setting_bool(conn, db::ENGINEERING_BACKFILL_KEY).unwrap_or(false);
    let need_inc = !db::get_setting_bool(conn, db::INCIDENTS_BACKFILL_KEY).unwrap_or(false);
    let need_npc = !db::get_setting_bool(conn, db::NPC_BACKFILL_KEY).unwrap_or(false);
    let need_screenshots = !db::get_setting_bool(
        conn,
        crate::journal::screenshot_events::SCREENSHOT_GEOTAG_BACKFILL_KEY,
    )
    .unwrap_or(false);
    let need_carrier_jumps = !db::get_setting_bool(
        conn,
        crate::journal::carrier_jumps::CARRIER_JUMP_BACKFILL_KEY,
    )
    .unwrap_or(false);
    let need_on_foot_crew = !db::get_setting_bool(conn, db::ON_FOOT_CREW_BACKFILL_KEY).unwrap_or(false);
    let need_cost_ledger = !db::get_setting_bool(conn, db::COST_LEDGER_BACKFILL_KEY).unwrap_or(false);
    let need_galaxy_journal =
        !db::get_setting_bool(conn, db::GALAXY_JOURNAL_BACKFILL_KEY).unwrap_or(false);

    let pending_count = [
        need_nav, need_hangar, need_bgs, need_mission_rewards, need_col, need_career, need_eng, need_inc, need_npc,
        need_screenshots, need_carrier_jumps, need_on_foot_crew, need_cost_ledger, need_galaxy_journal,
    ]
    .iter()
    .filter(|&&b| b)
    .count();
    if pending_count == 0 {
        return Ok(0);
    }

    let t0 = std::time::Instant::now();
    crate::diagnostics::log_line(
        "INFO",
        "backfill",
        &format!("Starting unified single-pass backfill ({pending_count} pending modules)"),
    );

    if need_hangar {
        crate::journal::hangar::reset_for_backfill(conn)?;
    }
    if need_bgs {
        crate::journal::bgs_missions::reset_for_backfill(conn)?;
    } else if need_mission_rewards {
        db::ensure_bgs_missions_schema(conn)?;
    }
    if need_col {
        crate::journal::colonization_timeline::reset_for_backfill(conn)?;
    }
    if need_career {
        db::ensure_career_schema(conn)?;
        db::reset_career_history(conn)?;
    }
    if need_eng {
        db::ensure_engineering_schema(conn)?;
        db::reset_engineering_history(conn)?;
    }
    if need_inc {
        db::ensure_incidents_schema(conn)?;
        db::reset_incidents(conn)?;
    }
    if need_npc {
        crate::journal::npc_encounters::reset_capture_state(conn);
    }
    if need_carrier_jumps {
        crate::journal::carrier_jumps::ensure_carrier_jump_schedule_schema(conn)?;
    }
    if need_on_foot_crew {
        db::ensure_on_foot_crew_schema(conn)?;
    }
    if need_cost_ledger {
        db::ensure_cost_ledger_schema(conn)?;
    }
    if need_galaxy_journal {
        db::ensure_galaxy_journal_schema(conn)?;
    }

    let mut journal_files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir for backfill: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|name| is_journal_log_filename(name))
        .collect();
    journal_files.sort();

    let mut nav_state = crate::journal::nav_route::NavRouteState::default();
    let mut hangar_ctx = crate::journal::hangar::HangarContext::default();
    let mut bgs_ctx = crate::journal::bgs_missions::LocationCtx::default();
    let mut col_ctx = crate::journal::colonization_timeline::LocationCtx::default();
    let mut inc_loc = db::IncidentLocation::default();
    let mut npc_pilot = PilotState::default();

    let mut events_dispatched = 0usize;

    for file_name in &journal_files {
        let Ok(file) = File::open(dir.join(file_name)) else {
            continue;
        };
        let _file_guard = crate::journal::npc_encounters::CurrentFileGuard::set(file_name);
        let tx = rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| format!("begin unified backfill tx ({file_name}): {e}"))?;
        let mut reader = BufReader::new(file);
        let mut line = String::new();

        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                if let Some(ev_name) = extract_event_name(trimmed) {
                    let want_nav = need_nav && crate::journal::nav_route::is_nav_route_event(ev_name);
                    let want_hangar = need_hangar && crate::journal::hangar::is_hangar_event(ev_name);
                    let want_bgs = (need_bgs || need_mission_rewards)
                        && crate::journal::bgs_missions::is_bgs_mission_event(ev_name);
                    let want_col_loc = need_col && crate::journal::colonization_timeline::is_location_event(ev_name);
                    let want_col_ev = need_col && crate::journal::colonization_timeline::is_colonization_timeline_event(ev_name);
                    let want_career = need_career && crate::journal::career::is_career_event(ev_name);
                    let want_eng = need_eng && crate::journal::engineering::is_engineering_event(ev_name);
                    let want_inc_ev = need_inc && crate::journal::incidents::is_incident_event(ev_name);
                    let want_inc_loc = need_inc && crate::journal::incidents::is_location_event(ev_name);
                    let want_npc = need_npc && crate::journal::npc_encounters::is_backfill_event(ev_name);
                    let want_screenshot = need_screenshots
                        && crate::journal::screenshot_events::is_screenshot_event(ev_name);
                    let want_carrier_jump = need_carrier_jumps
                        && crate::journal::carrier_jumps::is_carrier_jump_event(ev_name);
                    let want_on_foot_crew = need_on_foot_crew
                        && crate::journal::on_foot_crew::is_on_foot_crew_event(ev_name);
                    let want_cost_ledger = need_cost_ledger
                        && crate::journal::cost_ledger::is_cost_ledger_event(ev_name);
                    let want_galaxy_journal = need_galaxy_journal
                        && crate::journal::galaxy_journal::is_galaxy_journal_event(ev_name);

                    if want_nav
                        || want_hangar
                        || want_bgs
                        || want_col_loc
                        || want_col_ev
                        || want_career
                        || want_eng
                        || want_inc_ev
                        || want_inc_loc
                        || want_npc
                        || want_screenshot
                        || want_carrier_jump
                        || want_on_foot_crew
                        || want_cost_ledger
                        || want_galaxy_journal
                    {
                        if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                            let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                            events_dispatched += 1;

                            if want_nav {
                                crate::journal::nav_route::apply_route_event_pub(
                                    &mut nav_state,
                                    ev_name,
                                    &ev,
                                    ts,
                                );
                            }
                            if want_hangar {
                                crate::journal::hangar::handle_event_with_ctx(
                                    &tx,
                                    ev_name,
                                    &ev,
                                    ts,
                                    &mut hangar_ctx,
                                    false,
                                )?;
                            }
                            if want_bgs {
                                crate::journal::bgs_missions::handle_event_with_ctx(
                                    &tx,
                                    ev_name,
                                    &ev,
                                    ts,
                                    &mut bgs_ctx,
                                    false,
                                )?;
                            }
                            if want_col_loc {
                                crate::journal::colonization_timeline::track_location_pub(
                                    &mut col_ctx,
                                    &ev,
                                );
                            }
                            if want_col_ev && !ts.is_empty() {
                                crate::journal::colonization_timeline::dispatch_pub(
                                    &tx, ev_name, &ev, &col_ctx, ts,
                                )?;
                            }
                            if want_career && !ts.is_empty() {
                                crate::journal::career::handle_event(&tx, ev_name, &ev, ts)?;
                            }
                            if want_eng && !ts.is_empty() {
                                crate::journal::engineering::handle_event(&tx, ev_name, &ev, ts)?;
                            }
                            if want_inc_ev && !ts.is_empty() {
                                db::record_incident(&tx, ev_name, &ev, ts, &inc_loc)?;
                            }
                            if want_inc_loc {
                                crate::journal::incidents::track_location_pub(
                                    &mut inc_loc,
                                    ev_name,
                                    &ev,
                                );
                            }
                            if want_npc {
                                crate::journal::npc_encounters::replay_line_for_backfill_pub(
                                    &tx,
                                    &ev,
                                    &mut npc_pilot,
                                )?;
                            }
                            if want_screenshot {
                                crate::journal::screenshot_events::handle_event(
                                    &tx, ev_name, &ev, ts,
                                )?;
                            }
                            if want_carrier_jump {
                                crate::journal::carrier_jumps::handle_event(
                                    &tx, ev_name, &ev, ts,
                                )?;
                            }
                            if want_on_foot_crew {
                                crate::journal::on_foot_crew::handle_event(
                                    &tx, ev_name, &ev, ts,
                                )?;
                            }
                            if want_cost_ledger {
                                crate::journal::cost_ledger::handle_event(
                                    &tx, ev_name, &ev, ts,
                                )?;
                            }
                            if want_galaxy_journal && !ts.is_empty() {
                                crate::journal::galaxy_journal::handle_event(
                                    &tx, ev_name, &ev, ts,
                                )?;
                            }
                        }
                    }
                }
            }
            line.clear();
        }
        tx.commit()
            .map_err(|e| format!("commit unified backfill tx ({file_name}): {e}"))?;
    }

    let fin_tx = rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)
        .map_err(|e| format!("begin backfill finalize tx: {e}"))?;
    if need_nav {
        crate::journal::nav_route::finalize_backfill(&fin_tx, dir, nav_state)?;
    }
    if need_hangar {
        crate::journal::hangar::save_ctx_pub(&fin_tx, &hangar_ctx)?;
        let _ = crate::journal::hangar::read_modules_info_file(&fin_tx, dir);
        db::set_setting_bool(&fin_tx, db::HANGAR_BACKFILL_KEY, true)?;
    }
    if need_bgs || need_mission_rewards {
        crate::journal::bgs_missions::save_ctx_pub(&fin_tx, &bgs_ctx)?;
        if need_bgs {
            db::set_setting_bool(&fin_tx, db::BGS_MISSIONS_BACKFILL_KEY, true)?;
        }
        db::set_setting_bool(&fin_tx, db::MISSIONS_REWARDS_BACKFILL_KEY, true)?;
    }
    if need_col {
        db::set_setting_bool(&fin_tx, db::COLONIZATION_TIMELINE_BACKFILL_KEY, true)?;
    }
    if need_career {
        db::set_setting_bool(&fin_tx, db::CAREER_BACKFILL_KEY, true)?;
    }
    if need_eng {
        db::set_setting_bool(&fin_tx, db::ENGINEERING_BACKFILL_KEY, true)?;
    }
    if need_inc {
        db::set_setting_bool(&fin_tx, db::INCIDENTS_BACKFILL_KEY, true)?;
    }
    if need_npc {
        crate::journal::npc_encounters::reset_capture_state(&fin_tx);
        db::set_setting_bool(&fin_tx, db::NPC_BACKFILL_KEY, true)?;
    }
    if need_screenshots {
        db::set_setting_bool(
            &fin_tx,
            crate::journal::screenshot_events::SCREENSHOT_GEOTAG_BACKFILL_KEY,
            true,
        )?;
    }
    if need_carrier_jumps {
        db::set_setting_bool(
            &fin_tx,
            crate::journal::carrier_jumps::CARRIER_JUMP_BACKFILL_KEY,
            true,
        )?;
    }
    if need_on_foot_crew {
        db::set_setting_bool(&fin_tx, db::ON_FOOT_CREW_BACKFILL_KEY, true)?;
    }
    if need_cost_ledger {
        db::set_setting_bool(&fin_tx, db::COST_LEDGER_BACKFILL_KEY, true)?;
    }
    if need_galaxy_journal {
        db::set_setting_bool(&fin_tx, db::GALAXY_JOURNAL_BACKFILL_KEY, true)?;
    }
    fin_tx
        .commit()
        .map_err(|e| format!("commit backfill finalize tx: {e}"))?;

    let elapsed_ms = t0.elapsed().as_millis();
    crate::diagnostics::log_line(
        "INFO",
        "backfill",
        &format!(
            "Unified backfill finished: {pending_count} modules, {} files, {events_dispatched} events in {elapsed_ms} ms",
            journal_files.len()
        ),
    );
    Ok(events_dispatched)
}

/// Incrementally ingests all Journal.*.log files plus Cargo.json and Market.json in `dir`.
///
/// Resilient against mid-write partial lines: cursor byte offsets ONLY advance across complete
/// newline-terminated lines. Deduplicates 15-second ColonisationConstructionDepot pulses.
pub fn ingest_directory(conn: &Connection, dir: &Path) -> Result<IngestReport, String> {
    let mut report = IngestReport::default();
    if !dir.exists() {
        return Ok(report);
    }

    // Plan 52 F-02: single-pass transactional backfill across all 8 history modules (incl. NPC encounters).
    // Retry transiently if another connection holds a write lock past busy_timeout.
    for attempt in 0..3u32 {
        match run_pending_backfills(conn, dir) {
            Ok(_) => break,
            Err(e) => {
                let lower = e.to_ascii_lowercase();
                let is_busy = lower.contains("database is locked") || lower.contains("database is busy");
                if is_busy && attempt < 2 {
                    std::thread::sleep(std::time::Duration::from_millis(150 * u64::from(attempt + 1)));
                    continue;
                }
                crate::diagnostics::log_line("ERROR", "backfill", &format!("Unified backfill error: {e}"));
                break;
            }
        }
    }

    let mut pilot = db::load_pilot_state(conn)?;

    let mut journal_files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|name| is_journal_log_filename(name))
        .collect();
    journal_files.sort();

    for file_name in journal_files {
        let full_path = dir.join(&file_name);
        let file_report = ingest_single_journal_file(conn, &full_path, &file_name, &mut pilot)?;
        report.lines_processed += file_report.lines_processed;
        report.journal_changed |= file_report.journal_changed;
        report.depot_changed |= file_report.depot_changed;
        report.carrier_changed |= file_report.carrier_changed;
        report.body_changed |= file_report.body_changed;
    }

    // Sidecar JSON files (safe against transient empty/partial writes)
    let cargo_path = dir.join("Cargo.json");
    if cargo_path.exists() {
        if let Ok(changed) = ingest_cargo_sidecar(&cargo_path, &mut pilot) {
            report.journal_changed |= changed;
        }
    }

    let market_path = dir.join("Market.json");
    if market_path.exists() {
        if let Ok(changed) = ingest_market_sidecar(conn, &market_path) {
            report.carrier_changed |= changed;
            report.journal_changed |= changed;
        }
        // Cache per-station buyable commodity snapshots for the Construction tab's
        // docked-station highlighting (any station type, not just carriers).
        if let Ok(changed) = crate::journal::docked_market::cache_market_file(conn, dir) {
            report.journal_changed |= changed;
        }
    }

    // Plan 42: NavRoute.json is the source of truth for plotted hops (read after journal
    // events so a NavRouteClear in the same batch is reconciled by file timestamp).
    if let Ok(changed) = crate::journal::nav_route::read_nav_route_file(conn, dir) {
        report.journal_changed |= changed;
    }

    // Plan 43: ModulesInfo.json carries Power / Priority per slot for the current ship.
    if let Ok(changed) = crate::journal::hangar::read_modules_info_file(conn, dir) {
        report.journal_changed |= changed;
    }

    // Plan 48: cache Outfitting.json / Shipyard.json per MarketID (station catalogue).
    if let Ok(changed) = crate::journal::station_catalog::cache_station_catalog_files(conn, dir) {
        report.journal_changed |= changed;
    }

    if report.journal_changed || report.lines_processed > 0 {
        db::save_pilot_state(conn, &pilot)?;
    }

    Ok(report)
}

fn ingest_single_journal_file(
    conn: &Connection,
    path: &Path,
    file_name: &str,
    pilot: &mut PilotState,
) -> Result<IngestReport, String> {
    let mut report = IngestReport::default();
    let meta = fs::metadata(path).map_err(|e| format!("stat {file_name}: {e}"))?;
    let file_len = meta.len();

    let saved_offset: u64 = conn
        .query_row(
            "SELECT byte_offset FROM journal_cursor WHERE file_name = ?1",
            params![file_name],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .map_err(|e| format!("read cursor {file_name}: {e}"))?
        .map(|v| v.max(0) as u64)
        .unwrap_or(0);

    // If file was truncated/replaced, reset cursor to 0
    let start_offset = if file_len < saved_offset {
        0
    } else {
        saved_offset
    };

    if start_offset >= file_len {
        return Ok(report);
    }

    let mut file = File::open(path).map_err(|e| format!("open {file_name}: {e}"))?;
    file.seek(SeekFrom::Start(start_offset))
        .map_err(|e| format!("seek {file_name}: {e}"))?;

    let mut buf = Vec::new();
    file.read_to_end(&mut buf)
        .map_err(|e| format!("read {file_name}: {e}"))?;

    // Only advance across complete newline-terminated lines so half-written lines stay buffered!
    let Some(last_nl) = buf.iter().rposition(|&b| b == b'\n') else {
        return Ok(report);
    };
    let complete_len = last_nl + 1;
    let complete_slice = &buf[..complete_len];
    let text = String::from_utf8_lossy(complete_slice);

    // Plan 52 F-02 + F-07: wrap single-file ingest in one SQLite transaction and guard CURRENT_FILE.
    let _file_guard = crate::journal::npc_encounters::CurrentFileGuard::set(file_name);
    let tx = rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)
        .map_err(|e| format!("begin journal tx {file_name}: {e}"))?;
    let mut pending_drop = load_pending_drop(&tx);
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(ev) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        report.lines_processed += 1;
        // Plan 35 M35.3a: feed Layer 1 ship voice (in-memory ring, zero-AI).
        if let Some(voice_event) = ev.get("event").and_then(Value::as_str) {
            crate::journal::ship_voice::record_journal_event(voice_event, &ev);
        }
        apply_journal_event(&tx, path, &ev, pilot, &mut pending_drop, &mut report)?;
    }
    save_pending_drop(&tx, pending_drop.as_ref())?;

    let new_offset = (start_offset + complete_len as u64) as i64;
    let now = Utc::now().to_rfc3339();
    tx.execute(
        r#"
        INSERT INTO journal_cursor (file_name, byte_offset, updated_at)
        VALUES (?1, ?2, ?3)
        ON CONFLICT(file_name) DO UPDATE SET
            byte_offset = excluded.byte_offset,
            updated_at = excluded.updated_at
        "#,
        params![file_name, new_offset, now],
    )
    .map_err(|e| format!("save cursor {file_name}: {e}"))?;
    tx.commit()
        .map_err(|e| format!("commit journal tx {file_name}: {e}"))?;

    Ok(report)
}

/// Resolves the `system_address` if this journal event belongs to any registered managed system
/// (always including Primary Home HIP 88323 and any dynamically adopted colony like HIP 88536).
/// Returns `None` when the event explicitly names an unmanaged star system (e.g. Sol).
fn resolve_managed_system_address(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
) -> Option<i64> {
    if let Some(addr) = ev.get("SystemAddress").and_then(Value::as_i64) {
        return if db::is_managed_system(conn, addr) {
            Some(addr)
        } else {
            None
        };
    }
    if let Some(sys) = ev.get("StarSystem").and_then(Value::as_str) {
        return db::find_managed_system_by_name(conn, sys);
    }
    if let Some(addr) = pilot.current_system_address {
        if db::is_managed_system(conn, addr) {
            return Some(addr);
        }
        return None;
    }
    pilot
        .current_system
        .as_deref()
        .and_then(|s| db::find_managed_system_by_name(conn, s))
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct PendingDrop {
    name: String,
    market_id: Option<i64>,
}

fn load_pending_drop(conn: &Connection) -> Option<PendingDrop> {
    let raw = db::get_setting_str(conn, "last_sc_drop_json")?;
    if raw.trim().is_empty() {
        return None;
    }
    serde_json::from_str(&raw).ok()
}

fn save_pending_drop(conn: &Connection, drop_info: Option<&PendingDrop>) -> Result<(), String> {
    match drop_info {
        Some(d) => {
            let encoded = serde_json::to_string(d).unwrap_or_default();
            db::set_setting_str(conn, "last_sc_drop_json", &encoded)
        }
        None => db::set_setting_str(conn, "last_sc_drop_json", ""),
    }
}

fn bind_drop_target_to_body(
    conn: &Connection,
    system_address: i64,
    drop_info: &PendingDrop,
    body_id: i64,
) -> Result<bool, String> {
    let mut changed = false;
    if let Some(mid) = drop_info.market_id {
        let st_updated = conn
            .execute(
                "UPDATE system_stations SET body_id = ?1 WHERE market_id = ?2 AND (body_id IS NULL OR body_id != ?1)",
                params![body_id, mid],
            )
            .map_err(|e| format!("bind dropped station body: {e}"))?;
        let dep_updated = conn
            .execute(
                "UPDATE active_depots SET body_id = COALESCE(body_id, ?1) WHERE market_id = ?2 AND body_id IS NULL",
                params![body_id, mid],
            )
            .map_err(|e| format!("bind dropped depot body: {e}"))?;
        if dep_updated > 0 {
            let _ = db::auto_link_depot(conn, mid);
        }
        changed |= st_updated > 0 || dep_updated > 0;
    }
    let clean_name = drop_info.name.trim();
    if !clean_name.is_empty() && !clean_name.starts_with('$') {
        let sig_updated = conn
            .execute(
                "UPDATE system_signals SET body_id = ?1 WHERE system_address = ?2 AND LOWER(signal_name) = LOWER(?3) AND (body_id IS NULL OR body_id != ?1)",
                params![body_id, system_address, clean_name],
            )
            .map_err(|e| format!("bind dropped signal body: {e}"))?;
        changed |= sig_updated > 0;
    }
    Ok(changed)
}

fn apply_journal_event(
    conn: &Connection,
    journal_path: &Path,
    ev: &Value,
    pilot: &mut PilotState,
    pending_drop: &mut Option<PendingDrop>,
    report: &mut IngestReport,
) -> Result<(), String> {
    let Some(event_name) = ev.get("event").and_then(Value::as_str) else {
        return Ok(());
    };
    let ts = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    // Plan 41: NPC encounter registry (ShipTargeted / Bounty / ReceiveText, plus
    // FSDJump / LoadGame which close the pending target). Never fails ingest.
    if matches!(
        event_name,
        "ShipTargeted" | "Bounty" | "ReceiveText" | "FSDJump" | "LoadGame"
    ) {
        let _ = crate::journal::npc_encounters::handle_event(conn, event_name, ev, pilot, &ts);
    }

    // Plan 42: plotted route progress (NavRouteClear / FSDTarget / hyperspace StartJump / FSDJump).
    if matches!(
        event_name,
        "NavRouteClear" | "FSDTarget" | "StartJump" | "FSDJump"
    ) {
        if crate::journal::nav_route::handle_journal_event(conn, event_name, ev, &ts) {
            report.journal_changed = true;
        }
    }

    // Plan 79: real journal cartography (visited_systems + recent_jumps from FSDJump/Location).
    if crate::journal::galaxy_journal::is_galaxy_journal_event(event_name) {
        match crate::journal::galaxy_journal::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.galaxy", &format!("galaxy journal event {event_name} skipped: {e}")),
        }
    }

    // Plan 90 M90.4: automatic expedition waypoint check-ins on FSDJump / Location.
    if matches!(event_name, "FSDJump" | "Location") {
        if let Some(star_system) = ev.get("StarSystem").and_then(Value::as_str) {
            let cmdr = pilot.cmdr_name.as_deref().unwrap_or("Commander");
            let src = if event_name == "FSDJump" {
                "journal_jump"
            } else {
                "journal_location"
            };
            if let Ok(hits) = crate::db::auto_checkin_expedition_waypoints(
                conn,
                star_system,
                &ts,
                "local:default",
                cmdr,
                src,
            ) {
                if hits > 0 {
                    report.journal_changed = true;
                }
            }
        }
    }

    // Plan 80 (M80.1): local-only in-game wing auto-detection (WingJoin/WingAdd/WingLeave/WingInvite/Shutdown).
    if crate::journal::wing::is_wing_event(event_name) {
        match crate::journal::wing::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.wing", &format!("wing event {event_name} skipped: {e}")),
        }
    }

    // Plan 43: ship hangar & stored modules (Loadout, StoredShips, StoredModules,
    // shipyard swaps/transfers/sales/renames, module storage moves, location context).
    if crate::journal::hangar::is_hangar_event(event_name) {
        match crate::journal::hangar::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.hangar", &format!("hangar event {event_name} skipped: {e}")),
        }
    }

    // Plan 44: BGS mission influence ledger (MissionAccepted, Missions, CargoDepot,
    // MissionCompleted.FactionEffects, MissionFailed / MissionAbandoned / MissionRedirected,
    // plus Location / FSDJump / CarrierJump for origin system and system names).
    // Runs alongside the existing MissionCompleted finance write, which is unchanged.
    if crate::journal::bgs_missions::is_bgs_mission_event(event_name) {
        match crate::journal::bgs_missions::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.bgs_missions", &format!("bgs mission event {event_name} skipped: {e}")),
        }
    }

    // Plan 45: colonization timeline (ColonisationSystemClaim, ColonisationBeaconDeployed,
    // depot milestones derived from ColonisationConstructionDepot, Statistics.Squadron bank
    // counters). Runs beside the existing depot handling, which is unchanged.
    if crate::journal::colonization_timeline::is_colonization_timeline_event(event_name) {
        match crate::journal::colonization_timeline::handle_event(conn, event_name, ev, pilot, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.colonization_timeline", &format!("colonization timeline event {event_name} skipped: {e}")),
        }
    }

    // Plan 46: commander career snapshots (Statistics, Rank, Progress, Reputation,
    // SquadronStartup). Stores a snapshot only when the payload changes. Plan 45's
    // squadron_bank_snapshots writer is unchanged; career only reads that table.
    if crate::journal::career::is_career_event(event_name) {
        match crate::journal::career::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.career", &format!("career event {event_name} skipped: {e}")),
        }
    }

    // Plan 47: engineering bench (EngineerProgress list or single form, EngineerCraft rolls,
    // Synthesis). Engineered modules are read from Plan 43 hangar tables at query time.
    if crate::journal::engineering::is_engineering_event(event_name) {
        match crate::journal::engineering::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.engineering", &format!("engineering event {event_name} skipped: {e}")),
        }
    }

    // Plan 49: cockpit incident log (HeatWarning, HeatDamage, ShieldState, HullDamage,
    // UnderAttack, SystemsShutdown, DockingDenied, Died, Resurrect). Location is read from
    // pilot_state; pilot_state itself is not modified here.
    if crate::journal::incidents::is_incident_event(event_name) {
        match crate::journal::incidents::handle_event(conn, event_name, ev, pilot, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.incidents", &format!("cockpit incident {event_name} skipped: {e}")),
        }
    }

    // Plan 57: authoritative journal Screenshot geotags (Filename, System, Body, Latitude, Longitude, Heading, Altitude).
    if crate::journal::screenshot_events::is_screenshot_event(event_name) {
        match crate::journal::screenshot_events::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.screenshot_events", &format!("Screenshot event skipped: {e}")),
        }
    }

    // Plan 59: Squadron/Fleet Carrier jump schedule & countdown.
    if crate::journal::carrier_jumps::is_carrier_jump_event(event_name) {
        match crate::journal::carrier_jumps::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => {
                if changed {
                    report.carrier_changed = true;
                    report.journal_changed = true;
                }
            }
            Err(e) => crate::diagnostics::log_line("WARN", "journal.carrier_jumps", &format!("carrier jump event {event_name} skipped: {e}")),
        }
    }

    // Plan 60: On-foot kit (suit loadouts, backpack) & hired NPC crew wages ledger.
    if crate::journal::on_foot_crew::is_on_foot_crew_event(event_name) {
        match crate::journal::on_foot_crew::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.on_foot_crew", &format!("on-foot/crew event {event_name} skipped: {e}")),
        }
    }

    // Plan 61: Crime, fines & cost of mistakes ledger.
    if crate::journal::cost_ledger::is_cost_ledger_event(event_name) {
        match crate::journal::cost_ledger::handle_event(conn, event_name, ev, &ts) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.cost_ledger", &format!("cost ledger event {event_name} skipped: {e}")),
        }
    }

    // Plan 48: Outfitting / Shipyard / Market events are snapshot markers for the
    // per-station outfitting and shipyard catalogue.
    if crate::journal::station_catalog::is_station_catalog_event(event_name) {
        // Read companion files from the directory that holds this journal.
        let catalog_dir = journal_path.parent().unwrap_or_else(|| Path::new("."));
        match crate::journal::station_catalog::handle_journal_event(
            conn,
            catalog_dir,
            event_name,
            ev,
        ) {
            Ok(changed) => report.journal_changed |= changed,
            Err(e) => crate::diagnostics::log_line("WARN", "journal.station_catalog", &format!("station catalogue event {event_name} skipped: {e}")),
        }
    }

    match event_name {
        "Commander" => {
            if let Some(name) = ev.get("Name").and_then(Value::as_str) {
                pilot.cmdr_name = Some(name.to_string());
                pilot.updated_at = Some(ts);
                report.journal_changed = true;
            }
        }
        "LoadGame" => {
            if let Some(c) = ev.get("Commander").and_then(Value::as_str) {
                pilot.cmdr_name = Some(c.to_string());
            }
            if let Some(credits) = ev.get("Credits").and_then(Value::as_i64) {
                let _ = db::record_finance_event(
                    conn,
                    &ts,
                    "balance_snapshot",
                    0,
                    Some(credits),
                    Some("LoadGame"),
                );
            }
            pilot.ship_type = ev
                .get("Ship_Localised")
                .or_else(|| ev.get("Ship"))
                .and_then(Value::as_str)
                .map(str::to_string);
            pilot.ship_name = ev
                .get("ShipName")
                .and_then(Value::as_str)
                .map(str::to_string);
            pilot.ship_ident = ev
                .get("ShipIdent")
                .and_then(Value::as_str)
                .map(str::to_string);
            pilot.updated_at = Some(ts);
            report.journal_changed = true;
        }
        "Location" | "FSDJump" => {
            if event_name == "FSDJump" {
                *pending_drop = None;
            }
            if let Some(sys) = ev.get("StarSystem").and_then(Value::as_str) {
                pilot.current_system = Some(sys.to_string());
            }
            if let Some(addr) = ev.get("SystemAddress").and_then(Value::as_i64) {
                pilot.current_system_address = Some(addr);
            }
            if let Some(body) = ev.get("Body").and_then(Value::as_str) {
                pilot.current_body_name = Some(body.to_string());
            }
            if let Some(bid) = ev.get("BodyID").and_then(Value::as_i64) {
                pilot.current_body_id = Some(bid);
            }
            if let Some(docked) = ev.get("Docked").and_then(Value::as_bool) {
                pilot.docked = docked;
                if !docked {
                    pilot.docked_station = None;
                    pilot.docked_market_id = None;
                }
            }
            if let Some(st) = ev.get("StationName").and_then(Value::as_str) {
                pilot.docked_station = Some(st.to_string());
            }
            if let Some(mid) = ev.get("MarketID").and_then(Value::as_i64) {
                pilot.docked_market_id = Some(mid);
                if let Some(st) = ev.get("StationName").and_then(Value::as_str) {
                    if sync_station_and_depot_rename(conn, mid, st, &ts)? {
                        report.depot_changed = true;
                    }
                    let st_type = ev
                        .get("StationType")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    if pilot.docked {
                        if let Some(sys_addr) = resolve_managed_system_address(conn, ev, pilot) {
                            let is_carrier = st_type.eq_ignore_ascii_case("FleetCarrier")
                                || st_type.eq_ignore_ascii_case("SquadronCarrier");
                            if is_construction_depot_station(ev, st_type) {
                                if register_docked_construction_depot(
                                    conn, sys_addr, mid, st, pilot, &ts,
                                )? {
                                    report.depot_changed = true;
                                }
                            } else if !is_carrier && !st_type.is_empty() {
                                upsert_docked_station_metadata(
                                    conn,
                                    sys_addr,
                                    ev,
                                    mid,
                                    st,
                                    st_type,
                                    pilot.current_body_id,
                                    &ts,
                                )?;
                                mark_matching_depot_completed_if_permanent(conn, mid, &ts)?;
                            }
                        }
                    }
                }
            }
            if let Some(sys_addr) = resolve_managed_system_address(conn, ev, pilot) {
                if ingest_system_bgs_event(conn, sys_addr, ev, &ts)? {
                    report.body_changed = true;
                }
            }
            pilot.updated_at = Some(ts);
            report.journal_changed = true;
        }
        "SupercruiseEntry" => {
            *pending_drop = None;
        }
        "SupercruiseExit" | "ApproachBody" => {
            if let Some(bid) = ev.get("BodyID").and_then(Value::as_i64) {
                pilot.current_body_id = Some(bid);
                if event_name == "SupercruiseExit" {
                    if let Some(sys_addr) = resolve_managed_system_address(conn, ev, pilot) {
                        let btype = ev.get("BodyType").and_then(Value::as_str).unwrap_or("");
                        let is_physical_body = matches!(btype, "Planet" | "Star" | "Moon" | "");
                        if is_physical_body {
                            if let Some(drop_info) = pending_drop.take() {
                                if bind_drop_target_to_body(conn, sys_addr, &drop_info, bid)? {
                                    report.body_changed = true;
                                }
                            }
                        } else {
                            *pending_drop = None;
                        }
                    }
                }
            }
            if let Some(body) = ev.get("Body").and_then(Value::as_str) {
                pilot.current_body_name = Some(body.to_string());
            }
            pilot.updated_at = Some(ts);
            report.journal_changed = true;
        }
        "Docked" => {
            if let Some(sys) = ev.get("StarSystem").and_then(Value::as_str) {
                pilot.current_system = Some(sys.to_string());
            }
            if let Some(addr) = ev.get("SystemAddress").and_then(Value::as_i64) {
                pilot.current_system_address = Some(addr);
            }
            let station_name = ev
                .get("StationName")
                .and_then(Value::as_str)
                .unwrap_or("Unknown Station");
            let station_type = ev
                .get("StationType")
                .and_then(Value::as_str)
                .unwrap_or("Unknown");
            let market_id = ev.get("MarketID").and_then(Value::as_i64);

            pilot.docked = true;
            pilot.docked_station = Some(station_name.to_string());
            pilot.docked_market_id = market_id;
            pilot.updated_at = Some(ts.clone());
            report.journal_changed = true;

            // Propagate any in-game station/depot rename immediately by MarketID
            if let Some(mid) = market_id {
                if sync_station_and_depot_rename(conn, mid, station_name, &ts)? {
                    report.depot_changed = true;
                }
            }

            // Record permanent stations in any managed system, and register Space/PlanetaryConstructionDepots
            // directly in active_depots even if Elite Dangerous skips emitting ColonisationConstructionDepot.
            if let Some(sys_addr) = resolve_managed_system_address(conn, ev, pilot) {
                if let Some(mid) = market_id {
                    let is_depot = is_construction_depot_station(ev, station_type);
                    let is_carrier = station_type.eq_ignore_ascii_case("FleetCarrier")
                        || station_type.eq_ignore_ascii_case("SquadronCarrier");
                    if is_depot {
                        if register_docked_construction_depot(
                            conn, sys_addr, mid, station_name, pilot, &ts,
                        )? {
                            report.depot_changed = true;
                        }
                    } else if !is_carrier {
                        upsert_docked_station_metadata(
                            conn,
                            sys_addr,
                            ev,
                            mid,
                            station_name,
                            station_type,
                            pilot.current_body_id,
                            &ts,
                        )?;
                        mark_matching_depot_completed_if_permanent(conn, mid, &ts)?;
                    }
                }
            }
        }
        "Undocked" => {
            if let (Some(mid), Some(st)) = (
                ev.get("MarketID").and_then(Value::as_i64),
                ev.get("StationName").and_then(Value::as_str),
            ) {
                if sync_station_and_depot_rename(conn, mid, st, &ts)? {
                    report.depot_changed = true;
                }
            }
            pilot.docked = false;
            pilot.docked_station = None;
            pilot.docked_market_id = None;
            pilot.updated_at = Some(ts);
            report.journal_changed = true;
        }
        "DockingRequested" | "DockingGranted" => {
            if let (Some(mid), Some(st)) = (
                ev.get("MarketID").and_then(Value::as_i64),
                ev.get("StationName").and_then(Value::as_str),
            ) {
                if sync_station_and_depot_rename(conn, mid, st, &ts)? {
                    report.depot_changed = true;
                    report.journal_changed = true;
                }
            }
        }
        "SupercruiseDestinationDrop" => {
            let dest_name = ev
                .get("Type_Localised")
                .or_else(|| ev.get("Type"))
                .and_then(Value::as_str);
            let mid = ev.get("MarketID").and_then(Value::as_i64);
            if let (Some(mid), Some(st)) = (mid, dest_name) {
                if !st.starts_with('$') && sync_station_and_depot_rename(conn, mid, st, &ts)? {
                    report.depot_changed = true;
                    report.journal_changed = true;
                }
            }
            if resolve_managed_system_address(conn, ev, pilot).is_some() {
                if let Some(st) = dest_name {
                    if !st.starts_with('$') {
                        *pending_drop = Some(PendingDrop {
                            name: st.to_string(),
                            market_id: mid,
                        });
                    }
                }
            }
        }
        "FSSSignalDiscovered" => {
            if let Some(sys_addr) = ev
                .get("SystemAddress")
                .and_then(Value::as_i64)
                .filter(|&a| db::is_managed_system(conn, a))
            {
                let sig_type = ev
                    .get("SignalType")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let sig_name = ev
                    .get("SignalName_Localised")
                    .or_else(|| ev.get("SignalName"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let is_station = ev
                    .get("IsStation")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);

                let interesting_type = matches!(
                    sig_type.as_deref(),
                    Some(
                        "Outpost"
                            | "Installation"
                            | "Station"
                            | "Megaship"
                            | "FleetCarrier"
                            | "SquadronCarrier"
                    )
                ) || sig_name.to_ascii_lowercase().contains("construction")
                    || sig_name.to_ascii_lowercase().contains("colonisation");

                if !sig_name.is_empty() && (is_station || interesting_type) {
                    let key = format!(
                        "{}::{}",
                        sig_type.as_deref().unwrap_or("Signal"),
                        sig_name
                    );
                    conn.execute(
                        r#"
                        INSERT INTO system_signals (system_address, signal_key, signal_name, signal_type, is_station, updated_at)
                        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                        ON CONFLICT(system_address, signal_key) DO UPDATE SET
                            signal_name = excluded.signal_name,
                            signal_type = excluded.signal_type,
                            is_station = excluded.is_station,
                            updated_at = excluded.updated_at
                        "#,
                        params![
                            sys_addr,
                            key,
                            sig_name,
                            sig_type,
                            if is_station { 1 } else { 0 },
                            ts
                        ],
                    )
                    .map_err(|e| format!("upsert signal: {e}"))?;
                    report.journal_changed = true;
                }
            }
        }
        "Scan" => {
            if let Some(bname) = ev.get("BodyName").and_then(Value::as_str) {
                let _ = db::record_exploration_event(conn, &ts, "scan", bname);
            }
            if let Some(sys_addr) = ev
                .get("SystemAddress")
                .and_then(Value::as_i64)
                .filter(|&a| db::is_managed_system(conn, a))
            {
                if handle_managed_system_scan(conn, sys_addr, ev, &ts)? {
                    report.body_changed = true;
                    report.journal_changed = true;
                }
            }
        }
        "SAASignalsFound" | "FSSBodySignals" => {
            if let Some(sys_addr) = ev
                .get("SystemAddress")
                .and_then(Value::as_i64)
                .filter(|&a| db::is_managed_system(conn, a))
            {
                if handle_saa_signals_found(conn, sys_addr, ev, &ts)? {
                    report.body_changed = true;
                    report.journal_changed = true;
                }
            }
        }
        "ApproachSettlement" => {
            if let Some(sys_addr) = resolve_managed_system_address(conn, ev, pilot) {
                if let (Some(bid), Some(name)) = (
                    ev.get("BodyID").and_then(Value::as_i64),
                    ev.get("Name_Localised")
                        .or_else(|| ev.get("Name"))
                        .and_then(Value::as_str),
                ) {
                    let lat = ev.get("Latitude").and_then(Value::as_f64);
                    let lon = ev.get("Longitude").and_then(Value::as_f64);
                    let _ = db::record_surface_poi_for_system(
                        conn,
                        sys_addr,
                        bid,
                        name,
                        "settlement",
                        lat,
                        lon,
                        &ts,
                    );
                    report.journal_changed = true;
                }
            }
        }
        "ColonisationConstructionDepot" => {
            if handle_construction_depot(conn, ev, pilot, &ts)? {
                report.depot_changed = true;
                report.journal_changed = true;
            }
        }
        "ColonisationContribution" => {
            if handle_construction_contribution(conn, ev, pilot, &ts)? {
                report.depot_changed = true;
                report.journal_changed = true;
            }
        }
        "CarrierLocation" | "CarrierJump" => {
            if handle_carrier_location(conn, ev, pilot, &ts)? {
                report.carrier_changed = true;
                report.journal_changed = true;
            }
        }
        "CarrierStats" => {
            if let Some(fin) = ev.get("Finance") {
                if let Some(bal) = fin.get("CarrierBalance").and_then(Value::as_i64) {
                    let _ = db::set_setting_str(conn, "carrier_finance_balance", &bal.to_string());
                }
                if let Some(res) = fin.get("ReserveBalance").and_then(Value::as_i64) {
                    let _ = db::set_setting_str(conn, "carrier_finance_reserve", &res.to_string());
                }
            }
            if handle_carrier_stats(conn, ev, pilot, &ts)? {
                report.carrier_changed = true;
                report.journal_changed = true;
            }
        }
        "CargoTransfer" => {
            if handle_cargo_transfer(conn, ev, pilot, &ts)? {
                report.carrier_changed = true;
                report.journal_changed = true;
            }
        }
        "Cargo" => {
            if let Some(inv) = ev.get("Inventory").and_then(Value::as_array) {
                let items = parse_cargo_array(inv);
                pilot.cargo_count = ev
                    .get("Count")
                    .and_then(Value::as_i64)
                    .unwrap_or_else(|| items.iter().map(|i| i.count).sum());
                pilot.cargo = items;
                pilot.updated_at = Some(ts);
                report.journal_changed = true;
            }
        }
        "Touchdown" => {
            if let Some(body) = ev.get("Body").and_then(Value::as_str) {
                let _ = db::set_setting_str(conn, "mining_active_body", body);
            }
        }
        "Liftoff" => {
            let _ = db::set_setting_str(conn, "mining_active_srv", "");
        }
        "LaunchSRV" => {
            if let Some(srv) = ev.get("SRVType").and_then(Value::as_str) {
                let _ = db::set_setting_str(conn, "mining_active_srv", srv);
                report.journal_changed = true;
            }
        }
        "DockSRV" => {
            let _ = db::set_setting_str(conn, "mining_active_srv", "");
            report.journal_changed = true;
        }
        "MiningRefined" => {
            let raw_sym = ev.get("Type").and_then(Value::as_str).unwrap_or("");
            let symbol = normalize_commodity_symbol(raw_sym);
            if !symbol.is_empty() {
                let display = ev
                    .get("Type_Localised")
                    .and_then(Value::as_str)
                    .unwrap_or(&symbol);
                let active_body = db::get_setting_str(conn, "mining_active_body");
                let active_srv = db::get_setting_str(conn, "mining_active_srv");
                let _ = db::record_mining_yield(
                    conn,
                    &ts,
                    "refined",
                    &symbol,
                    display,
                    1,
                    active_body.as_deref().filter(|s| !s.is_empty()),
                    active_srv.as_deref().filter(|s| !s.is_empty()),
                );
                report.journal_changed = true;
            }
        }
        "MaterialCollected" => {
            let category = ev
                .get("Category")
                .and_then(Value::as_str)
                .unwrap_or("Raw")
                .to_ascii_lowercase();
            let raw_name = ev.get("Name").and_then(Value::as_str).unwrap_or("");
            let symbol = normalize_commodity_symbol(raw_name);
            let count = ev.get("Count").and_then(Value::as_i64).unwrap_or(1).max(1);
            if !symbol.is_empty() {
                let display = ev
                    .get("Name_Localised")
                    .and_then(Value::as_str)
                    .unwrap_or(&symbol);
                let active_body = db::get_setting_str(conn, "mining_active_body");
                let active_srv = db::get_setting_str(conn, "mining_active_srv");
                let _ = db::record_mining_yield(
                    conn,
                    &ts,
                    "raw_material",
                    &symbol,
                    display,
                    count,
                    active_body.as_deref().filter(|s| !s.is_empty()),
                    active_srv.as_deref().filter(|s| !s.is_empty()),
                );
                let _ = db::increment_pilot_material(conn, &category, &symbol, display, count, &ts);
                report.journal_changed = true;
            }
        }
        "ProspectedAsteroid" => {
            let motherlode = ev
                .get("MotherlodeMaterial_Localised")
                .or_else(|| ev.get("MotherlodeMaterial"))
                .and_then(Value::as_str);
            let content = ev
                .get("Content_Localised")
                .or_else(|| ev.get("Content"))
                .and_then(Value::as_str);
            let mut mats: Vec<db::ProspectorMaterial> = Vec::new();
            if let Some(arr) = ev.get("Materials").and_then(Value::as_array) {
                for m in arr {
                    let name = m
                        .get("Name_Localised")
                        .or_else(|| m.get("Name"))
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let prop = m.get("Proportion").and_then(Value::as_f64).unwrap_or(0.0);
                    if !name.is_empty() {
                        mats.push(db::ProspectorMaterial {
                            name,
                            proportion: prop,
                        });
                    }
                }
            }
            let mats_json = serde_json::to_string(&mats).unwrap_or_else(|_| "[]".to_string());
            let active_body = db::get_setting_str(conn, "mining_active_body");
            let _ = db::record_prospected_asteroid(
                conn,
                &ts,
                active_body.as_deref().filter(|s| !s.is_empty()),
                motherlode,
                content,
                &mats_json,
            );
            report.journal_changed = true;
        }
        "AsteroidCracked" => {
            let body = ev.get("Body").and_then(Value::as_str);
            let _ = db::record_mining_yield(
                conn,
                &ts,
                "core_cracked",
                "asteroid_core",
                "Asteroid Core",
                1,
                body,
                None,
            );
            report.journal_changed = true;
        }
        "Materials" => {
            for (json_key, cat) in [
                ("Raw", "raw"),
                ("Manufactured", "manufactured"),
                ("Encoded", "encoded"),
            ] {
                if let Some(arr) = ev.get(json_key).and_then(Value::as_array) {
                    for item in arr {
                        let raw_name = item.get("Name").and_then(Value::as_str).unwrap_or("");
                        let sym = normalize_commodity_symbol(raw_name);
                        if sym.is_empty() {
                            continue;
                        }
                        let display = item
                            .get("Name_Localised")
                            .and_then(Value::as_str)
                            .unwrap_or(&sym);
                        let count = item.get("Count").and_then(Value::as_i64).unwrap_or(0);
                        let _ = db::upsert_pilot_material(conn, cat, &sym, display, count, &ts);
                    }
                }
            }
            report.journal_changed = true;
        }
        "ShipLocker" => {
            for (json_key, cat) in [
                ("Items", "locker_item"),
                ("Components", "locker_component"),
                ("Data", "locker_data"),
            ] {
                if let Some(arr) = ev.get(json_key).and_then(Value::as_array) {
                    for item in arr {
                        let raw_name = item.get("Name").and_then(Value::as_str).unwrap_or("");
                        let sym = normalize_commodity_symbol(raw_name);
                        if sym.is_empty() {
                            continue;
                        }
                        let display = item
                            .get("Name_Localised")
                            .and_then(Value::as_str)
                            .unwrap_or(&sym);
                        let count = item.get("Count").and_then(Value::as_i64).unwrap_or(0);
                        let _ = db::upsert_pilot_material(conn, cat, &sym, display, count, &ts);
                    }
                }
            }
        }
        "MarketBuy" => {
            let cost = ev.get("TotalCost").and_then(Value::as_i64).unwrap_or(0);
            let qty = ev.get("Count").and_then(Value::as_i64).unwrap_or(0);
            let name = ev
                .get("Type_Localised")
                .or_else(|| ev.get("Type"))
                .and_then(Value::as_str)
                .unwrap_or("Commodity");
            let detail = format!("Bought {qty}t {name}");
            let _ = db::record_finance_event(conn, &ts, "market_buy", -cost, None, Some(&detail));
        }
        "MarketSell" => {
            let sale = ev.get("TotalSale").and_then(Value::as_i64).unwrap_or(0);
            let qty = ev.get("Count").and_then(Value::as_i64).unwrap_or(0);
            let name = ev
                .get("Type_Localised")
                .or_else(|| ev.get("Type"))
                .and_then(Value::as_str)
                .unwrap_or("Commodity");
            let detail = format!("Sold {qty}t {name}");
            let _ = db::record_finance_event(conn, &ts, "market_sell", sale, None, Some(&detail));
        }
        "MissionCompleted" => {
            let reward = ev.get("Reward").and_then(Value::as_i64).unwrap_or(0);
            if reward > 0 {
                let name = ev
                    .get("LocalisedName")
                    .or_else(|| ev.get("Name"))
                    .and_then(Value::as_str)
                    .unwrap_or("Mission");
                let _ = db::record_finance_event(
                    conn,
                    &ts,
                    "mission_completed",
                    reward,
                    None,
                    Some(name),
                );
            }
        }
        "RedeemVoucher" => {
            let amt = ev.get("Amount").and_then(Value::as_i64).unwrap_or(0);
            if amt > 0 {
                let kind = ev.get("Type").and_then(Value::as_str).unwrap_or("Voucher");
                let _ = db::record_finance_event(
                    conn,
                    &ts,
                    "redeem_voucher",
                    amt,
                    None,
                    Some(kind),
                );
            }
        }
        "CarrierBankTransfer" => {
            let deposit = ev.get("Deposit").and_then(Value::as_i64).unwrap_or(0);
            let withdraw = ev.get("Withdraw").and_then(Value::as_i64).unwrap_or(0);
            let player_bal = ev.get("PlayerBalance").and_then(Value::as_i64);
            if let Some(cbal) = ev.get("CarrierBalance").and_then(Value::as_i64) {
                let _ = db::set_setting_str(conn, "carrier_finance_balance", &cbal.to_string());
            }
            let delta = withdraw - deposit;
            let detail = if deposit > 0 {
                "Deposited to Carrier Bank"
            } else {
                "Withdrew from Carrier Bank"
            };
            let _ = db::record_finance_event(
                conn,
                &ts,
                "carrier_bank_transfer",
                delta,
                player_bal,
                Some(detail),
            );
        }
        "SAAScanComplete" => {
            if let Some(bname) = ev.get("BodyName").and_then(Value::as_str) {
                let _ = db::record_exploration_event(conn, &ts, "saa_map", bname);
            }
        }
        "ScanOrganic" => {
            let species = ev
                .get("Species_Localised")
                .or_else(|| ev.get("Species"))
                .and_then(Value::as_str)
                .unwrap_or("Organic");
            let _ = db::record_exploration_event(conn, &ts, "exobiology", species);
        }
        _ => {}
    }

    Ok(())
}

fn handle_managed_system_scan(
    conn: &Connection,
    system_address: i64,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    let Some(body_id) = ev.get("BodyID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let Some(body_name) = ev.get("BodyName").and_then(Value::as_str) else {
        return Ok(false);
    };
    // Skip asteroid belt clusters (not planets/stars)
    if body_name.contains("Belt Cluster") {
        return Ok(false);
    }

    let is_star = ev.get("StarType").and_then(Value::as_str).is_some();
    let planet_class = ev.get("PlanetClass").and_then(Value::as_str);
    if !is_star && planet_class.is_none() {
        return Ok(false);
    }

    let body_type = if is_star { "Star" } else { "Planet" };
    let sub_type = ev
        .get("StarType")
        .or_else(|| ev.get("PlanetClass"))
        .and_then(Value::as_str);

    let (parent_type, parent_id) = ev
        .get("Parents")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(Value::as_object)
        .and_then(|obj| obj.iter().next())
        .map(|(k, v)| (k.as_str(), v.as_i64().unwrap_or(0)))
        .unwrap_or(("Null", 0));

    let deg_to_rad = std::f64::consts::PI / 180.0;
    let dist_ls = ev.get("DistanceFromArrivalLS").and_then(Value::as_f64);
    let radius_m = ev.get("Radius").and_then(Value::as_f64);
    let (mass, mass_unit) = if let Some(sm) = ev.get("StellarMass").and_then(Value::as_f64) {
        (Some(sm), Some("solar"))
    } else if let Some(em) = ev.get("MassEM").and_then(Value::as_f64) {
        (Some(em), Some("earth"))
    } else {
        (None, None)
    };
    let temp_k = ev.get("SurfaceTemperature").and_then(Value::as_f64);
    // ED SurfaceGravity is m/s^2; convert to Earth G (9.80665 m/s^2)
    let gravity_g = ev
        .get("SurfaceGravity")
        .and_then(Value::as_f64)
        .map(|g| g / 9.80665);
    let landable = ev.get("Landable").and_then(Value::as_bool).unwrap_or(false);
    let atmosphere = ev.get("AtmosphereType").and_then(Value::as_str);
    let volcanism = ev.get("Volcanism").and_then(Value::as_str);
    let sma_m = ev.get("SemiMajorAxis").and_then(Value::as_f64);
    let ecc = ev.get("Eccentricity").and_then(Value::as_f64).unwrap_or(0.0);
    let inc_rad = ev
        .get("OrbitalInclination")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        * deg_to_rad;
    let peri_rad = ev
        .get("Periapsis")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        * deg_to_rad;
    let asc_rad = ev
        .get("AscendingNode")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        * deg_to_rad;
    let ma_rad = ev
        .get("MeanAnomaly")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        * deg_to_rad;
    let period_s = ev.get("OrbitalPeriod").and_then(Value::as_f64);
    let rot_s = ev.get("RotationPeriod").and_then(Value::as_f64);
    // ED journal AxialTilt is already in radians
    let axial_rad = ev.get("AxialTilt").and_then(Value::as_f64);
    let epoch_utc = parse_rfc3339_unix(ts);

    let rings: Vec<RingInfo> = ev
        .get("Rings")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|r| {
                    Some(RingInfo {
                        name: r.get("Name")?.as_str()?.to_string(),
                        ring_type: r
                            .get("RingClass")
                            .and_then(Value::as_str)
                            .unwrap_or("Unknown")
                            .to_string(),
                        inner_radius_m: r.get("InnerRad")?.as_f64()?,
                        outer_radius_m: r.get("OuterRad")?.as_f64()?,
                        mass_mt: r.get("MassMT").and_then(Value::as_f64),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let rings_json = serde_json::to_string(&rings).unwrap_or_else(|_| "[]".to_string());

    let mut composition: Vec<CompositionEntry> = ev
        .get("Composition")
        .and_then(Value::as_object)
        .map(|obj| {
            obj.iter()
                .filter_map(|(k, v)| {
                    let frac = v.as_f64()?;
                    let pct = if frac <= 1.0001 { frac * 100.0 } else { frac };
                    Some(CompositionEntry {
                        name: k.clone(),
                        percent: pct,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    composition.sort_by(|a, b| b.percent.total_cmp(&a.percent));
    let comp_json = serde_json::to_string(&composition).unwrap_or_else(|_| "[]".to_string());

    let mut materials: Vec<MaterialEntry> = ev
        .get("Materials")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let raw_name = m.get("Name_Localised").or_else(|| m.get("Name"))?.as_str()?;
                    let mut chars = raw_name.chars();
                    let titled = match chars.next() {
                        None => String::new(),
                        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
                    };
                    Some(MaterialEntry {
                        name: titled,
                        percent: m.get("Percent")?.as_f64()?,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    materials.sort_by(|a, b| b.percent.total_cmp(&a.percent));
    let mats_json = serde_json::to_string(&materials).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        r#"
        INSERT INTO system_bodies (
            system_address, body_id, name, body_type, sub_type, parent_id, parent_type,
            distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
            gravity_g, landable, atmosphere_type, volcanism_type,
            semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
            ascending_node_rad, mean_anomaly_rad, orbital_period_s,
            rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
            composition_json, materials_json,
            source, updated_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, ?11, ?12,
            ?13, ?14, ?15, ?16,
            ?17, ?18, ?19, ?20,
            ?21, ?22, ?23,
            ?24, ?25, ?26, ?27,
            ?28, ?29,
            'local_journal', ?30
        )
        ON CONFLICT(system_address, body_id) DO UPDATE SET
            name = excluded.name,
            distance_to_arrival_ls = COALESCE(excluded.distance_to_arrival_ls, system_bodies.distance_to_arrival_ls),
            radius_m = COALESCE(excluded.radius_m, system_bodies.radius_m),
            surface_temp_k = COALESCE(excluded.surface_temp_k, system_bodies.surface_temp_k),
            gravity_g = COALESCE(excluded.gravity_g, system_bodies.gravity_g),
            landable = excluded.landable,
            semi_major_axis_m = COALESCE(excluded.semi_major_axis_m, system_bodies.semi_major_axis_m),
            eccentricity = excluded.eccentricity,
            inclination_rad = excluded.inclination_rad,
            periapsis_rad = excluded.periapsis_rad,
            ascending_node_rad = excluded.ascending_node_rad,
            mean_anomaly_rad = excluded.mean_anomaly_rad,
            orbital_period_s = COALESCE(excluded.orbital_period_s, system_bodies.orbital_period_s),
            axial_tilt_rad = COALESCE(excluded.axial_tilt_rad, system_bodies.axial_tilt_rad),
            epoch_utc = excluded.epoch_utc,
            rings_json = CASE WHEN excluded.rings_json != '[]' THEN excluded.rings_json ELSE system_bodies.rings_json END,
            composition_json = CASE WHEN excluded.composition_json != '[]' THEN excluded.composition_json ELSE system_bodies.composition_json END,
            materials_json = CASE WHEN excluded.materials_json != '[]' THEN excluded.materials_json ELSE system_bodies.materials_json END,
            source = 'local_journal',
            updated_at = excluded.updated_at
        "#,
        params![
            system_address, body_id, body_name, body_type, sub_type, parent_id, parent_type,
            dist_ls, radius_m, mass, mass_unit, temp_k,
            gravity_g, if landable { 1 } else { 0 }, atmosphere, volcanism,
            sma_m, ecc, inc_rad, peri_rad,
            asc_rad, ma_rad, period_s,
            rot_s, axial_rad, epoch_utc, rings_json,
            comp_json, mats_json,
            ts
        ],
    )
    .map_err(|e| format!("upsert scan body {body_id} ({system_address}): {e}"))?;

    Ok(true)
}

fn handle_saa_signals_found(
    conn: &Connection,
    system_address: i64,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    let Some(body_id) = ev.get("BodyID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let body_name = ev
        .get("BodyName")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();

    let signals_arr = ev.get("Signals").and_then(Value::as_array);
    let mut parsed: Vec<SurfaceSignalEntry> = signals_arr
        .map(|arr| {
            arr.iter()
                .filter_map(|s| {
                    let raw = s.get("Type_Localised").or_else(|| s.get("Type"))?.as_str()?;
                    let cleaned = raw
                        .trim_start_matches("$SAA_SignalType_")
                        .trim_end_matches(';')
                        .to_string();
                    let count = s.get("Count")?.as_i64()?;
                    Some(SurfaceSignalEntry {
                        name: cleaned,
                        count,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Ring hotspots (e.g. "HIP 88323 BC 1 A Ring") carry the ring's own BodyID instead of the parent planet's BodyID.
    // Resolve the parent body by stripping " [A-Z] Ring" and merge into `ring_hotspots_json` without clobbering planet signals.
    if body_name.ends_with(" Ring") && !parsed.is_empty() {
        let mut parts = body_name.rsplitn(3, ' ');
        let ring_word = parts.next();
        let ring_letter = parts.next();
        let parent_name = parts.next();
        if let (Some("Ring"), Some(letter), Some(parent)) = (ring_word, ring_letter, parent_name) {
            let parent_id: Option<i64> = conn
                .query_row(
                    "SELECT body_id FROM system_bodies WHERE system_address = ?1 AND LOWER(name) = LOWER(?2) LIMIT 1",
                    params![system_address, parent],
                    |r| r.get::<_, i64>(0),
                )
                .optional()
                .map_err(|e| format!("lookup ring parent {parent}: {e}"))?;
            if let Some(pid) = parent_id {
                let ring_label = format!("{letter} Ring");
                let existing_raw: String = conn
                    .query_row(
                        "SELECT ring_hotspots_json FROM system_bodies WHERE system_address = ?1 AND body_id = ?2",
                        params![system_address, pid],
                        |r| r.get::<_, String>(0),
                    )
                    .unwrap_or_else(|_| "[]".to_string());
                let mut hotspots: Vec<RingHotspotEntry> =
                    serde_json::from_str(&existing_raw).unwrap_or_default();
                hotspots.retain(|h| !h.ring_name.eq_ignore_ascii_case(&ring_label));
                for s in &parsed {
                    hotspots.push(RingHotspotEntry {
                        ring_name: ring_label.clone(),
                        name: s.name.clone(),
                        count: s.count,
                    });
                }
                hotspots.sort_by(|a, b| a.ring_name.cmp(&b.ring_name).then(a.name.cmp(&b.name)));
                let json = serde_json::to_string(&hotspots).unwrap_or_else(|_| "[]".to_string());
                let updated = conn
                    .execute(
                        "UPDATE system_bodies SET ring_hotspots_json = ?1, updated_at = ?2 WHERE system_address = ?3 AND body_id = ?4",
                        params![json, ts, system_address, pid],
                    )
                    .map_err(|e| format!("update ring hotspots {pid}: {e}"))?;
                return Ok(updated > 0);
            }
        }
    }

    let mut genuses: Vec<String> = ev
        .get("Genuses")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|g| {
                    let raw = g
                        .get("Genus_Localised")
                        .or_else(|| g.get("Genus"))?
                        .as_str()?;
                    let cleaned = raw
                        .trim_start_matches("$Codex_Ent_")
                        .trim_end_matches("_Name;")
                        .trim_end_matches(';')
                        .trim()
                        .to_string();
                    if cleaned.is_empty() {
                        None
                    } else {
                        Some(cleaned)
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    genuses.sort();
    genuses.dedup();

    if parsed.is_empty() && genuses.is_empty() {
        return Ok(false);
    }

    let mut changed = false;
    if !parsed.is_empty() {
        parsed.sort_by(|a, b| a.name.cmp(&b.name));
        let json = serde_json::to_string(&parsed).unwrap_or_else(|_| "[]".to_string());
        let updated = conn
            .execute(
                "UPDATE system_bodies SET surface_signals_json = ?1, updated_at = ?2 WHERE system_address = ?3 AND body_id = ?4",
                params![json, ts, system_address, body_id],
            )
            .map_err(|e| format!("update saa signals {body_id}: {e}"))?;
        changed |= updated > 0;
    }
    if !genuses.is_empty() {
        let gjson = serde_json::to_string(&genuses).unwrap_or_else(|_| "[]".to_string());
        let updated = conn
            .execute(
                "UPDATE system_bodies SET surface_genuses_json = ?1, updated_at = ?2 WHERE system_address = ?3 AND body_id = ?4",
                params![gjson, ts, system_address, body_id],
            )
            .map_err(|e| format!("update saa genuses {body_id}: {e}"))?;
        changed |= updated > 0;
    }
    Ok(changed)
}

/// Applies CargoTransfer ship <-> carrier deltas when docked at an unlinked Fleet/Squadron Carrier.
fn handle_cargo_transfer(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let Some(market_id) = pilot.docked_market_id else {
        return Ok(false);
    };
    let Some(transfers) = ev.get("Transfers").and_then(Value::as_array) else {
        return Ok(false);
    };

    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT source, cargo_json FROM fleet_carriers WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("load carrier for cargo transfer: {e}"))?;

    let Some((source, cargo_raw)) = row else {
        return Ok(false);
    };
    // Authoritative Frontier cAPI snapshots take precedence over manual delta math
    if source == "capi" {
        return Ok(false);
    }

    let mut cargo: Vec<CarrierCargoItem> = serde_json::from_str(&cargo_raw).unwrap_or_default();
    let mut changed = false;
    for t in transfers {
        let Some(raw_type) = t.get("Type").and_then(Value::as_str) else {
            continue;
        };
        let count = t.get("Count").and_then(Value::as_i64).unwrap_or(0);
        let dir = t
            .get("Direction")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        if count <= 0 || (dir != "tocarrier" && dir != "toship") {
            continue;
        }
        let symbol = normalize_commodity_symbol(raw_type);
        let display = t
            .get("Type_Localised")
            .and_then(Value::as_str)
            .unwrap_or(&symbol)
            .to_string();
        let delta = if dir == "tocarrier" { count } else { -count };
        if let Some(existing) = cargo.iter_mut().find(|c| c.symbol == symbol) {
            existing.qty = (existing.qty + delta).max(0);
        } else if delta > 0 {
            cargo.push(CarrierCargoItem {
                symbol,
                name: display,
                qty: delta,
                for_sale: 0,
                buy_order: 0,
            });
        }
        changed = true;
    }

    if changed {
        cargo.retain(|c| c.qty > 0 || c.for_sale > 0 || c.buy_order > 0);
        cargo.sort_by(|a, b| b.qty.cmp(&a.qty).then_with(|| a.symbol.cmp(&b.symbol)));
        let new_json = serde_json::to_string(&cargo).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "UPDATE fleet_carriers SET cargo_json = ?1, updated_at = ?2 WHERE market_id = ?3",
            params![new_json, ts, market_id],
        )
        .map_err(|e| format!("save carrier cargo transfer: {e}"))?;
    }

    Ok(changed)
}

/// Detects whether a Docked/Location event refers to a Trailblazers construction depot.
fn is_construction_depot_station(ev: &Value, station_type: &str) -> bool {
    if station_type.eq_ignore_ascii_case("SpaceConstructionDepot")
        || station_type.eq_ignore_ascii_case("PlanetaryConstructionDepot")
    {
        return true;
    }
    ev.get("StationServices")
        .and_then(Value::as_array)
        .map(|services| {
            services.iter().any(|s| {
                s.as_str()
                    .map(|v| v.eq_ignore_ascii_case("colonisationcontribution"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false)
}

/// Ensures a construction depot docked in HIP 88323 is recorded in `active_depots` immediately,
/// even when Elite Dangerous omits the subsequent `ColonisationConstructionDepot` commodity pulse.
fn register_docked_construction_depot(
    conn: &Connection,
    system_address: i64,
    market_id: i64,
    station_name: &str,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let trimmed = station_name.trim();
    let display_name = if trimmed.is_empty() || trimmed == "Unknown Station" {
        format!("Construction Depot #{market_id}")
    } else {
        trimmed.to_string()
    };

    let existing: Option<(String, Option<i64>)> = conn
        .query_row(
            "SELECT station_name, body_id FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("check docked depot {market_id}: {e}"))?;

    if let Some((prev_name, prev_body)) = existing {
        let needs_name = prev_name != display_name && !display_name.starts_with("Construction Depot #");
        let needs_body = prev_body.is_none() && pilot.current_body_id.is_some();
        if !needs_name && !needs_body {
            return Ok(false);
        }
        conn.execute(
            r#"
            UPDATE active_depots
            SET station_name = CASE WHEN ?1 NOT LIKE 'Construction Depot #%' THEN ?1 ELSE station_name END,
                body_id = COALESCE(body_id, ?2),
                source_cmdr = COALESCE(?3, source_cmdr),
                updated_at = ?4
            WHERE market_id = ?5
            "#,
            params![display_name, pilot.current_body_id, pilot.cmdr_name, ts, market_id],
        )
        .map_err(|e| format!("update docked depot stub {market_id}: {e}"))?;
        let _ = db::auto_link_depot(conn, market_id);
        return Ok(true);
    }

    conn.execute(
        r#"
        INSERT INTO active_depots (
            market_id, system_address, body_id, station_name, progress, complete, failed,
            resources_json, source_cmdr, updated_at
        ) VALUES (?1, ?2, ?3, ?4, 0.0, 0, 0, '[]', ?5, ?6)
        "#,
        params![
            market_id,
            system_address,
            pilot.current_body_id,
            display_name,
            pilot.cmdr_name,
            ts
        ],
    )
    .map_err(|e| format!("insert docked depot stub {market_id}: {e}"))?;
    let _ = db::auto_link_depot(conn, market_id);
    Ok(true)
}

/// Propagates in-game station or construction depot renames immediately across both
/// `active_depots` and `system_stations` whenever a known `MarketID` reports a new `StationName`.
fn sync_station_and_depot_rename(
    conn: &Connection,
    market_id: i64,
    new_name: &str,
    ts: &str,
) -> Result<bool, String> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() || trimmed == "Unknown Station" {
        return Ok(false);
    }

    let depot_rows = conn
        .execute(
            "UPDATE active_depots SET station_name = ?1, updated_at = ?2 WHERE market_id = ?3 AND station_name != ?1",
            params![trimmed, ts, market_id],
        )
        .map_err(|e| format!("rename active_depot {market_id}: {e}"))?;

    let _ = conn.execute(
        "UPDATE system_stations SET name = ?1, updated_at = ?2 WHERE market_id = ?3 AND name != ?1",
        params![trimmed, ts, market_id],
    );

    Ok(depot_rows > 0)
}

/// Handles ColonisationConstructionDepot with HIP 88323 scoping, rename detection,
/// AND 15-second pulse deduplication.
fn handle_construction_depot(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let Some(market_id) = ev.get("MarketID").and_then(Value::as_i64) else {
        return Ok(false);
    };

    // Check if depot belongs to any managed system (or market_id is already tracked)
    let known_depot: Option<(i64, String, f64, i64, i64, String)> = conn
        .query_row(
            "SELECT system_address, station_name, progress, complete, failed, resources_json FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()
        .map_err(|e| format!("check known depot: {e}"))?;

    let managed_addr = resolve_managed_system_address(conn, ev, pilot);
    if managed_addr.is_none() && known_depot.is_none() {
        return Ok(false);
    }
    let system_address = managed_addr
        .or_else(|| known_depot.as_ref().map(|(a, _, _, _, _, _)| *a))
        .unwrap_or(560182888811);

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

    let mut resources: Vec<DepotResource> = ev
        .get("ResourcesRequired")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let raw_name = item.get("Name")?.as_str()?;
                    let symbol = normalize_commodity_symbol(raw_name);
                    let display = item
                        .get("Name_Localised")
                        .and_then(Value::as_str)
                        .unwrap_or(&symbol)
                        .to_string();
                    Some(DepotResource {
                        symbol,
                        name: display,
                        required: item.get("RequiredAmount")?.as_i64()?,
                        provided: item.get("ProvidedAmount")?.as_i64()?,
                        payment: item.get("Payment").and_then(Value::as_i64).unwrap_or(0),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    resources.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    let resources_json = serde_json::to_string(&resources).unwrap_or_else(|_| "[]".to_string());

    let station_name = if pilot.docked_market_id == Some(market_id) {
        pilot
            .docked_station
            .clone()
            .unwrap_or_else(|| format!("Construction Depot #{market_id}"))
    } else {
        known_depot
            .as_ref()
            .map(|(_, n, _, _, _, _)| n.clone())
            .unwrap_or_else(|| format!("Construction Depot #{market_id}"))
    };

    // Deduplicate identical 15-second pulses while parked on a construction pad,
    // UNLESS the depot's name changed (e.g. an in-game rename)!
    if let Some((_, prev_name, prev_prog, prev_comp, prev_fail, prev_res)) = known_depot {
        let same_name = prev_name == station_name;
        let same_progress = (prev_prog - progress).abs() < 1e-6;
        let same_flags = (prev_comp != 0) == complete && (prev_fail != 0) == failed;
        if same_name && same_progress && same_flags && prev_res == resources_json {
            return Ok(false);
        }
    }

    conn.execute(
        r#"
        INSERT INTO active_depots (
            market_id, system_address, body_id, station_name, progress, complete, failed,
            resources_json, source_cmdr, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(market_id) DO UPDATE SET
            body_id = COALESCE(excluded.body_id, active_depots.body_id),
            station_name = CASE
                WHEN excluded.station_name NOT LIKE 'Construction Depot #%' THEN excluded.station_name
                ELSE active_depots.station_name
            END,
            progress = excluded.progress,
            complete = excluded.complete,
            failed = excluded.failed,
            resources_json = excluded.resources_json,
            source_cmdr = COALESCE(excluded.source_cmdr, active_depots.source_cmdr),
            updated_at = excluded.updated_at
        "#,
        params![
            market_id,
            system_address,
            pilot.current_body_id,
            station_name,
            progress,
            if complete { 1 } else { 0 },
            if failed { 1 } else { 0 },
            resources_json,
            pilot.cmdr_name,
            ts
        ],
    )
    .map_err(|e| format!("upsert active_depot {market_id}: {e}"))?;

    let _ = db::auto_link_depot(conn, market_id);
    if complete && !failed {
        let _ = db::mark_linked_plan_built(conn, market_id);
    }

    Ok(true)
}

/// Logs ColonisationContribution and optimistically advances ProvidedAmount on matching HIP 88323 depot.
fn handle_construction_contribution(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let Some(market_id) = ev.get("MarketID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let Some(contribs) = ev.get("Contributions").and_then(Value::as_array) else {
        return Ok(false);
    };

    let existing: Option<String> = conn
        .query_row(
            "SELECT resources_json FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("load depot for contribution: {e}"))?;

    if resolve_managed_system_address(conn, ev, pilot).is_none() && existing.is_none() {
        return Ok(false);
    }

    let mut resources: Vec<DepotResource> = existing
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();

    let mut any = false;
    for item in contribs {
        let Some(raw_name) = item.get("Name").and_then(Value::as_str) else {
            continue;
        };
        let amount = item.get("Amount").and_then(Value::as_i64).unwrap_or(0);
        if amount <= 0 {
            continue;
        }
        let symbol = normalize_commodity_symbol(raw_name);
        let display = item
            .get("Name_Localised")
            .and_then(Value::as_str)
            .unwrap_or(&symbol)
            .to_string();

        let inserted = conn
            .execute(
                r#"
                INSERT OR IGNORE INTO depot_contributions (market_id, cmdr_name, commodity_symbol, commodity_name, amount, timestamp)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                "#,
                params![market_id, pilot.cmdr_name, symbol, display, amount, ts],
            )
            .map_err(|e| format!("insert depot_contribution: {e}"))?;

        if inserted > 0 {
            if let Some(res) = resources.iter_mut().find(|r| r.symbol == symbol) {
                res.provided = (res.provided + amount).min(res.required);
            }
            any = true;
        }
    }

    if any && existing.is_some() {
        let total_req: i64 = resources.iter().map(|r| r.required).sum();
        let total_prov: i64 = resources.iter().map(|r| r.provided).sum();
        let new_progress = if total_req > 0 {
            (total_prov as f64 / total_req as f64).min(1.0)
        } else {
            0.0
        };
        let res_json = serde_json::to_string(&resources).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "UPDATE active_depots SET resources_json = ?1, progress = ?2, updated_at = ?3 WHERE market_id = ?4",
            params![res_json, new_progress, ts, market_id],
        )
        .map_err(|e| format!("update optimistic depot progress: {e}"))?;
    }

    Ok(any)
}

fn handle_carrier_location(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let Some(carrier_id) = ev
        .get("CarrierID")
        .or_else(|| ev.get("MarketID"))
        .and_then(Value::as_i64)
    else {
        return Ok(false);
    };

    let carrier_type = ev
        .get("CarrierType")
        .and_then(Value::as_str)
        .unwrap_or("FleetCarrier");
    let system_name = ev.get("StarSystem").and_then(Value::as_str);
    let body_id = ev.get("BodyID").and_then(Value::as_i64);
    let callsign = ev
        .get("StationName")
        .or_else(|| ev.get("Callsign"))
        .and_then(Value::as_str)
        .unwrap_or("CARRIER");

    conn.execute(
        r#"
        INSERT INTO fleet_carriers (
            market_id, callsign, carrier_type, owner_cmdr, current_system,
            parked_body_id, source, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'journal_delta', ?7)
        ON CONFLICT(market_id) DO UPDATE SET
            callsign = CASE
                WHEN fleet_carriers.callsign = 'CARRIER' AND excluded.callsign != 'CARRIER' THEN excluded.callsign
                ELSE fleet_carriers.callsign
            END,
            carrier_type = excluded.carrier_type,
            current_system = COALESCE(excluded.current_system, fleet_carriers.current_system),
            parked_body_id = COALESCE(excluded.parked_body_id, fleet_carriers.parked_body_id),
            updated_at = excluded.updated_at
        "#,
        params![
            carrier_id,
            callsign,
            carrier_type,
            pilot.cmdr_name,
            system_name,
            body_id,
            ts
        ],
    )
    .map_err(|e| format!("upsert carrier location: {e}"))?;

    Ok(true)
}

fn handle_carrier_stats(
    conn: &Connection,
    ev: &Value,
    pilot: &PilotState,
    ts: &str,
) -> Result<bool, String> {
    let Some(carrier_id) = ev.get("CarrierID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let callsign = ev
        .get("Callsign")
        .and_then(Value::as_str)
        .unwrap_or("CARRIER");
    let name = ev.get("Name").and_then(Value::as_str);
    let carrier_type = ev
        .get("CarrierType")
        .and_then(Value::as_str)
        .unwrap_or("FleetCarrier");
    let fuel = ev.get("FuelLevel").and_then(Value::as_i64);
    let space = ev.get("SpaceUsage");
    let total_cap = space
        .and_then(|s| s.get("TotalCapacity"))
        .and_then(Value::as_i64);
    let cargo_used = space.and_then(|s| s.get("Cargo")).and_then(Value::as_i64);
    let free_space = space
        .and_then(|s| s.get("FreeSpace"))
        .and_then(Value::as_i64);

    conn.execute(
        r#"
        INSERT INTO fleet_carriers (
            market_id, callsign, name, carrier_type, owner_cmdr,
            tritium, total_capacity, cargo_used, free_space, source, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'journal_delta', ?10)
        ON CONFLICT(market_id) DO UPDATE SET
            callsign = excluded.callsign,
            name = COALESCE(excluded.name, fleet_carriers.name),
            carrier_type = excluded.carrier_type,
            owner_cmdr = COALESCE(excluded.owner_cmdr, fleet_carriers.owner_cmdr),
            tritium = COALESCE(excluded.tritium, fleet_carriers.tritium),
            total_capacity = COALESCE(excluded.total_capacity, fleet_carriers.total_capacity),
            cargo_used = COALESCE(excluded.cargo_used, fleet_carriers.cargo_used),
            free_space = COALESCE(excluded.free_space, fleet_carriers.free_space),
            updated_at = excluded.updated_at
        "#,
        params![
            carrier_id,
            callsign,
            name,
            carrier_type,
            pilot.cmdr_name,
            fuel,
            total_cap,
            cargo_used,
            free_space,
            ts
        ],
    )
    .map_err(|e| format!("upsert carrier stats: {e}"))?;

    Ok(true)
}

fn parse_cargo_array(arr: &[Value]) -> Vec<CargoItem> {
    let mut items: Vec<CargoItem> = arr
        .iter()
        .filter_map(|item| {
            let raw = item.get("Name")?.as_str()?;
            let symbol = normalize_commodity_symbol(raw);
            let display = item
                .get("Name_Localised")
                .and_then(Value::as_str)
                .unwrap_or(&symbol)
                .to_string();
            let count = item.get("Count").and_then(Value::as_i64).unwrap_or(0);
            let stolen = item.get("Stolen").and_then(Value::as_i64).unwrap_or(0);
            Some(CargoItem {
                symbol,
                name: display,
                count,
                stolen,
            })
        })
        .collect();
    items.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.symbol.cmp(&b.symbol)));
    items
}

fn ingest_cargo_sidecar(path: &Path, pilot: &mut PilotState) -> Result<bool, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("read Cargo.json: {e}"))?;
    if raw.trim().is_empty() {
        return Ok(false);
    }
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return Ok(false);
    };
    // Preserve ship cargo hold when the commander deploys an SRV or disembarks on foot
    if let Some(vessel) = val.get("Vessel").and_then(Value::as_str) {
        if !vessel.eq_ignore_ascii_case("Ship") {
            return Ok(false);
        }
    }
    let Some(inv) = val.get("Inventory").and_then(Value::as_array) else {
        return Ok(false);
    };
    let items = parse_cargo_array(inv);
    let count = val
        .get("Count")
        .and_then(Value::as_i64)
        .unwrap_or_else(|| items.iter().map(|i| i.count).sum());
    if pilot.cargo_count == count && pilot.cargo == items {
        return Ok(false);
    }
    pilot.cargo_count = count;
    pilot.cargo = items;
    if let Some(ts) = val.get("timestamp").and_then(Value::as_str) {
        pilot.updated_at = Some(ts.to_string());
    }
    Ok(true)
}

/// Reconciles carrier commodity listings when the player opens a Fleet/Squadron Carrier market.
fn ingest_market_sidecar(conn: &Connection, path: &Path) -> Result<bool, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("read Market.json: {e}"))?;
    if raw.trim().is_empty() {
        return Ok(false);
    }
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return Ok(false);
    };
    let Some(market_id) = val.get("MarketID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let ts_market = val
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let mut renamed = false;
    if let Some(st_name) = val.get("StationName").and_then(Value::as_str) {
        renamed = sync_station_and_depot_rename(conn, market_id, st_name, &ts_market)?;
    }

    let station_type = val
        .get("StationType")
        .and_then(Value::as_str)
        .unwrap_or("");
    let is_carrier = station_type.eq_ignore_ascii_case("FleetCarrier")
        || station_type.eq_ignore_ascii_case("SquadronCarrier");
    if !is_carrier {
        return Ok(renamed);
    }

    let Some(items_arr) = val.get("Items").and_then(Value::as_array) else {
        return Ok(false);
    };
    let mut cargo: Vec<CarrierCargoItem> = items_arr
        .iter()
        .filter_map(|item| {
            let raw_name = item.get("Name")?.as_str()?;
            let symbol = normalize_commodity_symbol(raw_name);
            let display = item
                .get("Name_Localised")
                .and_then(Value::as_str)
                .unwrap_or(&symbol)
                .to_string();
            let stock = item.get("Stock").and_then(Value::as_i64).unwrap_or(0);
            let demand = item.get("Demand").and_then(Value::as_i64).unwrap_or(0);
            if stock == 0 && demand == 0 {
                return None;
            }
            Some(CarrierCargoItem {
                symbol,
                name: display,
                qty: stock,
                for_sale: stock,
                buy_order: demand,
            })
        })
        .collect();
    cargo.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    let cargo_json = serde_json::to_string(&cargo).unwrap_or_else(|_| "[]".to_string());

    let prev: Option<String> = conn
        .query_row(
            "SELECT cargo_json FROM fleet_carriers WHERE market_id = ?1",
            params![market_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("query carrier market: {e}"))?;

    if prev.as_deref() == Some(cargo_json.as_str()) {
        return Ok(false);
    }

    let callsign = val
        .get("StationName")
        .and_then(Value::as_str)
        .unwrap_or("CARRIER");
    let sys = val.get("StarSystem").and_then(Value::as_str);
    let ts = val
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    conn.execute(
        r#"
        INSERT INTO fleet_carriers (
            market_id, callsign, carrier_type, current_system, cargo_json, source, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, 'market_json', ?6)
        ON CONFLICT(market_id) DO UPDATE SET
            callsign = CASE
                WHEN fleet_carriers.callsign = 'CARRIER' THEN excluded.callsign
                ELSE fleet_carriers.callsign
            END,
            current_system = COALESCE(excluded.current_system, fleet_carriers.current_system),
            cargo_json = CASE
                WHEN fleet_carriers.source = 'capi' THEN fleet_carriers.cargo_json
                ELSE excluded.cargo_json
            END,
            source = CASE
                WHEN fleet_carriers.source = 'capi' THEN 'capi'
                ELSE 'market_json'
            END,
            updated_at = excluded.updated_at
        "#,
        params![market_id, callsign, station_type, sys, cargo_json, ts],
    )
    .map_err(|e| format!("upsert market carrier: {e}"))?;

    Ok(true)
}

fn clean_ed_token(raw: &str) -> String {
    raw.trim()
        .trim_start_matches("$economy_")
        .trim_start_matches("$government_")
        .trim_start_matches("$GALAXY_MAP_INFO_state_")
        .trim_start_matches("$GAlAXY_MAP_INFO_state_")
        .trim_start_matches("$SYSTEM_SECURITY_")
        .trim_start_matches("$Faction_HappinessBand")
        .trim_end_matches(';')
        .trim()
        .to_string()
}

fn mark_matching_depot_completed_if_permanent(
    conn: &Connection,
    mid: i64,
    ts: &str,
) -> Result<(), String> {
    let updated = conn
        .execute(
            "UPDATE active_depots SET complete = 1, progress = 1.0, updated_at = ?1 WHERE market_id = ?2 AND complete = 0",
            params![ts, mid],
        )
        .map_err(|e| format!("mark depot complete {mid}: {e}"))?;
    if updated > 0 {
        let _ = db::mark_linked_plan_built(conn, mid);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn upsert_docked_station_metadata(
    conn: &Connection,
    system_address: i64,
    ev: &Value,
    mid: i64,
    station_name: &str,
    station_type: &str,
    body_id: Option<i64>,
    ts: &str,
) -> Result<(), String> {
    let faction = ev
        .get("StationFaction")
        .and_then(|f| f.get("Name"))
        .and_then(Value::as_str);
    let economy = ev
        .get("StationEconomy_Localised")
        .or_else(|| ev.get("StationEconomy"))
        .and_then(Value::as_str)
        .map(clean_ed_token);
    let dist = ev.get("DistFromStarLS").and_then(Value::as_f64);
    let pads = ev.get("LandingPads").and_then(|p| {
        Some(LandingPads {
            large: p.get("Large")?.as_i64()? as i32,
            medium: p.get("Medium")?.as_i64()? as i32,
            small: p.get("Small")?.as_i64()? as i32,
        })
    });
    let pads_json = pads.and_then(|p| serde_json::to_string(&p).ok());

    let mut economies: Vec<StationEconomyShare> = ev
        .get("StationEconomies")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|e| {
                    let raw = e
                        .get("Name_Localised")
                        .or_else(|| e.get("Name"))?
                        .as_str()?;
                    let name = clean_ed_token(raw);
                    let prop = e.get("Proportion")?.as_f64()?;
                    if name.is_empty() || prop <= 0.0 {
                        None
                    } else {
                        Some(StationEconomyShare {
                            name,
                            proportion: prop,
                        })
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    economies.sort_by(|a, b| b.proportion.total_cmp(&a.proportion));
    let economies_json = serde_json::to_string(&economies).unwrap_or_else(|_| "[]".to_string());

    let services: Vec<String> = ev
        .get("StationServices")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let services_json = serde_json::to_string(&services).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        r#"
        INSERT INTO system_stations (
            market_id, system_address, body_id, name, station_type, controlling_faction, primary_economy,
            economies_json, services_json, distance_to_arrival_ls, landing_pads_json,
            state, source, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, 'local_journal', ?12)
        ON CONFLICT(market_id) DO UPDATE SET
            system_address = excluded.system_address,
            body_id = COALESCE(excluded.body_id, system_stations.body_id),
            name = excluded.name,
            station_type = excluded.station_type,
            controlling_faction = COALESCE(excluded.controlling_faction, system_stations.controlling_faction),
            primary_economy = COALESCE(excluded.primary_economy, system_stations.primary_economy),
            economies_json = CASE WHEN excluded.economies_json != '[]' THEN excluded.economies_json ELSE system_stations.economies_json END,
            services_json = CASE WHEN excluded.services_json != '[]' THEN excluded.services_json ELSE system_stations.services_json END,
            distance_to_arrival_ls = COALESCE(excluded.distance_to_arrival_ls, system_stations.distance_to_arrival_ls),
            landing_pads_json = COALESCE(excluded.landing_pads_json, system_stations.landing_pads_json),
            source = 'local_journal',
            updated_at = excluded.updated_at
        "#,
        params![
            mid,
            system_address,
            body_id,
            station_name,
            station_type,
            faction,
            economy,
            economies_json,
            services_json,
            dist,
            pads_json,
            ts
        ],
    )
    .map_err(|e| format!("upsert docked station: {e}"))?;

    if let Some(bid) = body_id {
        let _ = conn.execute(
            "UPDATE system_signals SET body_id = ?1 WHERE system_address = ?2 AND LOWER(signal_name) = LOWER(?3) AND body_id IS NULL",
            params![bid, system_address, station_name],
        );
    }
    Ok(())
}

fn ingest_system_bgs_event(
    conn: &Connection,
    system_address: i64,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    let factions_arr = ev.get("Factions").and_then(Value::as_array);
    let pop = ev.get("Population").and_then(Value::as_i64);
    if factions_arr.is_none() && pop.is_none() {
        return Ok(false);
    }

    let controlling_name = ev
        .get("SystemFaction")
        .and_then(|f| f.get("Name"))
        .and_then(Value::as_str)
        .map(str::to_string);

    let mut factions: Vec<MinorFactionStatus> = factions_arr
        .map(|arr| {
            arr.iter()
                .filter_map(|f| {
                    let name = f.get("Name")?.as_str()?.trim().to_string();
                    if name.is_empty() {
                        return None;
                    }
                    let influence = f.get("Influence").and_then(Value::as_f64).unwrap_or(0.0);
                    let faction_state = f
                        .get("FactionState")
                        .and_then(Value::as_str)
                        .unwrap_or("None")
                        .to_string();
                    let government = f
                        .get("Government")
                        .and_then(Value::as_str)
                        .map(clean_ed_token)
                        .unwrap_or_else(|| "None".to_string());
                    let allegiance = f
                        .get("Allegiance")
                        .and_then(Value::as_str)
                        .unwrap_or("Independent")
                        .to_string();
                    let happiness = f
                        .get("Happiness_Localised")
                        .or_else(|| f.get("Happiness"))
                        .and_then(Value::as_str)
                        .map(clean_ed_token);

                    let active_states: Vec<String> = f
                        .get("ActiveStates")
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(|s| s.get("State").and_then(Value::as_str))
                                .map(str::to_string)
                                .collect()
                        })
                        .unwrap_or_default();

                    let parse_state_entries = |key: &str| -> Vec<FactionStateEntry> {
                        f.get(key)
                            .and_then(Value::as_array)
                            .map(|a| {
                                a.iter()
                                    .filter_map(|s| {
                                        let st = s.get("State")?.as_str()?.to_string();
                                        let trend = s.get("Trend").and_then(Value::as_i64);
                                        Some(FactionStateEntry { state: st, trend })
                                    })
                                    .collect()
                            })
                            .unwrap_or_default()
                    };

                    let pending_states = parse_state_entries("PendingStates");
                    let recovering_states = parse_state_entries("RecoveringStates");
                    let is_controlling = controlling_name
                        .as_deref()
                        .map(|c| c.eq_ignore_ascii_case(&name))
                        .unwrap_or(false);
                    let squadron_faction = f
                        .get("SquadronFaction")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);

                    Some(MinorFactionStatus {
                        name,
                        influence,
                        faction_state,
                        government,
                        allegiance,
                        happiness,
                        active_states,
                        pending_states,
                        recovering_states,
                        is_controlling,
                        squadron_faction,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    factions.sort_by(|a, b| b.influence.total_cmp(&a.influence));

    let conflicts: Vec<SystemConflict> = ev
        .get("Conflicts")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|c| {
                    let war_type = c.get("WarType")?.as_str()?.to_string();
                    let status = c
                        .get("Status")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let parse_side = |k: &str| -> Option<ConflictSide> {
                        let s = c.get(k)?;
                        Some(ConflictSide {
                            name: s.get("Name")?.as_str()?.to_string(),
                            stake: s
                                .get("Stake")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string(),
                            won_days: s.get("WonDays").and_then(Value::as_i64).unwrap_or(0),
                        })
                    };
                    Some(SystemConflict {
                        war_type,
                        status,
                        faction1: parse_side("Faction1")?,
                        faction2: parse_side("Faction2")?,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let day_key = if ts.len() >= 10 {
        ts[..10].to_string()
    } else {
        ts.to_string()
    };

    let economy = ev
        .get("SystemEconomy_Localised")
        .or_else(|| ev.get("SystemEconomy"))
        .and_then(Value::as_str)
        .map(clean_ed_token)
        .unwrap_or_else(|| "Colony".to_string());
    let second_economy = ev
        .get("SystemSecondEconomy_Localised")
        .or_else(|| ev.get("SystemSecondEconomy"))
        .and_then(Value::as_str)
        .map(clean_ed_token)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("None"));
    let security = ev
        .get("SystemSecurity_Localised")
        .or_else(|| ev.get("SystemSecurity"))
        .and_then(Value::as_str)
        .map(clean_ed_token)
        .unwrap_or_else(|| "Low Security".to_string());
    let government = ev
        .get("SystemGovernment_Localised")
        .or_else(|| ev.get("SystemGovernment"))
        .and_then(Value::as_str)
        .map(clean_ed_token)
        .unwrap_or_else(|| "None".to_string());
    let allegiance = ev
        .get("SystemAllegiance")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Independent")
        .to_string();

    let snap = SystemBgsSnapshot {
        recorded_at: ts.to_string(),
        day_key,
        population: pop.unwrap_or(0),
        allegiance,
        government,
        security,
        economy,
        second_economy,
        controlling_faction: controlling_name,
        factions,
        conflicts,
    };

    db::upsert_system_bgs_snapshot_for_system(conn, system_address, &snap)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{initialize_schema_and_seed, load_active_depots, load_fleet_carriers};
    use crate::journal::models::HIP_88323_ADDRESS;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ai_relic_test_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn normalizes_all_ed_commodity_token_formats() {
        assert_eq!(normalize_commodity_symbol("$aluminium_name;"), "aluminium");
        assert_eq!(normalize_commodity_symbol("$Titanium_name;"), "titanium");
        assert_eq!(normalize_commodity_symbol("$CMMComposite_name;"), "cmmcomposite");
        assert_eq!(normalize_commodity_symbol("steel"), "steel");
    }

    #[test]
    fn survives_partial_line_writes_without_corrupting_cursor() {
        let dir = make_temp_dir("partial");
        let log_path = dir.join("Journal.2026-12-13T100000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        // Write 1 complete line + 1 half-written line (no trailing newline!)
        let partial = concat!(
            r#"{"timestamp":"2026-12-13T10:00:00Z","event":"Commander","Name":"Dylan D"}"#,
            "\n",
            r#"{"timestamp":"2026-12-13T10:00:05Z","event":"Location","StarSystem":"HIP 88"#
        );
        fs::write(&log_path, partial).unwrap();

        let r1 = ingest_directory(&conn, &dir).unwrap();
        assert_eq!(r1.lines_processed, 1);
        let p1 = db::load_pilot_state(&conn).unwrap();
        assert_eq!(p1.cmdr_name.as_deref(), Some("Dylan D"));
        assert_eq!(p1.current_system, None);

        // Append rest of second line + newline
        let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
        writeln!(
            f,
            r#"323","SystemAddress":560182888811,"Body":"HIP 88323 A","BodyID":1,"Docked":false}}"#
        )
        .unwrap();

        let r2 = ingest_directory(&conn, &dir).unwrap();
        assert_eq!(r2.lines_processed, 1);
        let p2 = db::load_pilot_state(&conn).unwrap();
        assert_eq!(p2.current_system.as_deref(), Some("HIP 88323"));
        assert_eq!(p2.current_system_address, Some(HIP_88323_ADDRESS));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn deduplicates_15s_depot_pulses_scopes_to_hip_88323_and_applies_contributions() {
        let dir = make_temp_dir("depot");
        let log_path = dir.join("Journal.2026-12-13T110000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            // Out-of-system depot must be ignored!
            r#"{"timestamp":"2026-12-13T11:00:00Z","event":"Location","StarSystem":"Sol","SystemAddress":10477373803,"BodyID":1,"Docked":true}"#,
            r#"{"timestamp":"2026-12-13T11:00:02Z","event":"ColonisationConstructionDepot","MarketID":9990001,"ConstructionProgress":0.1,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[{"Name":"$steel_name;","Name_Localised":"Steel","RequiredAmount":1000,"ProvidedAmount":100,"Payment":1000}]}"#,
            // Jump to HIP 88323 and dock at Orbital Construction Site
            r#"{"timestamp":"2026-12-13T11:01:00Z","event":"FSDJump","StarSystem":"HIP 88323","SystemAddress":560182888811,"Body":"HIP 88323 A","BodyID":1}"#,
            r#"{"timestamp":"2026-12-13T11:01:30Z","event":"SupercruiseExit","Body":"HIP 88323 B 3","BodyID":23}"#,
            r#"{"timestamp":"2026-12-13T11:02:00Z","event":"Docked","StarSystem":"HIP 88323","SystemAddress":560182888811,"StationName":"Orbital Construction Site: YTEC Relay","StationType":"SpaceConstructionDepot","MarketID":3962369026}"#,
            // First 15s pulse
            r#"{"timestamp":"2026-12-13T11:02:05Z","event":"ColonisationConstructionDepot","MarketID":3962369026,"ConstructionProgress":0.25,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[{"Name":"$Titanium_name;","Name_Localised":"Titanium","RequiredAmount":4000,"ProvidedAmount":1000,"Payment":3000}]}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let r1 = ingest_directory(&conn, &dir).unwrap();
        assert!(r1.depot_changed);
        let depots = load_active_depots(&conn).unwrap();
        assert_eq!(depots.len(), 1, "Out-of-system Sol depot must not be stored");
        assert_eq!(depots[0].market_id, 3962369026);
        assert_eq!(depots[0].body_id, Some(23));
        assert_eq!(depots[0].station_name, "Orbital Construction Site: YTEC Relay");
        assert_eq!(depots[0].resources[0].symbol, "titanium");
        assert_eq!(depots[0].resources[0].provided, 1000);

        // Second identical 15s pulse must deduplicate (depot_changed == false!)
        let mut f = fs::OpenOptions::new().append(true).open(&log_path).unwrap();
        writeln!(
            f,
            r#"{{"timestamp":"2026-12-13T11:02:20Z","event":"ColonisationConstructionDepot","MarketID":3962369026,"ConstructionProgress":0.25,"ConstructionComplete":false,"ConstructionFailed":false,"ResourcesRequired":[{{"Name":"$titanium_name;","Name_Localised":"Titanium","RequiredAmount":4000,"ProvidedAmount":1000,"Payment":3000}}]}}"#
        )
        .unwrap();
        let r2 = ingest_directory(&conn, &dir).unwrap();
        assert!(!r2.depot_changed, "Duplicate 15s pulse should be deduplicated");

        // Delivery contribution with mixed-case token must optimistically increment ProvidedAmount
        writeln!(
            f,
            r#"{{"timestamp":"2026-12-13T11:02:35Z","event":"ColonisationContribution","MarketID":3962369026,"Contributions":[{{"Name":"$Titanium_name;","Name_Localised":"Titanium","Amount":720}}]}}"#
        )
        .unwrap();
        let r3 = ingest_directory(&conn, &dir).unwrap();
        assert!(r3.depot_changed);
        let depots_after = load_active_depots(&conn).unwrap();
        assert_eq!(depots_after[0].resources[0].provided, 1720);
        assert!((depots_after[0].progress - 0.43).abs() < 1e-6);

        // In-game station rename while docked arrives on Undocked with the same MarketID!
        writeln!(
            f,
            r#"{{"timestamp":"2026-12-13T11:05:00Z","event":"Undocked","StationName":"Orbital Construction Site: Lee's Inheritance","StationType":"SpaceConstructionDepot","MarketID":3962369026}}"#
        )
        .unwrap();
        let r4 = ingest_directory(&conn, &dir).unwrap();
        assert!(r4.depot_changed, "In-game depot rename on Undocked must trigger depot_changed");
        let depots_renamed = load_active_depots(&conn).unwrap();
        assert_eq!(
            depots_renamed[0].station_name,
            "Orbital Construction Site: Lee's Inheritance"
        );
        // Dock at a second depot where ED omits ColonisationConstructionDepot (e.g. North Terminal)
        writeln!(
            f,
            r#"{{"timestamp":"2026-12-13T11:10:00Z","event":"SupercruiseExit","Body":"HIP 88323 C 3","BodyID":38}}"#
        )
        .unwrap();
        writeln!(
            f,
            r#"{{"timestamp":"2026-12-13T11:11:00Z","event":"Docked","StarSystem":"HIP 88323","SystemAddress":560182888811,"StationName":"Orbital Construction Site: North Terminal","StationType":"SpaceConstructionDepot","MarketID":3954568706}}"#
        )
        .unwrap();
        let r5 = ingest_directory(&conn, &dir).unwrap();
        assert!(
            r5.depot_changed,
            "Docked at SpaceConstructionDepot without manifest pulse must still register depot"
        );
        let depots_with_stub = load_active_depots(&conn).unwrap();
        let north = depots_with_stub
            .iter()
            .find(|d| d.market_id == 3954568706)
            .expect("North Terminal stub must exist in active_depots");
        assert_eq!(north.station_name, "Orbital Construction Site: North Terminal");
        assert_eq!(north.body_id, Some(38));
        assert!(north.resources.is_empty());

        // Full replay must not duplicate depot_contributions
        db::reset_journal_replay_state(&conn).unwrap();
        ingest_directory(&conn, &dir).unwrap();
        let contrib_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM depot_contributions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(contrib_count, 1, "Replay must not duplicate depot_contributions");

        // Temporary construction depots must not pollute permanent system_stations
        let snap = db::load_system_snapshot(&conn, None).unwrap();
        assert!(
            !snap
                .stations
                .iter()
                .any(|s| s.market_id == 3962369026 || s.market_id == 3954568706),
            "Temporary SpaceConstructionDepot should stay in active_depots, not system_stations"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingests_saa_signals_and_carrier_cargo_transfer_deltas() {
        let dir = make_temp_dir("saa_transfer");
        let log_path = dir.join("Journal.2026-12-13T130000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-13T13:00:00Z","event":"SAASignalsFound","SystemAddress":560182888811,"BodyName":"HIP 88323 A 2 a","BodyID":7,"Signals":[{"Type":"$SAA_SignalType_Human;","Type_Localised":"Human","Count":2}]}"#,
            r#"{"timestamp":"2026-12-13T13:01:00Z","event":"CarrierLocation","CarrierType":"SquadronCarrier","CarrierID":3715220224,"StarSystem":"HIP 88323","SystemAddress":560182888811,"BodyID":49}"#,
            r#"{"timestamp":"2026-12-13T13:01:30Z","event":"Docked","StarSystem":"HIP 88323","SystemAddress":560182888811,"StationName":"YTEC","StationType":"SquadronCarrier","MarketID":3715220224}"#,
            r#"{"timestamp":"2026-12-13T13:02:00Z","event":"CargoTransfer","Transfers":[{"Type":"steel","Type_Localised":"Steel","Count":720,"Direction":"tocarrier"}]}"#,
            r#"{"timestamp":"2026-12-13T13:02:30Z","event":"CargoTransfer","Transfers":[{"Type":"steel","Type_Localised":"Steel","Count":120,"Direction":"toship"}]}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let rep = ingest_directory(&conn, &dir).unwrap();
        assert!(rep.body_changed);
        assert!(rep.carrier_changed);

        let snap = db::load_system_snapshot(&conn, None).unwrap();
        let a2a = snap.bodies.iter().find(|b| b.body_id == 7).unwrap();
        assert_eq!(a2a.surface_signals.len(), 1);
        assert_eq!(a2a.surface_signals[0].name, "Human");
        assert_eq!(a2a.surface_signals[0].count, 2);
        assert!(a2a.composition.iter().any(|c| c.name == "Rock" && c.percent > 85.0));
        assert_eq!(a2a.materials.len(), 11);

        let carrier = snap.carriers.iter().find(|c| c.market_id == 3715220224).unwrap();
        let steel = carrier.cargo.iter().find(|c| c.symbol == "steel").unwrap();
        assert_eq!(steel.qty, 600);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingests_squadron_carrier_stats_location_and_market_json() {
        let dir = make_temp_dir("carrier");
        let log_path = dir.join("Journal.2026-12-13T120000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-13T12:00:00Z","event":"CarrierLocation","CarrierType":"SquadronCarrier","CarrierID":3715220224,"StarSystem":"HIP 88323","SystemAddress":560182888811,"BodyID":49}"#,
            r#"{"timestamp":"2026-12-13T12:01:00Z","event":"CarrierStats","CarrierID":3715220224,"CarrierType":"SquadronCarrier","Callsign":"YTEC","Name":"ALTAEAYUSH","FuelLevel":372,"SpaceUsage":{"TotalCapacity":60000,"Cargo":3955,"FreeSpace":47696}}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let market = r#"{
            "timestamp": "2026-12-13T12:02:00Z",
            "event": "Market",
            "MarketID": 3715220224,
            "StationName": "YTEC",
            "StationType": "SquadronCarrier",
            "StarSystem": "HIP 88323",
            "Items": [
                {"Name": "$steel_name;", "Name_Localised": "Steel", "Stock": 2400, "Demand": 0},
                {"Name": "$CMMComposite_name;", "Name_Localised": "CMM Composite", "Stock": 0, "Demand": 1500}
            ]
        }"#;
        fs::write(dir.join("Market.json"), market).unwrap();

        let rep = ingest_directory(&conn, &dir).unwrap();
        assert!(rep.carrier_changed);

        let carriers = load_fleet_carriers(&conn).unwrap();
        assert_eq!(carriers.len(), 1);
        assert_eq!(carriers[0].callsign, "YTEC");
        assert_eq!(carriers[0].name.as_deref(), Some("ALTAEAYUSH"));
        assert_eq!(carriers[0].carrier_type, "SquadronCarrier");
        assert_eq!(carriers[0].parked_body_id, Some(49));
        assert_eq!(carriers[0].total_capacity, Some(60000));
        assert_eq!(carriers[0].tritium, Some(372));
        assert_eq!(carriers[0].cargo.len(), 2);
        assert_eq!(carriers[0].cargo[0].symbol, "cmmcomposite");
        assert_eq!(carriers[0].cargo[0].buy_order, 1500);
        assert_eq!(carriers[0].cargo[1].symbol, "steel");
        assert_eq!(carriers[0].cargo[1].for_sale, 2400);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingests_hip_88323_bgs_factions_conflicts_history_and_station_economies() {
        let dir = make_temp_dir("bgs");
        let log_path = dir.join("Journal.2026-12-14T100000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-13T18:00:00Z","event":"FSDJump","StarSystem":"HIP 88323","SystemAddress":560182888811,"Population":104500000,"SystemAllegiance":"Independent","SystemGovernment_Localised":"Corporate","SystemSecurity_Localised":"Low Security","SystemEconomy_Localised":"Refinery","SystemSecondEconomy_Localised":"Military","SystemFaction":{"Name":"YKE Technologies","FactionState":"Expansion"},"Factions":[{"Name":"YKE Technologies","FactionState":"Expansion","Government":"Corporate","Influence":0.665,"Allegiance":"Independent","Happiness_Localised":"Happy","ActiveStates":[{"State":"Expansion"}]},{"Name":"Xenological Protection Agency","FactionState":"None","Government":"Corporate","Influence":0.335,"Allegiance":"Independent","Happiness_Localised":"Happy"}]}"#,
            r#"{"timestamp":"2026-12-14T12:00:00Z","event":"Location","Docked":true,"StationName":"Kuleshov Mines","StationType":"Coriolis","MarketID":4200112233,"StationFaction":{"Name":"YKE Technologies"},"StationEconomy_Localised":"Refinery","StationEconomies":[{"Name":"$economy_Refinery;","Name_Localised":"Refinery","Proportion":0.72},{"Name":"$economy_Military;","Name_Localised":"Military","Proportion":0.28}],"StationServices":["dock","commodities","outfitting","shipyard"],"StarSystem":"HIP 88323","SystemAddress":560182888811,"Population":105705662,"SystemAllegiance":"Independent","SystemGovernment_Localised":"Corporate","SystemSecurity_Localised":"Low Security","SystemEconomy_Localised":"Refinery","SystemSecondEconomy_Localised":"Military","SystemFaction":{"Name":"YKE Technologies","FactionState":"Expansion"},"Factions":[{"Name":"Xenological Protection Agency","FactionState":"None","Government":"Corporate","Influence":0.22,"Allegiance":"Independent","Happiness_Localised":"Happy","PendingStates":[{"State":"Boom","Trend":1}]},{"Name":"YKE Technologies","FactionState":"Expansion","Government":"Corporate","Influence":0.683,"Allegiance":"Independent","Happiness_Localised":"Happy","ActiveStates":[{"State":"Expansion"}]}],"Conflicts":[{"WarType":"civilwar","Status":"active","Faction1":{"Name":"YKE Technologies","Stake":"Kuleshov Mines","WonDays":2},"Faction2":{"Name":"Xenological Protection Agency","Stake":"","WonDays":1}}]}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let rep = ingest_directory(&conn, &dir).unwrap();
        assert!(rep.body_changed);

        let snap = db::load_system_snapshot(&conn, None).unwrap();
        assert_eq!(snap.bgs_history.len(), 2);
        assert_eq!(snap.bgs_history[0].day_key, "2026-12-13");
        assert_eq!(snap.bgs_history[1].day_key, "2026-12-14");

        let latest = snap.system_bgs.expect("latest bgs snapshot");
        assert_eq!(latest.population, 105705662);
        assert_eq!(latest.economy, "Refinery");
        assert_eq!(latest.second_economy.as_deref(), Some("Military"));
        assert_eq!(latest.controlling_faction.as_deref(), Some("YKE Technologies"));
        assert_eq!(latest.factions.len(), 2);
        assert_eq!(latest.factions[0].name, "YKE Technologies");
        assert!(latest.factions[0].is_controlling);
        assert_eq!(latest.factions[0].active_states, vec!["Expansion".to_string()]);
        assert_eq!(latest.factions[1].pending_states.len(), 1);
        assert_eq!(latest.factions[1].pending_states[0].state, "Boom");
        assert_eq!(latest.conflicts.len(), 1);
        assert_eq!(latest.conflicts[0].faction1.won_days, 2);

        let station = snap
            .stations
            .iter()
            .find(|s| s.market_id == 4200112233)
            .expect("docked station recorded");
        assert_eq!(station.economies.len(), 2);
        assert_eq!(station.economies[0].name, "Refinery");
        assert!((station.economies[0].proportion - 0.72).abs() < 1e-6);
        assert!(station.services.iter().any(|s| s == "shipyard"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn binds_stations_and_installations_to_body_via_supercruise_drop() {
        let dir = make_temp_dir("drop_body");
        let log_path = dir.join("Journal.2026-12-14T220000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-14T22:00:00Z","event":"Location","Docked":false,"StarSystem":"HIP 88323","SystemAddress":560182888811}"#,
            r#"{"timestamp":"2026-12-14T22:00:02Z","event":"FSSSignalDiscovered","SystemAddress":560182888811,"SignalName":"Hertz Hub","SignalType":"Installation"}"#,
            r#"{"timestamp":"2026-12-14T22:01:00Z","event":"SupercruiseDestinationDrop","Type":"Hertz Hub","Threat":0}"#,
            r#"{"timestamp":"2026-12-14T22:01:02Z","event":"SupercruiseExit","StarSystem":"HIP 88323","SystemAddress":560182888811,"Body":"HIP 88323 B 3","BodyID":23,"BodyType":"Planet"}"#,
            r#"{"timestamp":"2026-12-14T22:05:00Z","event":"SupercruiseDestinationDrop","Type":"Kuleshov Mines","Threat":0,"MarketID":4249678851}"#,
            r#"{"timestamp":"2026-12-14T22:05:02Z","event":"SupercruiseExit","StarSystem":"HIP 88323","SystemAddress":560182888811,"Body":"HIP 88323 B 1","BodyID":21,"BodyType":"Planet"}"#,
            r#"{"timestamp":"2026-12-14T22:06:00Z","event":"Docked","StationName":"Kuleshov Mines","StationType":"Outpost","MarketID":4249678851,"StarSystem":"HIP 88323","SystemAddress":560182888811,"DistFromStarLS":26163.77}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let _ = ingest_directory(&conn, &dir).unwrap();
        let snap = db::load_system_snapshot(&conn, None).unwrap();

        let hertz = snap
            .signals
            .iter()
            .find(|s| s.signal_name == "Hertz Hub")
            .expect("Hertz Hub signal");
        assert_eq!(hertz.body_id, Some(23));

        let kuleshov = snap
            .stations
            .iter()
            .find(|s| s.market_id == 4249678851)
            .expect("Kuleshov Mines station");
        assert_eq!(kuleshov.body_id, Some(21));
        assert_eq!(kuleshov.source, "local_journal");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingests_rhino_mining_finance_exploration_and_galnet_cache() {
        let dir = make_temp_dir("rhino_finance");
        let log_path = dir.join("Journal.2026-12-20T170000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-20T17:40:00Z","event":"LoadGame","Commander":"Dylan Duval","Ship":"lakonminer","Credits":450000000}"#,
            r#"{"timestamp":"2026-12-20T17:41:49Z","event":"Touchdown","Body":"HIP 88323 A 2 a"}"#,
            r#"{"timestamp":"2026-12-20T17:42:23Z","event":"LaunchSRV","SRVType":"mev_rhino","SRVType_Localised":"SRV Rhino"}"#,
            r#"{"timestamp":"2026-12-20T17:58:17Z","event":"MaterialCollected","Category":"Raw","Name":"vanadium","Count":1}"#,
            r#"{"timestamp":"2026-12-20T17:58:18Z","event":"MiningRefined","Type":"$thortveitite_name;","Type_Localised":"Thortveitite"}"#,
            r#"{"timestamp":"2026-12-20T17:59:00Z","event":"AsteroidCracked","Body":"HIP 88323 BC 1 A Ring"}"#,
            r#"{"timestamp":"2026-12-20T18:00:00Z","event":"MarketBuy","Type":"steel","Type_Localised":"Steel","Count":100,"TotalCost":400000}"#,
            r#"{"timestamp":"2026-12-20T18:05:00Z","event":"MarketSell","Type":"thortveitite","Type_Localised":"Thortveitite","Count":1,"TotalSale":950000}"#,
            r#"{"timestamp":"2026-12-20T18:06:00Z","event":"ScanOrganic","Species_Localised":"Stratum Tectonicas"}"#,
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let _ = ingest_directory(&conn, &dir).unwrap();

        let mining = db::load_mining_snapshot(&conn).unwrap();
        assert_eq!(mining.active_srv.as_deref(), Some("mev_rhino"));
        assert_eq!(mining.active_body.as_deref(), Some("HIP 88323 A 2 a"));
        assert_eq!(mining.total_refined_tons, 1);
        assert_eq!(mining.total_raw_collected, 1);
        assert_eq!(mining.cores_cracked, 1);

        let fin = db::load_finance_snapshot(&conn).unwrap();
        assert_eq!(fin.pilot_credits, Some(450_000_000));
        assert_eq!(fin.net_trade_profit, 550_000);
        assert_eq!(fin.trade_count, 2);

        let stats = db::load_multi_discipline_stats(&conn).unwrap();
        assert_eq!(stats.mining_refined_tons, 1);
        assert_eq!(stats.exploration_exobiology, 1);

        let added = db::upsert_galnet_article(
            &conn,
            "uid-test-1",
            "HIP 88323 Expansion",
            "20 DEC 3312",
            "Colony logistics nominal.",
            "2026-12-20T18:10:00Z",
        )
        .unwrap();
        assert!(added);
        assert_eq!(db::count_galnet_articles(&conn), 1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingests_adopted_second_system_isolated_from_hip_88323() {
        let dir = make_temp_dir("multi_sys");
        let log_path = dir.join("Journal.2026-12-27T100000.01.log");
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let hip_88536_addr: i64 = 560182999999;
        db::upsert_managed_system(
            &conn,
            &db::ManagedSystem {
                system_address: hip_88536_addr,
                name: "HIP 88536".to_string(),
                star_pos_ly: [-250.0, 140.0, 50.0],
                overseen_faction: "Xenological Protection Agency".to_string(),
                is_home: false,
                body_count: 0,
                region_id: None,
                control_status: "controlled".to_string(),
                population: 42_000,
                primary_economy: "Colony".to_string(),
                hydrated: false,
                adopted_at: "2026-12-27T09:00:00Z".to_string(),
            },
        )
        .unwrap();

        let lines = [
            format!(
                r#"{{"timestamp":"2026-12-27T10:00:00Z","event":"FSDJump","StarSystem":"HIP 88536","SystemAddress":{hip_88536_addr},"Population":42000,"SystemAllegiance":"Independent","SystemGovernment_Localised":"Corporate","SystemSecurity_Localised":"Low Security","SystemEconomy_Localised":"Colony","SystemFaction":{{"Name":"Xenological Protection Agency"}},"Factions":[{{"Name":"Xenological Protection Agency","FactionState":"None","Government":"Corporate","Influence":0.85,"Allegiance":"Independent"}}]}}"#
            ),
            format!(
                r#"{{"timestamp":"2026-12-27T10:01:00Z","event":"Scan","SystemAddress":{hip_88536_addr},"BodyID":1,"BodyName":"HIP 88536 A","StarType":"K","DistanceFromArrivalLS":0.0,"Radius":500000000.0,"StellarMass":0.7,"SurfaceTemperature":4800.0}}"#
            ),
            format!(
                r#"{{"timestamp":"2026-12-27T10:02:00Z","event":"Docked","StarSystem":"HIP 88536","SystemAddress":{hip_88536_addr},"StationName":"XPA Outpost Alpha","StationType":"Outpost","MarketID":4299887766,"StationFaction":{{"Name":"Xenological Protection Agency"}},"StationEconomy_Localised":"Colony"}}"#
            ),
            format!(
                r#"{{"timestamp":"2026-12-27T10:03:00Z","event":"Docked","StarSystem":"HIP 88536","SystemAddress":{hip_88536_addr},"StationName":"Orbital Construction Site: XPA Relay","StationType":"SpaceConstructionDepot","MarketID":3999887766}}"#
            ),
        ];
        fs::write(&log_path, lines.join("\n") + "\n").unwrap();

        let rep = ingest_directory(&conn, &dir).unwrap();
        assert!(rep.body_changed);
        assert!(rep.depot_changed);

        // HIP 88323 remains cleanly isolated!
        let hip_88323 = db::load_system_snapshot(&conn, None).unwrap();
        assert_eq!(hip_88323.system_address, 560182888811);
        assert!(hip_88323.bodies.iter().any(|b| b.name == "HIP 88323 A"));
        assert!(!hip_88323.bodies.iter().any(|b| b.name == "HIP 88536 A"));
        assert!(!hip_88323.stations.iter().any(|s| s.market_id == 4299887766));
        assert!(!hip_88323.depots.iter().any(|d| d.market_id == 3999887766));

        // Switch active system to HIP 88536 and verify all ingested records appear
        db::set_active_system_address(&conn, hip_88536_addr).unwrap();
        let hip_88536 = db::load_system_snapshot(&conn, None).unwrap();
        assert_eq!(hip_88536.system_address, hip_88536_addr);
        assert_eq!(hip_88536.system_name, "HIP 88536");
        assert_eq!(hip_88536.bodies.len(), 1);
        assert_eq!(hip_88536.bodies[0].name, "HIP 88536 A");
        assert!(hip_88536.stations.iter().any(|s| s.market_id == 4299887766));
        assert!(hip_88536.depots.iter().any(|d| d.market_id == 3999887766));
        assert_eq!(
            hip_88536
                .system_bgs
                .as_ref()
                .and_then(|b| b.controlling_faction.as_deref()),
            Some("Xenological Protection Agency")
        );

        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod plan52_backfill_tests {
    use super::*;

    #[test]
    fn plan52_extract_event_name_fast_scanner() {
        assert_eq!(
            extract_event_name(r#"{"timestamp":"2026-12-28T01:00:00Z","event":"FSDJump","StarSystem":"HIP 88323"}"#),
            Some("FSDJump")
        );
        assert_eq!(
            extract_event_name(r#"{"event" : "MissionAccepted", "MissionID": 42}"#),
            Some("MissionAccepted")
        );
        assert_eq!(extract_event_name(r#"{"timestamp":"2026-12-28T01:00:00Z"}"#), None);
    }

    #[test]
    fn plan52_unified_single_pass_backfill_sets_all_8_flags_and_populates_tables() {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();

        let tmp = std::env::temp_dir().join(format!("ai_relic_p52_bf_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let sample_log = [
            r#"{"timestamp":"2026-12-28T01:00:00Z","event":"Location","StarSystem":"HIP 88323","SystemAddress":560182888811,"Docked":false}"#,
            r#"{"timestamp":"2026-12-28T01:01:00Z","event":"LoadGame","Commander":"Dylan","Ship":"CobraMkIII","ShipID":7}"#,
            r#"{"timestamp":"2026-12-28T01:02:00Z","event":"MissionAccepted","MissionID":9001,"Name":"Mission_Delivery","Faction":"YKE Technologies","Influence":"++","Reputation":"+"}"#,
            r#"{"timestamp":"2026-12-28T01:03:00Z","event":"ColonisationSystemClaim","StarSystem":"HIP 88536","SystemAddress":999888777}"#,
            r#"{"timestamp":"2026-12-28T01:04:00Z","event":"Rank","Combat":3,"Trade":5,"Explore":4,"Soldier":0,"Exobiologist":1,"Empire":0,"Federation":0,"CQC":0}"#,
            r#"{"timestamp":"2026-12-28T01:05:00Z","event":"Synthesis","Name":"FSD Injection","Materials":[{"Name":"vanadium","Count":1}]}"#,
            r#"{"timestamp":"2026-12-28T01:06:00Z","event":"HeatWarning"}"#,
            r#"{"timestamp":"2026-12-28T01:07:00Z","event":"ShipTargeted","TargetLocked":true,"PilotName":"$npc_name_decorate:#name=Vex Calder;","PilotName_Localised":"Vex Calder","Ship":"sidewinder"}"#,
        ].join("\n");
        fs::write(tmp.join("Journal.2026-12-28T010000.01.log"), sample_log).unwrap();

        assert_eq!(count_pending_backfills(&conn), 8);
        let dispatched = run_pending_backfills(&conn, &tmp).expect("unified backfill");
        assert!(dispatched >= 8, "expected >=8 dispatched events, got {dispatched}");
        assert_eq!(count_pending_backfills(&conn), 0, "all 8 flags must be marked done");

        // Second call is an immediate no-op
        assert_eq!(run_pending_backfills(&conn, &tmp).unwrap(), 0);

        let ships: i64 = conn.query_row("SELECT COUNT(*) FROM hangar_ships", [], |r| r.get(0)).unwrap();
        let missions: i64 = conn.query_row("SELECT COUNT(*) FROM pilot_missions", [], |r| r.get(0)).unwrap();
        let events: i64 = conn.query_row("SELECT COUNT(*) FROM colonization_events", [], |r| r.get(0)).unwrap();
        let career: i64 = conn.query_row("SELECT COUNT(*) FROM career_snapshots", [], |r| r.get(0)).unwrap();
        let synth: i64 = conn.query_row("SELECT COUNT(*) FROM synthesis_log", [], |r| r.get(0)).unwrap();
        let inc: i64 = conn.query_row("SELECT COUNT(*) FROM cockpit_incidents", [], |r| r.get(0)).unwrap();
        assert!(ships >= 1);
        assert_eq!(missions, 1);
        assert_eq!(events, 1);
        assert!(career >= 1);
        assert_eq!(synth, 1);
        assert_eq!(inc, 1);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn plan52_local_only_mode_guard_blocks_online_actions() {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();
        db::set_setting_bool(&conn, "local_only_mode", false).unwrap();
        assert!(db::require_online_mode(&conn).is_ok());

        db::set_setting_bool(&conn, "local_only_mode", true).unwrap();
        assert!(db::is_local_only_mode(&conn));
        let err = db::require_online_mode(&conn).unwrap_err();
        assert!(err.contains("Local-Only Mode"));
    }

    #[test]
    fn unified_backfill_waits_for_concurrent_writer_instead_of_locking() {
        let base = std::env::temp_dir().join(format!(
            "ai_relic_bf_lock_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let db_path = base.join("test_lock.db");

        // Initialize schema on connection 1 (WAL + 5s busy_timeout)
        let conn1 = crate::db::open_worker_connection(&db_path).unwrap();
        db::initialize_schema_and_seed(&conn1).unwrap();
        // Seed an existing npc_crew_members row so backfill executes SELECT then UPDATE
        db::record_npc_crew_wage(&conn1, 167647169, "Test Crew", 1000, "2026-12-28T00:00:00Z").unwrap();

        let sample_log = [
            r#"{"timestamp":"2026-12-28T01:00:00Z","event":"NpcCrewPaidWage","NpcCrewId":167647169,"NpcCrewName":"Test Crew","Amount":5000}"#,
            r#"{"timestamp":"2026-12-28T01:01:00Z","event":"LoadGame","Commander":"Dylan","Ship":"CobraMkIII","ShipID":7}"#,
        ]
        .join("
");
        fs::write(base.join("Journal.2026-12-28T010000.01.log"), sample_log).unwrap();

        // Hold an IMMEDIATE write transaction on conn1 for ~200 ms while conn2 runs backfill
        let (tx_locked, rx_locked) = std::sync::mpsc::channel();
        let db_path_writer = db_path.clone();
        let writer = std::thread::spawn(move || {
            let c = crate::db::open_worker_connection(&db_path_writer).unwrap();
            let tx = rusqlite::Transaction::new_unchecked(&c, rusqlite::TransactionBehavior::Immediate).unwrap();
            db::set_setting_bool(&tx, "lock_test_marker", true).unwrap();
            let _ = tx_locked.send(());
            std::thread::sleep(std::time::Duration::from_millis(200));
            tx.commit().unwrap();
        });

        rx_locked.recv().unwrap();
        let conn2 = crate::db::open_worker_connection(&db_path).unwrap();
        let dispatched = run_pending_backfills(&conn2, &base)
            .expect("unified backfill should wait for busy_timeout instead of failing with database is locked");
        writer.join().unwrap();

        assert!(dispatched >= 2, "expected >=2 events, got {dispatched}");
        assert_eq!(count_pending_backfills(&conn2), 0);

        drop(conn2);
        drop(conn1);
        let _ = fs::remove_dir_all(&base);
    }
}