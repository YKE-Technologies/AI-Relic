//! Plan 33 — Nadir Frontier-Grade Domain Intelligence (in-app runtime pieces).
//!
//! - Pillar 2: parses the frontend-computed [CALC] block out of the system context,
//!   post-answer numeric verification against [CALC] (substitute verified figures + note),
//!   and citation checks against the retrieved lore block.
//! - Pillar 3: staged-model approval gate (SHA-256 verified) and one-click rollback.
//! - Pillar 4: local episodic memory (nadir-memory.sqlite) with bounded [MEMORY] recall,
//!   and Reflex/Strategic compute-tier selection with automatic in-game downgrade.
//!
//! Everything here is local-only. Nothing is uploaded, and no model is activated without
//! explicit commander approval plus checksum verification.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

// ---------------------------------------------------------------------------
// Context block splitting ([CALC] appended by the frontend after the state block)
// ---------------------------------------------------------------------------

pub const CALC_OPEN: &str = "[CALC]";
pub const CALC_CLOSE: &str = "[/CALC]";
/// Budget for the injected [CALC] block (~300 tokens).
pub const CALC_CHAR_BUDGET: usize = 900;
/// Budget for the [MEMORY] block (<= ~250 tokens).
pub const MEMORY_CHAR_BUDGET: usize = 750;

/// Splits a trailing [CALC]...[/CALC] block off the system context.
/// Returns (context_without_calc, calc_block_including_markers).
pub fn split_calc_block(system_context: &str) -> (String, Option<String>) {
    let Some(start) = system_context.find(CALC_OPEN) else {
        return (system_context.to_string(), None);
    };
    let after = start + CALC_OPEN.len();
    let (end, close_len) = match system_context[after..].find(CALC_CLOSE) {
        Some(rel) => (after + rel, CALC_CLOSE.len()),
        None => (system_context.len(), 0),
    };
    let block = system_context[start..end + close_len].trim().to_string();
    let mut rest = String::new();
    rest.push_str(system_context[..start].trim_end());
    let tail = system_context[end + close_len..].trim_start();
    if !tail.is_empty() {
        if !rest.is_empty() {
            rest.push('\n');
        }
        rest.push_str(tail);
    }
    let block = truncate_chars(&block, CALC_CHAR_BUDGET);
    if block.len() <= CALC_OPEN.len() {
        (rest, None)
    } else {
        (rest, Some(block))
    }
}

pub fn truncate_chars(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut out: String = text.chars().take(max_chars.saturating_sub(12)).collect();
    out.push_str("\n[...trimmed]");
    out
}

// ---------------------------------------------------------------------------
// Pillar 2: post-answer numeric check
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
pub struct CalcClaim {
    pub name: String,
    pub value: i64,
}

/// Parses "[CALC]" lines of the form "- <name>: <value> t ..." (the frontend format).
pub fn parse_calc_claims(calc_block: &str) -> Vec<CalcClaim> {
    let mut out = Vec::new();
    for line in calc_block.lines() {
        let l = line.trim();
        let Some(rest) = l.strip_prefix("- ") else {
            continue;
        };
        let Some((name, tail)) = rest.split_once(':') else {
            continue;
        };
        let name = name.trim();
        let digits: String = tail
            .trim_start()
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == ',')
            .collect();
        let Ok(value) = digits.replace(',', "").parse::<i64>() else {
            continue;
        };
        if !name.is_empty() && !digits.is_empty() {
            out.push(CalcClaim {
                name: name.to_string(),
                value,
            });
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
struct NumberSpan {
    value: i64,
    start: usize,
    end: usize,
}

fn scan_numbers(text: &str) -> Vec<NumberSpan> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            let mut j = i;
            while j < bytes.len() && (bytes[j].is_ascii_digit() || bytes[j] == b',') {
                j += 1;
            }
            let mut end = j;
            while end > start && bytes[end - 1] == b',' {
                end -= 1;
            }
            let prev_ok = start == 0
                || !(bytes[start - 1].is_ascii_alphanumeric() || bytes[start - 1] == b'.');
            let next_ok = end >= bytes.len()
                || !(bytes[end].is_ascii_alphanumeric()
                    || (bytes[end] == b'.' && end + 1 < bytes.len() && bytes[end + 1].is_ascii_digit()));
            if prev_ok && next_ok {
                if let Ok(v) = text[start..end].replace(',', "").parse::<i64>() {
                    out.push(NumberSpan { value: v, start, end });
                }
            }
            i = j;
        } else {
            i += 1;
        }
    }
    out
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NumericCheck {
    pub checked: usize,
    pub mismatches: Vec<String>,
    pub corrected_reply: Option<String>,
}

