use super::*;

// --- Phase 10A: Live Ship & Multi-Commander System Map Tracking ---

#[tauri::command]
pub fn get_live_telemetry(state: State<'_, AppState>) -> Result<LiveTelemetrySnapshot, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let dir = journal::resolve_journal_dir(&conn);
    let pilot = db::load_pilot_state(&conn)?;
    let session = discord_ytec::load_session();
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
    let mut rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;

    if let Some(raw_status) = read_status_json_file(&dir) {
        rt.ingest_status_json(&conn, &raw_status, &pilot, &profile);
    } else {
        rt.seed_from_pilot_state(&pilot, &profile);
    }
    Ok(rt.snapshot())
}

#[tauri::command]
pub async fn set_telemetry_privacy(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: String,
) -> Result<LiveTelemetrySnapshot, String> {
    if mode != "off" && mode != "docked_only" && mode != "live_telemetry" {
        return Err("Privacy mode must be 'off', 'docked_only', or 'live_telemetry'.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_setting_str(&conn, "telemetry_privacy_mode", &mode)?;
    }
    let (snap, anchor_opt) = {
        let mut rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        rt.privacy_mode = mode.clone();
        if let Some(ref mut a) = rt.self_anchor {
            a.privacy_mode = mode;
        }
        (rt.snapshot(), rt.self_anchor.clone())
    };
    if let (Some(sess), Some(anchor)) = (discord_ytec::ensure_fresh_session().await, anchor_opt) {
        let _ = ytec_client::publish_pilot_presence(&sess, &anchor).await;
    }
    let _ = app.emit("telemetry://updated", &snap);
    Ok(snap)
}

#[tauri::command]
pub fn update_sc_pace_factor(
    state: State<'_, AppState>,
    pace_factor: f64,
) -> Result<f64, String> {
    let clamped = pace_factor.clamp(0.45, 2.4);
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_setting_str(&conn, "sc_pace_factor", &format!("{clamped:.4}"))?;
    }
    let mut rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;
    rt.pace_factor = clamped;
    if let Some(ref mut a) = rt.self_anchor {
        a.pace_factor = clamped;
    }
    Ok(clamped)
}

#[tauri::command]
pub async fn sync_live_presence(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<LiveTelemetrySnapshot, String> {
    // Plan 52 F-05: Hard Local-Only Mode must never publish live coordinates or hit Supabase.
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if local_only {
        let rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        return Ok(rt.snapshot());
    }
    let session = discord_ytec::ensure_fresh_session().await;
    let self_anchor = {
        let rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        rt.self_anchor.clone()
    };

    if let Some(sess) = session {
        if sess.approved {
            if let Some(anchor) = self_anchor.as_ref() {
                let _ = ytec_client::publish_pilot_presence(&sess, anchor).await;
            }
            let remotes = ytec_client::fetch_pilot_presence(&sess).await;
            let snap = {
                let mut rt = state
                    .live_telemetry
                    .lock()
                    .map_err(|_| "Telemetry lock poisoned".to_string())?;
                rt.remote_anchors = remotes;
                rt.snapshot()
            };
            let _ = app.emit("telemetry://updated", &snap);
            return Ok(snap);
        }
    }

    let rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;
    Ok(rt.snapshot())
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdScreenshotEntry {
    pub path: String,
    pub file_name: String,
    pub modified_epoch_s: i64,
    pub size_bytes: u64,
}

fn default_ed_screenshots_dir() -> Option<std::path::PathBuf> {
    let profile = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))?;
    Some(
        std::path::PathBuf::from(profile)
            .join("Pictures")
            .join("Frontier Developments")
            .join("Elite Dangerous"),
    )
}

#[tauri::command]
pub async fn list_recent_ed_screenshots(
    limit: Option<usize>,
) -> Result<Vec<EdScreenshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let Some(dir) = default_ed_screenshots_dir() else {
        return Ok(Vec::new());
    };
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let read_dir = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read ED screenshots directory: {e}"))?;
    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if !matches!(ext.as_str(), "bmp" | "png" | "jpg" | "jpeg" | "webp") {
            continue;
        }
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_epoch_s = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();
        entries.push(EdScreenshotEntry {
            path: path.to_string_lossy().to_string(),
            file_name,
            modified_epoch_s,
            size_bytes: meta.len(),
        });
    }
    entries.sort_by_key(|a| std::cmp::Reverse(a.modified_epoch_s));
    entries.truncate(limit.unwrap_or(16).min(48));
    Ok(entries)
    })
    .await
    .map_err(|e| format!("list_recent_ed_screenshots task failed: {e}"))?
}

