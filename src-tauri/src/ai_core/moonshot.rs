//! Plan 34 — Nadir Moonshot Research Synthesis (in-app runtime pieces).
//!
//! - M34.1: optional cockpit-speed sidecar flags (n-gram speculative decoding, prefix-cache
//!   reuse). OFF by default; adoption is a benchmark decision, never assumed.
//! - M34.2: Sleep-Time Compute daemon support — idle gating on Plan 29's background-compute
//!   rule, verified `sleep_briefs` keyed by `state_hash`, `[SLEEP_BRIEF]` injection.
//! - M34.3: HippoRAG-style episodic graph memory — episodes linked to lore entities in
//!   `memory_graph_edges`, CPU Personalized PageRank seeded by prompt + flight + recent episodes.
//! - M34.4: journal-driven micro-LoRA router (deterministic per-request scales), adapter
//!   manifest with SHA-256 + base-model checksum + commander approval + rollback.
//!
//! Everything is local. Nothing runs while Nadir is disabled (Zero-AI Mode), and no adapter
//! is ever applied unless it is approved and its checksum matches.

use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::ai_core::domain_intel;
use crate::ai_core::resource_budget::{self, GameActivity};

pub const SLEEP_BRIEF_OPEN: &str = "[SLEEP_BRIEF]";
pub const SLEEP_BRIEF_CLOSE: &str = "[/SLEEP_BRIEF]";
pub const SLEEP_BRIEF_CHAR_BUDGET: usize = 700;
pub const SLEEP_BRIEF_TTL_HOURS: i64 = 12;
/// Minimum quiet time since the last commander query before a sleep pass may start.
pub const SLEEP_MIN_IDLE_SECS: u64 = 120;
pub const SLEEP_BRIEF_MAX_TOKENS: u32 = 220;
/// Hard wall-clock bound for one background generation.
pub const SLEEP_GENERATION_TIMEOUT_SECS: u64 = 60;
/// CPU time budget for associative graph recall (checked between PageRank iterations).
pub const GRAPH_RECALL_BUDGET_MS: u64 = 40;
pub const GRAPH_RECALL_LIMIT: usize = 3;

pub const SPECIALTIES: [&str; 5] = ["colony", "bgs", "lore", "flight", "tools"];
pub const ALLOWED_SPEC_TYPES: [&str; 3] = ["ngram-simple", "ngram-map-k", "ngram-mod"];

// ---------------------------------------------------------------------------
// Prefs (local JSON in relic_core, all OFF by default)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MoonshotPrefs {
    pub sleep_enabled: bool,
    pub speculative_enabled: bool,
    pub spec_type: String,
    pub prefix_cache_enabled: bool,
    pub lora_routing_enabled: bool,
    pub graph_memory_enabled: bool,
}

impl Default for MoonshotPrefs {
    fn default() -> Self {
        Self {
            sleep_enabled: false,
            speculative_enabled: false,
            spec_type: "ngram-simple".to_string(),
            prefix_cache_enabled: false,
            lora_routing_enabled: false,
            graph_memory_enabled: true,
        }
    }
}

pub fn normalize_spec_type(spec: &str) -> &'static str {
    let s = spec.trim().to_ascii_lowercase();
    ALLOWED_SPEC_TYPES
        .iter()
        .copied()
        .find(|t| *t == s)
        .unwrap_or("ngram-simple")
}

fn prefs_path() -> PathBuf {
    crate::ai_core::default_ai_dir().join("nadir-moonshot-prefs.json")
}

pub fn load_prefs() -> MoonshotPrefs {
    let mut prefs: MoonshotPrefs = fs::read_to_string(prefs_path())
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    prefs.spec_type = normalize_spec_type(&prefs.spec_type).to_string();
    prefs
}

pub fn save_prefs(prefs: &MoonshotPrefs) -> Result<MoonshotPrefs, String> {
    let mut clean = prefs.clone();
    clean.spec_type = normalize_spec_type(&clean.spec_type).to_string();
    let path = prefs_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create relic_core dir: {e}"))?;
    }
    let raw = serde_json::to_string_pretty(&clean).map_err(|e| format!("serialize moonshot prefs: {e}"))?;
    fs::write(&path, raw).map_err(|e| format!("write moonshot prefs: {e}"))?;
    Ok(clean)
}

// ---------------------------------------------------------------------------
// Commander activity / preemption
// ---------------------------------------------------------------------------

static COMMANDER_EPOCH: AtomicU64 = AtomicU64::new(0);
static SLEEP_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

fn last_commander_query() -> &'static Mutex<Option<Instant>> {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    &LAST
}

/// Called at the start of every commander query. Bumps the epoch so an in-flight sleep
/// generation notices and drops its request (preemption), and resets the idle clock.
pub fn note_commander_query() {
    COMMANDER_EPOCH.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut last) = last_commander_query().lock() {
        *last = Some(Instant::now());
    }
}

pub fn commander_epoch() -> u64 {
    COMMANDER_EPOCH.load(Ordering::SeqCst)
}

pub fn seconds_since_commander_query() -> Option<u64> {
    last_commander_query()
        .lock()
        .ok()
        .and_then(|l| *l)
        .map(|t| t.elapsed().as_secs())
}

pub fn sleep_generation_in_flight() -> bool {
    SLEEP_IN_FLIGHT.load(Ordering::SeqCst)
}

// ---------------------------------------------------------------------------
// Schema (extends Plan 33's nadir-memory.sqlite; local only)
// ---------------------------------------------------------------------------

pub fn ensure_moonshot_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS sleep_briefs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL,
            state_hash TEXT NOT NULL,
            topic TEXT NOT NULL,
            content TEXT NOT NULL,
            verified INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'deterministic'
        );
        CREATE INDEX IF NOT EXISTS idx_sleep_briefs_state ON sleep_briefs(state_hash);
        CREATE TABLE IF NOT EXISTS memory_graph_nodes (
            node_id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            label TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memory_graph_edges (
            src TEXT NOT NULL,
            dst TEXT NOT NULL,
            kind TEXT NOT NULL,
            weight REAL NOT NULL DEFAULT 1.0,
            PRIMARY KEY (src, dst, kind)
        );
        CREATE TABLE IF NOT EXISTS moonshot_router_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL,
            specialty TEXT NOT NULL,
            intent TEXT NOT NULL,
            scales_json TEXT NOT NULL,
            applied INTEGER NOT NULL DEFAULT 0
        );",
    )
    .map_err(|e| format!("init moonshot schema: {e}"))
}

pub fn open_store() -> Result<Connection, String> {
    let conn = domain_intel::open_memory(&domain_intel::default_memory_path())?;
    ensure_moonshot_schema(&conn)?;
    Ok(conn)
}

fn meta_get(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM memory_meta WHERE key = ?1", [key], |r| r.get(0))
        .ok()
}

