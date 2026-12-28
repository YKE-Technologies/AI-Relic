//! Plan 46: Commander Career Dashboard (SQLite).
//!
//! 'career_snapshots' stores one row per distinct payload of each career kind:
//! 'statistics' | 'rank' | 'progress' | 'reputation' | 'squadron'.
//! A snapshot is written only when its payload has not been seen before for that
//! kind (UNIQUE (kind, payload_hash)), so repeated identical session starts do not
//! add rows and replays / backfills never double-count.
//!
//! Session observations: every career event is a session-start observation even
//! when its payload is unchanged. Those (timestamp, hash) pairs are kept per kind
//! in app_settings ('career_observations_v1') so the "previous session start"
//! baseline (D2) is the actual previous session, not merely the previous change.
//!
//! Squadron bank: Plan 45 already writes 'squadron_bank_snapshots' from
//! Statistics.Squadron. This module only reads that table (one writer only).
//!
//! Everything here is local. No network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub const CAREER_BACKFILL_KEY: &str = "career_backfill_v1";
const CAREER_OBSERVATIONS_KEY: &str = "career_observations_v1";

pub const CAREER_KINDS: [&str; 5] = ["statistics", "rank", "progress", "reputation", "squadron"];

pub fn ensure_career_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS career_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recorded_at TEXT NOT NULL,
          kind TEXT NOT NULL,              -- 'statistics' | 'rank' | 'progress' | 'reputation' | 'squadron'
          payload_json TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          UNIQUE (kind, payload_hash)
        );
        CREATE INDEX IF NOT EXISTS idx_career_snapshots_kind_time ON career_snapshots (kind, recorded_at);
        "#,
    )
    .map_err(|e| format!("ensure career schema: {e}"))
}

/// Stable hash of a canonical payload (serde_json maps are key-sorted).
pub fn career_payload_hash(payload_json: &str) -> String {
    let digest = Sha256::digest(payload_json.as_bytes());
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Canonical payload: the event without 'timestamp' / 'event', serialized with sorted keys.
pub fn canonical_career_payload(ev: &Value) -> String {
    let mut body = ev.clone();
    if let Some(obj) = body.as_object_mut() {
        obj.remove("timestamp");
        obj.remove("event");
    }
    body.to_string()
}

// ---------------------------------------------------------------------------
// Observations (session starts per kind)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CareerObservation {
    pub ts: String,
    pub hash: String,
}

type ObservationMap = BTreeMap<String, Vec<CareerObservation>>;

fn load_observations(conn: &Connection) -> ObservationMap {
    crate::db::get_setting_str(conn, CAREER_OBSERVATIONS_KEY)
        .and_then(|raw| serde_json::from_str::<ObservationMap>(&raw).ok())
        .unwrap_or_default()
}

fn save_observations(conn: &Connection, obs: &ObservationMap) -> Result<(), String> {
    let raw = serde_json::to_string(obs).map_err(|e| format!("encode career observations: {e}"))?;
    crate::db::set_setting_str(conn, CAREER_OBSERVATIONS_KEY, &raw)
}

pub fn career_observations(conn: &Connection, kind: &str) -> Vec<CareerObservation> {
    load_observations(conn).remove(kind).unwrap_or_default()
}

/// Records one career event. Returns true when a new snapshot row or a new
/// observation was added. Replays of the same timestamp are no-ops.
pub fn record_career_event(
    conn: &Connection,
    kind: &str,
    recorded_at: &str,
    ev: &Value,
) -> Result<bool, String> {
    if recorded_at.trim().is_empty() || !ev.is_object() {
        return Ok(false);
    }
    let payload = canonical_career_payload(ev);
    if payload == "{}" {
        return Ok(false);
    }
    let hash = career_payload_hash(&payload);

    let mut obs = load_observations(conn);
    let list = obs.entry(kind.to_string()).or_default();
    if list.iter().any(|o| o.ts == recorded_at) {
        return Ok(false);
    }

    // Only store a snapshot when this payload differs from the latest earlier observation,
    // and never twice for the same (kind, hash).
    let latest_before = list
        .iter()
        .filter(|o| o.ts.as_str() < recorded_at)
        .max_by(|a, b| a.ts.cmp(&b.ts));
    let unchanged = latest_before.map(|o| o.hash == hash).unwrap_or(false);
    if !unchanged {
        conn
            .execute(
                "INSERT OR IGNORE INTO career_snapshots (recorded_at, kind, payload_json, payload_hash)
                 VALUES (?1, ?2, ?3, ?4)",
                params![recorded_at, kind, payload, hash],
            )
            .map_err(|e| format!("insert career snapshot {kind}: {e}"))?;
    }

    let list = obs.entry(kind.to_string()).or_default();
    list.push(CareerObservation {
        ts: recorded_at.to_string(),
        hash,
    });
    list.sort_by(|a, b| a.ts.cmp(&b.ts));
    save_observations(conn, &obs)?;
    Ok(true)
}

