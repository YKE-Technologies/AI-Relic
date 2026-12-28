//! Plan 49: Live Cockpit & Incident Log (SQLite).
//!
//! 'cockpit_incidents': one row per incident (heat warning, heat damage, shields down/up,
//! hull damage, under attack, systems shutdown, docking denied, died, resurrect).
//! Repeated 'HeatWarning' / 'UnderAttack' within 60 seconds of the previous one, same kind
//! and same system, collapse into one row whose 'repeat_count' holds the burst size.
//!
//! Dedup: the plan's UNIQUE (timestamp, kind, detail_json) is kept, with detail_json
//! NOT NULL DEFAULT '{}' so replays never slip past it through NULL semantics. Because a
//! collapsed row's count changes over time, the count lives in its own column and
//! detail_json stays stable. 'cockpit_incident_events' records every source event that has
//! been counted (keyed by timestamp, kind and its own stable detail), so replaying a burst
//! never increments a count twice.
//!
//! Live cockpit values (pips, balance, ...) are never written here; they stay in memory on
//! the telemetry path. Everything here is local. No network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const INCIDENTS_BACKFILL_KEY: &str = "cockpit_incidents_backfill_v1";

/// Plan 49 D2: repeat collapse window, in seconds (same kind and system).
pub const COLLAPSE_WINDOW_SECS: i64 = 60;

pub fn ensure_incidents_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS cockpit_incidents (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          kind TEXT NOT NULL,              -- 'heat_warning' | 'heat_damage' | 'shields_down' | 'shields_up' | 'hull_damage' | 'under_attack' | 'systems_shutdown' | 'docking_denied' | 'died' | 'resurrect'
          system_name TEXT, body_name TEXT, station_name TEXT,
          detail_json TEXT NOT NULL DEFAULT '{}',
          repeat_count INTEGER NOT NULL DEFAULT 1,
          last_timestamp TEXT NOT NULL DEFAULT '',
          UNIQUE (timestamp, kind, detail_json)
        );
        CREATE TABLE IF NOT EXISTS cockpit_incident_events (
          event_key TEXT PRIMARY KEY,
          incident_id INTEGER NOT NULL,
          timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cockpit_incidents_time ON cockpit_incidents (timestamp);
        CREATE INDEX IF NOT EXISTS idx_cockpit_incidents_kind ON cockpit_incidents (kind, last_timestamp);
        CREATE INDEX IF NOT EXISTS idx_cockpit_incident_events_inc ON cockpit_incident_events (incident_id);
        "#,
    )
    .map_err(|e| format!("ensure incidents schema: {e}"))
}