fn meta_set(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO memory_meta(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map(|_| ())
    .map_err(|e| format!("write moonshot meta: {e}"))
}

pub fn sha256_hex(text: &str) -> String {
    let mut h = Sha256::new();
    h.update(text.as_bytes());
    format!("{:x}", h.finalize())
}

/// Removes the live [FLIGHT] block so briefs are keyed by colony/system state, not by the
/// ship position that changes every second.
pub fn strip_flight_block(context: &str) -> String {
    let Some(start) = context.find("[FLIGHT]") else {
        return context.to_string();
    };
    let rest = &context[start + "[FLIGHT]".len()..];
    // The flight block ends at the next blank line or the next bracketed section header.
    let mut end_rel = rest.len();
    if let Some(p) = rest.find("\n\n") {
        end_rel = p;
    }
    let tail = &rest[end_rel..];
    format!("{}{}", &context[..start], tail.trim_start())
}

/// Stable hash of the colony/system state a brief was written for.
pub fn state_hash_for_context(system_context: &str) -> String {
    let (without_calc, calc) = domain_intel::split_calc_block(system_context);
    let base = strip_flight_block(&without_calc);
    let mut joined = base.split_whitespace().collect::<Vec<_>>().join(" ");
    if let Some(c) = calc {
        joined.push('\n');
        joined.push_str(&c.split_whitespace().collect::<Vec<_>>().join(" "));
    }
    sha256_hex(&joined)[..16].to_string()
}

// ---------------------------------------------------------------------------
// M34.2 — sleep briefs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SleepBrief {
    pub id: i64,
    pub ts: String,
    pub state_hash: String,
    pub topic: String,
    pub content: String,
    pub verified: bool,
    pub expires_at: String,
    pub source: String,
}

#[derive(Debug, Clone, Default)]
pub struct LastStateSnapshot {
    pub state_hash: String,
    pub calc_block: Option<String>,
    pub state_excerpt: String,
}

fn snapshot_slot() -> &'static Mutex<Option<LastStateSnapshot>> {
    static SNAP: Mutex<Option<LastStateSnapshot>> = Mutex::new(None);
    &SNAP
}

pub fn last_snapshot() -> Option<LastStateSnapshot> {
    snapshot_slot().lock().ok().and_then(|s| s.clone())
}

/// Records the latest commander state so the idle daemon knows what to brief on, and
/// expires briefs written for a different state (stale-brief guard).
pub fn record_state_snapshot(system_context: &str) {
    let (without_calc, calc) = domain_intel::split_calc_block(system_context);
    let hash = state_hash_for_context(system_context);
    let excerpt: String = strip_flight_block(&without_calc).chars().take(1800).collect();
    let changed = match snapshot_slot().lock() {
        Ok(mut slot) => {
            let changed = slot.as_ref().map(|s| s.state_hash != hash).unwrap_or(true);
            *slot = Some(LastStateSnapshot {
                state_hash: hash.clone(),
                calc_block: calc,
                state_excerpt: excerpt,
            });
            changed
        }
        Err(_) => false,
    };
    if changed {
        if let Ok(conn) = open_store() {
            let _ = expire_briefs_not_matching(&conn, &hash);
        }
    }
}

pub fn expire_briefs_not_matching(conn: &Connection, state_hash: &str) -> Result<usize, String> {
    conn.execute(
        "UPDATE sleep_briefs SET expires_at = ?1 WHERE state_hash <> ?2 AND expires_at > ?1",
        params![chrono::Utc::now().to_rfc3339(), state_hash],
    )
    .map_err(|e| format!("expire sleep briefs: {e}"))
}

fn numbers_in(text: &str) -> Vec<i64> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let chars: Vec<char> = text.chars().collect();
    for (i, ch) in chars.iter().enumerate() {
        if ch.is_ascii_digit() {
            cur.push(*ch);
        } else if *ch == ',' && !cur.is_empty() && chars.get(i + 1).map(|c| c.is_ascii_digit()).unwrap_or(false) {
            // thousands separator
        } else if !cur.is_empty() {
            if let Ok(v) = cur.parse::<i64>() {
                out.push(v);
            }
            cur.clear();
        }
    }
    if !cur.is_empty() {
        if let Ok(v) = cur.parse::<i64>() {
            out.push(v);
        }
    }
    out
}

/// A brief is verified only when every numeric claim agrees with [CALC]. Without a [CALC]
/// block, a brief that states any figure is rejected (nothing can vouch for it).
pub fn verify_brief(content: &str, calc_block: Option<&str>) -> Result<(), String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("empty brief".to_string());
    }
    if trimmed.chars().count() > 2400 {
        return Err("brief too long".to_string());
    }
    match calc_block {
        Some(cb) if !domain_intel::parse_calc_claims(cb).is_empty() => {
            let check = domain_intel::check_reply_against_calc(trimmed, cb);
            if check.mismatches.is_empty() {
                Ok(())
            } else {
                Err(format!("numeric mismatch: {}", check.mismatches.join("; ")))
            }
        }
        _ => {
            if numbers_in(trimmed).is_empty() {
                Ok(())
            } else {
                Err("brief states figures but no [CALC] block can verify them".to_string())
            }
        }
    }
}

/// Deterministic brief built straight from the verified [CALC] figures (no model call).
pub fn deterministic_brief_from_calc(calc_block: &str) -> Option<String> {
    let claims = domain_intel::parse_calc_claims(calc_block);
    if claims.is_empty() {
        return None;
    }
    let mut lines = vec!["Verified colony figures the commander is likely to ask about:".to_string()];
    for c in claims.iter().take(8) {
        lines.push(format!("- {}: {}", c.name, c.value));
    }
    Some(lines.join("\n"))
}

pub fn insert_sleep_brief(
    conn: &Connection,
    state_hash: &str,
    topic: &str,
    content: &str,
    calc_block: Option<&str>,
    source: &str,
) -> Result<SleepBrief, String> {
    verify_brief(content, calc_block)?;
    let now = chrono::Utc::now();
    let expires = now + chrono::Duration::hours(SLEEP_BRIEF_TTL_HOURS);
    let clean = content.trim();
    conn.execute(
        "INSERT INTO sleep_briefs(ts, state_hash, topic, content, verified, expires_at, source) VALUES(?1, ?2, ?3, ?4, 1, ?5, ?6)",
        params![now.to_rfc3339(), state_hash, topic, clean, expires.to_rfc3339(), source],
    )
    .map_err(|e| format!("insert sleep brief: {e}"))?;
    let id = conn.last_insert_rowid();
    // Keep the table small.
    let _ = conn.execute(
        "DELETE FROM sleep_briefs WHERE id NOT IN (SELECT id FROM sleep_briefs ORDER BY id DESC LIMIT 60)",
        [],
    );
    Ok(SleepBrief {
        id,
        ts: now.to_rfc3339(),
        state_hash: state_hash.to_string(),
        topic: topic.to_string(),
        content: clean.to_string(),
        verified: true,
        expires_at: expires.to_rfc3339(),
        source: source.to_string(),
    })
}

fn row_to_brief(r: &rusqlite::Row<'_>) -> rusqlite::Result<SleepBrief> {
    Ok(SleepBrief {
        id: r.get(0)?,
        ts: r.get(1)?,
        state_hash: r.get(2)?,
        topic: r.get(3)?,
        content: r.get(4)?,
        verified: r.get::<_, i64>(5)? != 0,
        expires_at: r.get(6)?,
        source: r.get(7)?,
    })
}

pub fn list_sleep_briefs(conn: &Connection) -> Result<Vec<SleepBrief>, String> {
    let mut stmt = conn
        .prepare("SELECT id, ts, state_hash, topic, content, verified, expires_at, source FROM sleep_briefs ORDER BY id DESC LIMIT 60")
        .map_err(|e| format!("list sleep briefs: {e}"))?;
    let rows = stmt.query_map([], row_to_brief).map_err(|e| format!("list sleep briefs: {e}"))?;
    Ok(rows.flatten().collect())
}

pub fn clear_sleep_briefs(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM sleep_briefs", [])
        .map(|_| ())
        .map_err(|e| format!("clear sleep briefs: {e}"))
}