#[tauri::command]
pub async fn read_ed_screenshot_data_url(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
    use base64::Engine as _;
    let base_dir = default_ed_screenshots_dir()
        .ok_or_else(|| "Unable to resolve Elite Dangerous screenshots folder".to_string())?;
    let canon_base = std::fs::canonicalize(&base_dir)
        .map_err(|e| format!("Screenshots folder unavailable: {e}"))?;
    let canon_target = std::fs::canonicalize(&path)
        .map_err(|e| format!("Screenshot file not found: {e}"))?;
    if !canon_target.starts_with(&canon_base) {
        return Err("Refused to read file outside Elite Dangerous screenshots folder".to_string());
    }
    let ext = canon_target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "bmp" => "image/bmp",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err("Unsupported image format".to_string()),
    };
    let bytes = std::fs::read(&canon_target)
        .map_err(|e| format!("Failed to read screenshot: {e}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
    })
    .await
    .map_err(|e| format!("read_ed_screenshot_data_url task failed: {e}"))?
}

#[tauri::command]
pub fn get_ed_graphics_fov() -> Option<f64> {
    crate::journal::screenshots::read_ed_graphics_fov()
}

#[tauri::command]
pub fn list_planet_captures(
    state: State<'_, AppState>,
    body_id: Option<i64>,
    limit: Option<i64>,
) -> Result<Vec<db::PlanetCaptureRecord>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_planet_captures(&conn, body_id, limit.unwrap_or(32).clamp(1, 100))
}

#[tauri::command]
pub fn list_gallery_photo_pins(
    state: State<'_, AppState>,
    system_address: i64,
    body_id: i64,
) -> Result<Vec<db::GalleryPhotoPin>, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;

    // Decrypt any E2EE channel:gallery captions locally (zero network calls; works in Local-Only Mode).
    let mut captions = std::collections::HashMap::<String, String>::new();
    if let Ok((profile, secret, _info)) = ensure_profile_pubkey(&conn, session.as_ref()) {
        let channel_keys = load_unwrapped_channel_keys(&conn, &profile.user_id, &secret);
        if let Ok(records) = db::list_comms_messages_for_room(&conn, "channel:gallery", 200) {
            for rec in records {
                if let (Some(ct), Some(nonce)) =
                    (rec.ciphertext_b64.as_deref(), rec.nonce_b64.as_deref())
                {
                    let epoch = rec.key_epoch.unwrap_or(1);
                    if let Some(key) = channel_keys.get(&epoch) {
                        if let Ok(plain) = e2ee::decrypt_channel_message(
                            key,
                            epoch,
                            &rec.room_id,
                            &rec.sender_id,
                            ct,
                            nonce,
                        ) {
                            captions.insert(rec.id, plain);
                        }
                    }
                }
            }
        }
    }

    db::build_gallery_photo_pins_for_body(&conn, system_address, body_id, &captions)
}


#[tauri::command]
pub fn delete_planet_capture(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_planet_capture(&conn, &file_path)
}

#[tauri::command]
pub fn delete_ed_screenshot_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let base_dir = default_ed_screenshots_dir()
        .ok_or_else(|| "Unable to resolve Elite Dangerous screenshots folder".to_string())?;
    let canon_base = std::fs::canonicalize(&base_dir)
        .map_err(|e| format!("Screenshots folder unavailable: {e}"))?;
    let canon_target = std::fs::canonicalize(&path)
        .map_err(|e| format!("Screenshot file not found: {e}"))?;
    if !canon_target.starts_with(&canon_base) || !canon_target.is_file() {
        return Err("Refused to delete file outside Elite Dangerous screenshots folder".to_string());
    }
    std::fs::remove_file(&canon_target)
        .map_err(|e| format!("Failed to delete screenshot file: {e}"))?;
    if let Ok(conn) = state.db.lock() {
        let _ = db::delete_planet_capture(&conn, &path);
        let _ = db::delete_planet_capture(&conn, &canon_target.to_string_lossy());
    }
    Ok(())
}

pub(super) fn resolve_ui_captures_dir() -> std::path::PathBuf {
    crate::capture::resolve_ui_captures_dir()
}

