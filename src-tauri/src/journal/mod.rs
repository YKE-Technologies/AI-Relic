pub mod docked_market;
pub mod models;
pub mod parser;
pub mod screenshots;
pub mod status;

use crate::auth::discord_ytec;
use crate::db;
use crate::journal::models::{IngestReport, JournalStatus};
use crate::journal::status::{read_status_json_file, LiveTelemetrySnapshot};
use crate::AppState;
use chrono::Utc;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub fn default_ed_journal_dir() -> PathBuf {
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        return PathBuf::from(profile)
            .join("Saved Games")
            .join("Frontier Developments")
            .join("Elite Dangerous");
    }
    PathBuf::from(".")
}

pub fn resolve_journal_dir(conn: &Connection) -> PathBuf {
    if let Some(custom) = db::get_setting_str(conn, "ed_journal_path") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_ed_journal_dir()
}

/// Masks machine-specific Windows profile prefixes before showing paths in UI labels.
pub fn sanitize_path_label(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        let p = PathBuf::from(profile).to_string_lossy().replace('\\', "/");
        if raw.to_ascii_lowercase().starts_with(&p.to_ascii_lowercase()) {
            return format!("%USERPROFILE%{}", &raw[p.len()..]);
        }
    }
    raw
}

#[derive(Default)]
pub struct JournalRuntime {
    pub watching: bool,
    pub last_event_at: Option<String>,
    pub last_error: Option<String>,
    pub watcher: Option<RecommendedWatcher>,
}

pub fn build_status(conn: &Connection, runtime: &JournalRuntime) -> JournalStatus {
    let dir = resolve_journal_dir(conn);
    JournalStatus {
        watching: runtime.watching,
        directory_exists: dir.exists(),
        journal_path_label: sanitize_path_label(&dir),
        files_tracked: db::count_tracked_journal_files(conn),
        last_event_at: runtime.last_event_at.clone(),
        last_error: runtime.last_error.clone(),
    }
}

pub fn emit_ingest_events(app: &AppHandle, report: &IngestReport) {
    let now = Utc::now().to_rfc3339();
    if report.journal_changed {
        let _ = app.emit("journal://updated", &now);
    }
    if report.depot_changed {
        let _ = app.emit("depot://updated", &now);
    }
    if report.carrier_changed {
        let _ = app.emit("carrier://updated", &now);
    }
}

fn is_status_json_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("status.json"))
        .unwrap_or(false)
}

fn refresh_live_telemetry_from_dir(app: &AppHandle, dir: &Path) -> Option<LiveTelemetrySnapshot> {
    let state = app.state::<AppState>();
    let conn = state.db.lock().ok()?;
    let pilot = db::load_pilot_state(&conn).ok()?;
    let session = discord_ytec::load_session();
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot).ok()?;
    let mut rt = state.live_telemetry.lock().ok()?;

    if let Some(raw_status) = read_status_json_file(dir) {
        rt.ingest_status_json(&conn, &raw_status, &pilot, &profile);
    } else {
        rt.seed_from_pilot_state(&pilot, &profile);
    }
    Some(rt.snapshot())
}

fn is_relevant_ed_path(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    (lower.starts_with("journal.") && lower.ends_with(".log"))
        || lower == "cargo.json"
        || lower == "market.json"
}

