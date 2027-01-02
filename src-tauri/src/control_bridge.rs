//! Plan 53 — Release-Ready Local Control Bridge (loopback MCP server).
//!
//! Compiled in both debug and release builds, strictly OFF by default per account,
//! bound strictly to `127.0.0.1` with constant-time bearer-token authentication,
//! `Origin`/`Host` header guards, confirmed frontend request/reply over Tauri IPC,
//! and WebView2 `CapturePreview` screenshots.

use crate::auth::discord_ytec;
use crate::auth::pkce::generate_random_bearer_token;
use crate::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub const DEFAULT_CONTROL_BRIDGE_PORT: u16 = 47321;
pub const DISCOVERY_FILE_NAME: &str = "control-bridge.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlBridgeStatus {
    pub available: bool,
    pub enabled: bool,
    pub running: bool,
    pub endpoint: Option<String>,
    pub port: u16,
    pub bearer_token: String,
    pub last_error: Option<String>,
    pub account_user_id: String,
    pub discovery_file_path: String,
    pub started_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryFilePayload {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub started_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontendBridgeRequest {
    pub request_id: String,
    pub kind: String,
    pub args: Value,
}

/// Thread-safe pending-reply map matching frontend `control_bridge_reply` calls by `requestId`.
pub struct PendingReplyMap {
    seq: AtomicU64,
    pending: Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>,
}

impl Default for PendingReplyMap {
    fn default() -> Self {
        Self {
            seq: AtomicU64::new(1),
            pending: Mutex::new(HashMap::new()),
        }
    }
}

impl PendingReplyMap {
    pub fn register(&self) -> (String, oneshot::Receiver<Result<Value, String>>) {
        let id_num = self.seq.fetch_add(1, Ordering::Relaxed);
        let request_id = format!("cb-{id_num}-{}", Utc::now().timestamp_millis());
        let (tx, rx) = oneshot::channel();
        if let Ok(mut map) = self.pending.lock() {
            map.insert(request_id.clone(), tx);
        }
        (request_id, rx)
    }

    pub fn resolve(&self, request_id: &str, result: Result<Value, String>) -> bool {
        let sender = self
            .pending
            .lock()
            .ok()
            .and_then(|mut map| map.remove(request_id));
        if let Some(tx) = sender {
            let _ = tx.send(result);
            true
        } else {
            false
        }
    }

    pub fn remove(&self, request_id: &str) {
        if let Ok(mut map) = self.pending.lock() {
            map.remove(request_id);
        }
    }

    pub fn clear_with_error(&self, reason: &str) {
        if let Ok(mut map) = self.pending.lock() {
            for (_, tx) in map.drain() {
                let _ = tx.send(Err(reason.to_string()));
            }
        }
    }

    pub async fn await_reply(
        &self,
        request_id: &str,
        rx: oneshot::Receiver<Result<Value, String>>,
        kind: &str,
        timeout: Duration,
    ) -> Result<Value, String> {
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(inner)) => inner,
            Ok(Err(_)) => {
                self.remove(request_id);
                Err(format!(
                    "Control bridge request '{kind}' cancelled before reply."
                ))
            }
            Err(_) => {
                self.remove(request_id);
                Err(format!(
                    "Control bridge request '{kind}' timed out after {}s.",
                    timeout.as_secs()
                ))
            }
        }
    }
}

pub struct ControlBridgeRuntime {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub bearer_token: Arc<RwLock<String>>,
    pub last_error: Option<String>,
    pub account_user_id: String,
    pub started_at: Option<String>,
    pub started_instant: Option<Instant>,
    pub shutdown_tx: Option<oneshot::Sender<()>>,
    pub pending_replies: Arc<PendingReplyMap>,
    pub auth_failures: Arc<AtomicU64>,
}

