//! Plan 105: Signed in-app auto-updater (`tauri-plugin-updater`) with Stable / Nightly
//! release channels, 6-hour background check cooldown, and hard Local-Only Mode enforcement.

use crate::db;
use crate::AppState;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};
use tauri_plugin_updater::UpdaterExt;

pub const UPDATE_CHANNEL_SETTING_KEY: &str = "update_channel";
pub const UPDATE_LAST_CHECKED_SETTING_KEY: &str = "update_last_checked_at";
pub const AUTO_CHECK_COOLDOWN_SECS: i64 = 6 * 60 * 60; // 6 hours

pub const STABLE_UPDATE_ENDPOINT: &str =
    "https://github.com/YKE-Technologies/YKE-Network/releases/latest/download/latest.json";
pub const NIGHTLY_UPDATE_ENDPOINT: &str =
    "https://github.com/YKE-Technologies/YKE-Network/releases/download/nightly/latest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateChannelState {
    pub channel: String,
    pub current_version: String,
    pub local_only_mode: bool,
    pub endpoint: String,
    pub last_checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateCheckResult {
    /// "available" | "up_to_date" | "blocked_local_only" | "skipped_cooldown" | "error"
    pub status: String,
    pub channel: String,
    pub current_version: String,
    pub available_version: Option<String>,
    pub body: Option<String>,
    pub date: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateProgressEvent {
    pub downloaded: usize,
    pub total: Option<u64>,
    pub percent: Option<f64>,
    pub stage: String,
}

pub fn endpoint_for_channel(raw: &str) -> (&'static str, &'static str) {
    if raw.trim().eq_ignore_ascii_case("nightly") {
        ("nightly", NIGHTLY_UPDATE_ENDPOINT)
    } else {
        ("stable", STABLE_UPDATE_ENDPOINT)
    }
}

pub fn is_cooldown_active(
    last_checked_at: Option<&str>,
    now: DateTime<Utc>,
    cooldown_secs: i64,
) -> bool {
    let Some(raw) = last_checked_at else {
        return false;
    };
    let Ok(parsed) = DateTime::parse_from_rfc3339(raw) else {
        return false;
    };
    let elapsed = now.signed_duration_since(parsed.with_timezone(&Utc)).num_seconds();
    elapsed >= 0 && elapsed < cooldown_secs
}

fn read_channel_state(conn: &rusqlite::Connection) -> UpdateChannelState {
    let saved = db::get_setting_str(conn, UPDATE_CHANNEL_SETTING_KEY)
        .unwrap_or_else(|| "stable".to_string());
    let (channel, endpoint) = endpoint_for_channel(&saved);
    let last_checked_at = db::get_setting_str(conn, UPDATE_LAST_CHECKED_SETTING_KEY);
    UpdateChannelState {
        channel: channel.to_string(),
        current_version: env!("CARGO_PKG_VERSION").to_string(),
        local_only_mode: db::is_local_only_mode(conn),
        endpoint: endpoint.to_string(),
        last_checked_at,
    }
}

#[tauri::command]
pub fn get_update_channel_state(state: State<'_, AppState>) -> Result<UpdateChannelState, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(read_channel_state(&conn))
}

#[tauri::command]
pub fn set_update_channel(
    state: State<'_, AppState>,
    channel: String,
) -> Result<UpdateChannelState, String> {
    let (normalized, _) = endpoint_for_channel(&channel);
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_setting_str(&conn, UPDATE_CHANNEL_SETTING_KEY, normalized)?;
    Ok(read_channel_state(&conn))
}

#[tauri::command]
pub async fn check_for_app_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    manual: Option<bool>,
) -> Result<AppUpdateCheckResult, String> {
    let is_manual = manual.unwrap_or(false);
    let cfg = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        read_channel_state(&conn)
    };

    if cfg.local_only_mode {
        return Ok(AppUpdateCheckResult {
            status: "blocked_local_only".to_string(),
            channel: cfg.channel,
            current_version: cfg.current_version,
            available_version: None,
            body: None,
            date: None,
            message: Some(
                "Local-Only Mode is active. Update checks are disabled while offline.".to_string(),
            ),
        });
    }

    if !is_manual
        && is_cooldown_active(
            cfg.last_checked_at.as_deref(),
            Utc::now(),
            AUTO_CHECK_COOLDOWN_SECS,
        )
    {
        return Ok(AppUpdateCheckResult {
            status: "skipped_cooldown".to_string(),
            channel: cfg.channel,
            current_version: cfg.current_version,
            available_version: None,
            body: None,
            date: None,
            message: None,
        });
    }

    let endpoint_url = url::Url::parse(&cfg.endpoint)
        .map_err(|e| format!("invalid updater endpoint {}: {e}", cfg.endpoint))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint_url])
        .map_err(|e| format!("configure updater endpoint: {e}"))?
        .build()
        .map_err(|e| format!("build updater: {e}"))?;

    let check_res = updater.check().await;

    if let Ok(conn) = state.db.lock() {
        let _ = db::set_setting_str(&conn, UPDATE_LAST_CHECKED_SETTING_KEY, &Utc::now().to_rfc3339());
    }

    match check_res {
        Ok(Some(update)) => Ok(AppUpdateCheckResult {
            status: "available".to_string(),
            channel: cfg.channel,
            current_version: cfg.current_version,
            available_version: Some(update.version.clone()),
            body: update.body.clone(),
            date: update.date.map(|d| d.to_string()),
            message: None,
        }),
        Ok(None) => {
            let msg = format!(
                "YKE Network v{} is up to date on the {} channel.",
                cfg.current_version, cfg.channel
            );
            Ok(AppUpdateCheckResult {
                status: "up_to_date".to_string(),
                channel: cfg.channel,
                current_version: cfg.current_version,
                available_version: None,
                body: None,
                date: None,
                message: Some(msg),
            })
        }
        Err(err) => Ok(AppUpdateCheckResult {
            status: "error".to_string(),
            channel: cfg.channel,
            current_version: cfg.current_version,
            available_version: None,
            body: None,
            date: None,
            message: Some(format!("Update check failed: {err}")),
        }),
    }
}