/// Compares numbers stated next to each [CALC] commodity in the reply. When the reply names
/// the commodity and states a different figure (and not the verified one) within the same
/// sentence, the first such figure is replaced with the verified value.
pub fn check_reply_against_calc(reply: &str, calc_block: &str) -> NumericCheck {
    let claims = parse_calc_claims(calc_block);
    let mut result = NumericCheck::default();
    if claims.is_empty() {
        return result;
    }
    let mut text = reply.to_string();
    for claim in &claims {
        let low = text.to_ascii_lowercase();
        let needle = claim.name.to_ascii_lowercase();
        let Some(pos) = low.find(&needle) else {
            continue;
        };
        result.checked += 1;
        let from = pos + needle.len();
        let sentence_end = text[from..]
            .find(['.', '\n', ';'])
            .map(|r| from + r)
            .unwrap_or(text.len());
        let window_end = sentence_end.min(from + 120);
        let nums: Vec<NumberSpan> = scan_numbers(&text)
            .into_iter()
            .filter(|n| n.start >= from && n.start < window_end)
            .collect();
        if nums.is_empty() || nums.iter().any(|n| n.value == claim.value) {
            continue;
        }
        let first = &nums[0];
        result.mismatches.push(format!(
            "{}: reply stated {}, verified {}",
            claim.name, first.value, claim.value
        ));
        let replacement = format_thousands(claim.value);
        text.replace_range(first.start..first.end, &replacement);
    }
    if !result.mismatches.is_empty() {
        text.push_str("\n\n[Verified against calculator: ");
        text.push_str(&result.mismatches.join("; "));
        text.push_str(".]");
        result.corrected_reply = Some(text);
    }
    result
}

fn format_thousands(v: i64) -> String {
    let neg = v < 0;
    let s = v.abs().to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    if neg {
        format!("-{out}")
    } else {
        out
    }
}

/// Multi-step planning intent detection (whether a check-your-work pass would apply).
pub fn is_planning_intent(prompt: &str) -> bool {
    let p = prompt.to_ascii_lowercase();
    let verbs = ["plan", "schedule", "route", "sequence", "prioriti", "order should", "steps"];
    let nouns = ["depot", "slot", "carrier", "haul", "build", "construction", "deficit", "shortage"];
    verbs.iter().any(|v| p.contains(v)) && nouns.iter().any(|n| p.contains(n))
}

// ---------------------------------------------------------------------------
// Pillar 2: citation check (advisory)
// ---------------------------------------------------------------------------

const OUT_OF_UNIVERSE: &[&str] = &[
    "fandom", "wikia", "wikipedia", "elite dangerous wiki", "canonn", "inara", "edsm", "reddit",
];