impl Default for ControlBridgeRuntime {
    fn default() -> Self {
        Self {
            enabled: false, // STRICT GUARDRAIL: Always OFF by default
            running: false,
            port: DEFAULT_CONTROL_BRIDGE_PORT,
            bearer_token: Arc::new(RwLock::new(generate_random_bearer_token())),
            last_error: None,
            account_user_id: "local:default".to_string(),
            started_at: None,
            started_instant: None,
            shutdown_tx: None,
            pending_replies: Arc::new(PendingReplyMap::default()),
            auth_failures: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl ControlBridgeRuntime {
    pub fn current_token(&self) -> String {
        self.bearer_token
            .read()
            .map(|t| t.clone())
            .unwrap_or_default()
    }

    pub fn status(&self) -> ControlBridgeStatus {
        ControlBridgeStatus {
            available: true,
            enabled: self.enabled,
            running: self.running,
            endpoint: if self.running {
                Some(format!("http://127.0.0.1:{}/mcp", self.port))
            } else {
                None
            },
            port: self.port,
            bearer_token: self.current_token(),
            last_error: self.last_error.clone(),
            account_user_id: self.account_user_id.clone(),
            discovery_file_path: discovery_file_path().to_string_lossy().to_string(),
            started_at: self.started_at.clone(),
        }
    }

    pub fn stop(&mut self) {
        let was_running = self.running;
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        self.running = false;
        self.enabled = false;
        self.started_at = None;
        self.started_instant = None;
        self.pending_replies
            .clear_with_error("Control bridge stopped.");
        remove_discovery_file(&discovery_file_path());
        if was_running {
            crate::diagnostics::log_line(
                "INFO",
                "control_bridge",
                &format!(
                    "Stopped local control bridge on 127.0.0.1:{} for account {}",
                    self.port, self.account_user_id
                ),
            );
        }
    }

    pub fn regenerate_token(&mut self) -> Result<String, String> {
        let next = generate_random_bearer_token();
        {
            let mut guard = self
                .bearer_token
                .write()
                .map_err(|_| "Control bridge token lock poisoned".to_string())?;
            *guard = next.clone();
        }
        if self.running {
            let started = self
                .started_at
                .clone()
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            let _ = write_discovery_file(
                &discovery_file_path(),
                self.port,
                &next,
                std::process::id(),
                &started,
            );
        }
        crate::diagnostics::log_line(
            "INFO",
            "control_bridge",
            "Regenerated local control bridge bearer token",
        );
        Ok(next)
    }
}

pub type ControlBridgeMutex = Mutex<ControlBridgeRuntime>;

pub fn discovery_file_path() -> PathBuf {
    crate::diagnostics::app_data_root().join(DISCOVERY_FILE_NAME)
}

pub fn write_discovery_file(
    path: &Path,
    port: u16,
    token: &str,
    pid: u32,
    started_at: &str,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create discovery dir: {e}"))?;
    }
    let payload = DiscoveryFilePayload {
        port,
        token: token.to_string(),
        pid,
        started_at: started_at.to_string(),
    };
    let json_text =
        serde_json::to_string_pretty(&payload).map_err(|e| format!("serialize discovery: {e}"))?;
    fs::write(path, json_text).map_err(|e| format!("write discovery file: {e}"))?;
    Ok(())
}

pub fn remove_discovery_file(path: &Path) {
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

/// Removes a stale discovery file left behind by a crashed or terminated process.
pub fn cleanup_stale_discovery_file(path: &Path) {
    let Ok(raw) = fs::read_to_string(path) else {
        return;
    };
    let Ok(parsed) = serde_json::from_str::<DiscoveryFilePayload>(&raw) else {
        let _ = fs::remove_file(path);
        return;
    };
    if parsed.pid == std::process::id() {
        return;
    }
    if !is_ai_relic_pid_alive(parsed.pid) {
        let _ = fs::remove_file(path);
        crate::diagnostics::log_line(
            "INFO",
            "control_bridge",
            &format!("Removed stale control-bridge.json from dead PID {}", parsed.pid),
        );
    }
}

#[cfg(target_os = "windows")]
fn is_ai_relic_pid_alive(pid: u32) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("tasklist")
        .args(["/FI", &format!("PID eq {pid}"), "/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(out) = out else {
        return false;
    };
    let stdout = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
    (stdout.contains("yke-network") || stdout.contains("ai-relic"))
        && stdout.contains(&format!("\"{pid}\""))
}

#[cfg(not(target_os = "windows"))]
fn is_ai_relic_pid_alive(_pid: u32) -> bool {
    false
}

/// Constant-time byte comparison for bearer-token verification.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff: u8 = if a.len() == b.len() { 0 } else { 1 };
    for i in 0..max_len {
        let ba = a.get(i).copied().unwrap_or(0);
        let bb = b.get(i).copied().unwrap_or(0);
        diff |= ba ^ bb;
    }
    diff == 0
}

pub fn verify_bearer_header(auth_header: Option<&str>, expected_token: &str) -> bool {
    let Some(header) = auth_header else {
        return false;
    };
    let expected = format!("Bearer {expected_token}");
    constant_time_eq(header.trim().as_bytes(), expected.as_bytes())
}

/// Rejects browser-originated requests (`Origin` present) and foreign `Host` headers.
pub fn validate_http_headers(
    origin: Option<&str>,
    host: Option<&str>,
    port: u16,
) -> Result<(), &'static str> {
    if let Some(orig) = origin {
        if !orig.trim().is_empty() {
            return Err("Browser-originated requests with an Origin header are rejected.");
        }
    }
    let Some(h) = host.map(str::trim).filter(|s| !s.is_empty()) else {
        return Err("Missing Host header.");
    };
    let allowed_ip = format!("127.0.0.1:{port}");
    let allowed_local = format!("localhost:{port}");
    if h.eq_ignore_ascii_case(&allowed_ip) || h.eq_ignore_ascii_case(&allowed_local) {
        Ok(())
    } else {
        Err("Invalid Host header; only 127.0.0.1 or localhost on the bound port is accepted.")
    }
}

pub async fn start_control_bridge_server(
    app: AppHandle,
    account_user_id: String,
    port: u16,
) -> Result<ControlBridgeStatus, String> {
    let port = port.max(1024);
    let (token_arc, auth_failures) = {
        let state = app.state::<AppState>();
        let mut rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        if let Some(tx) = rt.shutdown_tx.take() {
            let _ = tx.send(());
        }
        rt.running = false;
        rt.port = port;
        rt.account_user_id = account_user_id.clone();
        rt.last_error = None;
        (rt.bearer_token.clone(), rt.auth_failures.clone())
    };

    let addr = format!("127.0.0.1:{port}");
    let listener = TcpListener::bind(&addr).await.map_err(|e| {
        let msg = format!("Failed to bind Local Control Bridge on {addr}: {e}");
        if let Ok(mut rt) = app.state::<AppState>().control_bridge.lock() {
            rt.last_error = Some(msg.clone());
            rt.enabled = false;
            rt.running = false;
        }
        remove_discovery_file(&discovery_file_path());
        crate::diagnostics::log_line("ERROR", "control_bridge", &msg);
        msg
    })?;

    let started_at = Utc::now().to_rfc3339();
    let token_val = token_arc.read().map(|t| t.clone()).unwrap_or_default();
    if let Err(e) = write_discovery_file(
        &discovery_file_path(),
        port,
        &token_val,
        std::process::id(),
        &started_at,
    ) {
        crate::diagnostics::log_line(
            "WARN",
            "control_bridge",
            &format!("Failed to write control-bridge.json: {e}"),
        );
    }

    let (tx, mut rx) = oneshot::channel::<()>();
    let status = {
        let state = app.state::<AppState>();
        let mut rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.enabled = true;
        rt.running = true;
        rt.port = port;
        rt.account_user_id = account_user_id;
        rt.started_at = Some(started_at);
        rt.started_instant = Some(Instant::now());
        rt.shutdown_tx = Some(tx);
        rt.status()
    };

    crate::diagnostics::log_line(
        "INFO",
        "control_bridge",
        &format!("Started local control bridge on 127.0.0.1:{port}"),
    );
    let _ = app.emit("control-bridge://status", &status);

    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut rx => {
                    break;
                }
                accepted = listener.accept() => {
                    match accepted {
                        Ok((mut stream, _peer)) => {
                            let app_req = app_clone.clone();
                            let token_ref = token_arc.clone();
                            let fail_counter = auth_failures.clone();
                            tauri::async_runtime::spawn(async move {
                                handle_http_connection(
                                    &mut stream,
                                    &app_req,
                                    port,
                                    &token_ref,
                                    &fail_counter,
                                )
                                .await;
                            });
                        }
                        Err(_) => break,
                    }
                }
            }
        }
    });

    Ok(status)
}

pub fn stop_control_bridge_server(app: &AppHandle) -> Result<ControlBridgeStatus, String> {
    let state = app.state::<AppState>();
    let status = {
        let mut rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.stop();
        rt.status()
    };
    let _ = app.emit("control-bridge://status", &status);
    Ok(status)
}

