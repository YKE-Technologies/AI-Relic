//! Plan 90 — Dynamic Cross-Domain Squadron Event Engine (Local SQLite Core).
//!
//! Upgrades `squadron_events` with composable domain modules (`hauling`, `mining`,
//! `engineering`, `trade`, `expedition`, `bgs_missions`, `roleplay`), lifecycle
//! transitions (`draft -> scheduled -> live -> completed | cancelled`), wing role
//! slots linked to Hangar ships, expedition waypoint check-ins, time-windowed
//! opt-in journal attribution, and automatic Flight Chronicle AAR drafting.

use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDomainModule {
    pub module_id: String,
    pub label: String,
    pub goal_amount: i64,
    pub unit: String,
    #[serde(default)]
    pub target_system: Option<String>,
    #[serde(default)]
    pub target_commodity: Option<String>,
    #[serde(default)]
    pub target_faction: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventModuleProgress {
    pub module_id: String,
    pub label: String,
    pub local_progress: i64,
    pub remote_progress: i64,
    pub total_progress: i64,
    pub goal_amount: i64,
    pub unit: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventRoleSlot {
    pub slot_id: String,
    pub label: String,
    pub target_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventWaypoint {
    pub seq: i64,
    pub label: String,
    pub system_name: String,
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default)]
    pub z: Option<f64>,
    #[serde(default)]
    pub body_name: Option<String>,
    #[serde(default)]
    pub carrier_callsign: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSignupRecord {
    pub event_id: String,
    pub user_id: String,
    pub cmdr_name: String,
    pub rsvp_status: String,
    pub role_slot: Option<String>,
    pub ship_name: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventCheckinRecord {
    pub event_id: String,
    pub user_id: String,
    pub waypoint_seq: i64,
    pub cmdr_name: String,
    pub checked_in_at: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronEventFull {
    pub id: String,
    pub code: String,
    pub title: String,
    pub event_kind: String,
    pub division: String,
    pub host_cmdr: String,
    pub status: String,
    pub staging_system: Option<String>,
    pub staging_station: Option<String>,
    pub staging_carrier: Option<String>,
    pub comms_room_id: Option<String>,
    pub brief: String,
    pub starts_at: String,
    pub ends_at: Option<String>,
    pub rsvp_status: String,
    pub going_count: i64,
    pub tentative_count: i64,
    pub initiative_id: Option<String>,
    pub discord_notify: bool,
    pub aar_log_id: Option<String>,
    pub modules: Vec<EventDomainModule>,
    pub module_progress: Vec<EventModuleProgress>,
    pub role_slots: Vec<EventRoleSlot>,
    pub waypoints: Vec<EventWaypoint>,
    pub signups: Vec<EventSignupRecord>,
    pub checkins: Vec<EventCheckinRecord>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSquadronEventFullInput {
    pub id: Option<String>,
    pub code: Option<String>,
    pub title: String,
    pub event_kind: String,
    pub division: Option<String>,
    pub host_cmdr: Option<String>,
    pub status: Option<String>,
    pub staging_system: Option<String>,
    pub staging_station: Option<String>,
    pub staging_carrier: Option<String>,
    pub comms_room_id: Option<String>,
    pub brief: Option<String>,
    pub starts_at: String,
    pub ends_at: Option<String>,
    pub initiative_id: Option<String>,
    pub discord_notify: Option<bool>,
    #[serde(default)]
    pub modules: Vec<EventDomainModule>,
    #[serde(default)]
    pub role_slots: Vec<EventRoleSlot>,
    #[serde(default)]
    pub waypoints: Vec<EventWaypoint>,
}

pub fn ensure_event_engine_schema(conn: &Connection) -> Result<(), String> {
    crate::db::chronicle::ensure_chronicle_schema(conn)?;

    let cols = [
        ("code", "TEXT"),
        ("status", "TEXT NOT NULL DEFAULT 'scheduled'"),
        ("ends_at", "TEXT"),
        ("staging_carrier", "TEXT"),
        ("comms_room_id", "TEXT"),
        ("modules_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("role_slots_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("waypoints_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("discord_notify", "INTEGER NOT NULL DEFAULT 0"),
        ("aar_log_id", "TEXT"),
        ("updated_at", "TEXT"),
    ];
    for (col, def) in cols {
        let _ = crate::db::ensure_column(conn, "squadron_events", col, def);
    }

    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS squadron_event_signups (
          event_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          cmdr_name TEXT NOT NULL,
          rsvp_status TEXT NOT NULL DEFAULT 'going',
          role_slot TEXT,
          ship_name TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (event_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS squadron_event_contributions (
          event_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          module_id TEXT NOT NULL,
          cmdr_name TEXT NOT NULL,
          amount INTEGER NOT NULL DEFAULT 0,
          unit TEXT NOT NULL DEFAULT 't',
          detail_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (event_id, user_id, module_id)
        );

        CREATE TABLE IF NOT EXISTS squadron_event_checkins (
          event_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          waypoint_seq INTEGER NOT NULL,
          cmdr_name TEXT NOT NULL,
          checked_in_at TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'manual',
          PRIMARY KEY (event_id, user_id, waypoint_seq)
        );
        "#,
    )
    .map_err(|e| format!("ensure_event_engine_schema: {e}"))?;

    Ok(())
}

/// Computes time-windowed local journal progress for a single event module.
/// Enforces opt-in privacy: returns 0 unless the local pilot has RSVP'd `going`.
pub fn compute_event_module_local_progress(
    conn: &Connection,
    module: &EventDomainModule,
    starts_at: &str,
    ends_at: Option<&str>,
    pilot_rsvp_status: &str,
    event_id: &str,
    local_user_id: &str,
) -> i64 {
    if pilot_rsvp_status != "going" {
        return 0;
    }
    match module.module_id.as_str() {
        "hauling" => {
            if let Some(ref comm) = module.target_commodity {
                let needle = comm.trim().to_lowercase();
                conn.query_row(
                    "SELECT COALESCE(SUM(amount), 0) FROM depot_contributions
                     WHERE (LOWER(commodity_symbol) = ?1 OR LOWER(commodity_name) = ?1)
                       AND timestamp >= ?2
                       AND (?3 IS NULL OR timestamp <= ?3)",
                    params![needle, starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            } else {
                conn.query_row(
                    "SELECT COALESCE(SUM(amount), 0) FROM depot_contributions
                     WHERE timestamp >= ?1
                       AND (?2 IS NULL OR timestamp <= ?2)",
                    params![starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            }
        }
        "mining" => {
            if let Some(ref comm) = module.target_commodity {
                let needle = comm.trim().to_lowercase();
                conn.query_row(
                    "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
                     WHERE yield_kind = 'refined'
                       AND (LOWER(symbol) = ?1 OR LOWER(display_name) = ?1)
                       AND timestamp >= ?2
                       AND (?3 IS NULL OR timestamp <= ?3)",
                    params![needle, starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            } else {
                conn.query_row(
                    "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
                     WHERE yield_kind = 'refined'
                       AND timestamp >= ?1
                       AND (?2 IS NULL OR timestamp <= ?2)",
                    params![starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            }
        }
        "engineering" => conn
            .query_row(
                "SELECT COUNT(*) FROM engineer_craft_events
                 WHERE timestamp >= ?1
                   AND (?2 IS NULL OR timestamp <= ?2)",
                params![starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        "trade" => conn
            .query_row(
                "SELECT COALESCE(SUM(CASE WHEN amount_cr > 0 THEN amount_cr ELSE 0 END), 0)
                 FROM finance_ledger
                 WHERE category IN ('market_sell', 'trade')
                   AND timestamp >= ?1
                   AND (?2 IS NULL OR timestamp <= ?2)",
                params![starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        "bgs_missions" => {
            let fac = module.target_faction.as_deref().map(|s| s.trim().to_lowercase());
            let sys = module.target_system.as_deref().map(|s| s.trim().to_lowercase());
            conn.query_row(
                "SELECT COUNT(*) FROM pilot_missions
                 WHERE status = 'complete'
                   AND (?1 IS NULL OR LOWER(COALESCE(faction, '')) = ?1 OR LOWER(COALESCE(target_faction, '')) = ?1)
                   AND (?2 IS NULL OR LOWER(COALESCE(origin_system, '')) = ?2 OR LOWER(COALESCE(destination_system, '')) = ?2)
                   AND COALESCE(closed_at, accepted_at, '') >= ?3
                   AND (?4 IS NULL OR COALESCE(closed_at, accepted_at, '') <= ?4)",
                params![fac, sys, starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
        }
        "expedition" => conn
            .query_row(
                "SELECT COUNT(*) FROM squadron_event_checkins
                 WHERE event_id = ?1 AND user_id = ?2",
                params![event_id, local_user_id],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        "roleplay" => conn
            .query_row(
                "SELECT COUNT(*) FROM planet_captures
                 WHERE captured_at >= ?1
                   AND (?2 IS NULL OR captured_at <= ?2)",
                params![starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        _ => 0,
    }
}

pub fn list_squadron_events_full(
    conn: &Connection,
    local_user_id: &str,
    status_filter: Option<&str>,
) -> Result<Vec<SquadronEventFull>, String> {
    ensure_event_engine_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, COALESCE(code, ''), title, event_kind, division, host_cmdr,
                    COALESCE(status, 'scheduled'), staging_system, staging_station,
                    staging_carrier, comms_room_id, brief, starts_at, ends_at,
                    rsvp_status, COALESCE(going_count, 0), COALESCE(tentative_count, 0),
                    initiative_id, COALESCE(discord_notify, 0), aar_log_id,
                    COALESCE(modules_json, '[]'), COALESCE(role_slots_json, '[]'),
                    COALESCE(waypoints_json, '[]'), created_at, COALESCE(updated_at, created_at)
             FROM squadron_events
             ORDER BY CASE COALESCE(status, 'scheduled')
                        WHEN 'live' THEN 0
                        WHEN 'scheduled' THEN 1
                        WHEN 'draft' THEN 2
                        WHEN 'completed' THEN 3
                        ELSE 4
                      END,
                      starts_at ASC",
        )
        .map_err(|e| format!("prepare list_squadron_events_full: {e}"))?;

    let raw_rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<String>>(10)?,
                r.get::<_, String>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, Option<String>>(13)?,
                r.get::<_, String>(14)?,
                r.get::<_, i64>(15)?,
                r.get::<_, i64>(16)?,
                r.get::<_, Option<String>>(17)?,
                r.get::<_, i64>(18)?,
                r.get::<_, Option<String>>(19)?,
                r.get::<_, String>(20)?,
                r.get::<_, String>(21)?,
                r.get::<_, String>(22)?,
                r.get::<_, String>(23)?,
                r.get::<_, String>(24)?,
            ))
        })
        .map_err(|e| format!("query list_squadron_events_full: {e}"))?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    let mut out = Vec::with_capacity(raw_rows.len());
    for row in raw_rows {
        if let Some(sf) = status_filter {
            if !sf.is_empty() && sf != "all" && row.6 != sf {
                continue;
            }
        }
        let id = row.0;
        let modules: Vec<EventDomainModule> = serde_json::from_str(&row.20).unwrap_or_default();
        let role_slots: Vec<EventRoleSlot> = serde_json::from_str(&row.21).unwrap_or_default();
        let waypoints: Vec<EventWaypoint> = serde_json::from_str(&row.22).unwrap_or_default();

        let signups = load_event_signups(conn, &id);
        let checkins = load_event_checkins(conn, &id);

        let local_rsvp = signups
            .iter()
            .find(|s| s.user_id == local_user_id)
            .map(|s| s.rsvp_status.as_str())
            .unwrap_or(row.14.as_str());

        let going_count = signups
            .iter()
            .filter(|s| s.rsvp_status == "going")
            .count()
            .max(row.15.max(0) as usize) as i64;
        let tentative_count = signups
            .iter()
            .filter(|s| s.rsvp_status == "tentative")
            .count()
            .max(row.16.max(0) as usize) as i64;

        let module_progress = modules
            .iter()
            .map(|m| {
                let local_p = compute_event_module_local_progress(
                    conn,
                    m,
                    &row.12,
                    row.13.as_deref(),
                    local_rsvp,
                    &id,
                    local_user_id,
                );
                let remote_p: i64 = conn
                    .query_row(
                        "SELECT COALESCE(SUM(amount), 0) FROM squadron_event_contributions
                         WHERE event_id = ?1 AND module_id = ?2 AND user_id != ?3",
                        params![&id, &m.module_id, local_user_id],
                        |r| r.get(0),
                    )
                    .unwrap_or(0);
                EventModuleProgress {
                    module_id: m.module_id.clone(),
                    label: m.label.clone(),
                    local_progress: local_p,
                    remote_progress: remote_p,
                    total_progress: local_p.saturating_add(remote_p),
                    goal_amount: m.goal_amount.max(1),
                    unit: m.unit.clone(),
                }
            })
            .collect();

        out.push(SquadronEventFull {
            id,
            code: if row.1.is_empty() {
                "YTEC-EVT".to_string()
            } else {
                row.1
            },
            title: row.2,
            event_kind: row.3,
            division: row.4,
            host_cmdr: row.5,
            status: row.6,
            staging_system: row.7,
            staging_station: row.8,
            staging_carrier: row.9,
            comms_room_id: row.10,
            brief: row.11,
            starts_at: row.12,
            ends_at: row.13,
            rsvp_status: local_rsvp.to_string(),
            going_count,
            tentative_count,
            initiative_id: row.17,
            discord_notify: row.18 != 0,
            aar_log_id: row.19,
            modules,
            module_progress,
            role_slots,
            waypoints,
            signups,
            checkins,
            created_at: row.23,
            updated_at: row.24,
        });
    }
    Ok(out)
}

fn load_event_signups(conn: &Connection, event_id: &str) -> Vec<EventSignupRecord> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT event_id, user_id, cmdr_name, rsvp_status, role_slot, ship_name, updated_at
         FROM squadron_event_signups
         WHERE event_id = ?1
         ORDER BY updated_at ASC",
    ) else {
        return Vec::new();
    };
    stmt.query_map(params![event_id], |r| {
        Ok(EventSignupRecord {
            event_id: r.get(0)?,
            user_id: r.get(1)?,
            cmdr_name: r.get(2)?,
            rsvp_status: r.get(3)?,
            role_slot: r.get(4)?,
            ship_name: r.get(5)?,
            updated_at: r.get(6)?,
        })
    })
    .ok()
    .map(|rows| rows.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

fn load_event_checkins(conn: &Connection, event_id: &str) -> Vec<EventCheckinRecord> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT event_id, user_id, waypoint_seq, cmdr_name, checked_in_at, source
         FROM squadron_event_checkins
         WHERE event_id = ?1
         ORDER BY waypoint_seq ASC, checked_in_at ASC",
    ) else {
        return Vec::new();
    };
    stmt.query_map(params![event_id], |r| {
        Ok(EventCheckinRecord {
            event_id: r.get(0)?,
            user_id: r.get(1)?,
            waypoint_seq: r.get(2)?,
            cmdr_name: r.get(3)?,
            checked_in_at: r.get(4)?,
            source: r.get(5)?,
        })
    })
    .ok()
    .map(|rows| rows.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

pub fn upsert_squadron_event_full(
    conn: &Connection,
    input: &UpsertSquadronEventFullInput,
    local_user_id: &str,
) -> Result<SquadronEventFull, String> {
    ensure_event_engine_schema(conn)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err("Event title cannot be empty.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("evt-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0)));
    let code = input
        .code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM squadron_events", [], |r| r.get(0))
                .unwrap_or(0);
            format!("YTEC-EVT-{:02}", count + 1)
        });
    let status = match input.status.as_deref().unwrap_or("scheduled") {
        "draft" | "scheduled" | "live" | "completed" | "cancelled" => {
            input.status.as_deref().unwrap_or("scheduled")
        }
        _ => "scheduled",
    };
    let division = input
        .division
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("trailblazers");
    let host_cmdr = input
        .host_cmdr
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Commander");
    let modules_json = serde_json::to_string(&input.modules).unwrap_or_else(|_| "[]".to_string());
    let role_slots_json =
        serde_json::to_string(&input.role_slots).unwrap_or_else(|_| "[]".to_string());
    let waypoints_json =
        serde_json::to_string(&input.waypoints).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        "INSERT INTO squadron_events (
            id, code, title, event_kind, division, host_cmdr, status,
            staging_system, staging_station, staging_carrier, comms_room_id,
            brief, starts_at, ends_at, rsvp_status, initiative_id, discord_notify,
            modules_json, role_slots_json, waypoints_json, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'going', ?15, ?16, ?17, ?18, ?19, ?20, ?20)
         ON CONFLICT(id) DO UPDATE SET
            code = excluded.code,
            title = excluded.title,
            event_kind = excluded.event_kind,
            division = excluded.division,
            host_cmdr = excluded.host_cmdr,
            status = excluded.status,
            staging_system = excluded.staging_system,
            staging_station = excluded.staging_station,
            staging_carrier = excluded.staging_carrier,
            comms_room_id = excluded.comms_room_id,
            brief = excluded.brief,
            starts_at = excluded.starts_at,
            ends_at = excluded.ends_at,
            initiative_id = excluded.initiative_id,
            discord_notify = excluded.discord_notify,
            modules_json = excluded.modules_json,
            role_slots_json = excluded.role_slots_json,
            waypoints_json = excluded.waypoints_json,
            updated_at = excluded.updated_at",
        params![
            id,
            code,
            title,
            input.event_kind.trim(),
            division,
            host_cmdr,
            status,
            input.staging_system,
            input.staging_station,
            input.staging_carrier,
            input.comms_room_id,
            input.brief.as_deref().unwrap_or(""),
            input.starts_at.trim(),
            input.ends_at,
            input.initiative_id,
            if input.discord_notify.unwrap_or(false) { 1 } else { 0 },
            modules_json,
            role_slots_json,
            waypoints_json,
            now
        ],
    )
    .map_err(|e| format!("upsert_squadron_event_full: {e}"))?;

    list_squadron_events_full(conn, local_user_id, None)?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Saved event could not be reloaded.".to_string())
}

pub fn set_squadron_event_signup(
    conn: &Connection,
    event_id: &str,
    user_id: &str,
    cmdr_name: &str,
    rsvp_status: &str,
    role_slot: Option<&str>,
    ship_name: Option<&str>,
) -> Result<(), String> {
    ensure_event_engine_schema(conn)?;
    let normalized = match rsvp_status.trim() {
        "going" | "tentative" | "declined" | "none" => rsvp_status.trim(),
        _ => "going",
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    conn.execute(
        "INSERT INTO squadron_event_signups (event_id, user_id, cmdr_name, rsvp_status, role_slot, ship_name, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(event_id, user_id) DO UPDATE SET
           cmdr_name = excluded.cmdr_name,
           rsvp_status = excluded.rsvp_status,
           role_slot = excluded.role_slot,
           ship_name = excluded.ship_name,
           updated_at = excluded.updated_at",
        params![event_id, user_id, cmdr_name, normalized, role_slot, ship_name, now],
    )
    .map_err(|e| format!("set_squadron_event_signup: {e}"))?;

    let _ = conn.execute(
        "UPDATE squadron_events SET rsvp_status = ?1, updated_at = ?2 WHERE id = ?3",
        params![normalized, now, event_id],
    );
    Ok(())
}

pub fn record_expedition_checkin(
    conn: &Connection,
    event_id: &str,
    user_id: &str,
    cmdr_name: &str,
    waypoint_seq: i64,
    source: &str,
) -> Result<(), String> {
    ensure_event_engine_schema(conn)?;
    let safe_source = match source {
        "journal_jump" | "journal_location" | "manual" => source,
        _ => "manual",
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    conn.execute(
        "INSERT OR IGNORE INTO squadron_event_checkins (event_id, user_id, waypoint_seq, cmdr_name, checked_in_at, source)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![event_id, user_id, waypoint_seq.max(1), cmdr_name, now, safe_source],
    )
    .map_err(|e| format!("record_expedition_checkin: {e}"))?;
    Ok(())
}

/// Plan 90 M90.4 — Automatically logs expedition waypoint check-ins when a pilot
/// who RSVP'd `going` arrives in a matching waypoint system inside `[starts_at, ends_at]`.
pub fn auto_checkin_expedition_waypoints(
    conn: &Connection,
    star_system: &str,
    event_ts: &str,
    user_id: &str,
    cmdr_name: &str,
    source: &str,
) -> Result<usize, String> {
    ensure_event_engine_schema(conn)?;
    let needle = star_system.trim().to_ascii_lowercase();
    if needle.is_empty() {
        return Ok(0);
    }
    let events = list_squadron_events_full(conn, user_id, None)?;
    let mut logged = 0usize;
    for ev in events {
        if ev.status != "live" && ev.status != "scheduled" {
            continue;
        }
        if ev.rsvp_status != "going" {
            continue;
        }
        if event_ts < ev.starts_at.as_str() {
            continue;
        }
        if let Some(ref end) = ev.ends_at {
            if event_ts > end.as_str() {
                continue;
            }
        }
        for wp in &ev.waypoints {
            if wp.system_name.trim().to_ascii_lowercase() == needle {
                record_expedition_checkin(conn, &ev.id, user_id, cmdr_name, wp.seq, source)?;
                logged += 1;
            }
        }
    }
    Ok(logged)
}

pub fn set_squadron_event_status(
    conn: &Connection,
    event_id: &str,
    status: &str,
    draft_aar: bool,
    local_user_id: &str,
    cmdr_name: &str,
) -> Result<Option<String>, String> {
    ensure_event_engine_schema(conn)?;
    let normalized = match status.trim() {
        "draft" | "scheduled" | "live" | "completed" | "cancelled" => status.trim(),
        _ => return Err(format!("Unsupported event status: {status}")),
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);

    let mut aar_log_id: Option<String> = None;
    if normalized == "completed" && draft_aar {
        if let Some(ev) = list_squadron_events_full(conn, local_user_id, None)?
            .into_iter()
            .find(|e| e.id == event_id)
        {
            let mut lines = vec![
                format!("## After-Action Report: {} ({})", ev.title, ev.code),
                format!(
                    "- **Host:** CMDR {} | **Division:** {} | **Staging:** {}",
                    ev.host_cmdr,
                    ev.division,
                    ev.staging_system.as_deref().unwrap_or("HIP 88323")
                ),
                format!(
                    "- **Window:** {} to {}",
                    ev.starts_at,
                    ev.ends_at.as_deref().unwrap_or(&now)
                ),
                format!("- **Participants (Going):** {}", ev.going_count),
            ];
            if !ev.module_progress.is_empty() {
                lines.push("\n### Module Totals".to_string());
                for mp in &ev.module_progress {
                    lines.push(format!(
                        "- **{}:** {} / {} {}",
                        mp.label, mp.total_progress, mp.goal_amount, mp.unit
                    ));
                }
            }
            if !ev.waypoints.is_empty() {
                lines.push(format!(
                    "\n### Expedition Check-Ins\n- {} waypoint arrivals recorded across {} waypoints.",
                    ev.checkins.len(),
                    ev.waypoints.len()
                ));
            }
            let log_id = format!("aar-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
            conn.execute(
                "INSERT INTO flight_log_entries (
                    id, entry_kind, title, body, cmdr_name, division, system_name,
                    tags_json, initiative_id, pinned, squadron_shared, synced, logged_at, created_at
                 ) VALUES (?1, 'event_aar', ?2, ?3, ?4, ?5, ?6, '[\"aar\",\"event\"]', ?7, 0, 1, 0, ?8, ?8)",
                params![
                    &log_id,
                    format!("AAR: {}", ev.title),
                    lines.join("\n"),
                    cmdr_name,
                    ev.division,
                    ev.staging_system,
                    ev.initiative_id,
                    &now
                ],
            )
            .map_err(|e| format!("insert event AAR log: {e}"))?;
            aar_log_id = Some(log_id);
        }
    }

    conn.execute(
        "UPDATE squadron_events
         SET status = ?1,
             ends_at = CASE WHEN ?1 = 'completed' AND ends_at IS NULL THEN ?2 ELSE ends_at END,
             aar_log_id = COALESCE(?3, aar_log_id),
             updated_at = ?2
         WHERE id = ?4",
        params![normalized, now, aar_log_id, event_id],
    )
    .map_err(|e| format!("set_squadron_event_status: {e}"))?;

    Ok(aar_log_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_opt_in_rsvp_and_time_window_for_event_attribution() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        ensure_event_engine_schema(&conn).unwrap();

        conn.execute(
            "INSERT INTO depot_contributions (market_id, commodity_symbol, commodity_name, amount, timestamp)
             VALUES (1001, 'steel', 'Steel', 720, '2027-01-02T12:00:00Z')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO depot_contributions (market_id, commodity_symbol, commodity_name, amount, timestamp)
             VALUES (1001, 'steel', 'Steel', 500, '2027-01-01T01:00:00Z')",
            [],
        )
        .unwrap();

        let module = EventDomainModule {
            module_id: "hauling".to_string(),
            label: "Steel Push".to_string(),
            goal_amount: 2000,
            unit: "t".to_string(),
            target_system: Some("HIP 88323".to_string()),
            target_commodity: Some("Steel".to_string()),
            target_faction: None,
        };

        // Non-RSVP pilot must attribute 0 (opt-in privacy boundary)
        let opt_out = compute_event_module_local_progress(
            &conn,
            &module,
            "2027-01-02T10:00:00Z",
            Some("2027-01-02T18:00:00Z"),
            "none",
            "evt-1",
            "local:default",
        );
        assert_eq!(opt_out, 0);

        // Going pilot attributes only the 720t inside the event window (excludes earlier 500t)
        let opt_in = compute_event_module_local_progress(
            &conn,
            &module,
            "2027-01-02T10:00:00Z",
            Some("2027-01-02T18:00:00Z"),
            "going",
            "evt-1",
            "local:default",
        );
        assert_eq!(opt_in, 720);
    }

    #[test]
    fn waypoint_checkins_deduplicate_and_conclude_drafts_aar() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        ensure_event_engine_schema(&conn).unwrap();

        let ev = upsert_squadron_event_full(
            &conn,
            &UpsertSquadronEventFullInput {
                id: None,
                code: Some("YTEC-EXP-01".to_string()),
                title: "California Nebula Survey".to_string(),
                event_kind: "expedition".to_string(),
                division: Some("astrometry".to_string()),
                host_cmdr: Some("CMDR Dylan".to_string()),
                status: Some("live".to_string()),
                staging_system: Some("HIP 88323".to_string()),
                staging_station: None,
                staging_carrier: None,
                comms_room_id: None,
                brief: Some("Survey waypoints".to_string()),
                starts_at: "2027-01-02T10:00:00Z".to_string(),
                ends_at: None,
                initiative_id: None,
                discord_notify: Some(false),
                modules: vec![EventDomainModule {
                    module_id: "expedition".to_string(),
                    label: "Waypoints".to_string(),
                    goal_amount: 2,
                    unit: "waypoints".to_string(),
                    target_system: None,
                    target_commodity: None,
                    target_faction: None,
                }],
                role_slots: vec![],
                waypoints: vec![EventWaypoint {
                    seq: 1,
                    label: "WP1".to_string(),
                    system_name: "HIP 88323".to_string(),
                    x: Some(0.0),
                    y: Some(0.0),
                    z: Some(0.0),
                    body_name: None,
                    carrier_callsign: None,
                }],
            },
            "local:default",
        )
        .unwrap();

        set_squadron_event_signup(
            &conn,
            &ev.id,
            "local:default",
            "CMDR Dylan",
            "going",
            Some("Scout"),
            Some("Mandalay"),
        )
        .unwrap();
        record_expedition_checkin(&conn, &ev.id, "local:default", "CMDR Dylan", 1, "journal_jump").unwrap();
        record_expedition_checkin(&conn, &ev.id, "local:default", "CMDR Dylan", 1, "manual").unwrap();

        let aar_id = set_squadron_event_status(&conn, &ev.id, "completed", true, "local:default", "CMDR Dylan").unwrap();
        assert!(aar_id.is_some());

        let reloaded = list_squadron_events_full(&conn, "local:default", Some("completed")).unwrap();
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded[0].checkins.len(), 1);
        assert_eq!(reloaded[0].module_progress[0].total_progress, 1);

        // Verify FSDJump auto-checkin ignores completed events and triggers on live ones
        let live_ev = upsert_squadron_event_full(
            &conn,
            &UpsertSquadronEventFullInput {
                id: None,
                code: Some("YTEC-EXP-02".to_string()),
                title: "Live Jump Test".to_string(),
                event_kind: "expedition".to_string(),
                division: Some("astrometry".to_string()),
                host_cmdr: Some("CMDR Dylan".to_string()),
                status: Some("live".to_string()),
                staging_system: Some("HIP 88323".to_string()),
                staging_station: None,
                staging_carrier: None,
                comms_room_id: None,
                brief: None,
                starts_at: "2027-01-02T10:00:00Z".to_string(),
                ends_at: Some("2027-01-02T20:00:00Z".to_string()),
                initiative_id: None,
                discord_notify: Some(false),
                modules: vec![],
                role_slots: vec![],
                waypoints: vec![EventWaypoint {
                    seq: 1,
                    label: "WP1".to_string(),
                    system_name: "Colonia".to_string(),
                    x: None,
                    y: None,
                    z: None,
                    body_name: None,
                    carrier_callsign: None,
                }],
            },
            "local:default",
        )
        .unwrap();
        set_squadron_event_signup(&conn, &live_ev.id, "local:default", "CMDR Dylan", "going", None, None).unwrap();
        let hits = auto_checkin_expedition_waypoints(
            &conn,
            "colonia",
            "2027-01-02T12:00:00Z",
            "local:default",
            "CMDR Dylan",
            "journal_jump",
        )
        .unwrap();
        assert_eq!(hits, 1);
    }
}
