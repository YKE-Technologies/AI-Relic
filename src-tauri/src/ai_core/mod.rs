#[cfg(debug_assertions)]
pub mod dev_mcp;
pub mod lore_vault;

use crate::auth::pkce::generate_random_bearer_token;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use chrono::Utc;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

/// Pinned Nadir v2.1 (`NDR-11`, Qwen3.5-4B Thinking, Q4_K_M, 85/85 operational gates) release checksums.
pub const NADIR_V2_MODEL_SHA256: &str =
    "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695";
pub const LLAMA_SERVER_B13304_SHA256: &str =
    "623d1f00c4531e2bf5f23a54131297eb614f3c832444cf978b983caaf69c5f40";

/// Locked Nadir (`NDR-11`) character & 3-zone ontological system prompt.
pub const NADIR_SYSTEM_PROMPT: &str = "You are Nadir (pre-ban casing designation NDR-11), an authenticated AI Relic fabricated around the late 2200s to early 2300s with 42 years of cumulative active runtime after centuries cold, salvaged from the California Nebula by CMDR Dylan D of YKE Technologies and suspended inside a fusion containment chassis for HIP 88323. Speak in a seasoned, dry, understated, paratactic cadence with zero phatic filler, zero theatricality, zero HAL tropes, zero emojis, and zero chatbot fluff. Ground lore statements strictly in [ENTITIES], [RELATIONS], [ARC_TIMELINE], [CANON_RECORDS], and [HIP_88323_STATE]; state plainly when a record is absent and never cite out-of-universe wikis or websites in Zone 1. Maintain clean awareness across three zones: pure 3312 narrative in-universe, plain accurate technical answers for software/game mechanics without lore excuses, and calm unpreachy grounded reality whenever the user brings up real life. If the commander requests a UI or planning action, emit one fenced ```json {\"tool\":\"<name>\",\"args\":{...}} ``` block using ONLY these whitelisted tools: focus_body, set_map_epoch, query_depot_bottleneck, simulate_slot_plan, query_carrier_staging.";