/// Returns citation problems: out-of-universe sources, and "Ref:" citations in the reply
/// that do not appear in the retrieved lore block.
pub fn check_citations(reply: &str, lore_block: Option<&str>) -> Vec<String> {
    let low = reply.to_ascii_lowercase();
    let mut issues = Vec::new();
    for src in OUT_OF_UNIVERSE {
        if let Some(pos) = low.find(src) {
            let before_ok = pos == 0 || !low.as_bytes()[pos - 1].is_ascii_alphanumeric();
            let after = pos + src.len();
            let after_ok = after >= low.len() || !low.as_bytes()[after].is_ascii_alphanumeric();
            if before_ok && after_ok {
                issues.push(format!("out-of-universe source cited: {src}"));
            }
        }
    }
    if let Some(lore) = lore_block {
        let lore_low = lore.to_ascii_lowercase();
        let mut rest = reply;
        while let Some(p) = rest.find("Ref:") {
            let tail = &rest[p + 4..];
            let end = tail.find([']', '\n', ';']).unwrap_or(tail.len());
            let cited = tail[..end].trim().to_ascii_lowercase();
            if !cited.is_empty() && !lore_low.contains(&cited) {
                issues.push(format!("cited record not in retrieved context: {}", tail[..end].trim()));
            }
            rest = &tail[end..];
        }
    }
    issues
}

// ---------------------------------------------------------------------------
// Pillar 4: episodic memory
// ---------------------------------------------------------------------------

pub fn default_memory_path() -> PathBuf {
    crate::ai_core::default_ai_dir().join("nadir-memory.sqlite")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEpisode {
    pub id: i64,
    pub ts: String,
    pub kind: String,
    pub system_address: Option<i64>,
    pub summary: String,
    pub source_turn_id: Option<String>,
    pub salience: f64,
}

pub fn open_memory(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create memory dir: {e}"))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("open nadir memory: {e}"))?;
    init_memory_schema(&conn)?;
    Ok(conn)
}

pub fn init_memory_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS episodes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL,
            kind TEXT NOT NULL,
            system_address INTEGER,
            summary TEXT NOT NULL,
            source_turn_id TEXT UNIQUE,
            journal_refs TEXT,
            salience REAL NOT NULL DEFAULT 1.0
        );
        CREATE TABLE IF NOT EXISTS preferences (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            evidence_count INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS episodes_fts USING fts5(summary);
        CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    )
    .map_err(|e| format!("init nadir memory schema: {e}"))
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
    .map_err(|e| format!("write memory meta: {e}"))
}

fn kind_for_rating(rating: &str) -> (&'static str, f64) {
    match rating {
        "good" => ("confirmed", 1.5),
        "hallucination" => ("flagged_mistake", 2.0),
        "bad" => ("flagged_mistake", 1.8),
        "off_voice" => ("style_flag", 0.8),
        _ => ("exchange", 1.0),
    }
}

fn clip(text: &str, max: usize) -> String {
    let t = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() <= max {
        t
    } else {
        let mut s: String = t.chars().take(max).collect();
        s.push_str("...");
        s
    }
}