/// Clears career snapshots and observations (used by the manual / one-time rebuild).
pub fn reset_career_history(conn: &Connection) -> Result<(), String> {
    ensure_career_schema(conn)?;
    conn.execute("DELETE FROM career_snapshots", [])
        .map_err(|e| format!("reset career snapshots: {e}"))?;
    save_observations(conn, &ObservationMap::new())
}

fn snapshot_payload(conn: &Connection, kind: &str, hash: &str) -> Option<(String, Value)> {
    conn.query_row(
        "SELECT recorded_at, payload_json FROM career_snapshots WHERE kind = ?1 AND payload_hash = ?2",
        params![kind, hash],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
    )
    .optional()
    .ok()
    .flatten()
    .and_then(|(at, json)| serde_json::from_str::<Value>(&json).ok().map(|v| (at, v)))
}

/// Payload observed at or before 'at' (the state in effect at that moment).
fn payload_in_effect(conn: &Connection, kind: &str, obs: &[CareerObservation], at: &str) -> Option<Value> {
    let o = obs.iter().filter(|o| o.ts.as_str() <= at).max_by(|a, b| a.ts.cmp(&b.ts))?;
    snapshot_payload(conn, kind, &o.hash).map(|(_, v)| v)
}

// ---------------------------------------------------------------------------
// Query types (camelCase over IPC)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerField {
    pub key: String,
    pub label: String,
    pub value: Option<f64>,
    pub text: Option<String>,
    pub unit: String,
    pub delta: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerCategory {
    pub key: String,
    pub label: String,
    /// "primary" for the headline categories, "minor" for the collapsed group (D4).
    pub group: String,
    pub fields: Vec<CareerField>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerRank {
    pub key: String,
    pub label: String,
    pub rank: Option<i64>,
    pub rank_name: String,
    pub progress: Option<i64>,
    pub rank_delta: Option<i64>,
    pub progress_delta: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerReputation {
    pub key: String,
    pub value: Option<f64>,
    pub delta: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerSquadron {
    pub squadron_name: Option<String>,
    pub squadron_id: Option<i64>,
    pub current_rank: Option<i64>,
    pub current_rank_name: Option<String>,
    pub recorded_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerHeadline {
    pub systems_visited: Option<f64>,
    pub systems_visited_delta: Option<f64>,
    pub distance_travelled_ly: Option<f64>,
    pub distance_travelled_ly_delta: Option<f64>,
    pub exobiology_species: Option<f64>,
    pub exobiology_species_delta: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerBankSnapshot {
    pub recorded_at: String,
    pub credits_deposited: Option<i64>,
    pub commodities_deposited: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CareerSummary {
    pub has_data: bool,
    /// "previous_session" (D2) or "since" when a date baseline was requested.
    pub baseline: String,
    pub baseline_at: Option<String>,
    pub latest_statistics_at: Option<String>,
    pub first_statistics_at: Option<String>,
    pub session_count: usize,
    pub snapshot_counts: BTreeMap<String, i64>,
    pub headline: CareerHeadline,
    pub categories: Vec<CareerCategory>,
    pub ranks: Vec<CareerRank>,
    pub reputation: Vec<CareerReputation>,
    pub squadron: Option<CareerSquadron>,
    /// Read-only view of Plan 45's squadron_bank_snapshots (latest row).
    pub squadron_bank_latest: Option<CareerBankSnapshot>,
    pub backfill_done: bool,
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

const CATEGORY_ORDER: [(&str, &str, &str); 18] = [
    ("Exploration", "Exploration", "primary"),
    ("Exobiology", "Exobiology", "primary"),
    ("Mining", "Mining", "primary"),
    ("Trading", "Trade", "primary"),
    ("Combat", "Combat", "primary"),
    ("Squadron", "Squadron", "primary"),
    ("FLEETCARRIER", "Fleet Carrier", "primary"),
    ("TG_ENCOUNTERS", "Thargoids", "primary"),
    ("Bank_Account", "Bank Account", "minor"),
    ("CQC", "CQC", "minor"),
    ("Crafting", "Crafting", "minor"),
    ("Crew", "Crew", "minor"),
    ("Crime", "Crime", "minor"),
    ("Material_Trader_Stats", "Material Trader", "minor"),
    ("Multicrew", "Multicrew", "minor"),
    ("Passengers", "Passengers", "minor"),
    ("Search_And_Rescue", "Search & Rescue", "minor"),
    ("Smuggling", "Smuggling", "minor"),
];

const RANK_KEYS: [(&str, &str); 8] = [
    ("Combat", "Combat"),
    ("Trade", "Trade"),
    ("Explore", "Exploration"),
    ("CQC", "CQC"),
    ("Empire", "Empire"),
    ("Federation", "Federation"),
    ("Soldier", "Mercenary"),
    ("Exobiologist", "Exobiologist"),
];

const PILOT_ELITE_TAIL: [&str; 5] = ["Elite I", "Elite II", "Elite III", "Elite IV", "Elite V"];

pub fn career_rank_name(key: &str, rank: i64) -> String {
    let base: &[&str] = match key {
        "Combat" => &["Harmless", "Mostly Harmless", "Novice", "Competent", "Expert", "Master", "Dangerous", "Deadly", "Elite"],
        "Trade" => &["Penniless", "Mostly Penniless", "Peddler", "Dealer", "Merchant", "Broker", "Entrepreneur", "Tycoon", "Elite"],
        "Explore" => &["Aimless", "Mostly Aimless", "Scout", "Surveyor", "Trailblazer", "Pathfinder", "Ranger", "Pioneer", "Elite"],
        "CQC" => &["Helpless", "Mostly Helpless", "Amateur", "Semi Professional", "Professional", "Champion", "Hero", "Legend", "Elite"],
        "Soldier" => &["Defenceless", "Mostly Defenceless", "Rookie", "Soldier", "Gunslinger", "Warrior", "Gladiator", "Deadeye", "Elite"],
        "Exobiologist" => &["Directionless", "Mostly Directionless", "Compiler", "Collector", "Cataloguer", "Taxonomist", "Ecologist", "Geneticist", "Elite"],
        "Empire" => &["None", "Outsider", "Serf", "Master", "Squire", "Knight", "Lord", "Baron", "Viscount", "Count", "Earl", "Marquis", "Duke", "Prince", "King"],
        "Federation" => &["None", "Recruit", "Cadet", "Midshipman", "Petty Officer", "Chief Petty Officer", "Warrant Officer", "Ensign", "Lieutenant", "Lieutenant Commander", "Post Commander", "Post Captain", "Rear Admiral", "Vice Admiral", "Admiral"],
        _ => &[],
    };
    if rank < 0 {
        return format!("Rank {rank}");
    }
    let idx = rank as usize;
    if let Some(n) = base.get(idx) {
        return n.to_string();
    }
    let navy = matches!(key, "Empire" | "Federation");
    if !navy {
        if let Some(n) = PILOT_ELITE_TAIL.get(idx.saturating_sub(base.len())) {
            return n.to_string();
        }
    }
    format!("Rank {rank}")
}

fn humanize(key: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = key.chars().collect();
    for (i, c) in chars.iter().enumerate() {
        if *c == '_' {
            if !out.ends_with(' ') {
                out.push(' ');
            }
            continue;
        }
        if i > 0 && c.is_ascii_uppercase() {
            let prev = chars[i - 1];
            let next_lower = chars.get(i + 1).map(|n| n.is_ascii_lowercase()).unwrap_or(false);
            if (prev.is_ascii_lowercase() || prev.is_ascii_digit() || (prev.is_ascii_uppercase() && next_lower))
                && !out.ends_with(' ')
            {
                out.push(' ');
            }
        }
        out.push(*c);
    }
    out.trim().to_string()
}

fn unit_for(key: &str) -> &'static str {
    let k = key.to_ascii_lowercase();
    if k.contains("time_played") || k.contains("time_total") {
        "s"
    } else if k.contains("distance") || k.contains("from_start") {
        "ly"
    } else if k.contains("profit")
        || k.contains("spent")
        || k.contains("wealth")
        || k.contains("credits")
        || k.contains("_value")
        || k.contains("reward")
        || k.contains("total_fines")
        || k.contains("total_bounties")
        || k.contains("highest_bounty")
        || k.contains("average_profit")
        || k.contains("highest_single_transaction")
        || k.contains("salvage")
    {
        "cr"
    } else {
        ""
    }
}

fn num(v: &Value) -> Option<f64> {
    v.as_f64()
}

fn field_delta(latest: Option<&Value>, base: Option<&Value>, cat: &str, key: &str) -> Option<f64> {
    let l = latest?.get(cat)?.get(key).and_then(num)?;
    let b = base?.get(cat)?.get(key).and_then(num)?;
    Some(l - b)
}

fn top_delta(latest: Option<&Value>, base: Option<&Value>, key: &str) -> Option<f64> {
    let l = latest?.get(key).and_then(num)?;
    let b = base?.get(key).and_then(num)?;
    Some(l - b)
}

fn top_i64_delta(latest: Option<&Value>, base: Option<&Value>, key: &str) -> Option<i64> {
    let l = latest?.get(key).and_then(Value::as_i64)?;
    let b = base?.get(key).and_then(Value::as_i64)?;
    Some(l - b)
}

/// Builds the career summary. 'since' (RFC3339 or YYYY-MM-DD) selects the state in
/// effect at that moment as the delta baseline; otherwise the previous session
/// start of each kind is used (D2).
pub fn career_summary(conn: &Connection, since: Option<&str>) -> Result<CareerSummary, String> {
    ensure_career_schema(conn)?;
    let obs_all = load_observations(conn);
    let since = since.map(str::trim).filter(|s| !s.is_empty());

    let mut summary = CareerSummary {
        baseline: if since.is_some() { "since".into() } else { "previous_session".into() },
        backfill_done: crate::db::get_setting_bool(conn, CAREER_BACKFILL_KEY).unwrap_or(false),
        ..Default::default()
    };

    for kind in CAREER_KINDS {
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM career_snapshots WHERE kind = ?1",
                params![kind],
                |r| r.get(0),
            )
            .unwrap_or(0);
        summary.snapshot_counts.insert(kind.to_string(), n);
    }

    // Resolve latest + baseline payload per kind.
    let resolve = |kind: &str| -> (Option<Value>, Option<Value>, Option<String>, Option<String>, Option<String>) {
        let obs = obs_all.get(kind).cloned().unwrap_or_default();
        let Some(latest_obs) = obs.last() else {
            return (None, None, None, None, None);
        };
        let latest = snapshot_payload(conn, kind, &latest_obs.hash).map(|(_, v)| v);
        let first_at = obs.first().map(|o| o.ts.clone());
        let (base, base_at) = if let Some(s) = since {
            let bound = if s.len() == 10 { format!("{s}T23:59:59Z") } else { s.to_string() };
            let chosen = obs
                .iter()
                .filter(|o| o.ts.as_str() <= bound.as_str())
                .max_by(|a, b| a.ts.cmp(&b.ts))
                .or_else(|| obs.first());
            let v = chosen.and_then(|o| snapshot_payload(conn, kind, &o.hash).map(|(_, v)| v));
            (v, chosen.map(|o| o.ts.clone()))
        } else if obs.len() >= 2 {
            let prev = &obs[obs.len() - 2];
            (snapshot_payload(conn, kind, &prev.hash).map(|(_, v)| v), Some(prev.ts.clone()))
        } else {
            (None, None)
        };
        (latest, base, Some(latest_obs.ts.clone()), base_at, first_at)
    };

    // Statistics
    let (stats, stats_base, stats_latest_at, stats_base_at, stats_first_at) = resolve("statistics");
    summary.latest_statistics_at = stats_latest_at;
    summary.first_statistics_at = stats_first_at;
    summary.baseline_at = stats_base_at;
    summary.session_count = obs_all.get("statistics").map(|v| v.len()).unwrap_or(0);

    if let Some(st) = stats.as_ref() {
        summary.has_data = true;
        let base = stats_base.as_ref();
        let mut seen: Vec<String> = Vec::new();
        let mut push_cat = |key: &str, label: &str, group: &str| {
            let Some(obj) = st.get(key).and_then(Value::as_object) else {
                return;
            };
            let mut fields = Vec::new();
            for (fk, fv) in obj {
                let (value, text) = if let Some(n) = num(fv) {
                    (Some(n), None)
                } else if let Some(s) = fv.as_str() {
                    (None, Some(s.to_string()))
                } else {
                    continue;
                };
                fields.push(CareerField {
                    key: fk.clone(),
                    label: humanize(fk),
                    value,
                    text,
                    unit: unit_for(fk).to_string(),
                    delta: field_delta(Some(st), base, key, fk),
                });
            }
            summary.categories.push(CareerCategory {
                key: key.to_string(),
                label: label.to_string(),
                group: group.to_string(),
                fields,
            });
        };
        for (key, label, group) in CATEGORY_ORDER {
            seen.push(key.to_string());
            push_cat(key, label, group);
        }
        // Unknown categories from newer game versions: keep them, collapsed as minor.
        if let Some(obj) = st.as_object() {
            let extra: Vec<String> = obj
                .iter()
                .filter(|(k, v)| v.is_object() && !seen.contains(k))
                .map(|(k, _)| k.clone())
                .collect();
            for k in extra {
                let label = humanize(&k);
                push_cat(&k, &label, "minor");
            }
        }

        let get = |cat: &str, key: &str| st.get(cat).and_then(|c| c.get(key)).and_then(num);
        summary.headline = CareerHeadline {
            systems_visited: get("Exploration", "Systems_Visited"),
            systems_visited_delta: field_delta(Some(st), base, "Exploration", "Systems_Visited"),
            distance_travelled_ly: get("Exploration", "Total_Hyperspace_Distance"),
            distance_travelled_ly_delta: field_delta(Some(st), base, "Exploration", "Total_Hyperspace_Distance"),
            exobiology_species: get("Exobiology", "Organic_Species_Encountered"),
            exobiology_species_delta: field_delta(Some(st), base, "Exobiology", "Organic_Species_Encountered"),
        };
    }

    // Ranks + progress
    let (rank, rank_base, _, _, _) = resolve("rank");
    let (progress, progress_base, _, _, _) = resolve("progress");
    if rank.is_some() || progress.is_some() {
        summary.has_data = true;
    }
    for (key, label) in RANK_KEYS {
        let r = rank.as_ref().and_then(|v| v.get(key)).and_then(Value::as_i64);
        let p = progress.as_ref().and_then(|v| v.get(key)).and_then(Value::as_i64);
        if r.is_none() && p.is_none() {
            continue;
        }
        summary.ranks.push(CareerRank {
            key: key.to_string(),
            label: label.to_string(),
            rank: r,
            rank_name: r.map(|v| career_rank_name(key, v)).unwrap_or_else(|| "--".to_string()),
            progress: p,
            rank_delta: top_i64_delta(rank.as_ref(), rank_base.as_ref(), key),
            progress_delta: top_i64_delta(progress.as_ref(), progress_base.as_ref(), key),
        });
    }

    // Reputation
    let (rep, rep_base, _, _, _) = resolve("reputation");
    if let Some(r) = rep.as_ref() {
        summary.has_data = true;
        for key in ["Alliance", "Empire", "Federation", "Independent"] {
            summary.reputation.push(CareerReputation {
                key: key.to_string(),
                value: r.get(key).and_then(num),
                delta: top_delta(Some(r), rep_base.as_ref(), key),
            });
        }
    }

    // Squadron startup
    let (sq, _, sq_at, _, _) = resolve("squadron");
    if let Some(s) = sq.as_ref() {
        summary.has_data = true;
        summary.squadron = Some(CareerSquadron {
            squadron_name: s.get("SquadronName").and_then(Value::as_str).map(str::to_string),
            squadron_id: s.get("SquadronID").and_then(Value::as_i64),
            current_rank: s.get("CurrentRank").and_then(Value::as_i64),
            current_rank_name: s.get("CurrentRankName").and_then(Value::as_str).map(str::to_string),
            recorded_at: sq_at,
        });
    }

    // Plan 45 squadron bank snapshots: read only.
    summary.squadron_bank_latest = conn
        .query_row(
            "SELECT recorded_at, credits_deposited, commodities_deposited
             FROM squadron_bank_snapshots ORDER BY recorded_at DESC LIMIT 1",
            [],
            |r| {
                Ok(CareerBankSnapshot {
                    recorded_at: r.get(0)?,
                    credits_deposited: r.get(1)?,
                    commodities_deposited: r.get(2)?,
                })
            },
        )
        .optional()
        .unwrap_or(None);

    Ok(summary)
}

/// Test / diagnostics helper: payload in effect at a moment.
pub fn career_payload_at(conn: &Connection, kind: &str, at: &str) -> Option<Value> {
    let obs = career_observations(conn, kind);
    payload_in_effect(conn, kind, &obs, at)
}