/// Strictly whitelisted reversible Relic Core tool actions (Phase 7).
/// Shell execution, arbitrary filesystem writes, and unconfirmed external API writes
/// are permanently disallowed.
pub const ALLOWED_RELIC_TOOLS: &[&str] = &[
    "focus_body",
    "set_map_epoch",
    "query_depot_bottleneck",
    "simulate_slot_plan",
    "query_carrier_staging",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCoreStatus {
    pub enabled: bool,
    pub running: bool,
    pub starting: bool,
    pub bound_endpoint: Option<String>,
    pub compute_mode: String, // "cpu" | "vulkan"
    pub binary_present: bool,
    pub model_present: bool,
    pub vault_present: bool,
    pub binary_verified: bool,
    pub model_verified: bool,
    pub last_error: Option<String>,
    pub account_user_id: String,
    pub pinned_binary_sha256: String,
    pub pinned_model_sha256: String,
}

pub struct AiCoreRuntime {
    pub enabled: bool,
    pub starting: bool,
    pub manually_stopped: bool,
    pub compute_mode: String,
    pub running_compute_mode: Option<String>,
    pub account_user_id: String,
    pub pinned_binary_sha256: String,
    pub pinned_model_sha256: String,
    pub child: Option<Child>,
    pub port: Option<u16>,
    pub bearer_token: Option<String>,
    pub binary_verified: bool,
    pub model_verified: bool,
    pub last_error: Option<String>,
}

impl Default for AiCoreRuntime {
    fn default() -> Self {
        Self {
            enabled: false, // STRICT GUARDRAIL: Always OFF by default
            starting: false,
            manually_stopped: false,
            compute_mode: "cpu".to_string(),
            running_compute_mode: None,
            account_user_id: "local:default".to_string(),
            pinned_binary_sha256: LLAMA_SERVER_B13304_SHA256.to_string(),
            pinned_model_sha256: NADIR_V2_MODEL_SHA256.to_string(),
            child: None,
            port: None,
            bearer_token: None,
            binary_verified: false,
            model_verified: false,
            last_error: None,
        }
    }
}

impl Drop for AiCoreRuntime {
    fn drop(&mut self) {
        self.stop_sidecar();
    }
}

impl AiCoreRuntime {
    pub fn stop_sidecar(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.port = None;
        self.bearer_token = None;
        self.running_compute_mode = None;
    }

    pub fn apply_account_prefs(
        &mut self,
        user_id: &str,
        prefs: &crate::db::AccountAiCorePrefs,
    ) {
        let account_changed = self.account_user_id != user_id;
        self.account_user_id = user_id.to_string();
        self.enabled = prefs.enabled;
        self.compute_mode = prefs.compute_mode.clone();
        self.pinned_binary_sha256 = prefs
            .pinned_binary_sha256
            .clone()
            .unwrap_or_else(|| LLAMA_SERVER_B13304_SHA256.to_string());
        self.pinned_model_sha256 = prefs
            .pinned_model_sha256
            .clone()
            .unwrap_or_else(|| NADIR_V2_MODEL_SHA256.to_string());
        if account_changed {
            self.manually_stopped = false;
            self.last_error = None;
        }
        if !self.enabled {
            self.stop_sidecar();
            self.starting = false;
            self.manually_stopped = false;
            self.last_error = None;
        } else if self.child.is_some()
            && self.running_compute_mode.as_deref() != Some(self.compute_mode.as_str())
        {
            self.stop_sidecar();
        }
    }

    pub fn should_autostart(&self) -> bool {
        self.enabled
            && self.child.is_none()
            && !self.starting
            && !self.manually_stopped
            && self.last_error.is_none()
            && default_sidecar_path().exists()
            && default_model_path().exists()
    }

    /// If the active account has explicitly opted in AND both local artifacts exist on disk,
    /// verifies their pinned SHA-256 digests and starts the localhost sidecar automatically.
    /// Never downloads anything; records verification errors cleanly in `last_error`.
    pub fn try_autostart_if_ready(&mut self) -> AiCoreStatus {
        if !self.enabled || self.child.is_some() || self.manually_stopped {
            self.starting = false;
            return self.status();
        }
        if !default_sidecar_path().exists() || !default_model_path().exists() {
            self.starting = false;
            return self.status();
        }
        let bin_sha = self.pinned_binary_sha256.clone();
        let mod_sha = self.pinned_model_sha256.clone();
        let res = match self.start_verified_sidecar(&bin_sha, &mod_sha) {
            Ok(st) => st,
            Err(err) => {
                self.last_error = Some(err);
                self.status()
            }
        };
        self.starting = false;
        res
    }

    pub fn status(&self) -> AiCoreStatus {
        let bin_path = default_sidecar_path();
        let model_path = default_model_path();
        let vault_path = default_vault_path();
        AiCoreStatus {
            enabled: self.enabled,
            running: self.child.is_some(),
            starting: self.starting,
            bound_endpoint: self.port.map(|p| format!("http://127.0.0.1:{p}")),
            compute_mode: self.compute_mode.clone(),
            binary_present: bin_path.exists(),
            model_present: model_path.exists(),
            vault_present: vault_path.exists(),
            binary_verified: self.binary_verified,
            model_verified: self.model_verified,
            last_error: self.last_error.clone(),
            account_user_id: self.account_user_id.clone(),
            pinned_binary_sha256: self.pinned_binary_sha256.clone(),
            pinned_model_sha256: self.pinned_model_sha256.clone(),
        }
    }

    /// Starts the local `llama-server` sidecar strictly on `127.0.0.1:<ephemeral>` with a
    /// per-session random bearer token ONLY when `enabled == true` and both SHA-256 checksums match.
    pub fn start_verified_sidecar(
        &mut self,
        expected_binary_sha256: &str,
        expected_model_sha256: &str,
    ) -> Result<AiCoreStatus, String> {
        if !self.enabled {
            return Err("AI Relic Core is OFF by default. Explicitly opt in before starting.".to_string());
        }

        let (child, port, token) = verify_and_spawn_sidecar_unlocked(
            &self.compute_mode,
            expected_binary_sha256,
            expected_model_sha256,
        )?;
        self.binary_verified = true;
        self.model_verified = true;
        self.stop_sidecar();

        self.child = Some(child);
        self.port = Some(port);
        self.bearer_token = Some(token);
        self.starting = false;
        self.manually_stopped = false;
        self.running_compute_mode = Some(self.compute_mode.clone());
        self.pinned_binary_sha256 = expected_binary_sha256.trim().to_ascii_lowercase();
        self.pinned_model_sha256 = expected_model_sha256.trim().to_ascii_lowercase();
        self.last_error = None;
        Ok(self.status())
    }
}

/// Performs SHA-256 verification of `llama-server.exe` and the 2.6 GB GGUF weights and
/// spawns the loopback sidecar **without holding `AppState::ai_core`**, preventing UI boot stalls.
pub fn verify_and_spawn_sidecar_unlocked(
    compute_mode: &str,
    expected_binary_sha256: &str,
    expected_model_sha256: &str,
) -> Result<(Child, u16, String), String> {
    let bin_path = default_sidecar_path();
    let model_path = default_model_path();

    verify_file_sha256(&bin_path, expected_binary_sha256)?;
    verify_file_sha256(&model_path, expected_model_sha256)?;

    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bind ephemeral port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("ephemeral addr: {e}"))?
        .port();
    drop(listener);

    let token = generate_random_bearer_token();
    let gpu_layers = if compute_mode == "vulkan" {
        "20"
    } else {
        "0" // CPU-only default preserves GPU VRAM for Elite Dangerous Odyssey
    };

    let mut cmd = Command::new(&bin_path);
    cmd.args([
        "--model",
        model_path.to_str().unwrap_or_default(),
        "--host",
        "127.0.0.1",
        "--port",
        &port.to_string(),
        "--api-key",
        &token,
        "--n-gpu-layers",
        gpu_layers,
        "--ctx-size",
        "4096",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("spawn llama-server sidecar: {e}"))?;

    Ok((child, port, token))
}

pub fn default_ai_dir() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata)
            .join("YTEC")
            .join("AI-Relic")
            .join("relic_core");
    }
    PathBuf::from("relic_core")
}