/// Re-evaluates the active account's persisted `control_bridge:enabled:<user_id>` flag
/// on a background task (never blocking `.setup()` or the UI thread).
pub fn spawn_sync_control_bridge_to_active_account(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let resolved = {
            let state = app.state::<AppState>();
            let session = discord_ytec::load_session();
            let out = match state.db.lock() {
                Ok(conn) => {
                    let pilot = crate::db::load_pilot_state(&conn).unwrap_or_default();
                    let user_id = crate::db::resolve_active_profile(&conn, session.as_ref(), &pilot)
                        .map(|p| p.user_id)
                        .unwrap_or_else(|_| "local:default".to_string());
                    let prefs = crate::db::load_account_control_bridge_prefs(&conn, &user_id);
                    Some((user_id, prefs))
                }
                Err(_) => None,
            };
            out
        };

        let Some((user_id, prefs)) = resolved else {
            return;
        };

        let (already_matching, currently_running) = {
            let state = app.state::<AppState>();
            let out = match state.control_bridge.lock() {
                Ok(mut rt) => {
                    let matches = rt.running
                        && rt.enabled == prefs.enabled
                        && rt.port == prefs.port
                        && rt.account_user_id == user_id;
                    if !prefs.enabled {
                        rt.account_user_id = user_id.clone();
                        rt.port = prefs.port;
                    }
                    (matches, rt.running)
                }
                Err(_) => return,
            };
            out
        };

        if already_matching {
            return;
        }

        if prefs.enabled {
            let _ = start_control_bridge_server(app.clone(), user_id, prefs.port).await;
        } else if currently_running {
            let _ = stop_control_bridge_server(&app);
        } else {
            // Ensure stale discovery file from a prior dead process is cleaned up on boot
            cleanup_stale_discovery_file(&discovery_file_path());
            if let Ok(rt) = app.state::<AppState>().control_bridge.lock() {
                let st = rt.status();
                let _ = app.emit("control-bridge://status", &st);
            }
        }
    });
}

/// Builds the advertised MCP tool definitions.
/// Plan 53 D3 (locked): release builds expose ONLY UI, state, capture, and diagnostics tools.
pub fn build_tools_list(include_debug_tools: bool) -> Vec<Value> {
    #[cfg_attr(not(debug_assertions), allow(unused_mut))]
    #[cfg_attr(not(feature = "ai-core"), allow(unused_mut))]
    let mut tools = vec![
        json!({
            "name": "get_bridge_status",
            "description": "Returns Local Control Bridge version, app version, build mode, port, and uptime.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "get_ui_state",
            "description": "Reads the live UI state: active view, sub-tab, settings modal/tab, active system, selected body, map scale, display zoom, Zero-AI and Local-Only flags, native window state, and a compact diagnostics summary.",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "navigate_view",
            "description": "Switches the live AI-Relic window to a validated NavSection view, with optional subTab, settingsTab, systemName/systemAddress, bodyId, and mapScale targets, returning the confirmed resulting UI state.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "view": {
                        "type": "string",
                        "description": "Target view ID (dashboard, missions, passengers, trade, galaxy, map3d, orrery2d, planetary, planning, hauling, construction, mining, engineering, commodities, carriers, factions, territory, economy, galnet, beacons, codex, archive, relic, comms, gallery, squadron, roster, profile, settings)."
                    },
                    "subTab": { "type": "string", "description": "Optional page sub-tab ID." },
                    "settingsTab": { "type": "string", "description": "Optional Settings modal tab (appearance, audio, keybinds, general, cloud, ai, baseline, diagnostics)." },
                    "systemName": { "type": "string", "description": "Optional managed system name to switch to." },
                    "systemAddress": { "type": "integer", "description": "Optional managed system address to switch to." },
                    "bodyId": { "type": "integer", "description": "Optional body ID to select." },
                    "mapScale": { "type": "string", "description": "Optional map scale target: galaxy, system, or planetary." }
                },
                "required": ["view"]
            }
        }),
        json!({
            "name": "scroll_view",
            "description": "Scrolls the active view's primary scrollable container to a target position ('top', 'mid', 'bottom'), normalized ratio (0..1), or pixel offset (scrollTop), returning resulting scroll metrics.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "position": { "type": "string", "description": "Preset position: top, mid, or bottom." },
                    "ratio": { "type": "number", "description": "Normalized scroll ratio from 0.0 to 1.0." },
                    "scrollTop": { "type": "integer", "description": "Exact pixel scrollTop target." }
                }
            }
        }),
        json!({
            "name": "get_view_telemetry",
            "description": "Bridge v2: Returns live structured telemetry for the active view (registered 3D/Galaxy Map camera, lens, selection, filters, plus visible interactive targets and table/card summaries).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "includeTargets": { "type": "boolean", "description": "If true (default), include visible clickable controls and their viewport coordinates." }
                }
            }
        }),
        json!({
            "name": "set_view_filter",
            "description": "Bridge v2: Applies structured filter/display settings directly on the active view (e.g., Galaxy Map lens, focusSystem, centerOnClick, searchQuery, layer toggles).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "patch": { "type": "object", "description": "Key-value filter/display patch understood by the active view." },
                    "agentId": { "type": "string", "description": "Optional agent identifier for dev-only virtual cursor attribution." },
                    "agentLabel": { "type": "string", "description": "Optional display label for the agent cursor." }
                },
                "required": ["patch"]
            }
        }),
        json!({
            "name": "dispatch_ui_action",
            "description": "Bridge v2: Interacts with the active UI (click, hover, move, type, wheel, key) by selector, data-bridge-id, accessible text, or viewport coordinates, driving the dev-only multi-agent cursor automatically.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "description": "Action type: click, hover, move, type, wheel, key." },
                    "selector": { "type": "string", "description": "Optional CSS selector for target element." },
                    "bridgeId": { "type": "string", "description": "Optional data-bridge-id attribute value." },
                    "text": { "type": "string", "description": "Optional visible button/tab/control label to match." },
                    "x": { "type": "number", "description": "Optional viewport X coordinate." },
                    "y": { "type": "number", "description": "Optional viewport Y coordinate." },
                    "value": { "type": "string", "description": "Text value for 'type' action." },
                    "key": { "type": "string", "description": "Key name for 'key' action (e.g., Escape, Enter)." },
                    "deltaY": { "type": "number", "description": "Wheel deltaY for 'wheel' zoom/scroll action." },
                    "agentId": { "type": "string", "description": "Optional agent ID (default: antigravity) for multi-agent cursor tracking." },
                    "agentLabel": { "type": "string", "description": "Optional agent display label." },
                    "agentAccent": { "type": "string", "description": "Optional cursor accent: fusion, amber, emerald, or violet." }
                },
                "required": ["action"]
            }
        }),
        json!({
            "name": "capture_view",
            "description": "Captures a PNG screenshot of AI-Relic's WebView2 surface (working even when covered by other windows) into ui-captures/, returning the saved path, dimensions, and capture method.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "restore": { "type": "boolean", "description": "If true and the window is minimized, temporarily restore, capture, and re-minimize." },
                    "includeXray": { "type": "boolean", "description": "If true, include layout bounding boxes in the JSON metadata sidecar." }
                }
            }
        }),
        json!({
            "name": "read_diagnostics",
            "description": "Reads sanitized tail lines from AI-Relic local diagnostic logs (app.log, boot.log, or crash.log).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "file": { "type": "string", "description": "Log file: app (default), boot, or crash." },
                    "lines": { "type": "integer", "description": "Maximum lines to return (default 80, max 500)." }
                }
            }
        }),
        json!({
            "name": "get_hip88323_context",
            "description": "Read-only snapshot of live active system colony state (bodies, depots, carriers, plans).",
            "inputSchema": { "type": "object", "properties": {} }
        }),
        json!({
            "name": "lookup_journal_entity",
            "description": "Read-only entity lookup fan-out across AI-Relic's local SQLite tables (NPC encounters & dossiers, systems, bodies, stations, factions, missions, incidents, carriers, crew, costs).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Name or search term (e.g. 'Ariel', 'YKE Technologies', 'Evangelisti Reach')." },
                    "limit": { "type": "integer", "description": "Max matches per category (default 15, max 50)." }
                },
                "required": ["query"]
            }
        }),
        json!({
            "name": "query_journal_events",
            "description": "Bounded read-only structured query over recent local Elite Dangerous Journal.*.log files (supports eventTypes, text, system, fromTs, toTs, limit, contextLines, maxFiles).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "eventTypes": { "type": "array", "items": { "type": "string" }, "description": "Optional event names to match (e.g. ['ShipTargeted', 'SendText'])." },
                    "text": { "type": "string", "description": "Case-insensitive substring match against event JSON." },
                    "system": { "type": "string", "description": "Optional star system name filter." },
                    "fromTs": { "type": "string", "description": "Optional inclusive ISO-8601 start timestamp." },
                    "toTs": { "type": "string", "description": "Optional inclusive ISO-8601 end timestamp." },
                    "limit": { "type": "integer", "description": "Max matching events (default 50, max 200)." },
                    "contextLines": { "type": "integer", "description": "Surrounding events before/after each match (0..5)." },
                    "maxFiles": { "type": "integer", "description": "Max newest journal files to scan (default 15, max 100)." }
                }
            }
        }),
    ];

    if include_debug_tools {
        #[cfg(all(debug_assertions, feature = "ai-core"))]
        {
            tools.extend(crate::ai_core::dev_mcp::debug_tool_definitions());
        }
    }

    tools
}