/// Derives episodes from local transcripts + feedback ratings. Idempotent per turnId.
/// After the commander clears memory, only turns logged after the clear are imported.
pub fn sync_memory_from_transcripts(conn: &Connection, transcripts_dir: &Path) -> Result<usize, String> {
    let cleared_after = meta_get(conn, "cleared_at").unwrap_or_default();
    let mut feedback: std::collections::HashMap<String, (String, Option<String>)> =
        std::collections::HashMap::new();
    let fb_path = transcripts_dir.join("feedback.jsonl");
    if let Ok(text) = fs::read_to_string(&fb_path) {
        for line in text.lines() {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
                if let (Some(id), Some(r)) = (
                    v.get("turnId").and_then(|x| x.as_str()),
                    v.get("rating").and_then(|x| x.as_str()),
                ) {
                    let ideal = v.get("idealReply").and_then(|x| x.as_str()).map(str::to_string);
                    feedback.insert(id.to_string(), (r.to_string(), ideal));
                }
            }
        }
    }
    let mut inserted = 0;
    let Ok(entries) = fs::read_dir(transcripts_dir) else {
        return Ok(0);
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("session-") && n.ends_with(".jsonl"))
                .unwrap_or(false)
        })
        .collect();
    files.sort();
    for file in files {
        let Ok(text) = fs::read_to_string(&file) else {
            continue;
        };
        for line in text.lines() {
            let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
                continue;
            };
            let Some(tid) = v.get("turnId").and_then(|x| x.as_str()) else {
                continue;
            };
            let ts = v.get("ts").and_then(|x| x.as_str()).unwrap_or("");
            if !cleared_after.is_empty() && ts <= cleared_after.as_str() {
                continue;
            }
            let prompt = v.get("prompt").and_then(|x| x.as_str()).unwrap_or("");
            let reply = v.get("reply").and_then(|x| x.as_str()).unwrap_or("");
            let (kind, salience, answer) = match feedback.get(tid) {
                Some((rating, ideal)) => {
                    let (k, s) = kind_for_rating(rating);
                    (
                        k,
                        s,
                        ideal
                            .clone()
                            .filter(|i| !i.trim().is_empty())
                            .unwrap_or_else(|| reply.to_string()),
                    )
                }
                None => ("exchange", 0.6, reply.to_string()),
            };
            let summary = format!("CMDR asked: {} | Nadir: {}", clip(prompt, 140), clip(&answer, 220));
            let changed = conn
                .execute(
                    "INSERT OR IGNORE INTO episodes(ts, kind, system_address, summary, source_turn_id, journal_refs, salience)
                     VALUES(?1, ?2, NULL, ?3, ?4, NULL, ?5)",
                    params![ts, kind, summary, tid, salience],
                )
                .map_err(|e| format!("insert episode: {e}"))?;
            if changed > 0 {
                let rowid = conn.last_insert_rowid();
                let _ = conn.execute(
                    "INSERT INTO episodes_fts(rowid, summary) VALUES(?1, ?2)",
                    params![rowid, summary],
                );
                inserted += 1;
            }
        }
    }
    Ok(inserted)
}

const STOPWORDS: &[&str] = &[
    "the", "and", "for", "what", "which", "did", "you", "was", "are", "how", "that", "this", "with",
    "from", "have", "has", "about", "remind", "last", "week", "our", "your", "any", "does",
];

fn fts_terms(query: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut cur = String::new();
    for ch in query.chars() {
        if ch.is_alphanumeric() {
            cur.extend(ch.to_lowercase());
        } else if !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out.retain(|t| t.chars().count() >= 3 && !STOPWORDS.contains(&t.as_str()));
    out.truncate(12);
    out
}

fn row_to_episode(r: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryEpisode> {
    Ok(MemoryEpisode {
        id: r.get(0)?,
        ts: r.get(1)?,
        kind: r.get(2)?,
        system_address: r.get(3)?,
        summary: r.get(4)?,
        source_turn_id: r.get(5)?,
        salience: r.get(6)?,
    })
}

/// Top relevant episodes for a prompt (FTS5 BM25, salience-weighted), max "limit".
pub fn recall_episodes(conn: &Connection, query: &str, limit: usize) -> Vec<MemoryEpisode> {
    let terms = fts_terms(query);
    if terms.is_empty() {
        return Vec::new();
    }
    let fts_query = terms
        .iter()
        .map(|t| format!("\"{}\"", t.replace('"', "")))
        .collect::<Vec<_>>()
        .join(" OR ");
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT e.id, e.ts, e.kind, e.system_address, e.summary, e.source_turn_id, e.salience
         FROM episodes_fts f JOIN episodes e ON e.id = f.rowid
         WHERE episodes_fts MATCH ?1
         ORDER BY bm25(episodes_fts) / max(e.salience, 0.1) ASC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![fts_query, limit as i64], row_to_episode) {
            out.extend(rows.flatten());
        }
    }
    out
}

pub fn format_memory_block(episodes: &[MemoryEpisode]) -> Option<String> {
    if episodes.is_empty() {
        return None;
    }
    let mut block = String::from("[MEMORY]");
    for ep in episodes.iter().take(5) {
        let date: String = ep.ts.chars().take(10).collect();
        block.push_str(&format!("\n- {} ({}, {}): {}", date, ep.kind, ep.id, clip(&ep.summary, 260)));
    }
    Some(truncate_chars(&block, MEMORY_CHAR_BUDGET))
}