#[tauri::command]
pub async fn capture_ui_review_snapshot(
    app: AppHandle,
    view_name: String,
    telemetry_json: Option<String>,
) -> Result<String, String> {
    // Plan 53 F6: match capture_view and refuse to save a blank minimized surface.
    if let Some(win) = app.get_webview_window("main") {
        if win.is_minimized().unwrap_or(false) {
            return Err(
                "Main window is minimized; cannot capture a blank minimized surface. Restore the window and try again."
                    .to_string(),
            );
        }
    }
    let outcome =
        crate::capture::capture_window_snapshot(&app, &view_name, telemetry_json, false).await?;
    Ok(outcome.path)
}

#[tauri::command]
pub fn send_windows_toast(title: String, body: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let xml_escape = |s: &str| -> String {
            s.replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
                .replace('\'', "&apos;")
        };
        let safe_title = xml_escape(&title).replace('\'', "''");
        let safe_body = xml_escape(&body).replace('\'', "''");

        let ps_script = format!(
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
             [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; \
             $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; \
             $xml.LoadXml('<toast><visual><binding template=\"ToastGeneric\"><text>YKE Network · {t}</text><text>{b}</text></binding></visual></toast>'); \
             $toast = New-Object Windows.UI.Notifications.ToastNotification $xml; \
             $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\WindowsPowerShell\\v1.0\\powershell.exe'); \
             $notifier.Show($toast);",
            t = safe_title,
            b = safe_body
        );

        let _ = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    Ok(())
}

// --- v1.1: Minecraft-Style Sound Packs (%APPDATA%\YTEC\YKE-Network\soundpacks\<pack>\) ---

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundPackInfo {
    pub id: String,
    pub name: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub cues: Vec<String>,
}

fn resolve_sound_packs_dir() -> std::path::PathBuf {
    let base = if let Some(appdata) = std::env::var_os("APPDATA") {
        std::path::PathBuf::from(appdata).join("YTEC").join("YKE-Network")
    } else {
        std::path::PathBuf::from(".")
    };
    let dir = base.join("soundpacks");
    let _ = std::fs::create_dir_all(&dir);
    let readme = dir.join("README.txt");
    if !readme.exists() {
        let guide = "YKE Network Sound Packs (Minecraft-style)\r\n\
=======================================\r\n\
Drop any folder inside this directory to create a custom sound pack.\r\n\
Supported audio formats: .ogg, .wav, .mp3\r\n\r\n\
Optional pack.json inside your pack folder:\r\n\
  { \"name\": \"My Sci-Fi Pack\", \"author\": \"CMDR Name\", \"description\": \"Custom HUD cues\" }\r\n\r\n\
Recognized cue filenames (omit any you want silent):\r\n\
  - construction_started.(ogg|wav|mp3)\r\n\
  - construction_completed.(ogg|wav|mp3)\r\n\
  - construction_milestone.(ogg|wav|mp3)\r\n\
  - conflict_detected.(ogg|wav|mp3)\r\n\
  - bgs_state_changed.(ogg|wav|mp3)\r\n\
  - carrier_moved.(ogg|wav|mp3)\r\n\
  - trade_opportunity.(ogg|wav|mp3)\r\n\
  - system_info.(ogg|wav|mp3)\r\n";
        let _ = std::fs::write(&readme, guide);
    }
    dir
}

const VALID_SOUND_EXTS: &[&str] = &["ogg", "wav", "mp3"];

#[tauri::command]
pub fn list_sound_packs() -> Result<Vec<SoundPackInfo>, String> {
    let root = resolve_sound_packs_dir();
    let mut packs = Vec::new();
    let entries = std::fs::read_dir(&root)
        .map_err(|e| format!("Failed to read soundpacks directory: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(id) = path.file_name().and_then(|s| s.to_str()).map(|s| s.to_string()) else {
            continue;
        };

        let mut name = id.clone();
        let mut author: Option<String> = None;
        let mut description: Option<String> = None;
        let meta_path = path.join("pack.json");
        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(raw.trim_start_matches('\u{feff}')) {
                if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
                    if !n.trim().is_empty() {
                        name = n.trim().to_string();
                    }
                }
                author = val
                    .get("author")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                description = val
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
            }
        }

        let mut cues = Vec::new();
        if let Ok(files) = std::fs::read_dir(&path) {
            for f in files.flatten() {
                let fp = f.path();
                if !fp.is_file() {
                    continue;
                }
                let ext = fp
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .unwrap_or_default();
                if !VALID_SOUND_EXTS.contains(&ext.as_str()) {
                    continue;
                }
                if let Some(stem) = fp.file_stem().and_then(|s| s.to_str()) {
                    let cue = stem.to_ascii_lowercase();
                    if !cues.contains(&cue) {
                        cues.push(cue);
                    }
                }
            }
        }
        cues.sort();
        packs.push(SoundPackInfo {
            id,
            name,
            author,
            description,
            cues,
        });
    }

    packs.sort_by_key(|a| a.name.to_lowercase());
    Ok(packs)
}