/// Where the commander was when the incident happened (from pilot_state on the live path,
/// or from a replayed location tracker during backfill).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct IncidentLocation {
    pub system_name: Option<String>,
    pub body_name: Option<String>,
    pub station_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CockpitIncidentRow {
    pub id: i64,
    pub timestamp: String,
    pub last_timestamp: String,
    pub kind: String,
    pub system_name: Option<String>,
    pub body_name: Option<String>,
    pub station_name: Option<String>,
    /// Parsed detail_json (stable fields only).
    pub detail: Value,
    pub repeat_count: i64,
    /// "low" | "medium" | "high"
    pub severity: String,
    /// True for DockingDenied with Reason Distance and for shields restored (hidden by default).
    pub low_priority: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CockpitIncidentFeed {
    pub incidents: Vec<CockpitIncidentRow>,
    /// Rows matching the time range and kind filter, before the low-priority filter.
    pub total_in_range: i64,
    /// Low-priority rows (Distance denials, shields restored) hidden by the default filter.
    pub hidden_low_priority: i64,
    pub backfill_done: bool,
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Maps a journal event to an incident kind. Returns None for non-incident events.
pub fn incident_kind(event_name: &str, ev: &Value) -> Option<&'static str> {
    Some(match event_name {
        "HeatWarning" => "heat_warning",
        "HeatDamage" => "heat_damage",
        "ShieldState" => {
            if ev.get("ShieldsUp").and_then(Value::as_bool).unwrap_or(false) {
                "shields_up"
            } else {
                "shields_down"
            }
        }
        "HullDamage" => "hull_damage",
        "UnderAttack" => "under_attack",
        "SystemsShutdown" => "systems_shutdown",
        "DockingDenied" => "docking_denied",
        "Died" => "died",
        "Resurrect" => "resurrect",
        _ => return None,
    })
}

/// Stable, key-sorted detail for an incident event. Never contains the repeat count.
pub fn incident_detail(kind: &str, ev: &Value) -> String {
    let mut m = Map::new();
    match kind {
        "shields_down" | "shields_up" => {
            if let Some(b) = ev.get("ShieldsUp").and_then(Value::as_bool) {
                m.insert("shieldsUp".into(), Value::Bool(b));
            }
        }
        "hull_damage" => {
            if let Some(h) = ev.get("Health").and_then(Value::as_f64) {
                if let Some(n) = serde_json::Number::from_f64(h) {
                    m.insert("health".into(), Value::Number(n));
                }
            }
            let fighter = ev.get("Fighter").and_then(Value::as_bool).unwrap_or(false);
            let player_pilot = ev.get("PlayerPilot").and_then(Value::as_bool);
            m.insert("fighter".into(), Value::Bool(fighter));
            if let Some(p) = player_pilot {
                m.insert("playerPilot".into(), Value::Bool(p));
            }
            // Plan 49 risk note: label whether the hit landed on the ship, a fighter or the SRV.
            let source = if fighter {
                "fighter"
            } else if player_pilot == Some(false) {
                "srv"
            } else {
                "ship"
            };
            m.insert("source".into(), Value::String(source.into()));
        }
        "under_attack" => {
            if let Some(t) = str_field(ev, "Target") {
                m.insert("target".into(), Value::String(t));
            }
        }
        "docking_denied" => {
            if let Some(r) = str_field(ev, "Reason") {
                m.insert("reason".into(), Value::String(r));
            }
            if let Some(s) = str_field(ev, "StationType") {
                m.insert("stationType".into(), Value::String(s));
            }
            if let Some(id) = ev.get("MarketID").and_then(Value::as_i64) {
                m.insert("marketId".into(), Value::from(id));
            }
        }
        "died" => {
            if let Some(k) = str_field(ev, "KillerName") {
                m.insert("killerName".into(), Value::String(k));
            }
            if let Some(k) = str_field(ev, "KillerShip") {
                m.insert("killerShip".into(), Value::String(k));
            }
            if let Some(k) = str_field(ev, "KillerRank") {
                m.insert("killerRank".into(), Value::String(k));
            }
            if let Some(killers) = ev.get("Killers").filter(|v| v.is_array()) {
                m.insert("killers".into(), killers.clone());
            }
        }
        "resurrect" => {
            if let Some(o) = str_field(ev, "Option") {
                m.insert("option".into(), Value::String(o));
            }
            if let Some(c) = ev.get("Cost").and_then(Value::as_i64) {
                m.insert("cost".into(), Value::from(c));
            }
            if let Some(b) = ev.get("Bankrupt").and_then(Value::as_bool) {
                m.insert("bankrupt".into(), Value::Bool(b));
            }
        }
        _ => {}
    }
    Value::Object(m).to_string()
}

fn is_collapsible(kind: &str) -> bool {
    matches!(kind, "heat_warning" | "under_attack")
}

fn parse_secs(ts: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(ts)
        .ok()
        .map(|d| d.timestamp())
}

fn same_system(a: Option<&str>, b: Option<&str>) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => x.eq_ignore_ascii_case(y),
        (None, None) => true,
        _ => false,
    }
}