/// Fresh, verified briefs for the current state.
pub fn fresh_briefs_for_state(conn: &Connection, state_hash: &str, limit: usize) -> Vec<SleepBrief> {
    let now = chrono::Utc::now().to_rfc3339();
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, ts, state_hash, topic, content, verified, expires_at, source FROM sleep_briefs
         WHERE state_hash = ?1 AND verified = 1 AND expires_at > ?2 ORDER BY id DESC LIMIT ?3",
    ) {
        if let Ok(rows) = stmt.query_map(params![state_hash, now, limit as i64], row_to_brief) {
            out.extend(rows.flatten());
        }
    }
    out
}

pub fn format_sleep_brief_block(briefs: &[SleepBrief]) -> Option<String> {
    if briefs.is_empty() {
        return None;
    }
    let mut block = String::from(SLEEP_BRIEF_OPEN);
    block.push_str("\nNotes Nadir prepared while idle. Figures below were checked against the calculator; the live [CALC] block wins on any conflict.");
    for b in briefs.iter().take(2) {
        block.push_str(&format!("\n({}) {}", b.topic, b.content.replace('\n', " ")));
    }
    block.push('\n');
    block.push_str(SLEEP_BRIEF_CLOSE);
    Some(domain_intel::truncate_chars(&block, SLEEP_BRIEF_CHAR_BUDGET))
}

/// Injection for a live query. None unless sleep-time compute is enabled and a fresh,
/// verified brief exists for exactly this state.
pub fn sleep_brief_block_for_context(system_context: &str) -> Option<String> {
    if !load_prefs().sleep_enabled {
        return None;
    }
    let conn = open_store().ok()?;
    let hash = state_hash_for_context(system_context);
    format_sleep_brief_block(&fresh_briefs_for_state(&conn, &hash, 2))
}

#[derive(Debug, Clone, PartialEq)]
pub struct SleepGateInput {
    pub nadir_enabled: bool,
    pub sleep_enabled: bool,
    pub background_allowed: bool,
    pub sidecar_running: bool,
    pub commander_queries_in_flight: u32,
    pub seconds_since_commander_query: Option<u64>,
    pub sleep_already_running: bool,
}

/// Pure gate: a sleep pass runs only when every condition holds.
pub fn sleep_pass_allowed(g: &SleepGateInput) -> Result<(), &'static str> {
    if !g.nadir_enabled {
        return Err("Nadir is disabled (Zero-AI Mode).");
    }
    if !g.sleep_enabled {
        return Err("Sleep-time compute is off.");
    }
    if !g.background_allowed {
        return Err("Plan 29 background budget does not allow work now (game active, combat, or memory pressure).");
    }
    if !g.sidecar_running {
        return Err("Sidecar is not running; sleep-time compute never starts it.");
    }
    if g.commander_queries_in_flight > 0 {
        return Err("A commander request is in flight.");
    }
    if let Some(s) = g.seconds_since_commander_query {
        if s < SLEEP_MIN_IDLE_SECS {
            return Err("Commander was active recently.");
        }
    }
    if g.sleep_already_running {
        return Err("A sleep pass is already running.");
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SleepDaemonStatus {
    pub last_tick_at: Option<String>,
    pub last_result: String,
    pub passes_completed: u64,
    pub briefs_written: u64,
    pub briefs_rejected: u64,
    pub preemptions: u64,
}

fn daemon_status() -> &'static Mutex<SleepDaemonStatus> {
    static S: Mutex<SleepDaemonStatus> = Mutex::new(SleepDaemonStatus {
        last_tick_at: None,
        last_result: String::new(),
        passes_completed: 0,
        briefs_written: 0,
        briefs_rejected: 0,
        preemptions: 0,
    });
    &S
}

pub fn sleep_daemon_status() -> SleepDaemonStatus {
    daemon_status().lock().map(|s| s.clone()).unwrap_or_default()
}

fn note_daemon_result(result: &str) {
    if let Ok(mut s) = daemon_status().lock() {
        s.last_tick_at = Some(chrono::Utc::now().to_rfc3339());
        s.last_result = result.to_string();
    }
}

pub fn sleep_brief_prompt(snapshot: &LastStateSnapshot) -> String {
    let mut p = String::from(
        "Idle preparation. From the colony state below, anticipate up to three questions the commander is likely to ask next and write one short factual note for each. Use only figures that appear in the state or [CALC]; do not invent numbers. Do not call tools. Keep it under 120 words.\n\n",
    );
    p.push_str(&snapshot.state_excerpt);
    if let Some(ref c) = snapshot.calc_block {
        p.push_str("\n\n");
        p.push_str(c);
    }
    p
}