/// Recall block for a prompt, syncing new transcript turns first. None when nothing matches.
pub fn recall_memory_block_for_prompt(prompt: &str) -> Option<String> {
    let conn = open_memory(&default_memory_path()).ok()?;
    let _ = sync_memory_from_transcripts(&conn, &crate::ai_core::default_transcripts_dir());
    let hits = recall_episodes(&conn, prompt, 5);
    format_memory_block(&hits)
}

pub fn list_episodes(conn: &Connection) -> Result<Vec<MemoryEpisode>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, ts, kind, system_address, summary, source_turn_id, salience FROM episodes ORDER BY ts DESC, id DESC LIMIT 500",
        )
        .map_err(|e| format!("list memory: {e}"))?;
    let rows = stmt
        .query_map([], row_to_episode)
        .map_err(|e| format!("list memory: {e}"))?;
    Ok(rows.flatten().collect())
}

pub fn update_episode(conn: &Connection, id: i64, summary: &str) -> Result<(), String> {
    let clean = summary.trim();
    if clean.is_empty() {
        return Err("Memory summary cannot be empty.".to_string());
    }
    let n = conn
        .execute("UPDATE episodes SET summary = ?1 WHERE id = ?2", params![clean, id])
        .map_err(|e| format!("update memory: {e}"))?;
    if n == 0 {
        return Err("Memory episode not found.".to_string());
    }
    let _ = conn.execute("DELETE FROM episodes_fts WHERE rowid = ?1", [id]);
    conn.execute("INSERT INTO episodes_fts(rowid, summary) VALUES(?1, ?2)", params![id, clean])
        .map(|_| ())
        .map_err(|e| format!("update memory index: {e}"))
}

pub fn delete_episode(conn: &Connection, id: i64) -> Result<(), String> {
    conn.execute("DELETE FROM episodes WHERE id = ?1", [id])
        .map_err(|e| format!("delete memory: {e}"))?;
    conn.execute("DELETE FROM episodes_fts WHERE rowid = ?1", [id])
        .map(|_| ())
        .map_err(|e| format!("delete memory index: {e}"))
}

/// Clears all memory and records the clear time so older transcripts are not re-imported.
pub fn clear_memory(conn: &Connection) -> Result<(), String> {
    conn.execute_batch("DELETE FROM episodes; DELETE FROM episodes_fts; DELETE FROM preferences;")
        .map_err(|e| format!("clear memory: {e}"))?;
    meta_set(conn, "cleared_at", &chrono::Utc::now().to_rfc3339())
}

// ---------------------------------------------------------------------------
// Pillar 4: two-tier compute selection
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ComputeTierStatus {
    pub requested_tier: String,
    pub effective_tier: String,
    pub elite_running: bool,
    pub reason: String,
    pub check_your_work_enabled: bool,
}

pub fn normalize_tier(tier: &str) -> &'static str {
    if tier.trim().eq_ignore_ascii_case("strategic") {
        "strategic"
    } else {
        "reflex"
    }
}

/// Strategic tier is honored only when Elite Dangerous is not running; otherwise Reflex.
pub fn resolve_compute_tier(requested: &str, elite_running: bool) -> ComputeTierStatus {
    let requested = normalize_tier(requested);
    let (effective, reason) = if requested == "strategic" && elite_running {
        ("reflex", "Elite Dangerous is running; strategic tier downgraded to reflex.")
    } else if requested == "strategic" {
        ("strategic", "Strategic tier active while the game is closed.")
    } else {
        ("reflex", "Reflex tier (default).")
    };
    ComputeTierStatus {
        requested_tier: requested.to_string(),
        effective_tier: effective.to_string(),
        elite_running,
        reason: reason.to_string(),
        check_your_work_enabled: effective == "strategic" && !elite_running,
    }
}

fn tier_prefs_path() -> PathBuf {
    crate::ai_core::default_ai_dir().join("nadir-domain-prefs.json")
}

