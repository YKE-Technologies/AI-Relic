//! Dev-only localhost MCP Server + 3-way Relic Forum bridge.
//! Compiled strictly in debug builds (`#[cfg(debug_assertions)]`), OFF by default,
//! bound strictly to `127.0.0.1` with a per-session random Bearer token.

use crate::auth::pkce::generate_random_bearer_token;
use crate::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub const DEFAULT_DEV_MCP_PORT: u16 = 47321;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevForumMessage {
    pub id: String,
    pub role: String, // "user" | "relic" | "peer"
    pub sender: String,
    pub text: String,
    pub thinking: Option<String>,
    pub ts: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevMcpStatus {
    pub available: bool,
    pub enabled: bool,
    pub running: bool,
    pub endpoint: Option<String>,
    pub port: u16,
    pub bearer_token: String,
    pub last_error: Option<String>,
    pub forum_message_count: usize,
}

pub struct DevMcpRuntime {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub bearer_token: String,
    pub last_error: Option<String>,
    pub shutdown_tx: Option<oneshot::Sender<()>>,
    pub forum_messages: Vec<DevForumMessage>,
}

impl Default for DevMcpRuntime {
    fn default() -> Self {
        Self {
            enabled: false, // STRICT GUARDRAIL: Always OFF by default
            running: false,
            port: DEFAULT_DEV_MCP_PORT,
            bearer_token: generate_random_bearer_token(),
            last_error: None,
            shutdown_tx: None,
            forum_messages: Vec::new(),
        }
    }
}

impl DevMcpRuntime {
    pub fn status(&self) -> DevMcpStatus {
        DevMcpStatus {
            available: true,
            enabled: self.enabled,
            running: self.running,
            endpoint: if self.running {
                Some(format!("http://127.0.0.1:{}/mcp", self.port))
            } else {
                None
            },
            port: self.port,
            bearer_token: self.bearer_token.clone(),
            last_error: self.last_error.clone(),
            forum_message_count: self.forum_messages.len(),
        }
    }

    pub fn stop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        self.running = false;
        self.enabled = false;
    }

    pub fn push_forum_message(
        &mut self,
        role: &str,
        sender: &str,
        text: &str,
        thinking: Option<String>,
    ) -> DevForumMessage {
        let msg = DevForumMessage {
            id: format!(
                "forum-{}-{}",
                Utc::now().timestamp_millis(),
                self.forum_messages.len() + 1
            ),
            role: role.to_string(),
            sender: sender.to_string(),
            text: text.to_string(),
            thinking,
            ts: Utc::now().format("%H:%M:%S").to_string(),
        };
        self.forum_messages.push(msg.clone());
        if self.forum_messages.len() > 200 {
            let excess = self.forum_messages.len() - 200;
            self.forum_messages.drain(0..excess);
        }
        msg
    }
}

