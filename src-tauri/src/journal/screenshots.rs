use crate::db::{self, PlanetCaptureRecord};
use crate::AppState;
use chrono::Utc;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub fn default_ed_screenshots_dir() -> Option<PathBuf> {
    let profile = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(
        PathBuf::from(profile)
            .join("Pictures")
            .join("Frontier Developments")
            .join("Elite Dangerous"),
    )
}

fn is_screenshot_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| {
            matches!(
                s.to_ascii_lowercase().as_str(),
                "bmp" | "png" | "jpg" | "jpeg" | "webp"
            )
        })
        .unwrap_or(false)
}

/// Reads Elite Dangerous's configured vertical `<FOV>` (degrees) from local `Settings.xml`.
pub fn read_ed_graphics_fov() -> Option<f64> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")?;
    let settings_path = PathBuf::from(local_app_data)
        .join("Frontier Developments")
        .join("Elite Dangerous")
        .join("Options")
        .join("Graphics")
        .join("Settings.xml");
    let xml = std::fs::read_to_string(settings_path).ok()?;
    let start_tag = "<FOV>";
    let end_tag = "</FOV>";
    let start_idx = xml.find(start_tag)? + start_tag.len();
    let rest = &xml[start_idx..];
    let end_idx = rest.find(end_tag)?;
    let val: f64 = rest[..end_idx].trim().parse().ok()?;
    if val.is_finite() && (25.0..=110.0).contains(&val) {
        Some(val)
    } else {
        None
    }
}

/// Spawns a lightweight background watcher on the Elite Dangerous screenshots folder.
/// Whenever the player hits `F10` / `Alt+F10` in-game, pairs the new screenshot with the
/// live `Status.json` `(bodyId, Lat, Lon, Alt, Heading, PlanetRadius)` and emits
/// `screenshot://captured` to the frontend.
pub fn start_screenshot_watcher(app: AppHandle) {
    let Some(dir) = default_ed_screenshots_dir() else {
        return;
    };
    if !dir.exists() {
        return;
    }

    std::thread::spawn(move || {
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let mut watcher: RecommendedWatcher = match notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        }) {
            Ok(w) => w,
            Err(_) => return,
        };

        if watcher.watch(&dir, RecursiveMode::NonRecursive).is_err() {
            return;
        }

        // Keep watcher alive on this thread while processing events
        let _keep_alive = watcher;
        let mut pending: HashSet<PathBuf> = HashSet::new();
        let mut last_event: Option<Instant> = None;

        loop {
            match rx.recv_timeout(Duration::from_millis(180)) {
                Ok(Ok(event)) => {
                    if matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
                        for path in event.paths {
                            if is_screenshot_image(&path) {
                                pending.insert(path);
                                last_event = Some(Instant::now());
                            }
                        }
                    }
                }
                Ok(Err(_)) => {}
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(t0) = last_event {
                        if t0.elapsed() >= Duration::from_millis(280) && !pending.is_empty() {
                            let batch: Vec<PathBuf> = pending.drain().collect();
                            last_event = None;
                            for path in batch {
                                if !path.is_file() {
                                    continue;
                                }
                                record_captured_screenshot(&app, &path);
                            }
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    });
}

fn record_captured_screenshot(app: &AppHandle, path: &Path) {
    let file_name = match path.file_name().and_then(|n| n.to_str()) {
        Some(n) => n.to_string(),
        None => return,
    };
    let file_path = path.to_string_lossy().to_string();

    let state = app.state::<AppState>();
    let (sys_addr, lat_lon) = {
        let Ok(rt) = state.live_telemetry.lock() else {
            return;
        };
        let anchor = rt.self_anchor.as_ref();
        (
            anchor.and_then(|a| a.system_address),
            anchor.and_then(|a| a.lat_lon_alt.clone()),
        )
    };

    let rec = PlanetCaptureRecord {
        file_path,
        file_name,
        system_address: sys_addr,
        body_id: lat_lon.as_ref().and_then(|l| l.body_id),
        body_name: lat_lon.as_ref().map(|l| l.body_name.clone()),
        latitude_deg: lat_lon.as_ref().map(|l| l.latitude_deg),
        longitude_deg: lat_lon.as_ref().map(|l| l.longitude_deg),
        altitude_m: lat_lon.as_ref().map(|l| l.altitude_m),
        heading_deg: lat_lon.as_ref().and_then(|l| l.heading_deg),
        planet_radius_m: lat_lon.as_ref().and_then(|l| l.planet_radius_m),
        captured_at: Utc::now().to_rfc3339(),
    };

    if let Ok(conn) = state.db.lock() {
        if db::upsert_planet_capture(&conn, &rec).is_ok() {
            let _ = app.emit("screenshot://captured", &rec);
        }
    };
}