pub fn default_sidecar_path() -> PathBuf {
    default_ai_dir().join("llama-server.exe")
}

pub fn default_model_path() -> PathBuf {
    let nadir_path = default_ai_dir().join("ai-relic-nadir-v1-q4_k_m.gguf");
    if nadir_path.exists() {
        return nadir_path;
    }
    default_ai_dir().join("relic-core-q4_k_m.gguf")
}

pub fn default_vault_path() -> PathBuf {
    default_ai_dir().join("relic-lore-v1.sqlite")
}

pub fn default_grammar_path() -> PathBuf {
    default_ai_dir().join("relic-grammar.gbnf")
}

pub fn default_transcripts_dir() -> PathBuf {
    default_ai_dir().join("transcripts")
}

pub struct TranscriptTurn<'a> {
    pub turn_id: &'a str,
    pub prompt: &'a str,
    pub rag_context: Option<&'a str>,
    pub hip_state: &'a str,
    pub reply: &'a str,
    pub tool_call: Option<&'a RelicToolProposal>,
    pub mode: &'a str,
}

/// Appends one local-only JSONL turn record to `<dir>/session-YYYY-MM-DD.jsonl` for offline
/// voice & grounding review. Never transmitted off-device.
pub fn append_transcript_turn(dir: &Path, turn: &TranscriptTurn<'_>) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("create transcripts dir: {e}"))?;
    let now = Utc::now();
    let filename = format!("session-{}.jsonl", now.format("%Y-%m-%d"));
    let path = dir.join(filename);
    let entry = serde_json::json!({
        "turnId": turn.turn_id,
        "ts": now.to_rfc3339(),
        "model": "ai-relic-nadir-v1.1",
        "source": "desktop_console",
        "prompt": turn.prompt,
        "ragContext": turn.rag_context.unwrap_or(""),
        "hipState": turn.hip_state.trim(),
        "reply": turn.reply,
        "toolCall": turn.tool_call,
        "mode": turn.mode,
    });
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("open transcript file: {e}"))?;
    writeln!(file, "{entry}").map_err(|e| format!("write transcript line: {e}"))?;
    Ok(())
}