/// Records one incident event. Returns true when a row was inserted or a burst count grew.
pub fn record_incident(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
    loc: &IncidentLocation,
) -> Result<bool, String> {
    let Some(kind) = incident_kind(event_name, ev) else {
        return Ok(false);
    };
    if ts.trim().is_empty() {
        return Ok(false);
    }
    let detail = incident_detail(kind, ev);
    let event_key = format!("{ts}|{kind}|{detail}");

    let seen: Option<i64> = conn
        .query_row(
            "SELECT incident_id FROM cockpit_incident_events WHERE event_key = ?1",
            params![event_key],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("lookup incident event: {e}"))?;
    if seen.is_some() {
        return Ok(false);
    }

    // DockingDenied names the station itself; otherwise use the docked station, if any.
    let station = str_field(ev, "StationName").or_else(|| loc.station_name.clone());

    if is_collapsible(kind) {
        if let Some(event_secs) = parse_secs(ts) {
            // Most recent burst of the same kind (any system), by its last counted event.
            let mut stmt = conn
                .prepare(
                    "SELECT id, system_name, last_timestamp, timestamp FROM cockpit_incidents
                     WHERE kind = ?1 ORDER BY last_timestamp DESC, id DESC",
                )
                .map_err(|e| format!("prepare burst lookup: {e}"))?;
            let rows: Vec<(i64, Option<String>, String, String)> = stmt
                .query_map(params![kind], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })
                .map_err(|e| format!("burst lookup: {e}"))?
                .filter_map(|r| r.ok())
                .collect();
            drop(stmt);
            for (id, sys, last_ts, first_ts) in rows {
                if !same_system(sys.as_deref(), loc.system_name.as_deref()) {
                    continue;
                }
                let anchor = if last_ts.is_empty() { first_ts } else { last_ts };
                let Some(anchor_secs) = parse_secs(&anchor) else {
                    continue;
                };
                let gap = event_secs - anchor_secs;
                if (0..=COLLAPSE_WINDOW_SECS).contains(&gap) {
                    conn.execute(
                        "INSERT OR IGNORE INTO cockpit_incident_events (event_key, incident_id, timestamp)
                         VALUES (?1, ?2, ?3)",
                        params![event_key, id, ts],
                    )
                    .map_err(|e| format!("record burst event: {e}"))?;
                    conn.execute(
                        "UPDATE cockpit_incidents SET
                           repeat_count = (SELECT COUNT(*) FROM cockpit_incident_events WHERE incident_id = ?1),
                           last_timestamp = CASE WHEN ?2 > last_timestamp THEN ?2 ELSE last_timestamp END
                         WHERE id = ?1",
                        params![id, ts],
                    )
                    .map_err(|e| format!("update burst count: {e}"))?;
                    return Ok(true);
                }
                break;
            }
        }
    }

    conn.execute(
        "INSERT OR IGNORE INTO cockpit_incidents
           (timestamp, kind, system_name, body_name, station_name, detail_json, repeat_count, last_timestamp)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?1)",
        params![ts, kind, loc.system_name, loc.body_name, station, detail],
    )
    .map_err(|e| format!("insert incident: {e}"))?;
    let id: i64 = conn
        .query_row(
            "SELECT id FROM cockpit_incidents WHERE timestamp = ?1 AND kind = ?2 AND detail_json = ?3",
            params![ts, kind, detail],
            |r| r.get(0),
        )
        .map_err(|e| format!("read incident id: {e}"))?;
    let added = conn
        .execute(
            "INSERT OR IGNORE INTO cockpit_incident_events (event_key, incident_id, timestamp)
             VALUES (?1, ?2, ?3)",
            params![event_key, id, ts],
        )
        .map_err(|e| format!("record incident event: {e}"))?;
    Ok(added > 0)
}

/// Clears incident rows only (manual rebuild / backfill). Touches no other table.
pub fn reset_incidents(conn: &Connection) -> Result<(), String> {
    conn.execute_batch("DELETE FROM cockpit_incident_events; DELETE FROM cockpit_incidents;")
        .map_err(|e| format!("reset incidents: {e}"))
}