/// Plan 35 M35.3a: Layer 1 ship-voice clips may live in the pack's `voice/` subfolder
/// (e.g. `voice/gear_deployed`). Only that single, flat subfolder is allowed.
fn is_voice_clip_name(cue_name: &str) -> bool {
    match cue_name.strip_prefix("voice/") {
        Some(rest) => {
            !rest.is_empty()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        }
        None => false,
    }
}

/// Plan 35 M35.3b — Layer 2 voice gate state, sourced from Plan 29's teardown hooks.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer2VoiceGate {
    pub enabled: bool,
    pub memory_pressure: bool,
    pub teardown_requested: bool,
    pub allowed: bool,
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_layer2_voice_gate(state: State<'_, AppState>) -> Result<Layer2VoiceGate, String> {
    use crate::ai_core::resource_budget as rb;
    let enabled = state
        .ai_core
        .lock()
        .map(|ai| ai.enabled)
        .unwrap_or(false);
    let memory_pressure = rb::memory_pressure_detected();
    Ok(Layer2VoiceGate {
        enabled,
        memory_pressure,
        teardown_requested: rb::voice_teardown_requested(),
        allowed: enabled && rb::voice_restart_allowed(enabled, memory_pressure),
    })
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_layer2_voice_gate() -> Result<Layer2VoiceGate, String> {
    Ok(Layer2VoiceGate {
        enabled: false,
        memory_pressure: false,
        teardown_requested: false,
        allowed: false,
    })
}

#[tauri::command]
pub fn read_sound_pack_cue(pack_id: String, cue_name: String) -> Result<Option<String>, String> {
    use base64::Engine as _;
    let root = resolve_sound_packs_dir();
    let canon_root = std::fs::canonicalize(&root)
        .map_err(|e| format!("Failed to resolve soundpacks root: {e}"))?;

    // Reject path traversal tokens strictly
    if pack_id.contains("..")
        || pack_id.contains('/')
        || pack_id.contains('\\')
        || cue_name.contains("..")
        || (cue_name.contains('/') && !is_voice_clip_name(&cue_name))
        || cue_name.contains('\\')
    {
        return Err("Invalid sound pack or cue identifier".to_string());
    }

    let pack_dir = root.join(&pack_id);
    if !pack_dir.is_dir() {
        return Ok(None);
    }

    for ext in VALID_SOUND_EXTS {
        let candidate = pack_dir.join(format!("{cue_name}.{ext}"));
        if candidate.is_file() {
            let canon = std::fs::canonicalize(&candidate)
                .map_err(|e| format!("Failed to resolve cue file: {e}"))?;
            if !canon.starts_with(&canon_root) {
                return Err("Refused to read file outside soundpacks directory".to_string());
            }
            let bytes = std::fs::read(&canon)
                .map_err(|e| format!("Failed to read cue audio: {e}"))?;
            if bytes.len() > 8 * 1024 * 1024 {
                return Err("Sound cue exceeds 8 MB limit".to_string());
            }
            let mime = match *ext {
                "ogg" => "audio/ogg",
                "wav" => "audio/wav",
                _ => "audio/mpeg",
            };
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            return Ok(Some(format!("data:{mime};base64,{b64}")));
        }
    }

    Ok(None)
}

#[tauri::command]
pub fn open_sound_packs_folder() -> Result<String, String> {
    let root = resolve_sound_packs_dir();
    open::that(&root).map_err(|e| format!("Failed to open soundpacks folder: {e}"))?;
    Ok(root.to_string_lossy().to_string())
}

// ---------------------------------------------------------------------------
// Dev-Only UI Capture Gallery & Canvas Annotator (ui-captures/)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiReviewSnapshotInfo {
    pub file_name: String,
    pub stem: String,
    pub view_name: String,
    pub modified_ms: u64,
    pub has_annotated: bool,
    pub has_notes: bool,
    pub note_preview: String,
    pub annotation_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiReviewSnapshotDetail {
    pub file_name: String,
    pub stem: String,
    pub image_data_url: String,
    pub sidecar_json: Option<String>,
    pub has_annotated: bool,
}

fn validate_capture_stem(stem: &str) -> Result<(), String> {
    if stem.is_empty()
        || stem.len() > 128
        || stem.contains("..")
        || !stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("Invalid UI capture stem".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn list_ui_review_snapshots() -> Result<Vec<UiReviewSnapshotInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let dir = resolve_ui_captures_dir();
    if !dir.is_dir() {
        return Ok(Vec::new());
    }

    let entries = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read ui-captures dir: {e}"))?;

    let mut out: Vec<UiReviewSnapshotInfo> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "png" {
            continue;
        }
        let file_name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        let stem = match path.file_stem().and_then(|n| n.to_str()) {
            Some(s) => s.to_string(),
            None => continue,
        };
        // Annotated outputs are paired with their base screenshot rather than listed separately
        if stem.ends_with("_annotated") {
            continue;
        }

        let modified_ms = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let has_annotated = dir.join(format!("{stem}_annotated.png")).is_file();
        let meta_path = dir.join(format!("{stem}.json"));
        let mut view_name = stem
            .split('_')
            .next()
            .unwrap_or("capture")
            .to_string();
        let mut has_notes = false;
        let mut note_preview = String::new();
        let mut annotation_count = 0usize;

        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(raw.trim_start_matches('\u{feff}')) {
                if let Some(av) = val.get("activeView").and_then(|v| v.as_str()) {
                    if !av.is_empty() {
                        view_name = av.to_string();
                    }
                }
                if let Some(notes) = val.get("userNotes").and_then(|v| v.as_str()) {
                    let trimmed = notes.trim();
                    if !trimmed.is_empty() {
                        has_notes = true;
                        note_preview = trimmed.chars().take(80).collect();
                    }
                }
                if let Some(arr) = val.get("annotations").and_then(|v| v.as_array()) {
                    annotation_count = arr.len();
                }
            }
        }

        out.push(UiReviewSnapshotInfo {
            file_name,
            stem,
            view_name,
            modified_ms,
            has_annotated,
            has_notes,
            note_preview,
            annotation_count,
        });
    }

    out.sort_by_key(|a| std::cmp::Reverse(a.modified_ms));
    Ok(out)
    })
    .await
    .map_err(|e| format!("list_ui_review_snapshots task failed: {e}"))?
}