async fn generate_sleep_brief(
    port: u16,
    token: &str,
    snapshot: &LastStateSnapshot,
    start_epoch: u64,
) -> Result<String, String> {
    let endpoint = format!("http://127.0.0.1:{port}/v1/chat/completions");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(SLEEP_GENERATION_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("sleep client: {e}"))?;
    let payload = serde_json::json!({
        "model": "ai-relic-nadir-v2",
        "temperature": 0.2,
        "max_tokens": SLEEP_BRIEF_MAX_TOKENS,
        "messages": [
            {"role": "system", "content": crate::ai_core::NADIR_SYSTEM_PROMPT},
            {"role": "user", "content": sleep_brief_prompt(snapshot)}
        ]
    });
    let request = async {
        let resp = client
            .post(&endpoint)
            .bearer_auth(token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("sleep sidecar unreachable: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("sleep sidecar HTTP {}", resp.status()));
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| format!("parse sleep reply: {e}"))?;
        Ok(body
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string())
    };
    tokio::pin!(request);
    let deadline = Instant::now() + Duration::from_secs(SLEEP_GENERATION_TIMEOUT_SECS);
    loop {
        tokio::select! {
            biased;
            res = &mut request => {
                let raw = res?;
                let (_, spoken) = crate::ai_core::split_thinking_response(raw.trim());
                return Ok(crate::ai_core::strip_tool_json_block(&spoken).trim().to_string());
            }
            _ = tokio::time::sleep(Duration::from_millis(250)) => {
                if commander_epoch() != start_epoch {
                    return Err("preempted".to_string());
                }
                if Instant::now() >= deadline {
                    return Err("sleep generation timed out".to_string());
                }
            }
        }
    }
}

/// One daemon tick. `gate` is evaluated by the caller (lib.rs) from live runtime state;
/// this function adds the snapshot/idle checks, runs graph consolidation, writes a
/// deterministic verified brief, and (when the sidecar is free) asks Nadir for a brief.
pub async fn run_sleep_tick(gate: SleepGateInput, port: Option<u16>, token: Option<String>) {
    if let Err(reason) = sleep_pass_allowed(&gate) {
        note_daemon_result(reason);
        return;
    }
    let Some(snapshot) = last_snapshot() else {
        note_daemon_result("No commander state seen yet; nothing to brief on.");
        return;
    };
    let Ok(conn) = open_store() else {
        note_daemon_result("Could not open nadir-memory.sqlite.");
        return;
    };
    // Sleep → memory: consolidate the associative graph (CPU only).
    let _ = consolidate_memory_graph(&conn);
    drop(conn);

    let start_epoch = commander_epoch();
    SLEEP_IN_FLIGHT.store(true, Ordering::SeqCst);

    let mut wrote = 0u64;
    let mut rejected = 0u64;
    let mut result;

    // Deterministic brief from [CALC] — verified by construction, no model time used.
    if let Some(ref calc) = snapshot.calc_block {
        if let Some(brief) = deterministic_brief_from_calc(calc) {
            if let Ok(conn) = open_store() {
                let exists = fresh_briefs_for_state(&conn, &snapshot.state_hash, 10)
                    .iter()
                    .any(|b| b.source == "deterministic");
                if !exists && insert_sleep_brief(&conn, &snapshot.state_hash, "colony figures", &brief, Some(calc), "deterministic").is_ok() {
                    wrote += 1;
                }
            }
        }
    }

    let already_has_model_brief = open_store()
        .ok()
        .map(|c| fresh_briefs_for_state(&c, &snapshot.state_hash, 10).iter().any(|b| b.source == "nadir"))
        .unwrap_or(false);

    if already_has_model_brief {
        result = "Fresh briefs already exist for this state.".to_string();
    } else if let (Some(p), Some(t)) = (port, token) {
        match generate_sleep_brief(p, &t, &snapshot, start_epoch).await {
            Ok(text) => {
                if commander_epoch() != start_epoch {
                    result = "Discarded: commander request arrived.".to_string();
                } else if let Ok(conn) = open_store() {
                    match insert_sleep_brief(&conn, &snapshot.state_hash, "anticipated questions", &text, snapshot.calc_block.as_deref(), "nadir") {
                        Ok(_) => {
                            wrote += 1;
                            result = "Wrote a verified Nadir brief.".to_string();
                        }
                        Err(e) => {
                            rejected += 1;
                            result = format!("Rejected Nadir brief ({e}).");
                        }
                    }
                } else {
                    result = "Could not open memory store.".to_string();
                }
            }
            Err(e) if e == "preempted" => {
                if let Ok(mut s) = daemon_status().lock() {
                    s.preemptions += 1;
                }
                result = "Preempted by a commander request.".to_string();
            }
            Err(e) => result = format!("Sleep generation failed: {e}"),
        }
    } else {
        result = "Sidecar endpoint unavailable.".to_string();
    }
    SLEEP_IN_FLIGHT.store(false, Ordering::SeqCst);
    if let Ok(mut s) = daemon_status().lock() {
        s.last_tick_at = Some(chrono::Utc::now().to_rfc3339());
        s.passes_completed += 1;
        s.briefs_written += wrote;
        s.briefs_rejected += rejected;
        if wrote > 0 && result.starts_with("Fresh") {
            result = format!("{result} Added {wrote} deterministic brief(s).");
        }
        s.last_result = result;
    }
}

// ---------------------------------------------------------------------------
// M34.3 — HippoRAG-style episodic graph memory
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct LoreNode {
    pub entity_id: String,
    pub name: String,
    pub kind: String,
}

fn open_vault_ro() -> Option<Connection> {
    Connection::open_with_flags(
        crate::ai_core::default_vault_path(),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .ok()
}

pub fn load_lore_nodes(vault: &Connection) -> Vec<LoreNode> {
    let mut out = Vec::new();
    if let Ok(mut stmt) = vault.prepare("SELECT entity_id, canonical_name, entity_kind FROM lore_entities") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok(LoreNode {
                entity_id: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
            })
        }) {
            out.extend(rows.flatten());
        }
    }
    out
}

pub fn load_lore_aliases(vault: &Connection) -> Vec<(String, String)> {
    let mut out = Vec::new();
    if let Ok(mut stmt) = vault.prepare("SELECT alias_lower, entity_id FROM lore_entity_aliases") {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
            out.extend(rows.flatten());
        }
    }
    out
}

pub fn load_lore_edges(vault: &Connection) -> Vec<(String, String, f64)> {
    let mut out = Vec::new();
    if let Ok(mut stmt) = vault.prepare("SELECT src_id, dst_id, weight FROM lore_edges") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?))
        }) {
            out.extend(rows.flatten());
        }
    }
    out
}

fn contains_phrase(haystack_lower: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return false;
    }
    let mut from = 0;
    while let Some(pos) = haystack_lower[from..].find(needle_lower) {
        let start = from + pos;
        let end = start + needle_lower.len();
        let before_ok = haystack_lower[..start]
            .chars()
            .next_back()
            .map(|c| !c.is_alphanumeric())
            .unwrap_or(true);
        let after_ok = haystack_lower[end..]
            .chars()
            .next()
            .map(|c| !c.is_alphanumeric())
            .unwrap_or(true);
        if before_ok && after_ok {
            return true;
        }
        from = start + needle_lower.len().max(1);
        if from >= haystack_lower.len() {
            break;
        }
    }
    false
}

/// Links each episode to lore entities whose canonical name or alias (4+ chars) it mentions.
pub fn link_episodes(
    episodes: &[(i64, String)],
    nodes: &[LoreNode],
    aliases: &[(String, String)],
) -> Vec<(String, String)> {
    let mut names: Vec<(String, String)> = nodes
        .iter()
        .map(|n| (n.name.to_lowercase(), n.entity_id.clone()))
        .collect();
    names.extend(aliases.iter().map(|(a, id)| (a.to_lowercase(), id.clone())));
    names.retain(|(n, _)| n.chars().count() >= 4);
    let mut links = Vec::new();
    for (id, summary) in episodes {
        let low = summary.to_lowercase();
        let mut seen: HashSet<String> = HashSet::new();
        for (name, entity) in &names {
            if contains_phrase(&low, name) && seen.insert(entity.clone()) {
                links.push((format!("ep:{id}"), format!("lore:{entity}")));
            }
        }
    }
    links
}