async fn request_frontend_action(
    app: &AppHandle,
    kind: &str,
    args: Value,
    timeout: Duration,
) -> Result<Value, String> {
    let pending = {
        let state = app.state::<AppState>();
        let rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.pending_replies.clone()
    };

    let (request_id, rx) = pending.register();
    let payload = FrontendBridgeRequest {
        request_id: request_id.clone(),
        kind: kind.to_string(),
        args,
    };
    app.emit("control-bridge://request", &payload)
        .map_err(|e| {
            pending.remove(&request_id);
            format!("Failed to emit control-bridge request: {e}")
        })?;

    pending.await_reply(&request_id, rx, kind, timeout).await
}

async fn handle_http_connection(
    stream: &mut tokio::net::TcpStream,
    app: &AppHandle,
    bound_port: u16,
    token_arc: &Arc<RwLock<String>>,
    auth_failures: &Arc<AtomicU64>,
) {
    let mut raw: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        match stream.read(&mut chunk).await {
            Ok(0) => return,
            Ok(n) => {
                raw.extend_from_slice(&chunk[..n]);
                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    break pos;
                }
                if raw.len() > 65536 {
                    return;
                }
            }
            Err(_) => return,
        }
    };

    let head = String::from_utf8_lossy(&raw[..header_end]).to_string();
    let mut lines = head.lines();
    let request_line = lines.next().unwrap_or("");
    let mut rl_parts = request_line.split_whitespace();
    let method = rl_parts.next().unwrap_or("");
    let path = rl_parts.next().unwrap_or("");

    let mut auth_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    let mut host_header: Option<String> = None;
    let mut content_length: usize = 0;
    let mut expect_continue = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("authorization") {
                auth_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("origin") {
                origin_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("host") {
                host_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse::<usize>().unwrap_or(0).min(1_048_576);
            } else if k.eq_ignore_ascii_case("expect")
                && v.trim().eq_ignore_ascii_case("100-continue")
            {
                expect_continue = true;
            }
        }
    }

    let body_start = header_end + 4;
    if expect_continue && raw.len() < body_start + content_length {
        let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").await;
        let _ = stream.flush().await;
    }

    while raw.len() < body_start + content_length {
        match stream.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&chunk[..n]),
            Err(_) => break,
        }
    }

    let body_end = (body_start + content_length).min(raw.len());
    let body_owned = String::from_utf8_lossy(&raw[body_start..body_end])
        .trim()
        .to_string();
    let body = body_owned.as_str();

    // Plan 53 M53.1: GET /health returns only { "status": "ok" }
    if method == "GET" && path == "/health" {
        write_http_json(stream, 200, &json!({ "status": "ok" })).await;
        return;
    }

    if method != "POST" || path != "/mcp" {
        write_http_json(
            stream,
            404,
            &json!({ "error": "Not found. Use POST /mcp or GET /health" }),
        )
        .await;
        return;
    }

    if let Err(reason) = validate_http_headers(
        origin_header.as_deref(),
        host_header.as_deref(),
        bound_port,
    ) {
        write_http_json(stream, 403, &json!({ "error": reason })).await;
        return;
    }

    let expected_token = token_arc.read().map(|t| t.clone()).unwrap_or_default();
    if !verify_bearer_header(auth_header.as_deref(), &expected_token) {
        let count = auth_failures.fetch_add(1, Ordering::Relaxed) + 1;
        crate::diagnostics::log_line(
            "WARN",
            "control_bridge",
            &format!("Unauthorized POST /mcp attempt (total auth failures this session: {count})"),
        );
        write_http_json(
            stream,
            401,
            &json!({
                "error": "Unauthorized. Supply Authorization: Bearer <token> from Settings -> Diagnostics -> Local Control Bridge."
            }),
        )
        .await;
        return;
    }

    let rpc: Value = match serde_json::from_str(body) {
        Ok(v) => v,
        Err(e) => {
            write_http_json(
                stream,
                400,
                &json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                }),
            )
            .await;
            return;
        }
    };

    let id = rpc.get("id").cloned().unwrap_or(Value::Null);
    let rpc_method = rpc.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = rpc.get("params").cloned().unwrap_or_else(|| json!({}));

    let response = match rpc_method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "ai-relic-control-bridge",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),
        "notifications/initialized" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {}
        }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "tools": build_tools_list(cfg!(debug_assertions))
            }
        }),
        "tools/call" => {
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            crate::diagnostics::log_line(
                "INFO",
                "control_bridge",
                &format!("tools/call {tool_name}"),
            );
            handle_tool_call(app, id, tool_name, &args).await
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {rpc_method}") }
        }),
    };

    write_http_json(stream, 200, &response).await;
}