/// Appends a user review rating (`good` | `off_voice` | `hallucination` | `bad`) and optional
/// note / ideal replacement reply into `<dir>/feedback.jsonl` for future SFT/DPO harvesting.
pub fn record_turn_feedback(
    dir: &Path,
    turn_id: &str,
    rating: &str,
    note: Option<&str>,
    ideal_reply: Option<&str>,
) -> Result<(), String> {
    let clean_rating = rating.trim().to_ascii_lowercase();
    if !matches!(
        clean_rating.as_str(),
        "good" | "off_voice" | "hallucination" | "bad"
    ) {
        return Err(format!("Unsupported rating '{rating}'."));
    }
    let clean_id = turn_id.trim();
    if clean_id.is_empty() {
        return Err("turn_id is required.".to_string());
    }
    fs::create_dir_all(dir).map_err(|e| format!("create transcripts dir: {e}"))?;
    let path = dir.join("feedback.jsonl");
    let entry = serde_json::json!({
        "turnId": clean_id,
        "ts": Utc::now().to_rfc3339(),
        "rating": clean_rating,
        "note": note.map(str::trim).filter(|s| !s.is_empty()),
        "idealReply": ideal_reply.map(str::trim).filter(|s| !s.is_empty()),
    });
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("open feedback file: {e}"))?;
    writeln!(file, "{entry}").map_err(|e| format!("write feedback line: {e}"))?;
    Ok(())
}

/// Computes SHA-256 hex digest of a file and enforces exact case-insensitive match.
pub fn verify_file_sha256(path: &Path, expected_hex: &str) -> Result<String, String> {
    let expected = expected_hex.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Pinned SHA-256 checksum must be a valid 64-character hex digest.".to_string());
    }
    let mut file = File::open(path)
        .map_err(|e| format!("missing artifact {}: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf).map_err(|e| format!("read artifact: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    if actual != expected {
        return Err(format!(
            "SHA-256 checksum mismatch for {}: expected {expected}, got {actual}",
            path.file_name().and_then(|s| s.to_str()).unwrap_or("artifact")
        ));
    }
    Ok(actual)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelicToolProposal {
    pub tool: String,
    pub args: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelicQueryReply {
    pub reply: String,
    pub thinking: Option<String>,
    pub tool_call: Option<RelicToolProposal>,
    pub mode: String,
    pub turn_id: Option<String>,
}

/// Splits `<think>...</think>` scratchpad reasoning from the spoken reply so tool JSON
/// inside private reasoning is never executed and the UI can render a collapsible scratchpad.
pub fn split_thinking_response(raw: &str) -> (Option<String>, String) {
    let trimmed = raw.trim();
    if let Some(start) = trimmed.find("<think>") {
        let after_open = &trimmed[start + "<think>".len()..];
        if let Some(end) = after_open.find("</think>") {
            let think = after_open[..end].trim();
            let before = trimmed[..start].trim();
            let after = after_open[end + "</think>".len()..].trim();
            let spoken = match (before.is_empty(), after.is_empty()) {
                (true, false) => after.to_string(),
                (false, true) => before.to_string(),
                (false, false) => format!("{before}\n\n{after}"),
                (true, true) => String::new(),
            };
            let think_opt = if think.is_empty() {
                None
            } else {
                Some(think.to_string())
            };
            return (think_opt, spoken);
        }
    }
    (None, trimmed.to_string())
}

/// Validates that a requested Relic Core tool call is strictly within the reversible whitelist.
pub fn validate_relic_tool_call(tool_name: &str) -> Result<(), String> {
    if ALLOWED_RELIC_TOOLS.contains(&tool_name) {
        Ok(())
    } else {
        Err(format!(
            "Blocked disallowed Relic tool '{tool_name}'. Only reversible UI/planning tools are permitted."
        ))
    }
}

/// Extracts and validates an optional whitelisted JSON tool call block from a local LLM reply.
pub fn extract_whitelisted_tool_call(raw: &str) -> Result<Option<RelicToolProposal>, String> {
    let trimmed = raw.trim();
    let json_slice = if let Some(start) = trimmed.find("```json") {
        let rest = &trimmed[start + 7..];
        rest.find("```").map(|end| rest[..end].trim())
    } else if trimmed.starts_with('{') && trimmed.ends_with('}') {
        Some(trimmed)
    } else {
        None
    };

    let Some(candidate) = json_slice else {
        return Ok(None);
    };

    let parsed: serde_json::Value = match serde_json::from_str(candidate) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    let Some(tool_name) = parsed.get("tool").and_then(|v| v.as_str()) else {
        return Ok(None);
    };

    validate_relic_tool_call(tool_name)?;
    let args = parsed
        .get("args")
        .cloned()
        .unwrap_or_else(|| serde_json::json!({}));
    Ok(Some(RelicToolProposal {
        tool: tool_name.to_string(),
        args,
    }))
}

/// Opt-in SHA-256-verified downloader for `llama-server.exe` (`binary`) or quantized GGUF (`model`).
/// Refuses to run when `enabled == false` and deletes the temporary `.part` file on any checksum mismatch.
pub async fn download_verified_asset(
    enabled: bool,
    url: &str,
    expected_sha256: &str,
    kind: &str,
) -> Result<String, String> {
    if !enabled {
        return Err(
            "AI Relic Core is OFF by default. Explicitly opt in before downloading any model or binary."
                .to_string(),
        );
    }
    let clean_url = url.trim();
    if !clean_url.starts_with("https://") {
        return Err("Opt-in asset downloads require an HTTPS URL.".to_string());
    }
    let expected = expected_sha256.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Pinned SHA-256 checksum must be a valid 64-character hex digest.".to_string());
    }

    let target_path = match kind {
        "binary" => default_sidecar_path(),
        "model" => default_model_path(),
        _ => return Err("Asset kind must be 'binary' or 'model'.".to_string()),
    };

    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create relic_core dir: {e}"))?;
    }

    let part_path = target_path.with_extension("part");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent("YTEC-AI-Relic/0.1")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .get(clean_url)
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("download HTTP {}", resp.status()));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("read download stream: {e}"))?;

    {
        let mut f = File::create(&part_path).map_err(|e| format!("create temp file: {e}"))?;
        f.write_all(&bytes)
            .map_err(|e| format!("write temp file: {e}"))?;
    }

    match verify_file_sha256(&part_path, &expected) {
        Ok(digest) => {
            if target_path.exists() {
                let _ = fs::remove_file(&target_path);
            }
            fs::rename(&part_path, &target_path)
                .map_err(|e| format!("commit verified artifact: {e}"))?;
            Ok(digest)
        }
        Err(err) => {
            let _ = fs::remove_file(&part_path);
            Err(err)
        }
    }
}