/// Rebuilds episode→lore links and caches lore nodes/edges into memory_graph_*.
pub fn consolidate_memory_graph(conn: &Connection) -> Result<usize, String> {
    ensure_moonshot_schema(conn)?;
    let episodes = domain_intel::list_episodes(conn)?;
    let vault = open_vault_ro();
    let (nodes, aliases, lore_edges) = match vault.as_ref() {
        Some(v) => (load_lore_nodes(v), load_lore_aliases(v), load_lore_edges(v)),
        None => (Vec::new(), Vec::new(), Vec::new()),
    };
    let eps: Vec<(i64, String)> = episodes.iter().map(|e| (e.id, e.summary.clone())).collect();
    let links = link_episodes(&eps, &nodes, &aliases);
    conn.execute_batch("BEGIN; DELETE FROM memory_graph_edges; DELETE FROM memory_graph_nodes;")
        .map_err(|e| format!("reset graph: {e}"))?;
    let result = (|| -> Result<(), String> {
        for n in &nodes {
            conn.execute(
                "INSERT OR REPLACE INTO memory_graph_nodes(node_id, kind, label) VALUES(?1, ?2, ?3)",
                params![format!("lore:{}", n.entity_id), n.kind, n.name],
            )
            .map_err(|e| format!("graph node: {e}"))?;
        }
        for e in &episodes {
            conn.execute(
                "INSERT OR REPLACE INTO memory_graph_nodes(node_id, kind, label) VALUES(?1, 'episode', ?2)",
                params![format!("ep:{}", e.id), e.summary.chars().take(80).collect::<String>()],
            )
            .map_err(|e| format!("graph node: {e}"))?;
        }
        for (s, d, w) in &lore_edges {
            conn.execute(
                "INSERT OR REPLACE INTO memory_graph_edges(src, dst, kind, weight) VALUES(?1, ?2, 'lore', ?3)",
                params![format!("lore:{s}"), format!("lore:{d}"), w.max(0.05)],
            )
            .map_err(|e| format!("graph edge: {e}"))?;
        }
        for (s, d) in &links {
            conn.execute(
                "INSERT OR REPLACE INTO memory_graph_edges(src, dst, kind, weight) VALUES(?1, ?2, 'mentions', 1.0)",
                params![s, d],
            )
            .map_err(|e| format!("graph edge: {e}"))?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => {
            conn.execute_batch("COMMIT;").map_err(|e| format!("commit graph: {e}"))?;
            meta_set(conn, "graph_consolidated_at", &chrono::Utc::now().to_rfc3339())?;
            Ok(links.len())
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(e)
        }
    }
}

pub struct Graph {
    pub ids: Vec<String>,
    pub index: HashMap<String, usize>,
    pub adj: Vec<Vec<(usize, f64)>>,
}

impl Graph {
    pub fn new() -> Self {
        Self { ids: Vec::new(), index: HashMap::new(), adj: Vec::new() }
    }
    pub fn node(&mut self, id: &str) -> usize {
        if let Some(&i) = self.index.get(id) {
            return i;
        }
        let i = self.ids.len();
        self.ids.push(id.to_string());
        self.index.insert(id.to_string(), i);
        self.adj.push(Vec::new());
        i
    }
    /// Undirected edge (HippoRAG treats the memory graph as undirected for diffusion).
    pub fn edge(&mut self, a: &str, b: &str, w: f64) {
        let ia = self.node(a);
        let ib = self.node(b);
        if ia == ib {
            return;
        }
        self.adj[ia].push((ib, w));
        self.adj[ib].push((ia, w));
    }
}

pub fn load_graph(conn: &Connection) -> Graph {
    let mut g = Graph::new();
    if let Ok(mut stmt) = conn.prepare("SELECT node_id FROM memory_graph_nodes") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for id in rows.flatten() {
                g.node(&id);
            }
        }
    }
    if let Ok(mut stmt) = conn.prepare("SELECT src, dst, weight FROM memory_graph_edges") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?))
        }) {
            for (s, d, w) in rows.flatten() {
                g.edge(&s, &d, w);
            }
        }
    }
    g
}

/// Personalized PageRank by power iteration. `personalization` maps node index → seed mass.
/// Stops early when the time budget is spent. Returns the score per node.
pub fn personalized_pagerank(
    g: &Graph,
    personalization: &HashMap<usize, f64>,
    damping: f64,
    max_iterations: usize,
    budget: Duration,
) -> Vec<f64> {
    let n = g.ids.len();
    if n == 0 {
        return Vec::new();
    }
    let mut p = vec![0.0f64; n];
    let total: f64 = personalization.values().filter(|v| **v > 0.0).sum();
    if total <= 0.0 {
        p.iter_mut().for_each(|v| *v = 1.0 / n as f64);
    } else {
        for (i, v) in personalization {
            if *i < n && *v > 0.0 {
                p[*i] = *v / total;
            }
        }
    }
    let out_w: Vec<f64> = g.adj.iter().map(|nbrs| nbrs.iter().map(|(_, w)| *w).sum()).collect();
    let start = Instant::now();
    let mut r = p.clone();
    for _ in 0..max_iterations {
        let mut next = vec![0.0f64; n];
        let mut dangling = 0.0;
        for i in 0..n {
            if r[i] == 0.0 {
                continue;
            }
            if out_w[i] <= 0.0 {
                dangling += r[i];
                continue;
            }
            for (j, w) in &g.adj[i] {
                next[*j] += damping * r[i] * (*w / out_w[i]);
            }
        }
        for i in 0..n {
            next[i] += (1.0 - damping) * p[i] + damping * dangling * p[i];
        }
        let delta: f64 = next.iter().zip(r.iter()).map(|(a, b)| (a - b).abs()).sum();
        r = next;
        if delta < 1e-9 || start.elapsed() > budget {
            break;
        }
    }
    r
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphRecallHit {
    pub episode_id: i64,
    pub score: f64,
    pub summary: String,
    pub ts: String,
    pub kind: String,
}

#[allow(dead_code)]
fn query_terms(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if ch.is_alphanumeric() {
            cur.extend(ch.to_lowercase());
        } else if !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out.retain(|t| t.chars().count() >= 4);
    out.truncate(40);
    out
}

/// Associative recall: seed PPR with lore nodes named in the prompt / flight block, episodes
/// matching the prompt by FTS, and the most recent episodes; return top episode nodes.
pub fn associative_recall(
    conn: &Connection,
    prompt: &str,
    flight_context: &str,
    limit: usize,
) -> Vec<GraphRecallHit> {
    let g = load_graph(conn);
    if g.ids.is_empty() {
        return Vec::new();
    }
    let mut seed: HashMap<usize, f64> = HashMap::new();
    let mut text = prompt.to_lowercase();
    text.push(' ');
    text.push_str(&flight_context.to_lowercase());
    if let Ok(mut stmt) = conn.prepare("SELECT node_id, label FROM memory_graph_nodes WHERE kind <> 'episode'") {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
            for (id, label) in rows.flatten() {
                let l = label.to_lowercase();
                if l.chars().count() >= 4 && contains_phrase(&text, &l) {
                    if let Some(&i) = g.index.get(&id) {
                        *seed.entry(i).or_insert(0.0) += 1.0;
                    }
                }
            }
        }
    }
    for ep in domain_intel::recall_episodes(conn, prompt, 3) {
        if let Some(&i) = g.index.get(&format!("ep:{}", ep.id)) {
            *seed.entry(i).or_insert(0.0) += 0.8;
        }
    }
    let episodes = domain_intel::list_episodes(conn).unwrap_or_default();
    for ep in episodes.iter().take(3) {
        if let Some(&i) = g.index.get(&format!("ep:{}", ep.id)) {
            *seed.entry(i).or_insert(0.0) += 0.3;
        }
    }
    if seed.is_empty() {
        // Nothing anchors the question in the graph; fall back to Plan 33 FTS only.
        let _ = query_terms(prompt);
        return Vec::new();
    }
    let scores = personalized_pagerank(&g, &seed, 0.5, 30, Duration::from_millis(GRAPH_RECALL_BUDGET_MS));
    let by_id: HashMap<i64, &domain_intel::MemoryEpisode> = episodes.iter().map(|e| (e.id, e)).collect();
    let mut hits: Vec<GraphRecallHit> = Vec::new();
    for (i, id) in g.ids.iter().enumerate() {
        let Some(rest) = id.strip_prefix("ep:") else { continue };
        let Ok(eid) = rest.parse::<i64>() else { continue };
        let Some(ep) = by_id.get(&eid) else { continue };
        hits.push(GraphRecallHit {
            episode_id: eid,
            score: scores[i],
            summary: ep.summary.clone(),
            ts: ep.ts.clone(),
            kind: ep.kind.clone(),
        });
    }
    hits.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal).then(a.episode_id.cmp(&b.episode_id)));
    hits.truncate(limit);
    hits
}