fn build_bridge_status_tool_response(
    id: Value,
    port: u16,
    started_at: Option<String>,
    uptime_secs: u64,
) -> Value {
    let payload = json!({
        "bridgeVersion": "1.0",
        "appVersion": env!("CARGO_PKG_VERSION"),
        "buildMode": if cfg!(debug_assertions) { "dev" } else { "release" },
        "port": port,
        "startedAt": started_at,
        "uptimeSecs": uptime_secs,
        "pid": std::process::id()
    });
    mcp_text_ok(id, &payload.to_string())
}

fn build_ui_state_tool_response(
    id: Value,
    fe_state_res: Result<Value, String>,
    win_state: Option<Value>,
    diag_brief: Value,
) -> Value {
    let fe_state = match fe_state_res {
        Ok(v) => v,
        Err(e) => return mcp_text_err(id, &e),
    };
    let mut combined = match fe_state {
        Value::Object(map) => map,
        other => {
            let mut m = serde_json::Map::new();
            m.insert("frontend".to_string(), other);
            m
        }
    };
    combined.insert("window".to_string(), win_state.unwrap_or_else(|| json!(null)));
    combined.insert("diagnostics".to_string(), diag_brief);
    mcp_text_ok(id, &Value::Object(combined).to_string())
}

async fn handle_navigate_view_tool<F, Fut>(id: Value, args: &Value, dispatch: F) -> Value
where
    F: FnOnce(Value) -> Fut,
    Fut: std::future::Future<Output = Result<Value, String>>,
{
    let view = args
        .get("view")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if view.is_empty() {
        return mcp_text_err(id, "view is required");
    }
    match dispatch(args.clone()).await {
        Ok(v) => mcp_text_ok(id, &v.to_string()),
        Err(e) => mcp_text_err(id, &e),
    }
}

fn parse_capture_view_args(args: &Value) -> (bool, bool) {
    let restore = args
        .get("restore")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let include_xray = args
        .get("includeXray")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    (restore, include_xray)
}

fn validate_capture_window_state(window_present: bool, was_minimized: bool, restore: bool) -> Result<(), &'static str> {
    if !window_present {
        return Err("Main window not found.");
    }
    if was_minimized && !restore {
        return Err("Main window is minimized; cannot capture a blank minimized surface. Pass restore: true to temporarily restore it.");
    }
    Ok(())
}

fn format_capture_view_response(
    id: Value,
    view_name: &str,
    sub_tab: Option<String>,
    webgl_blank: Option<bool>,
    webgl_retried: bool,
    cap_res: Result<crate::capture::CaptureOutcome, String>,
) -> Value {
    match cap_res {
        Ok(outcome) => {
            let payload = json!({
                "path": outcome.path,
                "width": outcome.width,
                "height": outcome.height,
                "view": view_name,
                "subTab": sub_tab,
                "capturedAt": outcome.captured_at,
                "method": outcome.method,
                "webglBlank": webgl_blank,
                "webglRedrawRetried": webgl_retried
            });
            mcp_text_ok(id, &payload.to_string())
        }
        Err(e) => mcp_text_err(id, &e),
    }
}

fn handle_read_diagnostics_tool<F>(id: Value, args: &Value, reader: F) -> Value
where
    F: FnOnce(&str, usize) -> Result<Vec<String>, String>,
{
    let file_kind = args
        .get("file")
        .and_then(|v| v.as_str())
        .unwrap_or("app");
    let lines = args
        .get("lines")
        .and_then(|v| v.as_u64())
        .unwrap_or(80) as usize;
    match reader(file_kind, lines) {
        Ok(tail) => {
            let payload = json!({
                "file": file_kind,
                "count": tail.len(),
                "lines": tail
            });
            mcp_text_ok(id, &payload.to_string())
        }
        Err(e) => mcp_text_err(id, &e),
    }
}

fn handle_get_hip88323_context_tool(id: Value, conn: &rusqlite::Connection) -> Value {
    let summary = match crate::db::load_system_snapshot(conn, None) {
        Ok(snap) => json!({
            "system": snap.system_name,
            "systemAddress": snap.system_address,
            "activeLayer": snap.active_layer,
            "bodyCount": snap.bodies.len(),
            "activeDepots": snap.depots.iter().filter(|d| !d.complete && !d.failed).count(),
            "totalDepots": snap.depots.len(),
            "carriers": snap.carriers.len(),
            "plans": snap.plans.len(),
        }),
        Err(e) => json!({ "error": e.to_string() }),
    };
    mcp_text_ok(id, &summary.to_string())
}

fn handle_lookup_journal_entity_tool(
    id: Value,
    args: &Value,
    conn: &rusqlite::Connection,
) -> Value {
    let query = args
        .get("query")
        .and_then(Value::as_str)
        .unwrap_or("");
    let limit = args
        .get("limit")
        .and_then(Value::as_u64)
        .map(|n| n as usize);
    match crate::db::lookup_journal_entity(conn, query, limit) {
        Ok(res) => match serde_json::to_string(&res) {
            Ok(text) => mcp_text_ok(id, &text),
            Err(e) => mcp_text_err(id, &format!("serialize lookup result: {e}")),
        },
        Err(e) => mcp_text_err(id, &e),
    }
}

fn handle_query_journal_events_tool(
    id: Value,
    args: &Value,
    dir: &std::path::Path,
) -> Value {
    let filter: crate::journal::query::JournalEventQueryFilter =
        serde_json::from_value(args.clone()).unwrap_or_default();
    match crate::journal::query::query_journal_events(dir, &filter) {
        Ok(res) => match serde_json::to_string(&res) {
            Ok(text) => mcp_text_ok(id, &text),
            Err(e) => mcp_text_err(id, &format!("serialize journal query result: {e}")),
        },
        Err(e) => mcp_text_err(id, &e),
    }
}

