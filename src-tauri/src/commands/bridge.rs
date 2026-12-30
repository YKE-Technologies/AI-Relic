use super::*;

// ---------------------------------------------------------------------------
// Plan 53: Release-Ready Local Control Bridge (OFF by default, per-account)
// ---------------------------------------------------------------------------

pub(super) fn resolve_active_account_id(state: &State<'_, AppState>) -> Result<String, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let pilot = db::load_pilot_state(&conn)?;
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
    Ok(profile.user_id)
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn get_control_bridge_status(
    state: State<'_, AppState>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let user_id = resolve_active_account_id(&state)?;
    let prefs = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::load_account_control_bridge_prefs(&conn, &user_id)
    };
    let mut rt = state
        .control_bridge
        .lock()
        .map_err(|_| "control_bridge lock poisoned".to_string())?;
    rt.account_user_id = user_id;
    if !rt.running {
        rt.port = prefs.port;
    }
    Ok(rt.status())
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub async fn set_control_bridge_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let user_id = resolve_active_account_id(&state)?;
    let target_port = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let current = db::load_account_control_bridge_prefs(&conn, &user_id);
        port.unwrap_or(current.port).max(1024)
    };

    if !enabled {
        {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            let _ = db::save_account_control_bridge_prefs(&conn, &user_id, false, Some(target_port));
        }
        return crate::control_bridge::stop_control_bridge_server(&app);
    }

    match crate::control_bridge::start_control_bridge_server(app, user_id.clone(), target_port).await {
        Ok(status) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::save_account_control_bridge_prefs(&conn, &user_id, true, Some(target_port));
            }
            Ok(status)
        }
        Err(err) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::save_account_control_bridge_prefs(&conn, &user_id, false, Some(target_port));
            }
            Err(err)
        }
    }
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn regenerate_control_bridge_token(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let status = {
        let mut rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.regenerate_token()?;
        rt.status()
    };
    let _ = app.emit("control-bridge://status", &status);
    Ok(status)
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn control_bridge_reply(
    state: State<'_, AppState>,
    request_id: String,
    ok: bool,
    payload: Option<serde_json::Value>,
    error: Option<String>,
) -> Result<(), String> {
    let pending = {
        let rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.pending_replies.clone()
    };
    let result = if ok {
        Ok(payload.unwrap_or_else(|| serde_json::json!({})))
    } else {
        Err(error.unwrap_or_else(|| "Frontend bridge request failed.".to_string()))
    };
    let _ = pending.resolve(&request_id, result);
    Ok(())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn get_control_bridge_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "available": false,
        "enabled": false,
        "running": false,
        "endpoint": null,
        "port": 47321,
        "bearerToken": "",
        "lastError": null,
        "accountUserId": "local:default",
        "discoveryFilePath": "",
        "startedAt": null
    }))
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub async fn set_control_bridge_enabled(
    _enabled: bool,
    _port: Option<u16>,
) -> Result<serde_json::Value, String> {
    Err("Local Control Bridge is excluded from this release build.".to_string())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn regenerate_control_bridge_token() -> Result<serde_json::Value, String> {
    Err("Local Control Bridge is excluded from this release build.".to_string())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn control_bridge_reply(
    _request_id: String,
    _ok: bool,
    _payload: Option<serde_json::Value>,
    _error: Option<String>,
) -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Dev-Only Localhost MCP Status Aliases & 3-Way Relic Forum (stripped in release)
// ---------------------------------------------------------------------------

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn get_dev_mcp_status(
    state: State<'_, AppState>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    let cb = state
        .control_bridge
        .lock()
        .map_err(|_| "control_bridge lock poisoned".to_string())?
        .status();
    let forum_count = state
        .dev_mcp
        .lock()
        .map(|m| m.forum_messages.len())
        .unwrap_or(0);
    Ok(crate::ai_core::dev_mcp::DevMcpStatus {
        available: true,
        enabled: cb.enabled,
        running: cb.running,
        endpoint: cb.endpoint,
        port: cb.port,
        bearer_token: cb.bearer_token,
        last_error: cb.last_error,
        forum_message_count: forum_count,
    })
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn get_dev_mcp_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "available": false,
        "enabled": false,
        "running": false,
        "endpoint": null,
        "port": 47321,
        "bearerToken": "",
        "lastError": null,
        "forumMessageCount": 0
    }))
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    let cb = set_control_bridge_enabled(app, state.clone(), enabled, port).await?;
    let forum_count = state
        .dev_mcp
        .lock()
        .map(|m| m.forum_messages.len())
        .unwrap_or(0);
    Ok(crate::ai_core::dev_mcp::DevMcpStatus {
        available: true,
        enabled: cb.enabled,
        running: cb.running,
        endpoint: cb.endpoint,
        port: cb.port,
        bearer_token: cb.bearer_token,
        last_error: cb.last_error,
        forum_message_count: forum_count,
    })
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    _enabled: bool,
    _port: Option<u16>,
) -> Result<serde_json::Value, String> {
    Err("Dev MCP Server is disabled unless built with --features ai-core.".to_string())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn list_dev_forum_messages(
    state: State<'_, AppState>,
) -> Result<Vec<crate::ai_core::dev_mcp::DevForumMessage>, String> {
    let mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    Ok(mcp.forum_messages.clone())
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn list_dev_forum_messages() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn post_dev_forum_message(
    app: AppHandle,
    state: State<'_, AppState>,
    role: String,
    sender: String,
    text: String,
    thinking: Option<String>,
) -> Result<crate::ai_core::dev_mcp::DevForumMessage, String> {
    let msg = {
        let mut mcp = state
            .dev_mcp
            .lock()
            .map_err(|_| "dev_mcp lock poisoned".to_string())?;
        mcp.push_forum_message(&role, &sender, &text, thinking)
    };
    let _ = app.emit("dev-forum-message", &msg);
    Ok(msg)
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn post_dev_forum_message(
    _role: String,
    _sender: String,
    _text: String,
    _thinking: Option<String>,
) -> Result<serde_json::Value, String> {
    Err("Dev Forum is disabled unless built with --features ai-core.".to_string())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn clear_dev_forum_messages(state: State<'_, AppState>) -> Result<(), String> {
    let mut mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    mcp.forum_messages.clear();
    Ok(())
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn clear_dev_forum_messages() -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Dev-Only Page-Scoped Quick Notes (ui-captures/DEV_NOTES.md)
// ---------------------------------------------------------------------------

#[cfg(debug_assertions)]
#[tauri::command]
pub fn append_dev_note(page: String, context: String, text: String) -> Result<String, String> {
    use std::io::Write;
    let clean = text.trim();
    if clean.is_empty() {
        return Err("Note text is empty.".to_string());
    }
    let dir = resolve_ui_captures_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create ui-captures dir: {e}"))?;
    let path = dir.join("DEV_NOTES.md");
    let now = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
    let entry = format!(
        "## [{now}] Page: `{page}`\n> {context}\n\n{clean}\n\n---\n\n"
    );
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("Failed to open DEV_NOTES.md: {e}"))?;
    file.write_all(entry.as_bytes())
        .map_err(|e| format!("Failed to write DEV_NOTES.md: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn append_dev_note(_page: String, _context: String, _text: String) -> Result<String, String> {
    Err("Dev Notes are disabled in release builds.".to_string())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn read_dev_notes() -> Result<String, String> {
    let path = resolve_ui_captures_dir().join("DEV_NOTES.md");
    if !path.is_file() {
        return Ok(String::new());
    }
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read DEV_NOTES.md: {e}"))
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn read_dev_notes() -> Result<String, String> {
    Ok(String::new())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn clear_dev_notes() -> Result<(), String> {
    let path = resolve_ui_captures_dir().join("DEV_NOTES.md");
    if path.is_file() {
        std::fs::write(&path, "").map_err(|e| format!("Failed to clear DEV_NOTES.md: {e}"))?;
    }
    Ok(())
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn clear_dev_notes() -> Result<(), String> {
    Ok(())
}