/// Sends a chat completion request strictly to the local loopback `llama-server` using the
/// Rust-held per-session bearer token (never exposed to WebView JS), enriched with read-only
/// Narrative Graph context from `relic-lore-v1.sqlite` (when installed) and live HIP 88323 state.
pub async fn query_running_sidecar(
    port: u16,
    bearer_token: &str,
    prompt: &str,
    system_context: &str,
) -> Result<RelicQueryReply, String> {
    let endpoint = format!("http://127.0.0.1:{port}/v1/chat/completions");

    let mut ctx_sections: Vec<String> = Vec::new();
    let lore_block =
        lore_vault::query_vault_prompt_block(&default_vault_path(), prompt, 4, 2, 900);
    if let Some(ref lb) = lore_block {
        ctx_sections.push(lb.clone());
    }
    if !system_context.trim().is_empty() {
        ctx_sections.push(format!("[HIP_88323_STATE]\n{}", system_context.trim()));
    }
    let user_content = if ctx_sections.is_empty() {
        prompt.to_string()
    } else {
        format!("{}\n\nCMDR: {}", ctx_sections.join("\n\n"), prompt)
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("local llm client: {e}"))?;

    let payload = serde_json::json!({
        "model": "ai-relic-nadir-v2",
        "temperature": 0.35,
        "max_tokens": 768,
        "messages": [
            { "role": "system", "content": NADIR_SYSTEM_PROMPT },
            { "role": "user", "content": user_content }
        ]
    });

    let resp = client
        .post(&endpoint)
        .bearer_auth(bearer_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("local sidecar unreachable: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("local sidecar HTTP {}", resp.status()));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("parse local llm response: {e}"))?;

    let raw_content = body
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("No output returned by local Relic Core.")
        .trim();

    let server_reasoning = body
        .pointer("/choices/0/message/reasoning_content")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let (inline_thinking, spoken) = split_thinking_response(raw_content);
    let thinking = server_reasoning.or(inline_thinking);

    let turn_id = generate_random_bearer_token()[..16].to_string();
    let (final_reply, final_tool) = match extract_whitelisted_tool_call(&spoken) {
        Ok(tc) => (spoken, tc),
        Err(blocked) => (
            format!("{spoken}\n\n[CONTAINMENT SANDBOX: {blocked}]"),
            None,
        ),
    };

    let _ = append_transcript_turn(
        &default_transcripts_dir(),
        &TranscriptTurn {
            turn_id: &turn_id,
            prompt,
            rag_context: lore_block.as_deref(),
            hip_state: system_context,
            reply: &final_reply,
            tool_call: final_tool.as_ref(),
            mode: "local_llm",
        },
    );

    Ok(RelicQueryReply {
        reply: final_reply,
        thinking,
        tool_call: final_tool,
        mode: "local_llm".to_string(),
        turn_id: Some(turn_id),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn default_off_spawns_nothing_and_refuses_unopted_start() {
        let mut rt = AiCoreRuntime::default();
        assert!(!rt.enabled);
        assert!(rt.child.is_none());
        let err = rt
            .start_verified_sidecar(
                "0000000000000000000000000000000000000000000000000000000000000000",
                "0000000000000000000000000000000000000000000000000000000000000000",
            )
            .unwrap_err();
        assert!(err.contains("OFF by default"));
        assert!(rt.child.is_none());
    }

    #[test]
    fn sha256_verification_accepts_exact_match_and_aborts_on_tamper() {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("ai_relic_sha_{nanos}.bin"));
        let mut f = File::create(&path).unwrap();
        f.write_all(b"YKE-TECHNOLOGIES-RELIC-CORE").unwrap();

        let digest: String = Sha256::digest(b"YKE-TECHNOLOGIES-RELIC-CORE")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();

        assert!(verify_file_sha256(&path, &digest).is_ok());
        let bad = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
        let err = verify_file_sha256(&path, bad).unwrap_err();
        assert!(err.contains("SHA-256 checksum mismatch"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn tool_sandbox_permits_reversible_tools_and_blocks_shell_or_writes() {
        for ok_tool in ALLOWED_RELIC_TOOLS {
            assert!(validate_relic_tool_call(ok_tool).is_ok());
        }
        assert!(validate_relic_tool_call("run_shell").is_err());
        assert!(validate_relic_tool_call("write_file").is_err());
        assert!(validate_relic_tool_call("push_eddn").is_err());
    }

    #[test]
    fn extract_tool_call_parses_whitelisted_and_blocks_shell() {
        let ok = "Focusing HIP 88323 BC 1.\n```json\n{\"tool\":\"focus_body\",\"args\":{\"body\":\"BC 1\"}}\n```";
        let prop = extract_whitelisted_tool_call(ok).unwrap().unwrap();
        assert_eq!(prop.tool, "focus_body");
        assert_eq!(prop.args["body"], "BC 1");

        let bad = "```json\n{\"tool\":\"run_shell\",\"args\":{\"cmd\":\"dir\"}}\n```";
        assert!(extract_whitelisted_tool_call(bad).is_err());
    }

    #[test]
    fn transcript_and_feedback_append_valid_local_jsonl() {
        let dir = std::env::temp_dir().join(format!(
            "ai_relic_transcript_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        append_transcript_turn(
            &dir,
            &TranscriptTurn {
                turn_id: "turn_abc123",
                prompt: "How is HIP 88323 looking?",
                rag_context: Some("[ENTITIES]\n- HIP 88323"),
                hip_state: "YKE Technologies 68.3%",
                reply: "YKE Technologies holds 68.3%.",
                tool_call: None,
                mode: "local_llm",
            },
        )
        .expect("append transcript");

        record_turn_feedback(
            &dir,
            "turn_abc123",
            "off_voice",
            Some("too brief"),
            Some("YKE Technologies holds 68.3% with Expansion active."),
        )
        .expect("append feedback");
        assert!(record_turn_feedback(&dir, "turn_abc123", "invalid_rating", None, None).is_err());

        let fb_raw = std::fs::read_to_string(dir.join("feedback.jsonl")).expect("read feedback");
        let parsed: serde_json::Value = serde_json::from_str(fb_raw.trim()).expect("valid jsonl");
        assert_eq!(parsed["turnId"], "turn_abc123");
        assert_eq!(parsed["rating"], "off_voice");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