async fn handle_tool_call(app: &AppHandle, id: Value, tool_name: &str, args: &Value) -> Value {
    let state = app.state::<AppState>();
    match tool_name {
        "get_bridge_status" => {
            let (port, started_at, uptime_secs) = state
                .control_bridge
                .lock()
                .map(|rt| {
                    (
                        rt.port,
                        rt.started_at.clone(),
                        rt.started_instant
                            .map(|i| i.elapsed().as_secs())
                            .unwrap_or(0),
                    )
                })
                .unwrap_or((DEFAULT_CONTROL_BRIDGE_PORT, None, 0));
            build_bridge_status_tool_response(id, port, started_at, uptime_secs)
        }
        "get_ui_state" => {
            let fe_state_res = request_frontend_action(
                app,
                "get_ui_state",
                json!({}),
                Duration::from_secs(5),
            )
            .await;

            let win_state = app.get_webview_window("main").map(|win| {
                let minimized = win.is_minimized().unwrap_or(false);
                let visible = win.is_visible().unwrap_or(true);
                let maximized = win.is_maximized().unwrap_or(false);
                let size = win.outer_size().ok();
                json!({
                    "minimized": minimized,
                    "visible": visible,
                    "maximized": maximized,
                    "outerWidth": size.map(|s| s.width).unwrap_or(0),
                    "outerHeight": size.map(|s| s.height).unwrap_or(0)
                })
            });

            let diag_brief = state
                .db
                .lock()
                .ok()
                .map(|conn| {
                    let s = crate::diagnostics::build_diagnostics_summary(&conn);
                    json!({
                        "appVersion": s.app_version,
                        "dbSizeBytes": s.db_size_bytes,
                        "crashLogPresent": s.crash_log_present,
                        "bootStageCount": s.boot_stages.len(),
                        "appLogTailLines": s.app_log_tail.len()
                    })
                })
                .unwrap_or_else(|| json!(null));

            build_ui_state_tool_response(id, fe_state_res, win_state, diag_brief)
        }
        "navigate_view" => {
            handle_navigate_view_tool(id, args, |fwd_args| {
                request_frontend_action(app, "navigate_view", fwd_args, Duration::from_secs(5))
            })
            .await
        }
        "scroll_view" => {
            match request_frontend_action(app, "scroll_view", args.clone(), Duration::from_secs(5))
                .await
            {
                Ok(v) => mcp_text_ok(id, &v.to_string()),
                Err(e) => mcp_text_err(id, &e),
            }
        }
        "get_view_telemetry" => {
            match request_frontend_action(
                app,
                "get_view_telemetry",
                args.clone(),
                Duration::from_secs(5),
            )
            .await
            {
                Ok(v) => mcp_text_ok(id, &v.to_string()),
                Err(e) => mcp_text_err(id, &e),
            }
        }
        "set_view_filter" => {
            match request_frontend_action(
                app,
                "set_view_filter",
                args.clone(),
                Duration::from_secs(5),
            )
            .await
            {
                Ok(v) => mcp_text_ok(id, &v.to_string()),
                Err(e) => mcp_text_err(id, &e),
            }
        }
        "dispatch_ui_action" => {
            match request_frontend_action(
                app,
                "dispatch_ui_action",
                args.clone(),
                Duration::from_secs(5),
            )
            .await
            {
                Ok(v) => mcp_text_ok(id, &v.to_string()),
                Err(e) => mcp_text_err(id, &e),
            }
        }
        "capture_view" => {
            let (restore, include_xray) = parse_capture_view_args(args);

            let Some(win) = app.get_webview_window("main") else {
                return mcp_text_err(id, validate_capture_window_state(false, false, restore).unwrap_err());
            };
            let was_minimized = win.is_minimized().unwrap_or(false);
            if let Err(msg) = validate_capture_window_state(true, was_minimized, restore) {
                return mcp_text_err(id, msg);
            }
            if was_minimized && restore {
                let _ = win.unminimize();
                tokio::time::sleep(Duration::from_millis(160)).await;
            }

            let prep_res = request_frontend_action(
                app,
                "prepare_capture",
                json!({ "includeXray": include_xray }),
                Duration::from_secs(5),
            )
            .await;

            let webgl_rect: Option<crate::capture::CanvasRectFraction> = prep_res
                .as_ref()
                .ok()
                .and_then(|v| v.get("webgl").cloned())
                .filter(|v| !v.is_null())
                .and_then(|v| serde_json::from_value(v).ok());
            let (view_name, sub_tab, telemetry_json) = match prep_res {
                Ok(v) => {
                    let view = v
                        .get("view")
                        .and_then(|s| s.as_str())
                        .unwrap_or("view")
                        .to_string();
                    let sub_tab = v
                        .get("subTab")
                        .and_then(|s| s.as_str())
                        .map(|s| s.to_string());
                    let telemetry = v
                        .get("telemetry")
                        .map(|t| t.to_string())
                        .or_else(|| Some(v.to_string()));
                    (view, sub_tab, telemetry)
                }
                Err(e) => {
                    if was_minimized && restore {
                        let _ = win.minimize();
                    }
                    let _ = app.emit("control-bridge://finish-capture", json!({}));
                    return mcp_text_err(id, &e);
                }
            };

            let mut cap_res =
                crate::capture::capture_window_snapshot(app, &view_name, telemetry_json.clone(), true)
                    .await;

            // Plan 53 F3: if the WebGL canvas region came out blank, ask the frontend to
            // redraw, capture once more, and drop the blank first capture.
            let mut webgl_blank: Option<bool> = None;
            let mut webgl_retried = false;
            if let (Some(rect), Ok(first)) = (webgl_rect, cap_res.as_ref()) {
                let first_path = std::path::PathBuf::from(&first.path);
                if crate::capture::canvas_region_is_blank(&first_path, rect) == Some(true) {
                    webgl_retried = true;
                    let _ = app.emit(
                        "control-bridge://finish-capture",
                        json!({ "redraw": true }),
                    );
                    tokio::time::sleep(Duration::from_millis(220)).await;
                    let retry = crate::capture::capture_window_snapshot(
                        app,
                        &view_name,
                        telemetry_json.clone(),
                        true,
                    )
                    .await;
                    if retry.is_ok() {
                        let _ = std::fs::remove_file(&first_path);
                        let _ = std::fs::remove_file(first_path.with_extension("json"));
                        cap_res = retry;
                    }
                    webgl_blank = cap_res
                        .as_ref()
                        .ok()
                        .and_then(|o| {
                            crate::capture::canvas_region_is_blank(
                                std::path::Path::new(&o.path),
                                rect,
                            )
                        });
                    if webgl_blank == Some(true) {
                        crate::diagnostics::log_line(
                            "WARN",
                            "capture",
                            "Bridge capture WebGL canvas region still blank after redraw retry",
                        );
                    }
                } else {
                    webgl_blank = Some(false);
                }
            }

            let _ = app.emit("control-bridge://finish-capture", json!({}));
            if was_minimized && restore {
                let _ = win.minimize();
            }

            format_capture_view_response(
                id,
                &view_name,
                sub_tab,
                webgl_blank,
                webgl_retried,
                cap_res,
            )
        }
        "read_diagnostics" => {
            handle_read_diagnostics_tool(id, args, crate::diagnostics::read_sanitized_log_tail)
        }
        "get_hip88323_context" => match state.db.lock() {
            Ok(conn) => handle_get_hip88323_context_tool(id, &conn),
            Err(_) => mcp_text_ok(id, &json!({ "error": "db lock poisoned" }).to_string()),
        }
        "lookup_journal_entity" => match state.db.lock() {
            Ok(conn) => handle_lookup_journal_entity_tool(id, args, &conn),
            Err(_) => mcp_text_err(id, "db lock poisoned"),
        }
        "query_journal_events" => {
            let dir = match state.db.lock() {
                Ok(conn) => crate::journal::resolve_journal_dir(&conn),
                Err(_) => return mcp_text_err(id, "db lock poisoned"),
            };
            handle_query_journal_events_tool(id, args, &dir)
        }
        _ => {
            #[cfg(all(debug_assertions, feature = "ai-core"))]
            {
                if let Some(res) =
                    crate::ai_core::dev_mcp::handle_debug_tool_call(app, id.clone(), tool_name, args)
                        .await
                {
                    return res;
                }
            }
            mcp_text_err(id, &format!("Unknown tool: {tool_name}"))
        }
    }
}