pub fn count_incidents(conn: &Connection) -> Result<usize, String> {
    conn.query_row("SELECT COUNT(*) FROM cockpit_incidents", [], |r| r.get::<_, i64>(0))
        .map(|n| n.max(0) as usize)
        .map_err(|e| format!("count incidents: {e}"))
}

fn classify(kind: &str, detail: &Value) -> (String, bool) {
    let distance = kind == "docking_denied"
        && detail
            .get("reason")
            .and_then(Value::as_str)
            .map(|r| r.eq_ignore_ascii_case("Distance"))
            .unwrap_or(false);
    let severity = match kind {
        "died" | "systems_shutdown" => "high",
        "heat_damage" | "shields_down" | "hull_damage" | "under_attack" => "medium",
        "docking_denied" if !distance => "medium",
        _ => "low",
    };
    let low = distance || kind == "shields_up";
    (severity.to_string(), low)
}

/// Incident feed, newest first.
/// - 'since': inclusive RFC3339 lower bound on the incident timestamp (None = all time).
/// - 'kind': exact kind filter (None or empty = all kinds).
/// - 'include_low_priority': when false (default), Distance denials and shields-restored rows are hidden.
pub fn list_incidents(
    conn: &Connection,
    since: Option<&str>,
    kind: Option<&str>,
    include_low_priority: bool,
    limit: Option<i64>,
) -> Result<CockpitIncidentFeed, String> {
    ensure_incidents_schema(conn)?;
    let since = since.map(str::trim).filter(|s| !s.is_empty());
    let kind = kind.map(str::trim).filter(|s| !s.is_empty() && *s != "all");
    let limit = limit.unwrap_or(500).clamp(1, 5000);

    let mut stmt = conn
        .prepare(
            "SELECT id, timestamp, last_timestamp, kind, system_name, body_name, station_name,
                    detail_json, repeat_count
             FROM cockpit_incidents
             WHERE (?1 IS NULL OR timestamp >= ?1)
               AND (?2 IS NULL OR kind = ?2)
             ORDER BY timestamp DESC, id DESC",
        )
        .map_err(|e| format!("prepare incidents: {e}"))?;
    let rows = stmt
        .query_map(params![since, kind], |r| {
            let detail_raw: String = r.get(7)?;
            let ts: String = r.get(1)?;
            let last: String = r.get(2)?;
            Ok(CockpitIncidentRow {
                id: r.get(0)?,
                last_timestamp: if last.is_empty() { ts.clone() } else { last },
                timestamp: ts,
                kind: r.get(3)?,
                system_name: r.get(4)?,
                body_name: r.get(5)?,
                station_name: r.get(6)?,
                detail: serde_json::from_str(&detail_raw).unwrap_or(Value::Object(Map::new())),
                repeat_count: r.get::<_, i64>(8)?.max(1),
                severity: String::new(),
                low_priority: false,
            })
        })
        .map_err(|e| format!("query incidents: {e}"))?;

    let mut incidents = Vec::new();
    let mut total = 0i64;
    let mut hidden = 0i64;
    for row in rows {
        let mut row = row.map_err(|e| format!("read incident: {e}"))?;
        total += 1;
        let (severity, low) = classify(&row.kind, &row.detail);
        row.severity = severity;
        row.low_priority = low;
        if low && !include_low_priority {
            hidden += 1;
            continue;
        }
        if (incidents.len() as i64) < limit {
            incidents.push(row);
        }
    }
    let backfill_done = crate::db::get_setting_bool(conn, INCIDENTS_BACKFILL_KEY).unwrap_or(false);
    Ok(CockpitIncidentFeed {
        incidents,
        total_in_range: total,
        hidden_low_priority: hidden,
        backfill_done,
    })
}
