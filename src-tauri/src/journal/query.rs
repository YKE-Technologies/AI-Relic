//! Plan 69 (Approach B): Bounded structured query over local `Journal.*.log` files.
//!
//! Walks recent Elite Dangerous journal files newest-first without adding any new
//! SQLite archive table, supporting event-type, text, system, and timestamp filters
//! plus optional surrounding context lines (`±context_lines`). Strips full Windows
//! paths so only the sanitized journal filename (`Journal.*.log`) is returned, and
//! skips noisy high-frequency events (`Music`, `Status`, `ScanBaryCentre`,
//! `FSSSignalDiscovered`) by default unless explicitly requested in `event_types`.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::Path;

const DEFAULT_MAX_FILES: usize = 15;
const HARD_MAX_FILES: usize = 100;
const DEFAULT_LIMIT: usize = 50;
const HARD_MAX_LIMIT: usize = 200;
const HARD_MAX_CONTEXT: usize = 5;
const MAX_PAYLOAD_BYTES: usize = 131_072; // 128 KiB cap

const DEFAULT_NOISY_EVENTS: &[&str] = &[
    "music",
    "status",
    "scanbarycentre",
    "fsssignaldiscovered",
];

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct JournalEventQueryFilter {
    pub event_types: Option<Vec<String>>,
    pub text: Option<String>,
    pub system: Option<String>,
    pub from_ts: Option<String>,
    pub to_ts: Option<String>,
    pub limit: Option<usize>,
    pub context_lines: Option<usize>,
    pub max_files: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalContextEvent {
    pub line_no: usize,
    pub timestamp: Option<String>,
    pub event: String,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEventMatch {
    pub journal_file: String,
    pub line_no: usize,
    pub timestamp: Option<String>,
    pub event: String,
    pub system: Option<String>,
    pub raw: Value,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub context_before: Vec<JournalContextEvent>,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub context_after: Vec<JournalContextEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct JournalEventQueryResult {
    pub journal_dir_label: String,
    pub files_scanned: usize,
    pub total_files_available: usize,
    pub truncated: bool,
    pub matches: Vec<JournalEventMatch>,
}

fn is_journal_log_filename(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

struct ParsedLine {
    line_no: usize,
    timestamp: Option<String>,
    event: String,
    event_lower: String,
    system: Option<String>,
    raw_line_lower: String,
    value: Value,
}

pub fn query_journal_events(
    dir: &Path,
    filter: &JournalEventQueryFilter,
) -> Result<JournalEventQueryResult, String> {
    let max_files = filter
        .max_files
        .unwrap_or(DEFAULT_MAX_FILES)
        .clamp(1, HARD_MAX_FILES);
    let limit = filter
        .limit
        .unwrap_or(DEFAULT_LIMIT)
        .clamp(1, HARD_MAX_LIMIT);
    let context_lines = filter.context_lines.unwrap_or(0).min(HARD_MAX_CONTEXT);

    let dir_label = crate::journal::sanitize_path_label(dir);
    if !dir.exists() {
        return Ok(JournalEventQueryResult {
            journal_dir_label: dir_label,
            ..Default::default()
        });
    }

    let mut files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_journal_log_filename(n))
        .collect();
    files.sort();
    files.reverse(); // Newest first

    let total_files_available = files.len();
    let files_to_scan = files.into_iter().take(max_files).collect::<Vec<_>>();

    let wanted_events: Option<HashSet<String>> = filter.event_types.as_ref().and_then(|list| {
        let set: HashSet<String> = list
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        if set.is_empty() { None } else { Some(set) }
    });
    let text_needle = filter
        .text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());
    let system_needle = filter
        .system
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());
    let from_ts = filter
        .from_ts
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let to_ts = filter
        .to_ts
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut matches: Vec<JournalEventMatch> = Vec::new();
    let mut files_scanned = 0usize;
    let mut approx_bytes = 0usize;
    let mut truncated = false;

    'files: for file_name in files_to_scan {
        let Ok(file) = File::open(dir.join(&file_name)) else {
            continue;
        };
        files_scanned += 1;

        let reader = BufReader::new(file);
        let mut parsed: Vec<ParsedLine> = Vec::new();
        let mut cur_system: Option<String> = None;

        for (idx, line_res) in reader.lines().enumerate() {
            let Ok(raw_line) = line_res else {
                continue;
            };
            let trimmed = raw_line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };
            let Some(ev_name) = val.get("event").and_then(Value::as_str) else {
                continue;
            };
            let ev_lower = ev_name.to_ascii_lowercase();
            if matches!(ev_lower.as_str(), "location" | "fsdjump" | "carrierjump") {
                if let Some(sys) = val
                    .get("StarSystem")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    cur_system = Some(sys.to_string());
                }
            }
            let ts = val
                .get("timestamp")
                .and_then(Value::as_str)
                .map(str::to_string);
            parsed.push(ParsedLine {
                line_no: idx + 1,
                timestamp: ts,
                event: ev_name.to_string(),
                event_lower: ev_lower,
                system: cur_system.clone(),
                raw_line_lower: trimmed.to_ascii_lowercase(),
                value: val,
            });
        }

        // Scan parsed lines newest-first within the file so results are reverse-chronological.
        for pos in (0..parsed.len()).rev() {
            let item = &parsed[pos];

            if let Some(ref wanted) = wanted_events {
                if !wanted.contains(&item.event_lower) {
                    continue;
                }
            } else if DEFAULT_NOISY_EVENTS.contains(&item.event_lower.as_str()) {
                continue;
            }

            if let Some(from) = from_ts {
                if item.timestamp.as_deref().map(|t| t < from).unwrap_or(true) {
                    continue;
                }
            }
            if let Some(to) = to_ts {
                if item.timestamp.as_deref().map(|t| t > to).unwrap_or(true) {
                    continue;
                }
            }
            if let Some(ref sys_q) = system_needle {
                let matched_sys = item
                    .system
                    .as_deref()
                    .map(|s| s.to_ascii_lowercase().contains(sys_q))
                    .unwrap_or(false);
                if !matched_sys {
                    continue;
                }
            }
            if let Some(ref txt) = text_needle {
                if !item.raw_line_lower.contains(txt) {
                    continue;
                }
            }

            let mut ctx_before = Vec::new();
            let mut ctx_after = Vec::new();
            if context_lines > 0 {
                let start = pos.saturating_sub(context_lines);
                for c in &parsed[start..pos] {
                    ctx_before.push(JournalContextEvent {
                        line_no: c.line_no,
                        timestamp: c.timestamp.clone(),
                        event: c.event.clone(),
                        raw: c.value.clone(),
                    });
                }
                let end = (pos + 1 + context_lines).min(parsed.len());
                for c in &parsed[(pos + 1)..end] {
                    ctx_after.push(JournalContextEvent {
                        line_no: c.line_no,
                        timestamp: c.timestamp.clone(),
                        event: c.event.clone(),
                        raw: c.value.clone(),
                    });
                }
            }

            let m = JournalEventMatch {
                journal_file: file_name.clone(),
                line_no: item.line_no,
                timestamp: item.timestamp.clone(),
                event: item.event.clone(),
                system: item.system.clone(),
                raw: item.value.clone(),
                context_before: ctx_before,
                context_after: ctx_after,
            };
            let est = serde_json::to_string(&m).map(|s| s.len()).unwrap_or(256);
            if approx_bytes + est > MAX_PAYLOAD_BYTES && !matches.is_empty() {
                truncated = true;
                break 'files;
            }
            approx_bytes += est;
            matches.push(m);
            if matches.len() >= limit {
                truncated = true;
                break 'files;
            }
        }
    }

    Ok(JournalEventQueryResult {
        journal_dir_label: dir_label,
        files_scanned,
        total_files_available,
        truncated,
        matches,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan69_query_journal_events_filters_noise_and_returns_context_lines() {
        let dir = std::env::temp_dir().join(format!("airelic_plan69_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let lines = [
            r#"{"timestamp":"2026-12-28T20:30:00Z","event":"Location","StarSystem":"HIP 88323","SystemAddress":560182888811}"#,
            r#"{"timestamp":"2026-12-28T20:32:50Z","event":"Music","MusicTrack":"Exploration"}"#,
            r#"{"timestamp":"2026-12-28T20:33:01Z","event":"ShipTargeted","TargetLocked":true,"PilotName":"$npc_name_decorate:#name=ARIEL;","ShieldHealth":0.0,"HullHealth":90.5,"Subsystem":"$int_engine_size5_class2_name;"}"#,
            r#"{"timestamp":"2026-12-28T20:33:15Z","event":"SendText","To":"local","Message":"We know who you work for."}"#,
            r#"{"timestamp":"2026-12-28T20:33:25Z","event":"SupercruiseEntry","StarSystem":"HIP 88323"}"#,
        ]
        .join("\n");
        fs::write(
            dir.join("Journal.2026-12-28T105133.01.log"),
            format!("{lines}\n"),
        )
        .unwrap();

        // Text search for Ariel with +-1 context lines returns ShipTargeted + SendText context
        let res = query_journal_events(
            &dir,
            &JournalEventQueryFilter {
                text: Some("Ariel".into()),
                context_lines: Some(1),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(res.files_scanned, 1);
        assert_eq!(res.matches.len(), 1);
        let m = &res.matches[0];
        assert_eq!(m.journal_file, "Journal.2026-12-28T105133.01.log");
        assert_eq!(m.event, "ShipTargeted");
        assert_eq!(m.system.as_deref(), Some("HIP 88323"));
        assert_eq!(m.context_after.len(), 1);
        assert_eq!(m.context_after[0].event, "SendText");

        // Noisy Music events are omitted by default unless explicitly requested
        let all_default = query_journal_events(&dir, &JournalEventQueryFilter::default()).unwrap();
        assert!(!all_default.matches.iter().any(|x| x.event == "Music"));

        let only_music = query_journal_events(
            &dir,
            &JournalEventQueryFilter {
                event_types: Some(vec!["Music".into()]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(only_music.matches.len(), 1);

        let _ = fs::remove_dir_all(&dir);
    }
}