pub async fn start_dev_mcp_server(
    app: AppHandle,
    port: u16,
) -> Result<DevMcpStatus, String> {
    // Stop any previous listener first
    let bearer_token = {
        let state = app.state::<AppState>();
        let mut mcp = state
            .dev_mcp
            .lock()
            .map_err(|_| "dev_mcp lock poisoned".to_string())?;
        if let Some(tx) = mcp.shutdown_tx.take() {
            let _ = tx.send(());
        }
        mcp.running = false;
        mcp.port = port;
        mcp.last_error = None;
        mcp.bearer_token.clone()
    };

    let addr = format!("127.0.0.1:{port}");
    let listener = TcpListener::bind(&addr).await.map_err(|e| {
        let msg = format!("Failed to bind Dev MCP server on {addr}: {e}");
        if let Ok(mut mcp) = app.state::<AppState>().dev_mcp.lock() {
            mcp.last_error = Some(msg.clone());
            mcp.enabled = false;
            mcp.running = false;
        }
        msg
    })?;

    let (tx, mut rx) = oneshot::channel::<()>();
    let status = {
        let state = app.state::<AppState>();
        let mut mcp = state
            .dev_mcp
            .lock()
            .map_err(|_| "dev_mcp lock poisoned".to_string())?;
        mcp.enabled = true;
        mcp.running = true;
        mcp.port = port;
        mcp.shutdown_tx = Some(tx);
        mcp.status()
    };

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
                            let token = bearer_token.clone();
                            tauri::async_runtime::spawn(async move {
                                handle_http_connection(&mut stream, &app_req, &token).await;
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

async fn handle_http_connection(
    stream: &mut tokio::net::TcpStream,
    app: &AppHandle,
    expected_token: &str,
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
    let mut content_length: usize = 0;
    let mut expect_continue = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("authorization") {
                auth_header = Some(v.trim().to_string());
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
    let body_owned = String::from_utf8_lossy(&raw[body_start..body_end]).trim().to_string();
    let body = body_owned.as_str();

    if method == "GET" && path == "/health" {
        let resp = json!({
            "status": "ok",
            "service": "ai-relic-dev-mcp",
            "scope": "dev-only-localhost"
        });
        write_http_json(stream, 200, &resp).await;
        return;
    }

    if method != "POST" || path != "/mcp" {
        write_http_json(stream, 404, &json!({ "error": "Not found. Use POST /mcp or GET /health" })).await;
        return;
    }

    let expected_auth = format!("Bearer {expected_token}");
    if auth_header.as_deref() != Some(expected_auth.as_str()) {
        write_http_json(
            stream,
            401,
            &json!({ "error": "Unauthorized. Supply Authorization: Bearer <token> from Settings -> AI Core." }),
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
                    "name": "ai-relic-dev-mcp",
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
                "tools": [
                    {
                        "name": "get_hip88323_context",
                        "description": "Read-only snapshot of live HIP 88323 colony state (bodies, depots, carriers, plans).",
                        "inputSchema": { "type": "object", "properties": {} }
                    },
                    {
                        "name": "query_nadir",
                        "description": "Send a prompt directly to the local Nadir (NDR-11) llama-server sidecar and return its thinking scratchpad and reply.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "prompt": { "type": "string", "description": "Prompt to send to Nadir." },
                                "post_to_forum": { "type": "boolean", "description": "If true, also appends Nadir's reply to the Dev Forum." }
                            },
                            "required": ["prompt"]
                        }
                    },
                    {
                        "name": "read_relic_forum",
                        "description": "Read recent messages from the dev-only 3-way Relic Forum (CMDR, Nadir, and MCP peers).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "limit": { "type": "integer", "description": "Max recent messages to return (default 30)." }
                            }
                        }
                    },
                    {
                        "name": "post_relic_forum",
                        "description": "Post a message into the dev-only 3-way Relic Forum as an external peer (e.g. ANTIGRAVITY).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "text": { "type": "string", "description": "Message text to display in the Relic Forum." },
                                "sender": { "type": "string", "description": "Display label (default ANTIGRAVITY)." }
                            },
                            "required": ["text"]
                        }
                    },
                    {
                        "name": "navigate_view",
                        "description": "Switch the live AI-Relic dev window to a specific workspace view (dashboard, map3d, orrery2d, planetary, construction, mining, carriers, economy, factions, archive, commodities, comms, roster, profile, relic, settings).",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "view": { "type": "string", "description": "Target view ID." }
                            },
                            "required": ["view"]
                        }
                    },
                    {
                        "name": "capture_view",
                        "description": "Trigger a clean UI screenshot + Layout X-Ray JSON capture of the current AI-Relic dev window into ui-captures/.",
                        "inputSchema": {
                            "type": "object",
                            "properties": {}
                        }
                    }
                ]
            }
        }),
        "tools/call" => {
            let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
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

async fn handle_tool_call(app: &AppHandle, id: Value, tool_name: &str, args: &Value) -> Value {
    let state = app.state::<AppState>();
    match tool_name {
        "get_hip88323_context" => {
            let summary = match state.db.lock() {
                Ok(conn) => match crate::db::load_system_snapshot(&conn, None) {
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
                },
                Err(_) => json!({ "error": "db lock poisoned" }),
            };
            mcp_text_ok(id, &summary.to_string())
        }
        "read_relic_forum" => {
            let limit = args
                .get("limit")
                .and_then(|v| v.as_u64())
                .unwrap_or(30)
                .min(200) as usize;
            let msgs = state
                .dev_mcp
                .lock()
                .map(|mcp| {
                    let len = mcp.forum_messages.len();
                    let start = len.saturating_sub(limit);
                    mcp.forum_messages[start..].to_vec()
                })
                .unwrap_or_default();
            mcp_text_ok(id, &serde_json::to_string_pretty(&msgs).unwrap_or_else(|_| "[]".into()))
        }
        "post_relic_forum" => {
            let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
            if text.is_empty() {
                return mcp_text_err(id, "text is required");
            }
            let sender = args
                .get("sender")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("ANTIGRAVITY");
            let msg = match state.dev_mcp.lock() {
                Ok(mut mcp) => mcp.push_forum_message("peer", sender, text, None),
                Err(_) => return mcp_text_err(id, "dev_mcp lock poisoned"),
            };
            let _ = app.emit("dev-forum-message", &msg);
            mcp_text_ok(id, &serde_json::to_string(&msg).unwrap_or_else(|_| "{}".into()))
        }
        "query_nadir" => {
            let prompt = args.get("prompt").and_then(|v| v.as_str()).unwrap_or("").trim();
            if prompt.is_empty() {
                return mcp_text_err(id, "prompt is required");
            }
            let post_to_forum = args
                .get("post_to_forum")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let sidecar_creds = match state.ai_core.lock() {
                Ok(ai) => match (ai.port, ai.bearer_token.clone()) {
                    (Some(p), Some(t)) if ai.enabled && ai.child.is_some() => Ok((p, t)),
                    _ => Err("Nadir sidecar is not running. Start it in Relic Core or Settings first.".to_string()),
                },
                Err(_) => Err("ai_core lock poisoned".to_string()),
            };

            let reply = match sidecar_creds {
                Ok((port, token)) => {
                    crate::ai_core::query_running_sidecar(
                        port,
                        &token,
                        prompt,
                        "Dev MCP direct query",
                    )
                    .await
                }
                Err(e) => Err(e),
            };

            match reply {
                Ok(r) => {
                    if post_to_forum {
                        if let Ok(mut mcp) = state.dev_mcp.lock() {
                            let msg = mcp.push_forum_message(
                                "relic",
                                "NADIR · NDR-11",
                                &r.reply,
                                r.thinking.clone(),
                            );
                            let _ = app.emit("dev-forum-message", &msg);
                        }
                    }
                    let payload = json!({
                        "reply": r.reply,
                        "thinking": r.thinking,
                        "toolCall": r.tool_call,
                        "mode": r.mode
                    });
                    mcp_text_ok(id, &payload.to_string())
                }
                Err(e) => mcp_text_err(id, &e),
            }
        }
        "navigate_view" => {
            let view = args.get("view").and_then(|v| v.as_str()).unwrap_or("").trim();
            if view.is_empty() {
                return mcp_text_err(id, "view is required");
            }
            let _ = app.emit("dev-mcp-navigate", json!({ "view": view }));
            mcp_text_ok(id, &json!({ "navigated": view }).to_string())
        }
        "capture_view" => {
            let _ = app.emit("dev-mcp-capture", json!({ "includeXray": true }));
            mcp_text_ok(id, &json!({ "captureRequested": true }).to_string())
        }
        _ => mcp_text_err(id, &format!("Unknown tool: {tool_name}")),
    }
}

fn mcp_text_ok(id: Value, text: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "content": [{ "type": "text", "text": text }]
        }
    })
}

fn mcp_text_err(id: Value, err: &str) -> Value {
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

pub type DevMcpMutex = Mutex<DevMcpRuntime>;
