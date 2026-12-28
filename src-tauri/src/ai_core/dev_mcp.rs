//! Debug-only 3-way Relic Forum & direct `query_nadir` tool provider.
//!
//! Plan 53 moved the shared loopback HTTP/JSON-RPC transport into
//! `crate::control_bridge` so release builds can host the Local Control Bridge
//! while keeping the Dev Forum and direct `query_nadir` strictly debug-only (D3).

use crate::control_bridge::{mcp_text_err, mcp_text_ok};
use crate::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

pub const DEFAULT_DEV_MCP_PORT: u16 = crate::control_bridge::DEFAULT_CONTROL_BRIDGE_PORT;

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

#[derive(Default)]
pub struct DevMcpRuntime {
    pub forum_messages: Vec<DevForumMessage>,
}

impl DevMcpRuntime {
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

pub fn debug_tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "query_nadir",
            "description": "Debug-only: send a prompt directly to the local Nadir (NDR-11) llama-server sidecar and return its thinking scratchpad and reply.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "prompt": { "type": "string", "description": "Prompt to send to Nadir." },
                    "post_to_forum": { "type": "boolean", "description": "If true, also appends Nadir's reply to the Dev Forum." }
                },
                "required": ["prompt"]
            }
        }),
        json!({
            "name": "read_relic_forum",
            "description": "Debug-only: read recent messages from the 3-way Relic Forum (CMDR, Nadir, and MCP peers).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "description": "Max recent messages to return (default 30)." }
                }
            }
        }),
        json!({
            "name": "post_relic_forum",
            "description": "Debug-only: post a message into the 3-way Relic Forum as an external peer (e.g. ANTIGRAVITY).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "text": { "type": "string", "description": "Message text to display in the Relic Forum." },
                    "sender": { "type": "string", "description": "Display label (default ANTIGRAVITY)." }
                },
                "required": ["text"]
            }
        }),
    ]
}

fn handle_read_relic_forum_tool(id: Value, args: &Value, dev_mcp: &DevMcpMutex) -> Value {
    let limit = args
        .get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(30)
        .min(200) as usize;
    let msgs = dev_mcp
        .lock()
        .map(|mcp| {
            let len = mcp.forum_messages.len();
            let start = len.saturating_sub(limit);
            mcp.forum_messages[start..].to_vec()
        })
        .unwrap_or_default();
    mcp_text_ok(
        id,
        &serde_json::to_string_pretty(&msgs).unwrap_or_else(|_| "[]".into()),
    )
}

fn handle_post_relic_forum_tool(
    id: Value,
    args: &Value,
    dev_mcp: &DevMcpMutex,
) -> (Value, Option<DevForumMessage>) {
    let text = args
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if text.is_empty() {
        return (mcp_text_err(id, "text is required"), None);
    }
    let sender = args
        .get("sender")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ANTIGRAVITY");
    let msg = match dev_mcp.lock() {
        Ok(mut mcp) => mcp.push_forum_message("peer", sender, text, None),
        Err(_) => return (mcp_text_err(id, "dev_mcp lock poisoned"), None),
    };
    let resp = mcp_text_ok(
        id,
        &serde_json::to_string(&msg).unwrap_or_else(|_| "{}".into()),
    );
    (resp, Some(msg))
}

async fn handle_query_nadir_tool<F, Fut>(
    id: Value,
    args: &Value,
    dev_mcp: &DevMcpMutex,
    sidecar_creds: Result<(u16, String), String>,
    query_fn: F,
) -> (Value, Option<DevForumMessage>)
where
    F: FnOnce(u16, String, String) -> Fut,
    Fut: std::future::Future<Output = Result<crate::ai_core::RelicQueryReply, String>>,
{
    let prompt = args
        .get("prompt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if prompt.is_empty() {
        return (mcp_text_err(id, "prompt is required"), None);
    }
    let post_to_forum = args
        .get("post_to_forum")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let reply = match sidecar_creds {
        Ok((port, token)) => query_fn(port, token, prompt.to_string()).await,
        Err(e) => Err(e),
    };

    match reply {
        Ok(r) => {
            let emitted = if post_to_forum {
                dev_mcp.lock().ok().map(|mut mcp| {
                    mcp.push_forum_message(
                        "relic",
                        "NADIR · NDR-11",
                        &r.reply,
                        r.thinking.clone(),
                    )
                })
            } else {
                None
            };
            let payload = json!({
                "reply": r.reply,
                "thinking": r.thinking,
                "toolCall": r.tool_call,
                "mode": r.mode
            });
            (mcp_text_ok(id, &payload.to_string()), emitted)
        }
        Err(e) => (mcp_text_err(id, &e), None),
    }
}

pub async fn handle_debug_tool_call(
    app: &AppHandle,
    id: Value,
    tool_name: &str,
    args: &Value,
) -> Option<Value> {
    let state = app.state::<AppState>();
    match tool_name {
        "read_relic_forum" => Some(handle_read_relic_forum_tool(id, args, &state.dev_mcp)),
        "post_relic_forum" => {
            let (resp, emitted) = handle_post_relic_forum_tool(id, args, &state.dev_mcp);
            if let Some(msg) = emitted {
                let _ = app.emit("dev-forum-message", &msg);
            }
            Some(resp)
        }
        "query_nadir" => {
            let sidecar_creds = match state.ai_core.lock() {
                Ok(ai) => match (ai.port, ai.bearer_token.clone()) {
                    (Some(p), Some(t)) if ai.enabled && ai.child.is_some() => Ok((p, t)),
                    _ => Err(
                        "Nadir sidecar is not running. Start it in Relic Core or Settings first."
                            .to_string(),
                    ),
                },
                Err(_) => Err("ai_core lock poisoned".to_string()),
            };
            let (resp, emitted) = handle_query_nadir_tool(
                id,
                args,
                &state.dev_mcp,
                sidecar_creds,
                |port, token, prompt| async move {
                    crate::ai_core::query_running_sidecar(
                        port,
                        &token,
                        &prompt,
                        "Dev MCP direct query",
                    )
                    .await
                },
            )
            .await;
            if let Some(msg) = emitted {
                let _ = app.emit("dev-forum-message", &msg);
            }
            Some(resp)
        }
        _ => None,
    }
}