pub fn load_requested_tier() -> String {
    fs::read_to_string(tier_prefs_path())
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("computeTier").and_then(|x| x.as_str()).map(str::to_string))
        .map(|t| normalize_tier(&t).to_string())
        .unwrap_or_else(|| "reflex".to_string())
}

pub fn save_requested_tier(tier: &str) -> Result<String, String> {
    let clean = normalize_tier(tier);
    let path = tier_prefs_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create prefs dir: {e}"))?;
    }
    fs::write(&path, serde_json::json!({ "computeTier": clean }).to_string())
        .map_err(|e| format!("save tier preference: {e}"))?;
    Ok(clean.to_string())
}

// ---------------------------------------------------------------------------
// Pillar 3: staged model approval + rollback
// ---------------------------------------------------------------------------

pub fn staged_dir() -> PathBuf {
    crate::ai_core::default_ai_dir().join("nadir_staged")
}

fn rollback_dir() -> PathBuf {
    crate::ai_core::default_ai_dir().join("nadir_rollback")
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StagedManifest {
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub approved: bool,
    #[serde(default)]
    pub scorecard: Option<String>,
    #[serde(default)]
    pub baseline_scorecard: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StagedModelStatus {
    pub staged_present: bool,
    pub file: Option<String>,
    pub declared_sha256: Option<String>,
    pub actual_sha256: Option<String>,
    pub checksum_matches: bool,
    pub approved: bool,
    pub scorecard: Option<String>,
    pub baseline_scorecard: Option<String>,
    pub rollback_available: bool,
    pub active_model_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RollbackRecord {
    previous_file_backup: String,
    previous_pinned_sha256: String,
    activated_sha256: String,
}

pub fn sha256_of_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn read_manifest(dir: &Path) -> Option<StagedManifest> {
    let text = fs::read_to_string(dir.join("manifest.json")).ok()?;
    serde_json::from_str(&text).ok()
}

fn safe_staged_file(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let n = name.trim();
    if n.is_empty()
        || n.contains('/')
        || n.contains('\\')
        || n.contains("..")
        || !n.to_ascii_lowercase().ends_with(".gguf")
    {
        return Err("Staged manifest names an invalid model file.".to_string());
    }
    Ok(dir.join(n))
}

pub fn staged_model_status(active_model: &Path) -> StagedModelStatus {
    let dir = staged_dir();
    let manifest = read_manifest(&dir);
    let mut status = StagedModelStatus {
        staged_present: false,
        file: None,
        declared_sha256: None,
        actual_sha256: None,
        checksum_matches: false,
        approved: false,
        scorecard: None,
        baseline_scorecard: None,
        rollback_available: rollback_dir().join("rollback.json").exists(),
        active_model_sha256: if active_model.exists() {
            sha256_of_file(active_model).ok()
        } else {
            None
        },
    };
    if let Some(m) = manifest {
        if let Ok(path) = safe_staged_file(&dir, &m.file) {
            if path.exists() {
                status.staged_present = true;
                status.actual_sha256 = sha256_of_file(&path).ok();
            }
        }
        status.file = Some(m.file.clone());
        let declared = m.sha256.trim().to_ascii_lowercase();
        status.checksum_matches = status.staged_present
            && declared.len() == 64
            && status.actual_sha256.as_deref() == Some(declared.as_str());
        status.declared_sha256 = Some(declared);
        status.approved = m.approved;
        status.scorecard = m.scorecard.clone();
        status.baseline_scorecard = m.baseline_scorecard.clone();
    }
    status
}

/// Records explicit commander approval in the staged manifest (does not activate).
pub fn approve_staged_model() -> Result<(), String> {
    let dir = staged_dir();
    let mut m = read_manifest(&dir).ok_or_else(|| "No staged model manifest found.".to_string())?;
    let path = safe_staged_file(&dir, &m.file)?;
    let actual = sha256_of_file(&path)?;
    if actual != m.sha256.trim().to_ascii_lowercase() {
        return Err("Staged model checksum does not match its manifest; refusing approval.".to_string());
    }
    m.approved = true;
    fs::write(
        dir.join("manifest.json"),
        serde_json::to_string_pretty(&m).unwrap_or_default(),
    )
    .map_err(|e| format!("write manifest: {e}"))
}

/// Pure gate used by activation (unit-tested): approval AND checksum match are both required.
pub fn activation_allowed(approved: bool, declared_sha: &str, actual_sha: &str) -> Result<(), String> {
    if !approved {
        return Err("Staged model has not been approved by the commander.".to_string());
    }
    let declared = declared_sha.trim().to_ascii_lowercase();
    if declared.len() != 64 || declared != actual_sha.trim().to_ascii_lowercase() {
        return Err("Staged model checksum does not match its manifest; refusing activation.".to_string());
    }
    Ok(())
}

/// Activation gate. Keeps the previous model for one-click rollback. Returns the new pinned SHA-256.
pub fn activate_staged_model(active_model: &Path, current_pinned_sha: &str) -> Result<String, String> {
    let dir = staged_dir();
    let m = read_manifest(&dir).ok_or_else(|| "No staged model manifest found.".to_string())?;
    let staged = safe_staged_file(&dir, &m.file)?;
    let actual = sha256_of_file(&staged)?;
    activation_allowed(m.approved, &m.sha256, &actual)?;
    let declared = m.sha256.trim().to_ascii_lowercase();
    let rb = rollback_dir();
    fs::create_dir_all(&rb).map_err(|e| format!("create rollback dir: {e}"))?;
    let backup = rb.join("previous-model.gguf");
    if active_model.exists() {
        fs::copy(active_model, &backup).map_err(|e| format!("back up current model: {e}"))?;
    }
    let record = RollbackRecord {
        previous_file_backup: backup.to_string_lossy().to_string(),
        previous_pinned_sha256: current_pinned_sha.trim().to_ascii_lowercase(),
        activated_sha256: declared.clone(),
    };
    fs::write(
        rb.join("rollback.json"),
        serde_json::to_string_pretty(&record).unwrap_or_default(),
    )
    .map_err(|e| format!("write rollback record: {e}"))?;
    fs::copy(&staged, active_model).map_err(|e| format!("install staged model: {e}"))?;
    crate::ai_core::verify_file_sha256(active_model, &declared)?;
    Ok(declared)
}

/// Restores the previous model file and returns the SHA-256 to re-pin.
pub fn rollback_model(active_model: &Path) -> Result<String, String> {
    let rb = rollback_dir();
    let text = fs::read_to_string(rb.join("rollback.json"))
        .map_err(|_| "No rollback model is available.".to_string())?;
    let record: RollbackRecord =
        serde_json::from_str(&text).map_err(|e| format!("read rollback record: {e}"))?;
    let backup = PathBuf::from(&record.previous_file_backup);
    if !backup.exists() {
        return Err("Rollback backup file is missing.".to_string());
    }
    fs::copy(&backup, active_model).map_err(|e| format!("restore previous model: {e}"))?;
    let restored = sha256_of_file(active_model)?;
    let _ = fs::remove_file(rb.join("rollback.json"));
    Ok(if record.previous_pinned_sha256.len() == 64 {
        record.previous_pinned_sha256
    } else {
        restored
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_calc_block_off_context() {
        let (rest, calc) = split_calc_block(
            "[ACTIVE_SYSTEM] HIP 88323\nDepots: 2\n\n[CALC]\n- Steel: 550 t net\n[/CALC]",
        );
        assert_eq!(rest, "[ACTIVE_SYSTEM] HIP 88323\nDepots: 2");
        assert!(calc.unwrap().starts_with("[CALC]"));
        let (same, none) = split_calc_block("plain");
        assert_eq!(same, "plain");
        assert!(none.is_none());
    }

    #[test]
    fn numeric_check_substitutes_verified_figure() {
        let calc = "[CALC]\n- Steel: 550 t net\n- Titanium: 0 t net\n[/CALC]";
        let claims = parse_calc_claims(calc);
        assert_eq!(claims.len(), 2);
        assert_eq!(claims[0].value, 550);
        let chk = check_reply_against_calc("Steel still needs 750 t. Titanium is done.", calc);
        assert_eq!(chk.mismatches.len(), 1);
        let fixed = chk.corrected_reply.unwrap();
        assert!(fixed.contains("Steel still needs 550 t."));
        assert!(fixed.contains("Verified against calculator"));
        let ok = check_reply_against_calc("Steel still needs 1,550 t? No: 550 t.", calc);
        assert!(ok.corrected_reply.is_none());
    }

    #[test]
    fn citation_check_flags_invented_and_external() {
        let lore = "[CANON_RECORDS]\n[3301 | galnet | public_record | Ref: GalNet 3301-01-05] Title: body";
        assert!(check_citations("Per Ref: GalNet 3301-01-05] it stands.", Some(lore)).is_empty());
        assert!(!check_citations("Per Ref: Made Up 12] it stands.", Some(lore)).is_empty());
        assert!(!check_citations("According to Wikipedia.", Some(lore)).is_empty());
    }

    #[test]
    fn memory_roundtrip_recall_edit_clear() {
        let conn = Connection::open_in_memory().unwrap();
        init_memory_schema(&conn).unwrap();
        conn.execute(
            "INSERT INTO episodes(ts, kind, summary, source_turn_id) VALUES('2026-12-18T20:00:00Z','preference','Commander prefers sourcing Steel from Jameson Memorial.','a')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO episodes_fts(rowid, summary) VALUES(1, 'Commander prefers sourcing Steel from Jameson Memorial.')",
            [],
        )
        .unwrap();
        let hits = recall_episodes(&conn, "Which station for sourcing Steel?", 5);
        assert_eq!(hits.len(), 1);
        let block = format_memory_block(&hits).unwrap();
        assert!(block.starts_with("[MEMORY]"));
        assert!(block.chars().count() <= MEMORY_CHAR_BUDGET);
        update_episode(&conn, 1, "Commander prefers sourcing Steel from Ohm City.").unwrap();
        assert!(recall_episodes(&conn, "Jameson Memorial", 5).is_empty());
        assert_eq!(recall_episodes(&conn, "Ohm City", 5).len(), 1);
        delete_episode(&conn, 1).unwrap();
        clear_memory(&conn).unwrap();
        assert!(list_episodes(&conn).unwrap().is_empty());
        assert!(meta_get(&conn, "cleared_at").is_some());
    }

    #[test]
    fn strategic_tier_downgrades_in_game() {
        let t = resolve_compute_tier("strategic", true);
        assert_eq!(t.effective_tier, "reflex");
        assert!(!t.check_your_work_enabled);
        let s = resolve_compute_tier("strategic", false);
        assert_eq!(s.effective_tier, "strategic");
        assert!(s.check_your_work_enabled);
        assert_eq!(resolve_compute_tier("reflex", false).effective_tier, "reflex");
        assert_eq!(normalize_tier("anything"), "reflex");
    }

    #[test]
    fn staged_activation_requires_approval_and_checksum() {
        let sha = "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695";
        assert!(activation_allowed(false, sha, sha).is_err());
        assert!(activation_allowed(true, sha, "00").is_err());
        assert!(activation_allowed(true, "", "").is_err());
        assert!(activation_allowed(true, sha, &sha.to_uppercase()).is_ok());
        let dir = Path::new("staged");
        assert!(safe_staged_file(dir, "../evil.gguf").is_err());
        assert!(safe_staged_file(dir, "notes.txt").is_err());
        assert!(safe_staged_file(dir, "nadir-v3.gguf").is_ok());
    }

    #[test]
    fn planning_intent_detection() {
        assert!(is_planning_intent("Plan the hauling route for the depot shortages"));
        assert!(!is_planning_intent("Who are the Guardians?"));
    }
}
