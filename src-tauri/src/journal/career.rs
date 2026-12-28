//! Plan 46: Commander Career Dashboard (journal side).
//!
//! Parses 'Statistics', 'Rank', 'Progress', 'Reputation' and 'SquadronStartup'
//! into 'career_snapshots' (changed payloads only) plus per-kind session
//! observations used for previous-session deltas.
//!
//! The backfill replays every journal on disk and writes career tables and the
//! career observation setting only. It never touches journal_cursor, pilot_state,
//! finance tables, depot tables, or Plan 45's squadron_bank_snapshots.

use crate::db;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;
use std::path::Path;

pub fn career_kind_for_event(name: &str) -> Option<&'static str> {
    match name {
        "Statistics" => Some("statistics"),
        "Rank" => Some("rank"),
        "Progress" => Some("progress"),
        "Reputation" => Some("reputation"),
        "SquadronStartup" => Some("squadron"),
        _ => None,
    }
}

pub fn is_career_event(name: &str) -> bool {
    career_kind_for_event(name).is_some()
}

/// Live ingest hook.
pub fn handle_event(conn: &Connection, event_name: &str, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(kind) = career_kind_for_event(event_name) else {
        return Ok(false);
    };
    db::ensure_career_schema(conn)?;
    db::record_career_event(conn, kind, ts, ev)
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Rebuilds career history from every journal on disk. Returns the snapshot count.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_career_schema(conn)?;
    if dir.exists() {
        db::reset_career_history(conn)?;
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin career backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_career_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                if !ts.is_empty() {
                                    handle_event(&tx, ev_name, &ev, ts)?;
                                }
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit career backfill tx: {e}"))?;
        }
    }
    db::set_setting_bool(conn, db::CAREER_BACKFILL_KEY, true)?;
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM career_snapshots", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(count.max(0) as usize)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::CAREER_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    if !dir.exists() {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use crate::journal::parser::ingest_directory;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_career_schema(&conn).unwrap();
        db::set_setting_bool(&conn, db::CAREER_BACKFILL_KEY, true).unwrap();
        conn
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("relic_career_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn stats(ts: &str, systems: i64, species: i64) -> String {
        format!(
            r#"{{ "timestamp":"{ts}", "event":"Statistics", "Exploration":{{ "Systems_Visited":{systems}, "Total_Hyperspace_Distance":776016 }}, "Exobiology":{{ "Organic_Species_Encountered":{species}, "Organic_Variant_Encountered":66 }}, "Squadron":{{ "Squadron_Bank_Credits_Deposited":27042000432 }} }}"#
        )
    }

    const RANK: &str = r#"{ "timestamp":"TS", "event":"Rank", "Combat":8, "Trade":13, "Explore":12, "Soldier":5, "Exobiologist":4, "Empire":12, "Federation":14, "CQC":1 }"#;
    const PROGRESS: &str = r#"{ "timestamp":"TS", "event":"Progress", "Combat":16, "Trade":100, "Explore":61, "Soldier":82, "Exobiologist":5, "Empire":90, "Federation":100, "CQC":24 }"#;
    const REP: &str = r#"{ "timestamp":"TS", "event":"Reputation", "Empire":70.68, "Federation":68.27, "Independent":0.0, "Alliance":74.82 }"#;
    const SQ: &str = r#"{ "timestamp":"TS", "event":"SquadronStartup", "SquadronID":80576, "SquadronName":"YKE TECHNOLOGIES", "CurrentRank":1, "CurrentRankName":"Director" }"#;

    fn feed(conn: &Connection, line: &str) {
        let ev: Value = serde_json::from_str(line).unwrap();
        let name = ev.get("event").and_then(Value::as_str).unwrap().to_string();
        let ts = ev.get("timestamp").and_then(Value::as_str).unwrap().to_string();
        handle_event(conn, &name, &ev, &ts).unwrap();
    }

    #[test]
    fn unchanged_payloads_do_not_add_rows_and_replays_are_ignored() {
        let conn = test_conn();
        feed(&conn, &stats("2026-12-01T10:00:00Z", 15031, 43));
        feed(&conn, &stats("2026-12-02T10:00:00Z", 15031, 43));
        feed(&conn, &stats("2026-12-02T10:00:00Z", 15031, 43));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM career_snapshots WHERE kind = 'statistics'"), 1);
        assert_eq!(db::career_observations(&conn, "statistics").len(), 2);
        feed(&conn, &stats("2026-12-03T10:00:00Z", 15032, 43));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM career_snapshots WHERE kind = 'statistics'"), 2);

        let s = db::career_summary(&conn, None).unwrap();
        assert_eq!(s.headline.systems_visited, Some(15032.0));
        assert_eq!(s.headline.exobiology_species, Some(43.0));
        assert_eq!(s.session_count, 3);
    }

    #[test]
    fn ranks_progress_reputation_and_squadron_are_mapped() {
        let conn = test_conn();
        for l in [RANK, PROGRESS, REP, SQ] {
            feed(&conn, &l.replace("TS", "2026-12-27T18:23:13Z"));
        }
        let s = db::career_summary(&conn, None).unwrap();
        assert_eq!(s.ranks.len(), 8);
        let fed = s.ranks.iter().find(|r| r.key == "Federation").unwrap();
        assert_eq!(fed.rank_name, "Admiral");
        assert_eq!(fed.progress, Some(100));
        let trade = s.ranks.iter().find(|r| r.key == "Trade").unwrap();
        assert_eq!(trade.rank_name, "Elite V");
        assert_eq!(s.reputation.len(), 4);
        let sq = s.squadron.unwrap();
        assert_eq!(sq.squadron_name.as_deref(), Some("YKE TECHNOLOGIES"));
        assert_eq!(sq.current_rank_name.as_deref(), Some("Director"));
    }

    #[test]
    fn delta_uses_previous_session_start_even_when_unchanged() {
        let conn = test_conn();
        feed(&conn, &stats("2026-12-01T10:00:00Z", 15000, 40));
        feed(&conn, &stats("2026-12-02T10:00:00Z", 15031, 43));
        // Third session unchanged: previous session == latest, delta 0.
        feed(&conn, &stats("2026-12-03T10:00:00Z", 15031, 43));
        let s = db::career_summary(&conn, None).unwrap();
        assert_eq!(s.baseline, "previous_session");
        assert_eq!(s.baseline_at.as_deref(), Some("2026-12-02T10:00:00Z"));
        assert_eq!(s.headline.systems_visited_delta, Some(0.0));

        // Chosen-date baseline: state in effect on 2026-12-01.
        let d = db::career_summary(&conn, Some("2026-12-01")).unwrap();
        assert_eq!(d.baseline, "since");
        assert_eq!(d.headline.systems_visited_delta, Some(31.0));
        assert_eq!(d.headline.exobiology_species_delta, Some(3.0));
    }

    #[test]
    fn backfill_reproduces_live_rows_and_leaves_cursor_untouched() {
        let dir = temp_dir("backfill");
        let lines = [
            stats("2026-12-01T10:00:00Z", 15000, 40),
            RANK.replace("TS", "2026-12-01T10:00:00Z"),
            PROGRESS.replace("TS", "2026-12-01T10:00:00Z"),
            REP.replace("TS", "2026-12-01T10:00:00Z"),
            SQ.replace("TS", "2026-12-01T10:00:00Z"),
            stats("2026-12-02T10:00:00Z", 15031, 43),
            stats("2026-12-03T10:00:00Z", 15031, 43),
        ];
        fs::write(dir.join("Journal.2026-12-01T100000.01.log"), lines.join("\n") + "\n").unwrap();

        let live = test_conn();
        ingest_directory(&live, &dir).unwrap();
        let live_rows = count(&live, "SELECT COUNT(*) FROM career_snapshots");
        let live_obs = db::career_observations(&live, "statistics").len();
        assert_eq!(live_obs, 3);
        let cursor_before = count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor");
        let bank_before = count(&live, "SELECT COUNT(*) FROM squadron_bank_snapshots");

        let rebuilt = backfill_history(&live, &dir).unwrap();
        assert_eq!(rebuilt as i64, live_rows);
        backfill_history(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM career_snapshots"), live_rows);
        assert_eq!(db::career_observations(&live, "statistics").len(), live_obs);
        assert_eq!(
            count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor"),
            cursor_before
        );
        assert_eq!(count(&live, "SELECT COUNT(*) FROM squadron_bank_snapshots"), bank_before);

        // Cursor reset replay through live ingest stays idempotent.
        live.execute("DELETE FROM journal_cursor", []).unwrap();
        ingest_directory(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM career_snapshots"), live_rows);
        assert_eq!(db::career_observations(&live, "statistics").len(), live_obs);

        let s = db::career_summary(&live, None).unwrap();
        assert_eq!(s.headline.systems_visited, Some(15031.0));
        let _ = fs::remove_dir_all(&dir);
    }
}