#[tauri::command]
pub async fn read_ui_review_snapshot(stem: String) -> Result<UiReviewSnapshotDetail, String> {
    tauri::async_runtime::spawn_blocking(move || {
    use base64::Engine as _;
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    let png_path = dir.join(format!("{stem}.png"));
    if !png_path.is_file() {
        return Err(format!("Screenshot not found: {stem}.png"));
    }

    let bytes =
        std::fs::read(&png_path).map_err(|e| format!("Failed to read screenshot: {e}"))?;
    if bytes.len() > 24 * 1024 * 1024 {
        return Err("Screenshot exceeds 24 MB limit".to_string());
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let sidecar_json = std::fs::read_to_string(dir.join(format!("{stem}.json"))).ok();
    let has_annotated = dir.join(format!("{stem}_annotated.png")).is_file();

    Ok(UiReviewSnapshotDetail {
        file_name: format!("{stem}.png"),
        stem,
        image_data_url: format!("data:image/png;base64,{b64}"),
        sidecar_json,
        has_annotated,
    })
    })
    .await
    .map_err(|e| format!("read_ui_review_snapshot task failed: {e}"))?
}

#[tauri::command]
pub fn save_ui_review_annotation(
    stem: String,
    annotated_png_base64: String,
    annotations_json: String,
    user_notes: String,
) -> Result<String, String> {
    use base64::Engine as _;
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to access ui-captures dir: {e}"))?;

    let raw_b64 = annotated_png_base64
        .split_once(',')
        .map(|(_, rhs)| rhs)
        .unwrap_or(&annotated_png_base64);
    let png_bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Invalid PNG base64 payload: {e}"))?;
    if png_bytes.len() > 24 * 1024 * 1024 {
        return Err("Annotated PNG exceeds 24 MB limit".to_string());
    }

    let annotated_path = dir.join(format!("{stem}_annotated.png"));
    std::fs::write(&annotated_path, &png_bytes)
        .map_err(|e| format!("Failed to write annotated PNG: {e}"))?;

    let meta_path = dir.join(format!("{stem}.json"));
    let mut meta: serde_json::Value = std::fs::read_to_string(&meta_path)
        .ok()
        .and_then(|s| serde_json::from_str(s.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_else(|| serde_json::json!({}));

    if let Some(obj) = meta.as_object_mut() {
        obj.insert("userNotes".to_string(), serde_json::Value::String(user_notes));
        if let Ok(parsed_ann) = serde_json::from_str::<serde_json::Value>(&annotations_json) {
            obj.insert("annotations".to_string(), parsed_ann);
        }
        obj.insert(
            "annotatedFile".to_string(),
            serde_json::Value::String(format!("{stem}_annotated.png")),
        );
        obj.insert(
            "annotatedAtUtc".to_string(),
            serde_json::Value::String(chrono::Utc::now().to_rfc3339()),
        );
    }

    let pretty = serde_json::to_string_pretty(&meta)
        .map_err(|e| format!("Failed to serialize sidecar JSON: {e}"))?;
    std::fs::write(&meta_path, pretty)
        .map_err(|e| format!("Failed to write sidecar JSON: {e}"))?;

    Ok(annotated_path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn delete_ui_review_snapshot(stem: String) -> Result<(), String> {
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    for suffix in [".png", "_annotated.png", ".json"] {
        let p = dir.join(format!("{stem}{suffix}"));
        if p.is_file() {
            let _ = std::fs::remove_file(&p);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_mining_snapshot(state: State<'_, AppState>) -> Result<db::MiningSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_mining_snapshot(&conn)
}

#[tauri::command]
pub fn reset_mining_session(state: State<'_, AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::reset_mining_session_now(&conn)
}

#[tauri::command]
pub fn get_hauler_stats(state: State<'_, AppState>) -> Result<db::HaulerStatsSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_hauler_stats(&conn)
}


// ---------------------------------------------------------------------------
// Per-Display Viewport & True WebView Zoom (Plan 30)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_current_display(app: AppHandle) -> Result<Option<crate::display::DisplayInfo>, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(None);
    };
    Ok(crate::display::resolve_current_display(&win))
}

#[tauri::command]
pub fn list_displays(app: AppHandle) -> Result<Vec<crate::display::DisplayInfo>, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(Vec::new());
    };
    Ok(crate::display::list_window_displays(&win))
}

#[tauri::command]
pub fn set_ui_zoom(app: AppHandle, scale: f64) -> Result<f64, String> {
    let clamped = crate::display::clamp_ui_zoom(scale);
    if let Some(win) = app.get_webview_window("main") {
        win.set_zoom(clamped)
            .map_err(|e| format!("Failed to apply WebView zoom ({clamped}): {e}"))?;
    }
    Ok(clamped)
}

#[tauri::command]
pub fn adapt_window_to_display(app: AppHandle, zoom: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        crate::display::adapt_window_bounds_for_display(&win, zoom)?;
    }
    Ok(())
}


// ---------------------------------------------------------------------------
// Plan 52: Unified Local-Only Diagnostics & Rotating Log Commands (no network).
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_diagnostics_summary(
    state: State<'_, AppState>,
) -> Result<crate::diagnostics::DiagnosticsSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(crate::diagnostics::build_diagnostics_summary(&conn))
}

#[tauri::command]
pub fn log_frontend_diagnostic(
    level: String,
    scope: String,
    message: String,
    elapsed_ms: Option<u64>,
) -> Result<(), String> {
    let lvl = match level.to_ascii_uppercase().as_str() {
        "ERROR" | "WARN" | "INFO" | "DEBUG" => level.to_ascii_uppercase(),
        _ => "INFO".to_string(),
    };
    if let Some(ms) = elapsed_ms {
        crate::diagnostics::warn_if_slow_ipc(&scope, ms as u128);
    }
    crate::diagnostics::log_line(&lvl, &format!("ui.{scope}"), &message);
    Ok(())
}

#[tauri::command]
pub fn open_logs_folder() -> Result<String, String> {
    let dir = crate::diagnostics::logs_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("create logs dir: {e}"))?;
    open::that(&dir).map_err(|e| format!("open logs folder: {e}"))?;
    Ok(crate::diagnostics::sanitize_text(&dir.to_string_lossy()))
}

/// Plan 59: Returns the latest scheduled/completed carrier jump row per carrier.
#[tauri::command]
pub fn get_carrier_jump_schedule(
    state: State<'_, AppState>,
) -> Result<Vec<crate::journal::carrier_jumps::CarrierJumpScheduleEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    crate::journal::carrier_jumps::load_latest_carrier_jump_schedule(&conn)
}