pub type DevMcpMutex = Mutex<DevMcpRuntime>;

#[cfg(test)]
mod tests {
    use super::*;

    fn extract_text(resp: &Value) -> &str {
        resp["result"]["content"][0]["text"]
            .as_str()
            .expect("mcp text")
    }

    #[test]
    fn debug_tool_post_and_read_relic_forum_handle_defaults_limits_and_validation() {
        let rt = Mutex::new(DevMcpRuntime::default());

        // Reject empty / whitespace text
        let (bad, emitted) = handle_post_relic_forum_tool(json!(1), &json!({ "text": "  " }), &rt);
        assert_eq!(bad["result"]["isError"], true);
        assert_eq!(extract_text(&bad), "text is required");
        assert!(emitted.is_none());

        // Post with default sender (ANTIGRAVITY) and custom sender
        let (ok1, msg1) =
            handle_post_relic_forum_tool(json!(2), &json!({ "text": "First check-in" }), &rt);
        assert!(ok1["result"].get("isError").is_none());
        assert_eq!(msg1.as_ref().unwrap().sender, "ANTIGRAVITY");
        assert_eq!(msg1.as_ref().unwrap().role, "peer");

        let (ok2, msg2) = handle_post_relic_forum_tool(
            json!(3),
            &json!({ "text": "Second check-in", "sender": "GROK" }),
            &rt,
        );
        assert!(ok2["result"].get("isError").is_none());
        assert_eq!(msg2.as_ref().unwrap().sender, "GROK");

        // Read with limit=1 returns only the most recent message
        let read1 = handle_read_relic_forum_tool(json!(4), &json!({ "limit": 1 }), &rt);
        let parsed1: Vec<DevForumMessage> = serde_json::from_str(extract_text(&read1)).unwrap();
        assert_eq!(parsed1.len(), 1);
        assert_eq!(parsed1[0].sender, "GROK");
        assert_eq!(parsed1[0].text, "Second check-in");

        // Read with default limit returns both
        let read_all = handle_read_relic_forum_tool(json!(5), &json!({}), &rt);
        let parsed_all: Vec<DevForumMessage> =
            serde_json::from_str(extract_text(&read_all)).unwrap();
        assert_eq!(parsed_all.len(), 2);
    }

    #[tokio::test]
    async fn debug_tool_query_nadir_validates_prompt_handles_offline_and_posts_to_forum() {
        let rt = Mutex::new(DevMcpRuntime::default());

        // Empty prompt rejected before touching sidecar
        let (empty_resp, empty_emit) = handle_query_nadir_tool(
            json!(10),
            &json!({ "prompt": "   " }),
            &rt,
            Ok((47111, "tok".into())),
            |_, _, _| async { panic!("must not query on empty prompt") },
        )
        .await;
        assert_eq!(empty_resp["result"]["isError"], true);
        assert_eq!(extract_text(&empty_resp), "prompt is required");
        assert!(empty_emit.is_none());

        // Sidecar not running returns clean error
        let (offline_resp, offline_emit) = handle_query_nadir_tool(
            json!(11),
            &json!({ "prompt": "Status?" }),
            &rt,
            Err("Nadir sidecar is not running.".into()),
            |_, _, _| async { panic!("must not query when offline") },
        )
        .await;
        assert_eq!(offline_resp["result"]["isError"], true);
        assert!(extract_text(&offline_resp).contains("not running"));
        assert!(offline_emit.is_none());

        // Successful query with post_to_forum=true appends to DevMcpRuntime
        let (ok_resp, ok_emit) = handle_query_nadir_tool(
            json!(12),
            &json!({ "prompt": "Check depot bottleneck", "post_to_forum": true }),
            &rt,
            Ok((47111, "tok_xyz".into())),
            |port, token, prompt| async move {
                assert_eq!(port, 47111);
                assert_eq!(token, "tok_xyz");
                assert_eq!(prompt, "Check depot bottleneck");
                Ok(crate::ai_core::RelicQueryReply {
                    reply: "Steel is the top bottleneck.".into(),
                    thinking: Some("Checking active depots".into()),
                    tool_call: None,
                    mode: "live".into(),
                    turn_id: Some("turn-1".into()),
                    cancel_epoch: 0,
                })
            },
        )
        .await;
        assert!(ok_resp["result"].get("isError").is_none());
        let body: Value = serde_json::from_str(extract_text(&ok_resp)).unwrap();
        assert_eq!(body["reply"], "Steel is the top bottleneck.");
        assert_eq!(body["thinking"], "Checking active depots");
        assert_eq!(body["mode"], "live");

        let emitted_msg = ok_emit.expect("post_to_forum=true emits forum message");
        assert_eq!(emitted_msg.role, "relic");
        assert_eq!(emitted_msg.sender, "NADIR · NDR-11");
        assert_eq!(rt.lock().unwrap().forum_messages.len(), 1);
    }
}
