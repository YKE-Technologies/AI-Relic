//! Plan 80 (M80.1): Local-only journal wing state tracker.
//!
//! Tracks Elite Dangerous `WingJoin`, `WingAdd`, `WingLeave`, `WingInvite`, and
//! `Shutdown` events from live journals so the frontend can cross-reference
//! active in-game wingmates against approved YTEC squadron roster members.
//! Local-only: persisted to `app_settings` (`pilot_active_wing_json`) and
//! never transmitted publicly.

use crate::db;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{Mutex, OnceLock};

pub const ACTIVE_WING_SETTING_KEY: &str = "pilot_active_wing_json";
const MAX_WING_INVITES: usize = 8;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWingState {
    pub in_wing: bool,
    #[serde(default)]
    pub members: Vec<String>,
    #[serde(default)]
    pub pending_invites: Vec<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

static WING_STATE_CACHE: OnceLock<Mutex<Option<ActiveWingState>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<ActiveWingState>> {
    WING_STATE_CACHE.get_or_init(|| Mutex::new(None))
}

pub fn is_wing_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "WingJoin" | "WingAdd" | "WingLeave" | "WingInvite" | "Shutdown"
    )
}

pub fn current_state() -> Option<ActiveWingState> {
    cache().lock().ok().and_then(|g| g.clone())
}

pub fn hydrate_if_empty(conn: &Connection) {
    let Ok(mut guard) = cache().lock() else {
        return;
    };
    if guard.is_some() {
        return;
    }
    *guard = Some(load_wing_state(conn));
}

pub fn load_wing_state(conn: &Connection) -> ActiveWingState {
    db::get_setting_str(conn, ACTIVE_WING_SETTING_KEY)
        .and_then(|raw| serde_json::from_str::<ActiveWingState>(&raw).ok())
        .unwrap_or_default()
}

fn save_wing_state(conn: &Connection, state: &ActiveWingState) -> Result<(), String> {
    let encoded = serde_json::to_string(state).map_err(|e| format!("serialize wing state: {e}"))?;
    db::set_setting_str(conn, ACTIVE_WING_SETTING_KEY, &encoded)?;
    if let Ok(mut guard) = cache().lock() {
        *guard = Some(state.clone());
    }
    Ok(())
}

fn push_unique_ci(list: &mut Vec<String>, raw: &str) {
    let name = raw.trim();
    if name.is_empty() {
        return;
    }
    if !list.iter().any(|existing| existing.eq_ignore_ascii_case(name)) {
        list.push(name.to_string());
    }
}

fn remove_ci(list: &mut Vec<String>, raw: &str) {
    let name = raw.trim();
    if name.is_empty() {
        return;
    }
    list.retain(|existing| !existing.eq_ignore_ascii_case(name));
}

/// Applies a single Elite Dangerous journal wing event to the local wing state.
/// Returns `Ok(true)` if the state changed.
pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    if !is_wing_event(event_name) {
        return Ok(false);
    }

    let prev = load_wing_state(conn);
    let mut next = prev.clone();

    match event_name {
        "WingJoin" => {
            next.in_wing = true;
            next.members.clear();
            if let Some(others) = ev.get("Others").and_then(Value::as_array) {
                for item in others {
                    if let Some(name) = item.as_str() {
                        push_unique_ci(&mut next.members, name);
                        remove_ci(&mut next.pending_invites, name);
                    }
                }
            }
            if !ts.is_empty() {
                next.updated_at = Some(ts.to_string());
            }
        }
        "WingAdd" => {
            next.in_wing = true;
            if let Some(name) = ev.get("Name").and_then(Value::as_str) {
                push_unique_ci(&mut next.members, name);
                remove_ci(&mut next.pending_invites, name);
            }
            if !ts.is_empty() {
                next.updated_at = Some(ts.to_string());
            }
        }
        "WingInvite" => {
            if let Some(name) = ev.get("Name").and_then(Value::as_str) {
                push_unique_ci(&mut next.pending_invites, name);
                if next.pending_invites.len() > MAX_WING_INVITES {
                    let excess = next.pending_invites.len() - MAX_WING_INVITES;
                    next.pending_invites.drain(0..excess);
                }
                if !ts.is_empty() {
                    next.updated_at = Some(ts.to_string());
                }
            }
        }
        "WingLeave" | "Shutdown" => {
            if !next.in_wing && next.members.is_empty() && next.pending_invites.is_empty() {
                return Ok(false);
            }
            next.in_wing = false;
            next.members.clear();
            next.pending_invites.clear();
            if !ts.is_empty() {
                next.updated_at = Some(ts.to_string());
            }
        }
        _ => return Ok(false),
    }

    if next == prev {
        return Ok(false);
    }
    save_wing_state(conn, &next)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );",
        )
        .expect("app_settings schema");
        conn
    }

    #[test]
    fn plan80_tracks_wing_join_add_invite_and_leave() {
        let conn = test_conn();

        assert!(handle_event(
            &conn,
            "WingInvite",
            &json!({ "Name": "Argent" }),
            "2026-12-29T05:00:00Z"
        )
        .unwrap());
        let s1 = load_wing_state(&conn);
        assert!(!s1.in_wing);
        assert_eq!(s1.pending_invites, vec!["Argent"]);

        assert!(handle_event(
            &conn,
            "WingJoin",
            &json!({ "Others": ["Argent", "Vesper"] }),
            "2026-12-29T05:01:00Z"
        )
        .unwrap());
        let s2 = load_wing_state(&conn);
        assert!(s2.in_wing);
        assert_eq!(s2.members, vec!["Argent", "Vesper"]);
        assert!(s2.pending_invites.is_empty());

        assert!(handle_event(
            &conn,
            "WingAdd",
            &json!({ "Name": "Kestrel" }),
            "2026-12-29T05:02:00Z"
        )
        .unwrap());
        let s3 = load_wing_state(&conn);
        assert_eq!(s3.members, vec!["Argent", "Vesper", "Kestrel"]);

        assert!(handle_event(
            &conn,
            "WingLeave",
            &json!({}),
            "2026-12-29T05:10:00Z"
        )
        .unwrap());
        let s4 = load_wing_state(&conn);
        assert!(!s4.in_wing);
        assert!(s4.members.is_empty());
        assert!(s4.pending_invites.is_empty());
    }
}