/// Plan 60: Returns the local-only On-Foot Kit & Hired Crew Wages Ledger.
#[tauri::command]
pub fn get_on_foot_crew_ledger(
    state: State<'_, AppState>,
) -> Result<db::OnFootCrewLedger, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_on_foot_crew_ledger(&conn)
}

/// Plan 61: Returns the local-only Crime, Fines & Cost of Mistakes breakdown.
#[tauri::command]
pub fn get_cost_of_mistakes(
    state: State<'_, AppState>,
) -> Result<db::CostOfMistakesSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_cost_of_mistakes(&conn)
}

/// Plan 63 M63.2: Returns allowlisted `app_settings` preference values for the active account.
#[tauri::command]
pub fn get_config_values(
    state: State<'_, AppState>,
    ids: Option<Vec<String>>,
) -> Result<std::collections::HashMap<String, serde_json::Value>, String> {
    let user_id = resolve_active_account_id(&state)?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    crate::config_registry::read_config_values(&conn, &user_id, ids.as_deref())
}

/// Plan 63 M63.2: Updates an allowlisted `app_settings` preference, delegating to existing
/// side-effect commands where runtime state or events must stay in sync.
#[tauri::command]
pub async fn set_config_value(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    value: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if !crate::config_registry::is_allowed_config_id(&id) {
        return Err(format!("Unknown config id: {id}"));
    }
    match id.as_str() {
        "telemetry_privacy_mode" => {
            let mode = value
                .as_str()
                .ok_or_else(|| "telemetry_privacy_mode must be a string".to_string())?
                .to_string();
            let snap = set_telemetry_privacy(app, state, mode).await?;
            Ok(serde_json::json!(snap.privacy_mode))
        }
        "control_bridge_enabled" => {
            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            {
                let enabled = value
                    .as_bool()
                    .ok_or_else(|| "control_bridge_enabled must be a boolean".to_string())?;
                let status = set_control_bridge_enabled(app, state, enabled, None).await?;
                Ok(serde_json::json!(status.enabled))
            }
            #[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
            {
                let _ = (app, state, value);
                Err("Local Control Bridge is excluded from this release build.".to_string())
            }
        }
        "control_bridge_port" => {
            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            {
                let port_u64 = value
                    .as_u64()
                    .ok_or_else(|| "control_bridge_port must be an integer".to_string())?;
                let port = u16::try_from(port_u64)
                    .map_err(|_| "control_bridge_port out of u16 range".to_string())?
                    .max(1024);
                let current_enabled = {
                    let user_id = resolve_active_account_id(&state)?;
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    db::load_account_control_bridge_prefs(&conn, &user_id).enabled
                };
                let status =
                    set_control_bridge_enabled(app, state, current_enabled, Some(port)).await?;
                Ok(serde_json::json!(status.port))
            }
            #[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
            {
                let _ = (app, state, value);
                Err("Local Control Bridge is excluded from this release build.".to_string())
            }
        }
        "ai_core_enabled" => {
            #[cfg(feature = "ai-core")]
            {
                let enabled = value
                    .as_bool()
                    .ok_or_else(|| "ai_core_enabled must be a boolean".to_string())?;
                let status = set_ai_core_enabled(app, state, enabled, None)?;
                Ok(serde_json::json!(status.enabled))
            }
            #[cfg(not(feature = "ai-core"))]
            {
                let _ = (app, state, value);
                Err("AI Core (Nadir) is excluded from this release build.".to_string())
            }
        }
        "ai_core_compute_mode" => {
            #[cfg(feature = "ai-core")]
            {
                let mode = value
                    .as_str()
                    .filter(|m| *m == "cpu" || *m == "vulkan")
                    .ok_or_else(|| "ai_core_compute_mode must be 'cpu' or 'vulkan'".to_string())?
                    .to_string();
                let current_enabled = {
                    let user_id = resolve_active_account_id(&state)?;
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    db::load_account_ai_core_prefs(&conn, &user_id).enabled
                };
                let status = set_ai_core_enabled(app, state, current_enabled, Some(mode))?;
                Ok(serde_json::json!(status.compute_mode))
            }
            #[cfg(not(feature = "ai-core"))]
            {
                let _ = (app, state, value);
                Err("AI Core (Nadir) is excluded from this release build.".to_string())
            }
        }
        _ => {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            crate::config_registry::write_direct_config_value(&conn, &id, &value)
        }
    }
}