/// Runs an initial incremental scan and spawns a live notify filesystem watcher
/// over the configured Elite Dangerous Saved Games directory.
pub fn start_watcher(app: AppHandle) {
    let (dir, initial_report, initial_err) = {
        let state = app.state::<AppState>();
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return,
        };
        let dir = resolve_journal_dir(&conn);
        let res = parser::ingest_directory(&conn, &dir);
        match res {
            Ok(rep) => (dir, Some(rep), None),
            Err(e) => (dir, None, Some(e)),
        }
    };

    if let Some(ref rep) = initial_report {
        if let Ok(mut rt) = app.state::<AppState>().journal.lock() {
            if rep.journal_changed || rep.lines_processed > 0 {
                rt.last_event_at = Some(Utc::now().to_rfc3339());
            }
            rt.last_error = None;
        }
        emit_ingest_events(&app, rep);
    } else if let Some(err) = initial_err {
        if let Ok(mut rt) = app.state::<AppState>().journal.lock() {
            rt.last_error = Some(err);
        }
    }

    // Seed live Status.json / pilot telemetry immediately on boot
    if let Some(snap) = refresh_live_telemetry_from_dir(&app, &dir) {
        let _ = app.emit("telemetry://updated", &snap);
    }

    if !dir.exists() {
        return;
    }

    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let watcher_res = notify::recommended_watcher(move |res| {
        let _ = tx.send(res);
    });

    let mut watcher = match watcher_res {
        Ok(w) => w,
        Err(e) => {
            if let Ok(mut rt) = app.state::<AppState>().journal.lock() {
                rt.last_error = Some(format!("watcher init: {e}"));
            }
            return;
        }
    };

    if let Err(e) = watcher.watch(&dir, RecursiveMode::NonRecursive) {
        if let Ok(mut rt) = app.state::<AppState>().journal.lock() {
            rt.last_error = Some(format!("watch dir: {e}"));
        }
        return;
    }

    if let Ok(mut rt) = app.state::<AppState>().journal.lock() {
        rt.watching = true;
        rt.watcher = Some(watcher);
    }

    let app_clone = app.clone();
    std::thread::spawn(move || {
        let dirty_journal = Arc::new(Mutex::new(false));
        let mut last_status_emit = Instant::now() - Duration::from_secs(5);
        loop {
            match rx.recv() {
                Ok(Ok(event)) => {
                    let saw_journal = event.paths.iter().any(|p| is_relevant_ed_path(p));
                    let saw_status = event.paths.iter().any(|p| is_status_json_path(p));

                    if saw_status && !saw_journal {
                        // Fast, lightweight Status.json telemetry path (throttled to ~2 Hz, zero DB snapshot reload)
                        if last_status_emit.elapsed() >= Duration::from_millis(400) {
                            let watch_dir = {
                                let state = app_clone.state::<AppState>();
                                state
                                    .db
                                    .lock()
                                    .ok()
                                    .map(|c| resolve_journal_dir(&c))
                            };
                            if let Some(dir) = watch_dir {
                                if let Some(snap) = refresh_live_telemetry_from_dir(&app_clone, &dir)
                                {
                                    last_status_emit = Instant::now();
                                    let _ = app_clone.emit("telemetry://updated", &snap);
                                }
                            }
                        }
                        continue;
                    }

                    if saw_journal {
                        if let Ok(mut d) = dirty_journal.lock() {
                            *d = true;
                        }
                        // Coalesce rapid multi-line ED writes (250ms debounce)
                        while let Ok(Ok(ev2)) = rx.recv_timeout(Duration::from_millis(250)) {
                            if ev2.paths.iter().any(|p| is_relevant_ed_path(p)) {
                                if let Ok(mut d) = dirty_journal.lock() {
                                    *d = true;
                                }
                            }
                        }

                        let should_run = dirty_journal
                            .lock()
                            .map(|mut d| {
                                let was = *d;
                                *d = false;
                                was
                            })
                            .unwrap_or(false);

                        if should_run {
                            let state = app_clone.state::<AppState>();
                            let (outcome, watch_dir) = {
                                if let Ok(conn) = state.db.lock() {
                                    let watch_dir = resolve_journal_dir(&conn);
                                    (
                                        Some(parser::ingest_directory(&conn, &watch_dir)),
                                        Some(watch_dir),
                                    )
                                } else {
                                    (None, None)
                                }
                            };
                            if let Some(res) = outcome {
                                match res {
                                    Ok(rep) => {
                                        if rep.journal_changed || rep.lines_processed > 0 {
                                            if let Ok(mut rt) = state.journal.lock() {
                                                rt.last_event_at = Some(Utc::now().to_rfc3339());
                                                rt.last_error = None;
                                            }
                                            emit_ingest_events(&app_clone, &rep);
                                            if let Some(dir) = watch_dir {
                                                if let Some(snap) =
                                                    refresh_live_telemetry_from_dir(&app_clone, &dir)
                                                {
                                                    last_status_emit = Instant::now();
                                                    let _ = app_clone
                                                        .emit("telemetry://updated", &snap);
                                                }
                                            }
                                        }
                                    }
                                    Err(err) => {
                                        if let Ok(mut rt) = state.journal.lock() {
                                            rt.last_error = Some(err);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                Ok(Err(e)) => {
                    if let Ok(mut rt) = app_clone.state::<AppState>().journal.lock() {
                        rt.last_error = Some(format!("watch error: {e}"));
                    }
                }
                Err(_) => break,
            }
        }
    });
}