pub fn mcp_text_ok(id: Value, text: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "content": [{ "type": "text", "text": text }]
        }
    })
}

pub fn mcp_text_err(id: Value, err: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "isError": true,
            "content": [{ "type": "text", "text": err }]
        }
    })
}

async fn write_http_json(stream: &mut tokio::net::TcpStream, status: u16, body: &Value) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Error",
    };
    let bytes = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    let _ = stream.write_all(header.as_bytes()).await;
    let _ = stream.write_all(&bytes).await;
    let _ = stream.flush().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearer_auth_and_header_guards_enforce_constant_time_origin_and_host() {
        let token = "abc123_secret_token_XYZ";
        assert!(verify_bearer_header(Some(&format!("Bearer {token}")), token));
        assert!(!verify_bearer_header(Some("Bearer wrong"), token));
        assert!(!verify_bearer_header(None, token));
        assert!(!verify_bearer_header(Some(token), token));

        assert!(validate_http_headers(None, Some("127.0.0.1:47321"), 47321).is_ok());
        assert!(validate_http_headers(None, Some("localhost:47321"), 47321).is_ok());
        assert!(validate_http_headers(
            Some("https://evil.example"),
            Some("127.0.0.1:47321"),
            47321
        )
        .is_err());
        assert!(validate_http_headers(None, Some("192.168.1.5:47321"), 47321).is_err());
        assert!(validate_http_headers(None, Some("127.0.0.1:9999"), 47321).is_err());
        assert!(validate_http_headers(None, None, 47321).is_err());
    }

    #[test]
    fn per_account_prefs_default_off_and_isolate_accounts() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute(
            "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL)",
            [],
        )
        .unwrap();

        let p_a0 = crate::db::load_account_control_bridge_prefs(&conn, "user:alpha");
        assert!(!p_a0.enabled);
        assert_eq!(p_a0.port, 47321);

        let p_a1 = crate::db::save_account_control_bridge_prefs(
            &conn,
            "user:alpha",
            true,
            Some(47399),
        )
        .unwrap();
        assert!(p_a1.enabled);
        assert_eq!(p_a1.port, 47399);

        // Reload survives persistence
        let p_a2 = crate::db::load_account_control_bridge_prefs(&conn, "user:alpha");
        assert!(p_a2.enabled);
        assert_eq!(p_a2.port, 47399);

        // Account B stays OFF and does not inherit account A
        let p_b = crate::db::load_account_control_bridge_prefs(&conn, "user:beta");
        assert!(!p_b.enabled);
        assert_eq!(p_b.port, 47321);
    }

    #[test]
    fn discovery_file_write_remove_and_stale_cleanup() {
        let tmp = std::env::temp_dir().join(format!(
            "ai_relic_bridge_disc_{}.json",
            std::process::id()
        ));
        remove_discovery_file(&tmp);

        write_discovery_file(&tmp, 47321, "tok_test_1", 999_999, "2026-12-28T00:00:00Z")
            .unwrap();
        assert!(tmp.is_file());
        let raw = fs::read_to_string(&tmp).unwrap();
        let parsed: DiscoveryFilePayload = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed.port, 47321);
        assert_eq!(parsed.token, "tok_test_1");
        assert_eq!(parsed.pid, 999_999);

        // Stale dead PID is cleaned up
        cleanup_stale_discovery_file(&tmp);
        assert!(!tmp.exists());

        // Current PID is kept until explicit remove
        write_discovery_file(
            &tmp,
            47321,
            "tok_test_2",
            std::process::id(),
            "2026-12-28T00:00:00Z",
        )
        .unwrap();
        cleanup_stale_discovery_file(&tmp);
        assert!(tmp.is_file());
        remove_discovery_file(&tmp);
        assert!(!tmp.exists());
    }

    #[tokio::test]
    async fn pending_reply_map_resolves_and_times_out_cleanly() {
        let map = Arc::new(PendingReplyMap::default());
        let (req_id, rx) = map.register();
        let map2 = map.clone();
        let id2 = req_id.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(15)).await;
            assert!(map2.resolve(&id2, Ok(json!({ "activeView": "mining" }))));
        });
        let res = map
            .await_reply(&req_id, rx, "navigate_view", Duration::from_secs(2))
            .await
            .unwrap();
        assert_eq!(res["activeView"], "mining");

        // Timeout cleans up entry
        let (req2, rx2) = map.register();
        let err = map
            .await_reply(&req2, rx2, "get_ui_state", Duration::from_millis(25))
            .await
            .unwrap_err();
        assert!(err.contains("get_ui_state"));
        assert!(!map.resolve(&req2, Ok(json!({}))));
    }

    #[test]
    fn release_tools_list_excludes_query_nadir_and_forum_tools() {
        let release_tools = build_tools_list(false);
        let names: Vec<&str> = release_tools
            .iter()
            .filter_map(|t| t.get("name").and_then(|n| n.as_str()))
            .collect();
        assert!(names.contains(&"get_bridge_status"));
        assert!(names.contains(&"get_ui_state"));
        assert!(names.contains(&"navigate_view"));
        assert!(names.contains(&"scroll_view"));
        assert!(names.contains(&"capture_view"));
        assert!(names.contains(&"read_diagnostics"));
        assert!(names.contains(&"get_hip88323_context"));
        assert!(names.contains(&"lookup_journal_entity"));
        assert!(names.contains(&"query_journal_events"));
        assert!(!names.contains(&"query_nadir"));
        assert!(!names.contains(&"read_relic_forum"));
        assert!(!names.contains(&"post_relic_forum"));
    }

    fn extract_mcp_text(resp: &Value) -> &str {
        resp["result"]["content"][0]["text"]
            .as_str()
            .expect("mcp text content")
    }

    #[test]
    fn release_tool_get_bridge_status_formats_version_port_and_uptime() {
        let resp = build_bridge_status_tool_response(
            json!(101),
            47321,
            Some("2026-12-28T12:00:00Z".to_string()),
            42,
        );
        assert_eq!(resp["id"], 101);
        assert!(resp["result"].get("isError").is_none());
        let body: Value = serde_json::from_str(extract_mcp_text(&resp)).unwrap();
        assert_eq!(body["bridgeVersion"], "1.0");
        assert_eq!(body["appVersion"], env!("CARGO_PKG_VERSION"));
        assert_eq!(body["port"], 47321);
        assert_eq!(body["uptimeSecs"], 42);
        assert_eq!(body["pid"], std::process::id());
    }

    #[test]
    fn release_tool_get_ui_state_combines_frontend_window_and_diagnostics_and_surfaces_errors() {
        let ok = build_ui_state_tool_response(
            json!(102),
            Ok(json!({ "activeView": "mining", "activeSubTab": "engineering" })),
            Some(json!({ "minimized": false, "visible": true, "outerWidth": 1920 })),
            json!({ "appVersion": "1.2.1", "crashLogPresent": false }),
        );
        let body: Value = serde_json::from_str(extract_mcp_text(&ok)).unwrap();
        assert_eq!(body["activeView"], "mining");
        assert_eq!(body["window"]["outerWidth"], 1920);
        assert_eq!(body["diagnostics"]["crashLogPresent"], false);

        let err = build_ui_state_tool_response(
            json!(103),
            Err("Frontend timed out".to_string()),
            None,
            json!(null),
        );
        assert_eq!(err["result"]["isError"], true);
        assert!(extract_mcp_text(&err).contains("Frontend timed out"));
    }

    #[tokio::test]
    async fn release_tool_navigate_view_validates_view_and_propagates_frontend_replies() {
        let missing = handle_navigate_view_tool(json!(104), &json!({}), |_| async {
            panic!("dispatch must not be called when view is missing");
        })
        .await;
        assert_eq!(missing["result"]["isError"], true);
        assert_eq!(extract_mcp_text(&missing), "view is required");

        let blank = handle_navigate_view_tool(json!(105), &json!({ "view": "   " }), |_| async {
            panic!("dispatch must not be called when view is blank");
        })
        .await;
        assert_eq!(blank["result"]["isError"], true);

        let ok = handle_navigate_view_tool(
            json!(106),
            &json!({ "view": "galaxy", "subTab": null }),
            |fwd| async move {
                assert_eq!(fwd["view"], "galaxy");
                Ok(json!({ "activeView": "galaxy", "settled": true }))
            },
        )
        .await;
        assert!(ok["result"].get("isError").is_none());
        let body: Value = serde_json::from_str(extract_mcp_text(&ok)).unwrap();
        assert_eq!(body["activeView"], "galaxy");
        assert_eq!(body["settled"], true);

        let fe_err = handle_navigate_view_tool(
            json!(107),
            &json!({ "view": "nope" }),
            |_| async { Err("Invalid view 'nope'".to_string()) },
        )
        .await;
        assert_eq!(fe_err["result"]["isError"], true);
        assert!(extract_mcp_text(&fe_err).contains("Invalid view 'nope'"));
    }

    #[test]
    fn release_tool_capture_view_validates_window_args_and_formats_outcome_or_error() {
        assert_eq!(parse_capture_view_args(&json!({})), (false, false));
        assert_eq!(
            parse_capture_view_args(&json!({ "restore": true, "includeXray": true })),
            (true, true)
        );
        assert!(validate_capture_window_state(false, false, false).is_err());
        assert!(validate_capture_window_state(true, true, false).is_err());
        assert!(validate_capture_window_state(true, true, true).is_ok());
        assert!(validate_capture_window_state(true, false, false).is_ok());

        let outcome = crate::capture::CaptureOutcome {
            path: "C:\\Temp\\galaxy.png".to_string(),
            width: 1920,
            height: 1080,
            captured_at: "2026-12-28T12:00:00Z".to_string(),
            method: "webview2_capture_preview".to_string(),
        };
        let ok = format_capture_view_response(
            json!(108),
            "galaxy",
            None,
            Some(false),
            false,
            Ok(outcome),
        );
        let body: Value = serde_json::from_str(extract_mcp_text(&ok)).unwrap();
        assert_eq!(body["view"], "galaxy");
        assert_eq!(body["width"], 1920);
        assert_eq!(body["webglBlank"], false);
        assert_eq!(body["webglRedrawRetried"], false);

        let err = format_capture_view_response(
            json!(109),
            "galaxy",
            None,
            None,
            false,
            Err("Capture failed".to_string()),
        );
        assert_eq!(err["result"]["isError"], true);
        assert!(extract_mcp_text(&err).contains("Capture failed"));
    }

    #[test]
    fn release_tool_read_diagnostics_applies_defaults_and_surfaces_invalid_file_errors() {
        let ok = handle_read_diagnostics_tool(json!(110), &json!({}), |file, lines| {
            assert_eq!(file, "app");
            assert_eq!(lines, 80);
            Ok(vec!["[INFO] boot ok".to_string(), "[INFO] ready".to_string()])
        });
        let body: Value = serde_json::from_str(extract_mcp_text(&ok)).unwrap();
        assert_eq!(body["file"], "app");
        assert_eq!(body["count"], 2);
        assert_eq!(body["lines"][0], "[INFO] boot ok");

        let err = handle_read_diagnostics_tool(
            json!(111),
            &json!({ "file": "invalid", "lines": 10 }),
            |file, lines| {
                assert_eq!(file, "invalid");
                assert_eq!(lines, 10);
                Err("Unknown log file 'invalid'".to_string())
            },
        );
        assert_eq!(err["result"]["isError"], true);
        assert!(extract_mcp_text(&err).contains("Unknown log file"));
    }

    #[test]
    fn release_tool_get_hip88323_context_reads_in_memory_seeded_snapshot() {
        let conn = rusqlite::Connection::open_in_memory().expect("in-memory sqlite");
        crate::db::initialize_schema_and_seed(&conn).expect("schema and seed");

        let resp = handle_get_hip88323_context_tool(json!(112), &conn);
        assert!(resp["result"].get("isError").is_none());
        let body: Value = serde_json::from_str(extract_mcp_text(&resp)).unwrap();
        assert_eq!(body["system"], "HIP 88323");
        assert!(body["bodyCount"].as_u64().unwrap_or(0) > 0);
        assert!(body.get("activeDepots").is_some());
        assert!(body.get("carriers").is_some());
        assert!(body.get("plans").is_some());
    }

    #[test]
    fn plan69_bridge_lookup_and_journal_tools_return_structured_json() {
        let conn = rusqlite::Connection::open_in_memory().expect("in-memory sqlite");
        crate::db::initialize_schema_and_seed(&conn).expect("schema and seed");
        let resp = handle_lookup_journal_entity_tool(
            json!(120),
            &json!({ "query": "HIP 88323", "limit": 5 }),
            &conn,
        );
        assert!(resp["result"].get("isError").is_none());
        let body: Value = serde_json::from_str(extract_mcp_text(&resp)).unwrap();
        assert_eq!(body["query"], "HIP 88323");
        assert!(body["totalMatches"].as_u64().unwrap_or(0) > 0);
    }
}