#[tauri::command]
pub fn load_appearance_config(
    state: State<'_, AppState>,
) -> Result<crate::appearance_config::AppearanceLoadResult, String> {
    crate::appearance_config::load_appearance_config_file(&state.db_path)
}

#[tauri::command]
pub fn save_appearance_config(
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<String, String> {
    crate::appearance_config::save_appearance_config_file(&state.db_path, &raw_json)
}

#[tauri::command]
pub fn list_custom_themes(
    state: State<'_, AppState>,
) -> Result<Vec<crate::appearance_config::CustomThemeEntry>, String> {
    crate::appearance_config::list_custom_theme_files(&state.db_path)
}

#[tauri::command]
pub fn open_appearance_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = crate::appearance_config::appearance_root_dir(&state.db_path);
    std::fs::create_dir_all(&dir).map_err(|e| format!("create appearance dir: {e}"))?;
    let _ = std::fs::create_dir_all(crate::appearance_config::custom_themes_dir(&state.db_path));
    open::that(&dir).map_err(|e| format!("open appearance folder: {e}"))
}

// ---------------------------------------------------------------------------
// Plan 92 Pillars 4A & 10: Always-on-Top Pin & Local Directories Status
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn set_window_always_on_top(window: tauri::Window, enabled: bool) -> Result<bool, String> {
    window
        .set_always_on_top(enabled)
        .map_err(|e| format!("set always on top: {e}"))?;
    Ok(enabled)
}