/// Appends associative multi-hop episodes (not already present in the FTS [MEMORY] block)
/// to the memory block. Returns the Plan 33 block unchanged when graph memory is off.
pub fn augment_memory_block(
    memory_block: Option<String>,
    prompt: &str,
    system_context: &str,
) -> Option<String> {
    if !load_prefs().graph_memory_enabled {
        return memory_block;
    }
    let conn = open_store().ok()?;
    let node_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM memory_graph_edges", [], |r| r.get(0))
        .unwrap_or(0);
    if node_count == 0 {
        let _ = consolidate_memory_graph(&conn);
    }
    let hits = associative_recall(&conn, prompt, system_context, GRAPH_RECALL_LIMIT + 2);
    let existing = memory_block.clone().unwrap_or_default();
    let extra: Vec<&GraphRecallHit> = hits
        .iter()
        .filter(|h| !existing.contains(&format!(", {}):", h.episode_id)))
        .take(GRAPH_RECALL_LIMIT)
        .collect();
    if extra.is_empty() {
        return memory_block;
    }
    let mut block = if existing.is_empty() { "[MEMORY]".to_string() } else { existing };
    for h in extra {
        let date: String = h.ts.chars().take(10).collect();
        let summary: String = h.summary.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(220).collect();
        block.push_str(&format!("\n- {} ({}, {}, associated): {}", date, h.kind, h.episode_id, summary));
    }
    Some(domain_intel::truncate_chars(&block, domain_intel::MEMORY_CHAR_BUDGET + 300))
}