#[tauri::command]
pub async fn install_app_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let cfg = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
        read_channel_state(&conn)
    };

    let endpoint_url = url::Url::parse(&cfg.endpoint)
        .map_err(|e| format!("invalid updater endpoint {}: {e}", cfg.endpoint))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint_url])
        .map_err(|e| format!("configure updater endpoint: {e}"))?
        .build()
        .map_err(|e| format!("build updater: {e}"))?;

    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("re-check update before install: {e}"))?
    else {
        return Err("No signed update is currently available on this channel.".to_string());
    };

    let progress_app = app.clone();
    let mut downloaded_total: usize = 0;
    let finish_app = app.clone();

    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded_total = downloaded_total.saturating_add(chunk_len);
                let percent = content_len.map(|total| {
                    if total == 0 {
                        100.0
                    } else {
                        ((downloaded_total as f64 / total as f64) * 100.0).min(100.0)
                    }
                });
                let _ = progress_app.emit(
                    "app-updater://progress",
                    AppUpdateProgressEvent {
                        downloaded: downloaded_total,
                        total: content_len,
                        percent,
                        stage: "downloading".to_string(),
                    },
                );
            },
            move || {
                let _ = finish_app.emit(
                    "app-updater://progress",
                    AppUpdateProgressEvent {
                        downloaded: 0,
                        total: None,
                        percent: Some(100.0),
                        stage: "installing".to_string(),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("download and verify update: {e}"))?;

    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    #[test]
    fn resolves_channel_endpoints_safely() {
        assert_eq!(endpoint_for_channel("stable"), ("stable", STABLE_UPDATE_ENDPOINT));
        assert_eq!(endpoint_for_channel("nightly"), ("nightly", NIGHTLY_UPDATE_ENDPOINT));
        assert_eq!(endpoint_for_channel("NIGHTLY "), ("nightly", NIGHTLY_UPDATE_ENDPOINT));
        assert_eq!(endpoint_for_channel("unknown"), ("stable", STABLE_UPDATE_ENDPOINT));
    }

    #[test]
    fn enforces_six_hour_background_cooldown() {
        let now = Utc::now();
        assert!(!is_cooldown_active(None, now, AUTO_CHECK_COOLDOWN_SECS));
        assert!(!is_cooldown_active(Some("not-a-date"), now, AUTO_CHECK_COOLDOWN_SECS));

        let recent = (now - Duration::hours(2)).to_rfc3339();
        assert!(is_cooldown_active(Some(&recent), now, AUTO_CHECK_COOLDOWN_SECS));

        let expired = (now - Duration::hours(7)).to_rfc3339();
        assert!(!is_cooldown_active(Some(&expired), now, AUTO_CHECK_COOLDOWN_SECS));
    }
}