#[tauri::command]
pub fn get_window_always_on_top(window: tauri::Window) -> Result<bool, String> {
    window
        .is_always_on_top()
        .map_err(|e| format!("get always on top: {e}"))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDirectoryStatus {
    pub key: String,
    pub label: String,
    pub path: String,
    pub exists: bool,
    pub file_count: usize,
}

fn inspect_dir_status(key: &str, label: &str, path: std::path::PathBuf) -> LocalDirectoryStatus {
    let exists = path.is_dir();
    let file_count = if exists {
        std::fs::read_dir(&path)
            .map(|rd| rd.flatten().count())
            .unwrap_or(0)
    } else {
        0
    };
    LocalDirectoryStatus {
        key: key.to_string(),
        label: label.to_string(),
        path: path.to_string_lossy().to_string(),
        exists,
        file_count,
    }
}

#[tauri::command]
pub fn get_local_directories_status(
    state: State<'_, AppState>,
) -> Result<Vec<LocalDirectoryStatus>, String> {
    let journal_dir = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        crate::journal::resolve_journal_dir(&conn)
    };
    let pictures_screenshots = std::env::var_os("USERPROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("Pictures")
        .join("Frontier Developments")
        .join("Elite Dangerous");
    let soundpacks_dir = resolve_sound_packs_dir();
    let app_data_dir = crate::appearance_config::appearance_root_dir(&state.db_path);
    let logs_dir = crate::diagnostics::logs_dir();

    Ok(vec![
        inspect_dir_status("journals", "Elite Dangerous Journals", journal_dir),
        inspect_dir_status("screenshots", "F10 Planetary Screenshots", pictures_screenshots),
        inspect_dir_status("soundpacks", "Custom Sound Packs", soundpacks_dir),
        inspect_dir_status("appdata", "YKE Network Data & Appearance", app_data_dir),
        inspect_dir_status("logs", "Diagnostic Logs", logs_dir),
    ])
}

#[tauri::command]
pub fn open_local_directory(path: String) -> Result<(), String> {
    let p = std::path::PathBuf::from(path.trim());
    if p.as_os_str().is_empty() {
        return Err("Directory path is empty.".to_string());
    }
    if !p.exists() {
        std::fs::create_dir_all(&p).map_err(|e| format!("create directory: {e}"))?;
    }
    open::that(&p).map_err(|e| format!("open directory: {e}"))
}