pub fn clear_graph_and_briefs(conn: &Connection) -> Result<(), String> {
    ensure_moonshot_schema(conn)?;
    conn.execute_batch("DELETE FROM memory_graph_edges; DELETE FROM memory_graph_nodes; DELETE FROM sleep_briefs;")
        .map_err(|e| format!("clear moonshot memory: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GraphStats {
    pub nodes: i64,
    pub edges: i64,
    pub episode_links: i64,
    pub consolidated_at: Option<String>,
}

pub fn graph_stats(conn: &Connection) -> GraphStats {
    let count = |sql: &str| conn.query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap_or(0);
    GraphStats {
        nodes: count("SELECT COUNT(*) FROM memory_graph_nodes"),
        edges: count("SELECT COUNT(*) FROM memory_graph_edges"),
        episode_links: count("SELECT COUNT(*) FROM memory_graph_edges WHERE kind = 'mentions'"),
        consolidated_at: meta_get(conn, "graph_consolidated_at"),
    }
}

// ---------------------------------------------------------------------------
// M34.4 — journal-driven micro-LoRA router + adapter approval gate
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RouterDecision {
    pub specialty: String,
    pub intent: String,
    /// specialty → scale in SPECIALTIES order
    pub scales: Vec<(String, f64)>,
}

fn has_any(text: &str, words: &[&str]) -> bool {
    words.iter().any(|w| contains_phrase(text, w))
}

/// Deterministic routing from prompt intent plus live flight/game state.
pub fn route(prompt: &str, system_context: &str, activity: Option<GameActivity>) -> RouterDecision {
    let p = prompt.to_lowercase();
    let ctx = system_context.to_lowercase();
    let mut scores: Vec<(String, f64)> = SPECIALTIES.iter().map(|s| (s.to_string(), 0.0)).collect();
    let mut add = |name: &str, v: f64| {
        if let Some(s) = scores.iter_mut().find(|(n, _)| n == name) {
            s.1 += v;
        }
    };
    let mut intent = "general";
    if has_any(&p, &["tool", "focus", "show me", "open", "switch", "map"]) {
        add("tools", 1.0);
        intent = "ui_action";
    }
    if has_any(&p, &["bgs", "faction", "factions", "influence", "conflict", "war", "election", "expansion", "retreat"]) {
        add("bgs", 2.0);
        intent = "bgs";
    }
    if has_any(&p, &["lore", "history", "story", "who is", "who was", "thargoid", "thargoids", "guardian", "guardians", "canon", "archive"]) {
        add("lore", 2.0);
        intent = "lore";
    }
    if has_any(&p, &["depot", "depots", "deficit", "construction", "build", "steel", "haul", "hauling", "carrier", "staging", "slots", "tier", "colony", "commodity", "commodities", "manifest"]) {
        add("colony", 2.0);
        intent = "colony";
    }
    if has_any(&p, &["fuel", "jump", "dock", "docked", "supercruise", "cargo", "hold", "destination", "route", "where am i"]) {
        add("flight", 1.5);
        if intent == "general" {
            intent = "flight";
        }
    }
    if matches!(activity, Some(GameActivity::Combat)) || ctx.contains("in danger") {
        add("flight", 1.0);
    }
    if ctx.contains("supercruise") {
        add("flight", 0.5);
    }
    if ctx.contains("[calc]") {
        add("colony", 0.5);
    }
    let best = scores
        .iter()
        .enumerate()
        .max_by(|a, b| a.1 .1.partial_cmp(&b.1 .1).unwrap_or(std::cmp::Ordering::Equal).then(a.0.cmp(&b.0)))
        .map(|(i, _)| i)
        .unwrap_or(0);
    let top = scores[best].1;
    let scales = scores
        .iter()
        .enumerate()
        .map(|(i, (n, v))| {
            let scale = if top <= 0.0 {
                0.0
            } else if i == best {
                1.0
            } else if *v > 0.0 {
                0.25
            } else {
                0.0
            };
            (n.clone(), scale)
        })
        .collect();
    RouterDecision {
        specialty: if top <= 0.0 { "base".to_string() } else { scores[best].0.clone() },
        intent: intent.to_string(),
        scales,
    }
}

pub fn adapters_dir() -> PathBuf {
    crate::ai_core::default_ai_dir().join("adapters")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AdapterEntry {
    pub specialty: String,
    pub file: String,
    pub sha256: String,
    #[serde(default)]
    pub base_model_sha256: String,
    #[serde(default)]
    pub rank: u32,
    #[serde(default)]
    pub approved: bool,
    #[serde(default)]
    pub scorecard: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AdapterManifest {
    #[serde(default)]
    pub adapters: Vec<AdapterEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AdapterStatus {
    pub specialty: String,
    pub file: String,
    pub rank: u32,
    pub approved: bool,
    pub file_present: bool,
    pub checksum_matches: bool,
    pub base_matches: bool,
    pub usable: bool,
    pub scorecard: Option<String>,
    pub reason: String,
}

fn read_adapter_manifest() -> AdapterManifest {
    fs::read_to_string(adapters_dir().join("manifest.json"))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn write_adapter_manifest(m: &AdapterManifest) -> Result<(), String> {
    let dir = adapters_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("create adapters dir: {e}"))?;
    let raw = serde_json::to_string_pretty(m).map_err(|e| format!("serialize adapter manifest: {e}"))?;
    fs::write(dir.join("manifest.json"), raw).map_err(|e| format!("write adapter manifest: {e}"))
}

fn safe_adapter_path(file: &str) -> Option<PathBuf> {
    let f = file.trim();
    if f.is_empty() || f.contains("..") || f.contains('/') || f.contains('\\') || f.contains(':') {
        return None;
    }
    Some(adapters_dir().join(f))
}

/// Gate: approved + file checksum matches manifest + adapter was trained for the pinned base.
pub fn adapter_activation_check(
    approved: bool,
    declared_sha: &str,
    actual_sha: Option<&str>,
    adapter_base_sha: &str,
    pinned_base_sha: &str,
) -> Result<(), String> {
    if !approved {
        return Err("Not approved by the commander.".to_string());
    }
    let Some(actual) = actual_sha else {
        return Err("Adapter file missing.".to_string());
    };
    if declared_sha.trim().is_empty() || !declared_sha.trim().eq_ignore_ascii_case(actual.trim()) {
        return Err("SHA-256 mismatch; adapter refused.".to_string());
    }
    if adapter_base_sha.trim().is_empty() || !adapter_base_sha.trim().eq_ignore_ascii_case(pinned_base_sha.trim()) {
        return Err("Adapter was built for a different base model.".to_string());
    }
    Ok(())
}

pub fn adapter_statuses(pinned_base_sha: &str) -> Vec<AdapterStatus> {
    read_adapter_manifest()
        .adapters
        .into_iter()
        .map(|a| {
            let path = safe_adapter_path(&a.file);
            let actual = path.as_ref().filter(|p| p.is_file()).and_then(|p| domain_intel::sha256_of_file(p).ok());
            let check = adapter_activation_check(a.approved, &a.sha256, actual.as_deref(), &a.base_model_sha256, pinned_base_sha);
            let checksum_matches = actual
                .as_deref()
                .map(|s| !a.sha256.trim().is_empty() && s.eq_ignore_ascii_case(a.sha256.trim()))
                .unwrap_or(false);
            AdapterStatus {
                specialty: a.specialty.clone(),
                file: a.file.clone(),
                rank: a.rank,
                approved: a.approved,
                file_present: actual.is_some(),
                checksum_matches,
                base_matches: !a.base_model_sha256.trim().is_empty()
                    && a.base_model_sha256.trim().eq_ignore_ascii_case(pinned_base_sha.trim()),
                usable: check.is_ok() && path.is_some(),
                scorecard: a.scorecard.clone(),
                reason: match check {
                    Ok(()) if path.is_none() => "Unsafe adapter file name.".to_string(),
                    Ok(()) => "Approved and verified.".to_string(),
                    Err(e) => e,
                },
            }
        })
        .collect()
}

pub fn approve_adapter(specialty: &str, pinned_base_sha: &str) -> Result<(), String> {
    let mut m = read_adapter_manifest();
    let Some(a) = m.adapters.iter_mut().find(|a| a.specialty == specialty) else {
        return Err("No adapter with that specialty in the manifest.".to_string());
    };
    let path = safe_adapter_path(&a.file).ok_or_else(|| "Unsafe adapter file name.".to_string())?;
    let actual = domain_intel::sha256_of_file(&path).ok();
    // Approval requires checksum + base match; approval flag itself is what we are setting.
    adapter_activation_check(true, &a.sha256, actual.as_deref(), &a.base_model_sha256, pinned_base_sha)?;
    a.approved = true;
    write_adapter_manifest(&m)
}

/// Rollback: clears approval on every adapter, returning to the base model on next start.
pub fn rollback_adapters() -> Result<usize, String> {
    let mut m = read_adapter_manifest();
    let mut n = 0;
    for a in m.adapters.iter_mut() {
        if a.approved {
            a.approved = false;
            n += 1;
        }
    }
    write_adapter_manifest(&m)?;
    Ok(n)
}

/// Usable adapters in manifest order; the index is the llama-server LoRA id.
pub fn usable_adapters(pinned_base_sha: &str) -> Vec<AdapterStatus> {
    adapter_statuses(pinned_base_sha)
        .into_iter()
        .filter(|a| a.usable)
        .collect()
}

fn loaded_record_path() -> PathBuf {
    adapters_dir().join("loaded-at-spawn.json")
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LoadedRecord {
    lora_ids: Vec<(usize, String)>,
    speculative: bool,
    spec_type: String,
    prefix_cache: bool,
}

fn read_loaded_record() -> LoadedRecord {
    fs::read_to_string(loaded_record_path())
        .ok()
        .and_then(|r| serde_json::from_str(&r).ok())
        .unwrap_or_default()
}

/// Extra sidecar args for the next spawn. Empty unless a Plan 34 option is enabled.
/// Records which adapters were loaded (and their ids) so per-request scales line up.
pub fn sidecar_launch_args(pinned_model_sha: &str) -> Vec<String> {
    let prefs = load_prefs();
    let mut args = Vec::new();
    let mut record = LoadedRecord::default();
    if prefs.lora_routing_enabled {
        let usable = usable_adapters(pinned_model_sha);
        if !usable.is_empty() {
            for (id, a) in usable.iter().enumerate() {
                if let Some(p) = safe_adapter_path(&a.file) {
                    args.push("--lora".to_string());
                    args.push(p.to_string_lossy().to_string());
                    record.lora_ids.push((id, a.specialty.clone()));
                }
            }
            args.push("--lora-init-without-apply".to_string());
        }
    }
    if prefs.speculative_enabled {
        args.push("--spec-type".to_string());
        args.push(normalize_spec_type(&prefs.spec_type).to_string());
        record.speculative = true;
        record.spec_type = normalize_spec_type(&prefs.spec_type).to_string();
    }
    if prefs.prefix_cache_enabled {
        args.push("--cache-reuse".to_string());
        args.push("256".to_string());
        record.prefix_cache = true;
    }
    if let Ok(()) = fs::create_dir_all(adapters_dir()) {
        if let Ok(raw) = serde_json::to_string(&record) {
            let _ = fs::write(loaded_record_path(), raw);
        }
    }
    args
}

/// Per-request `"lora"` array for llama-server, or None when routing is off / nothing loaded.
pub fn request_lora_scales(decision: &RouterDecision) -> Option<serde_json::Value> {
    if !load_prefs().lora_routing_enabled {
        return None;
    }
    let loaded = read_loaded_record().lora_ids;
    if loaded.is_empty() {
        return None;
    }
    let arr: Vec<serde_json::Value> = loaded
        .iter()
        .map(|(id, specialty)| {
            let scale = decision
                .scales
                .iter()
                .find(|(s, _)| s == specialty)
                .map(|(_, v)| *v)
                .unwrap_or(0.0);
            serde_json::json!({"id": id, "scale": scale})
        })
        .collect();
    Some(serde_json::Value::Array(arr))
}

pub fn log_router_decision(conn: &Connection, d: &RouterDecision, applied: bool) {
    let scales = serde_json::to_string(&d.scales).unwrap_or_default();
    let _ = conn.execute(
        "INSERT INTO moonshot_router_log(ts, specialty, intent, scales_json, applied) VALUES(?1, ?2, ?3, ?4, ?5)",
        params![chrono::Utc::now().to_rfc3339(), d.specialty, d.intent, scales, applied as i64],
    );
    let _ = conn.execute(
        "DELETE FROM moonshot_router_log WHERE id NOT IN (SELECT id FROM moonshot_router_log ORDER BY id DESC LIMIT 50)",
        [],
    );
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RouterLogEntry {
    pub ts: String,
    pub specialty: String,
    pub intent: String,
    pub scales_json: String,
    pub applied: bool,
}

pub fn recent_router_log(conn: &Connection, limit: usize) -> Vec<RouterLogEntry> {
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT ts, specialty, intent, scales_json, applied FROM moonshot_router_log ORDER BY id DESC LIMIT ?1",
    ) {
        if let Ok(rows) = stmt.query_map([limit as i64], |r| {
            Ok(RouterLogEntry {
                ts: r.get(0)?,
                specialty: r.get(1)?,
                intent: r.get(2)?,
                scales_json: r.get(3)?,
                applied: r.get::<_, i64>(4)? != 0,
            })
        }) {
            out.extend(rows.flatten());
        }
    }
    out
}

/// Activity classification reused by the router log (Plan 29 helper).
pub fn current_activity(elite_running: bool, flags: Option<u64>, mode: Option<&str>) -> GameActivity {
    resource_budget::classify_game_activity(elite_running, flags, mode)
}

// ---------------------------------------------------------------------------
// Status for Settings
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoonshotStatus {
    pub prefs: MoonshotPrefs,
    pub daemon: SleepDaemonStatus,
    pub briefs: Vec<SleepBrief>,
    pub current_state_hash: Option<String>,
    pub graph: GraphStats,
    pub adapters: Vec<AdapterStatus>,
    pub loaded_adapter_specialties: Vec<String>,
    pub router_log: Vec<RouterLogEntry>,
    pub sleep_in_flight: bool,
}

pub fn moonshot_status(pinned_base_sha: &str) -> Result<MoonshotStatus, String> {
    let conn = open_store()?;
    let loaded = read_loaded_record();
    Ok(MoonshotStatus {
        prefs: load_prefs(),
        daemon: sleep_daemon_status(),
        briefs: list_sleep_briefs(&conn).unwrap_or_default(),
        current_state_hash: last_snapshot().map(|s| s.state_hash),
        graph: graph_stats(&conn),
        adapters: adapter_statuses(pinned_base_sha),
        loaded_adapter_specialties: loaded.lora_ids.into_iter().map(|(_, s)| s).collect(),
        router_log: recent_router_log(&conn, 8),
        sleep_in_flight: sleep_generation_in_flight(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        domain_intel::init_memory_schema(&conn).unwrap();
        ensure_moonshot_schema(&conn).unwrap();
        conn
    }

    const CALC: &str = "[CALC]\n- Steel: 550 t net deficit\n- Titanium: 1,200 t net deficit\n[/CALC]";

    #[test]
    fn brief_verification_rejects_wrong_or_unverifiable_numbers() {
        assert!(verify_brief("Steel: 550 t still needed.", Some(CALC)).is_ok());
        assert!(verify_brief("Steel: 750 t still needed.", Some(CALC)).is_err());
        assert!(verify_brief("Steel needs 550 t.", None).is_err());
        assert!(verify_brief("Ask about the next construction step.", None).is_ok());
        assert!(verify_brief("   ", Some(CALC)).is_err());
    }

    #[test]
    fn deterministic_brief_is_verified_and_state_hash_ignores_flight() {
        let brief = deterministic_brief_from_calc(CALC).unwrap();
        assert!(verify_brief(&brief, Some(CALC)).is_ok());
        let a = format!("[HIP_88323_STATE]\ncolony ok\n\n[FLIGHT]\nDocked at A\n\n{}", CALC);
        let b = format!("[HIP_88323_STATE]\ncolony ok\n\n[FLIGHT]\nSupercruise to B\n\n{}", CALC);
        assert_eq!(state_hash_for_context(&a), state_hash_for_context(&b));
        let c = format!("[HIP_88323_STATE]\ncolony changed\n\n{}", CALC);
        assert_ne!(state_hash_for_context(&a), state_hash_for_context(&c));
    }

    #[test]
    fn briefs_are_keyed_by_state_and_expire_on_state_change() {
        let conn = mem();
        let brief = deterministic_brief_from_calc(CALC).unwrap();
        insert_sleep_brief(&conn, "aaaa", "colony figures", &brief, Some(CALC), "deterministic").unwrap();
        assert_eq!(fresh_briefs_for_state(&conn, "aaaa", 5).len(), 1);
        assert!(fresh_briefs_for_state(&conn, "bbbb", 5).is_empty());
        assert!(insert_sleep_brief(&conn, "aaaa", "bad", "Steel: 12 t", Some(CALC), "nadir").is_err());
        expire_briefs_not_matching(&conn, "bbbb").unwrap();
        assert!(fresh_briefs_for_state(&conn, "aaaa", 5).is_empty());
    }

    #[test]
    fn sleep_gate_requires_every_condition() {
        let ok = SleepGateInput {
            nadir_enabled: true,
            sleep_enabled: true,
            background_allowed: true,
            sidecar_running: true,
            commander_queries_in_flight: 0,
            seconds_since_commander_query: Some(600),
            sleep_already_running: false,
        };
        assert!(sleep_pass_allowed(&ok).is_ok());
        let mut g = ok.clone();
        g.nadir_enabled = false;
        assert!(sleep_pass_allowed(&g).is_err());
        let mut g = ok.clone();
        g.background_allowed = false;
        assert!(sleep_pass_allowed(&g).is_err());
        let mut g = ok.clone();
        g.sidecar_running = false;
        assert!(sleep_pass_allowed(&g).is_err());
        let mut g = ok.clone();
        g.commander_queries_in_flight = 1;
        assert!(sleep_pass_allowed(&g).is_err());
        let mut g = ok.clone();
        g.seconds_since_commander_query = Some(10);
        assert!(sleep_pass_allowed(&g).is_err());
        let mut g = ok.clone();
        g.sleep_enabled = false;
        assert!(sleep_pass_allowed(&g).is_err());
    }

    #[test]
    fn pagerank_prefers_seeded_neighbourhood_multi_hop() {
        let mut g = Graph::new();
        g.edge("lore:a", "ep:1", 1.0);
        g.edge("ep:1", "lore:b", 1.0);
        g.edge("lore:b", "ep:2", 1.0);
        g.edge("lore:z", "ep:9", 1.0);
        let mut seed = HashMap::new();
        seed.insert(g.index["lore:a"], 1.0);
        let r = personalized_pagerank(&g, &seed, 0.5, 40, Duration::from_secs(1));
        assert!(r[g.index["ep:1"]] > r[g.index["ep:2"]]);
        assert!(r[g.index["ep:2"]] > r[g.index["ep:9"]]);
        let sum: f64 = r.iter().sum();
        assert!((sum - 1.0).abs() < 1e-6);
    }

    #[test]
    fn episode_linking_matches_whole_names_only() {
        let nodes = vec![
            LoreNode { entity_id: "empire".into(), name: "Empire".into(), kind: "superpower".into() },
            LoreNode { entity_id: "sol".into(), name: "Sol".into(), kind: "system".into() },
        ];
        let eps = vec![(1, "Talked about the Empire and soldiers".to_string()), (2, "Empire".to_string())];
        let links = link_episodes(&eps, &nodes, &[]);
        assert!(links.contains(&("ep:1".to_string(), "lore:empire".to_string())));
        assert!(!links.iter().any(|(_, d)| d == "lore:sol"));
    }

    #[test]
    fn router_is_deterministic_and_picks_specialty() {
        let a = route("How much steel is the depot still short?", "", None);
        let b = route("How much steel is the depot still short?", "", None);
        assert_eq!(a, b);
        assert_eq!(a.specialty, "colony");
        let l = route("Who was the founder in the lore archive?", "", None);
        assert_eq!(l.specialty, "lore");
        let base = route("Hello", "", None);
        assert_eq!(base.specialty, "base");
        assert!(base.scales.iter().all(|(_, s)| *s == 0.0));
        let combat = route("status", "in danger", Some(GameActivity::Combat));
        assert_eq!(combat.specialty, "flight");
    }

    #[test]
    fn adapter_gate_refuses_unapproved_or_mismatched() {
        assert!(adapter_activation_check(true, "abc", Some("ABC"), "base", "base").is_ok());
        assert!(adapter_activation_check(false, "abc", Some("abc"), "base", "base").is_err());
        assert!(adapter_activation_check(true, "abc", Some("zzz"), "base", "base").is_err());
        assert!(adapter_activation_check(true, "abc", None, "base", "base").is_err());
        assert!(adapter_activation_check(true, "abc", Some("abc"), "other", "base").is_err());
        assert_eq!(normalize_spec_type("draft-mtp"), "ngram-simple");
        assert_eq!(normalize_spec_type("ngram-mod"), "ngram-mod");
    }
}
