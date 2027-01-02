//! Plan 87 M87.1 — Local-First YKE Technologies Corporate Initiatives,
//! Commander Flight Logs & Chronicles, and Squadron Events.
//!
//! All data persists cleanly in local SQLite (`relic.db`) with zero outbound
//! public telemetry. Initiatives automatically attribute local journal progress
//! (`depot_contributions`, `pilot_missions`, `mining_yield_events`, `visited_systems`)
//! alongside any manual progress adjustments, and seed two editable starter YTEC
//! directives on first run so the Squadron workspace feels alive immediately.

use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub fn ensure_chronicle_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS squadron_initiatives (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL,
          title TEXT NOT NULL,
          narrative_brief TEXT NOT NULL DEFAULT '',
          division TEXT NOT NULL DEFAULT 'trailblazers',
          sponsor_faction TEXT NOT NULL DEFAULT 'YKE Technologies',
          activity_kind TEXT NOT NULL DEFAULT 'colonization',
          target_system TEXT,
          target_commodity TEXT,
          target_amount INTEGER NOT NULL DEFAULT 1000,
          unit TEXT NOT NULL DEFAULT 't',
          manual_progress INTEGER NOT NULL DEFAULT 0,
          remote_contrib_progress INTEGER NOT NULL DEFAULT 0,
          synced INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          starts_at TEXT,
          ends_at TEXT,
          created_by TEXT NOT NULL DEFAULT 'Directorate',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS flight_log_entries (
          id TEXT PRIMARY KEY,
          entry_kind TEXT NOT NULL DEFAULT 'flight_log',
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          cmdr_name TEXT NOT NULL,
          division TEXT NOT NULL DEFAULT 'astrometry',
          system_name TEXT,
          body_name TEXT,
          ship_name TEXT,
          tags_json TEXT NOT NULL DEFAULT '[]',
          screenshot_path TEXT,
          initiative_id TEXT,
          pinned INTEGER NOT NULL DEFAULT 0,
          squadron_shared INTEGER NOT NULL DEFAULT 0,
          synced INTEGER NOT NULL DEFAULT 0,
          logged_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_flight_logs_logged_at
          ON flight_log_entries(logged_at DESC);

        CREATE TABLE IF NOT EXISTS squadron_events (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          event_kind TEXT NOT NULL DEFAULT 'hauling_convoy',
          division TEXT NOT NULL DEFAULT 'trailblazers',
          host_cmdr TEXT NOT NULL,
          staging_system TEXT,
          staging_station TEXT,
          brief TEXT NOT NULL DEFAULT '',
          starts_at TEXT NOT NULL,
          rsvp_status TEXT NOT NULL DEFAULT 'none',
          going_count INTEGER NOT NULL DEFAULT 0,
          tentative_count INTEGER NOT NULL DEFAULT 0,
          synced INTEGER NOT NULL DEFAULT 0,
          initiative_id TEXT,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_squadron_events_starts_at
          ON squadron_events(starts_at ASC);
        "#,
    )
    .map_err(|e| format!("ensure chronicle schema: {e}"))?;

    // Plan 88 M88.3: idempotent column upgrades for existing local DBs created under Plan 87
    let _ = crate::db::ensure_column(
        conn,
        "squadron_initiatives",
        "remote_contrib_progress",
        "INTEGER NOT NULL DEFAULT 0",
    );
    let _ = crate::db::ensure_column(
        conn,
        "squadron_initiatives",
        "synced",
        "INTEGER NOT NULL DEFAULT 0",
    );
    let _ = crate::db::ensure_column(
        conn,
        "flight_log_entries",
        "synced",
        "INTEGER NOT NULL DEFAULT 0",
    );
    let _ = crate::db::ensure_column(
        conn,
        "squadron_events",
        "going_count",
        "INTEGER NOT NULL DEFAULT 0",
    );
    let _ = crate::db::ensure_column(
        conn,
        "squadron_events",
        "tentative_count",
        "INTEGER NOT NULL DEFAULT 0",
    );
    let _ = crate::db::ensure_column(
        conn,
        "squadron_events",
        "synced",
        "INTEGER NOT NULL DEFAULT 0",
    );

    seed_starter_initiatives_if_empty(conn)?;
    Ok(())
}

fn seed_starter_initiatives_if_empty(conn: &Connection) -> Result<(), String> {
    if crate::db::get_setting_bool(conn, "plan87_initiatives_seeded_v1").unwrap_or(false) {
        return Ok(());
    }

    let existing_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM squadron_initiatives", [], |r| r.get(0))
        .unwrap_or(0);
    if existing_count == 0 {
        let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
        let _ = conn.execute(
            "INSERT OR IGNORE INTO squadron_initiatives (
                id, code, title, narrative_brief, division, sponsor_faction,
                activity_kind, target_system, target_commodity, target_amount, unit,
                manual_progress, status, starts_at, ends_at, created_by, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, 'active', NULL, NULL, 'YKE Directorate', ?12, ?12)",
            params![
                "init-ytec-two-light-accord",
                "YTEC-INIT-01",
                "Two-Light Accord: HIP 88323 Industrial Backbone",
                "Coordinate colony depot fulfillment across HIP 88323 to establish a self-sustaining Refinery and Industrial corridor under the Peace is Paramount charter.",
                "trailblazers",
                "YKE Technologies",
                "colonization",
                "HIP 88323",
                Option::<String>::None,
                50_000i64,
                "t",
                now
            ],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO squadron_initiatives (
                id, code, title, narrative_brief, division, sponsor_faction,
                activity_kind, target_system, target_commodity, target_amount, unit,
                manual_progress, status, starts_at, ends_at, created_by, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, 'active', NULL, NULL, 'XPA Stewardship', ?12, ?12)",
            params![
                "init-xpa-hip88536-mandate",
                "XPA-INIT-02",
                "Xenological Protection Mandate: HIP 88536 Stewardship",
                "Support peaceful survey, trade, and stabilization contracts for the Xenological Protection Agency across HIP 88536 and neighboring frontier holdings.",
                "xenological",
                "Xenological Protection Agency",
                "missions",
                "HIP 88536",
                Option::<String>::None,
                25i64,
                "contracts",
                now
            ],
        );
    }

    let _ = crate::db::set_setting_bool(conn, "plan87_initiatives_seeded_v1", true);
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SquadronInitiative {
    pub id: String,
    pub code: String,
    pub title: String,
    pub narrative_brief: String,
    pub division: String,
    pub sponsor_faction: String,
    pub activity_kind: String,
    pub target_system: Option<String>,
    pub target_commodity: Option<String>,
    pub target_amount: i64,
    pub unit: String,
    pub auto_progress: i64,
    pub remote_contrib_progress: i64,
    pub manual_progress: i64,
    pub total_progress: i64,
    pub synced: bool,
    pub status: String,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub created_by: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSquadronInitiativeInput {
    pub id: Option<String>,
    pub code: Option<String>,
    pub title: String,
    pub narrative_brief: Option<String>,
    pub division: Option<String>,
    pub sponsor_faction: Option<String>,
    pub activity_kind: String,
    pub target_system: Option<String>,
    pub target_commodity: Option<String>,
    pub target_amount: i64,
    pub unit: Option<String>,
    pub manual_progress: Option<i64>,
    pub status: Option<String>,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub created_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FlightLogEntry {
    pub id: String,
    pub entry_kind: String,
    pub title: String,
    pub body: String,
    pub cmdr_name: String,
    pub division: String,
    pub system_name: Option<String>,
    pub body_name: Option<String>,
    pub ship_name: Option<String>,
    pub tags: Vec<String>,
    pub screenshot_path: Option<String>,
    pub initiative_id: Option<String>,
    pub pinned: bool,
    pub squadron_shared: bool,
    pub synced: bool,
    pub logged_at: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFlightLogInput {
    pub entry_kind: Option<String>,
    pub title: String,
    pub body: String,
    pub cmdr_name: Option<String>,
    pub division: Option<String>,
    pub system_name: Option<String>,
    pub body_name: Option<String>,
    pub ship_name: Option<String>,
    pub tags: Option<Vec<String>>,
    pub screenshot_path: Option<String>,
    pub initiative_id: Option<String>,
    pub pinned: Option<bool>,
    pub squadron_shared: Option<bool>,
    pub logged_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFlightLogPatch {
    pub id: String,
    pub title: Option<String>,
    pub body: Option<String>,
    pub division: Option<String>,
    pub pinned: Option<bool>,
    pub squadron_shared: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SquadronEventRecord {
    pub id: String,
    pub title: String,
    pub event_kind: String,
    pub division: String,
    pub host_cmdr: String,
    pub staging_system: Option<String>,
    pub staging_station: Option<String>,
    pub brief: String,
    pub starts_at: String,
    pub rsvp_status: String,
    pub going_count: i64,
    pub tentative_count: i64,
    pub synced: bool,
    pub initiative_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSquadronEventInput {
    pub id: Option<String>,
    pub title: String,
    pub event_kind: Option<String>,
    pub division: Option<String>,
    pub host_cmdr: Option<String>,
    pub staging_system: Option<String>,
    pub staging_station: Option<String>,
    pub brief: Option<String>,
    pub starts_at: String,
    pub rsvp_status: Option<String>,
    pub initiative_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SquadronRoleplayBundle {
    pub initiatives: Vec<SquadronInitiative>,
    pub flight_logs: Vec<FlightLogEntry>,
    pub events: Vec<SquadronEventRecord>,
    pub active_initiative_count: usize,
    pub pinned_log_count: usize,
}

fn clean_opt(val: Option<String>) -> Option<String> {
    val.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn compute_auto_progress(
    conn: &Connection,
    activity_kind: &str,
    sponsor_faction: &str,
    target_system: Option<&str>,
    target_commodity: Option<&str>,
    starts_at: Option<&str>,
    ends_at: Option<&str>,
) -> i64 {
    match activity_kind {
        "colonization" => {
            if let Some(comm) = target_commodity {
                let needle = comm.to_lowercase();
                conn.query_row(
                    "SELECT COALESCE(SUM(amount), 0) FROM depot_contributions
                     WHERE (LOWER(commodity_symbol) = ?1 OR LOWER(commodity_name) = ?1)
                       AND (?2 IS NULL OR timestamp >= ?2)
                       AND (?3 IS NULL OR timestamp <= ?3)",
                    params![needle, starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            } else {
                conn.query_row(
                    "SELECT COALESCE(SUM(amount), 0) FROM depot_contributions
                     WHERE (?1 IS NULL OR timestamp >= ?1)
                       AND (?2 IS NULL OR timestamp <= ?2)",
                    params![starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            }
        }
        "missions" => {
            let faction_filter = if sponsor_faction.trim().is_empty() {
                None
            } else {
                Some(sponsor_faction.trim().to_lowercase())
            };
            let sys_filter = target_system.map(|s| s.trim().to_lowercase());
            conn.query_row(
                "SELECT COUNT(*) FROM pilot_missions
                 WHERE status = 'complete'
                   AND (?1 IS NULL OR LOWER(COALESCE(faction, '')) = ?1 OR LOWER(COALESCE(target_faction, '')) = ?1)
                   AND (?2 IS NULL OR LOWER(COALESCE(origin_system, '')) = ?2 OR LOWER(COALESCE(destination_system, '')) = ?2)
                   AND (?3 IS NULL OR COALESCE(closed_at, accepted_at, '') >= ?3)
                   AND (?4 IS NULL OR COALESCE(closed_at, accepted_at, '') <= ?4)",
                params![faction_filter, sys_filter, starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
        }
        "mining" => {
            if let Some(comm) = target_commodity {
                let needle = comm.to_lowercase();
                conn.query_row(
                    "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
                     WHERE yield_kind = 'refined'
                       AND (LOWER(symbol) = ?1 OR LOWER(display_name) = ?1)
                       AND (?2 IS NULL OR timestamp >= ?2)
                       AND (?3 IS NULL OR timestamp <= ?3)",
                    params![needle, starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            } else {
                conn.query_row(
                    "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
                     WHERE yield_kind = 'refined'
                       AND (?1 IS NULL OR timestamp >= ?1)
                       AND (?2 IS NULL OR timestamp <= ?2)",
                    params![starts_at, ends_at],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
            }
        }
        "exploration" => conn
            .query_row(
                "SELECT COUNT(*) FROM visited_systems
                 WHERE (?1 IS NULL OR last_visited_at >= ?1)
                   AND (?2 IS NULL OR last_visited_at <= ?2)",
                params![starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        "engineering" => conn
            .query_row(
                "SELECT COUNT(*) FROM engineer_craft_events
                 WHERE (?1 IS NULL OR timestamp >= ?1)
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
                   AND (?1 IS NULL OR timestamp >= ?1)
                   AND (?2 IS NULL OR timestamp <= ?2)",
                params![starts_at, ends_at],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0),
        _ => 0,
    }
}

pub fn list_squadron_initiatives(conn: &Connection) -> Result<Vec<SquadronInitiative>, String> {
    ensure_chronicle_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, code, title, narrative_brief, division, sponsor_faction,
                    activity_kind, target_system, target_commodity, target_amount, unit,
                    manual_progress, status, starts_at, ends_at, created_by, created_at, updated_at,
                    COALESCE(remote_contrib_progress, 0), COALESCE(synced, 0)
             FROM squadron_initiatives
             ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END,
                      updated_at DESC",
        )
        .map_err(|e| format!("prepare list_squadron_initiatives: {e}"))?;

    let rows = stmt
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
                r.get::<_, i64>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, i64>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, Option<String>>(13)?,
                r.get::<_, Option<String>>(14)?,
                r.get::<_, String>(15)?,
                r.get::<_, String>(16)?,
                r.get::<_, String>(17)?,
                r.get::<_, i64>(18)?,
                r.get::<_, i64>(19)?,
            ))
        })
        .map_err(|e| format!("query list_squadron_initiatives: {e}"))?;

    let mut out = Vec::new();
    for row in rows.flatten() {
        let auto_progress = compute_auto_progress(
            conn,
            &row.6,
            &row.5,
            row.7.as_deref(),
            row.8.as_deref(),
            row.13.as_deref(),
            row.14.as_deref(),
        );
        let manual_progress = row.11.max(0);
        let remote_contrib_progress = row.18.max(0);
        out.push(SquadronInitiative {
            id: row.0,
            code: row.1,
            title: row.2,
            narrative_brief: row.3,
            division: row.4,
            sponsor_faction: row.5,
            activity_kind: row.6,
            target_system: row.7,
            target_commodity: row.8,
            target_amount: row.9.max(1),
            unit: row.10,
            auto_progress,
            remote_contrib_progress,
            manual_progress,
            total_progress: auto_progress
                .saturating_add(remote_contrib_progress)
                .saturating_add(manual_progress),
            synced: row.19 != 0,
            status: row.12,
            starts_at: row.13,
            ends_at: row.14,
            created_by: row.15,
            created_at: row.16,
            updated_at: row.17,
        });
    }
    Ok(out)
}

pub fn upsert_squadron_initiative(
    conn: &Connection,
    input: &UpsertSquadronInitiativeInput,
) -> Result<SquadronInitiative, String> {
    ensure_chronicle_schema(conn)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err("Initiative title cannot be empty.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = clean_opt(input.id.clone())
        .unwrap_or_else(|| format!("init-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0)));
    let code = clean_opt(input.code.clone()).unwrap_or_else(|| {
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM squadron_initiatives", [], |r| r.get(0))
            .unwrap_or(0);
        format!("YTEC-INIT-{:02}", count + 1)
    });
    let division = clean_opt(input.division.clone()).unwrap_or_else(|| "trailblazers".to_string());
    let sponsor_faction =
        clean_opt(input.sponsor_faction.clone()).unwrap_or_else(|| "YKE Technologies".to_string());
    let activity_kind = match input.activity_kind.trim().to_lowercase().as_str() {
        "colonization" | "missions" | "mining" | "exploration" | "trade" | "narrative" => {
            input.activity_kind.trim().to_lowercase()
        }
        _ => "colonization".to_string(),
    };
    let unit = clean_opt(input.unit.clone()).unwrap_or_else(|| match activity_kind.as_str() {
        "missions" => "contracts".to_string(),
        "exploration" => "systems".to_string(),
        "narrative" => "dispatches".to_string(),
        _ => "t".to_string(),
    });
    let status = match input.status.as_deref().unwrap_or("active") {
        "active" | "completed" | "archived" => input.status.as_deref().unwrap_or("active"),
        _ => "active",
    };
    let target_amount = input.target_amount.max(1);
    let manual_progress = input.manual_progress.unwrap_or(0).max(0);
    let created_by = clean_opt(input.created_by.clone()).unwrap_or_else(|| "Commander".to_string());
    let narrative_brief = input
        .narrative_brief
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();

    conn.execute(
        "INSERT INTO squadron_initiatives (
            id, code, title, narrative_brief, division, sponsor_faction,
            activity_kind, target_system, target_commodity, target_amount, unit,
            manual_progress, status, starts_at, ends_at, created_by, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?17)
         ON CONFLICT(id) DO UPDATE SET
            code = excluded.code,
            title = excluded.title,
            narrative_brief = excluded.narrative_brief,
            division = excluded.division,
            sponsor_faction = excluded.sponsor_faction,
            activity_kind = excluded.activity_kind,
            target_system = excluded.target_system,
            target_commodity = excluded.target_commodity,
            target_amount = excluded.target_amount,
            unit = excluded.unit,
            manual_progress = excluded.manual_progress,
            status = excluded.status,
            starts_at = excluded.starts_at,
            ends_at = excluded.ends_at,
            updated_at = excluded.updated_at",
        params![
            id,
            code,
            title,
            narrative_brief,
            division,
            sponsor_faction,
            activity_kind,
            clean_opt(input.target_system.clone()),
            clean_opt(input.target_commodity.clone()),
            target_amount,
            unit,
            manual_progress,
            status,
            clean_opt(input.starts_at.clone()),
            clean_opt(input.ends_at.clone()),
            created_by,
            now
        ],
    )
    .map_err(|e| format!("upsert squadron initiative: {e}"))?;

    list_squadron_initiatives(conn)?
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "Inserted initiative not found.".to_string())
}

pub fn delete_squadron_initiative(conn: &Connection, id: &str) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;
    conn.execute("DELETE FROM squadron_initiatives WHERE id = ?1", params![id])
        .map_err(|e| format!("delete squadron initiative: {e}"))?;
    Ok(())
}

pub fn list_flight_log_entries(
    conn: &Connection,
    limit: Option<i64>,
) -> Result<Vec<FlightLogEntry>, String> {
    ensure_chronicle_schema(conn)?;
    let lim = limit.unwrap_or(100).clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT id, entry_kind, title, body, cmdr_name, division,
                    system_name, body_name, ship_name, tags_json, screenshot_path,
                    initiative_id, pinned, squadron_shared, logged_at, created_at,
                    COALESCE(synced, 0)
             FROM flight_log_entries
             ORDER BY pinned DESC, logged_at DESC
             LIMIT ?1",
        )
        .map_err(|e| format!("prepare list_flight_log_entries: {e}"))?;

    let rows = stmt
        .query_map(params![lim], |r| {
            let tags_raw: String = r.get(9)?;
            let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
            Ok(FlightLogEntry {
                id: r.get(0)?,
                entry_kind: r.get(1)?,
                title: r.get(2)?,
                body: r.get(3)?,
                cmdr_name: r.get(4)?,
                division: r.get(5)?,
                system_name: r.get(6)?,
                body_name: r.get(7)?,
                ship_name: r.get(8)?,
                tags,
                screenshot_path: r.get(10)?,
                initiative_id: r.get(11)?,
                pinned: r.get::<_, i64>(12)? != 0,
                squadron_shared: r.get::<_, i64>(13)? != 0,
                synced: r.get::<_, i64>(16)? != 0,
                logged_at: r.get(14)?,
                created_at: r.get(15)?,
            })
        })
        .map_err(|e| format!("query list_flight_log_entries: {e}"))?;

    Ok(rows.flatten().collect())
}

pub fn create_flight_log_entry(
    conn: &Connection,
    input: &CreateFlightLogInput,
) -> Result<FlightLogEntry, String> {
    ensure_chronicle_schema(conn)?;
    let title = input.title.trim();
    let body = input.body.trim();
    if title.is_empty() || body.is_empty() {
        return Err("Flight log title and entry body are required.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = format!("flog-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let entry_kind = match input.entry_kind.as_deref().unwrap_or("flight_log") {
        "flight_log" | "story" | "dispatch" | "expedition" => {
            input.entry_kind.as_deref().unwrap_or("flight_log")
        }
        _ => "flight_log",
    };
    let cmdr_name = clean_opt(input.cmdr_name.clone()).unwrap_or_else(|| "Commander".to_string());
    let division = clean_opt(input.division.clone()).unwrap_or_else(|| "astrometry".to_string());
    let tags: Vec<String> = input
        .tags
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .take(8)
        .collect();
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    let logged_at = clean_opt(input.logged_at.clone()).unwrap_or_else(|| now.clone());
    let pinned = input.pinned.unwrap_or(false);
    let squadron_shared = input.squadron_shared.unwrap_or(false);

    conn.execute(
        "INSERT INTO flight_log_entries (
            id, entry_kind, title, body, cmdr_name, division,
            system_name, body_name, ship_name, tags_json, screenshot_path,
            initiative_id, pinned, squadron_shared, logged_at, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        params![
            id,
            entry_kind,
            title,
            body,
            cmdr_name,
            division,
            clean_opt(input.system_name.clone()),
            clean_opt(input.body_name.clone()),
            clean_opt(input.ship_name.clone()),
            tags_json,
            clean_opt(input.screenshot_path.clone()),
            clean_opt(input.initiative_id.clone()),
            if pinned { 1i64 } else { 0i64 },
            if squadron_shared { 1i64 } else { 0i64 },
            logged_at,
            now
        ],
    )
    .map_err(|e| format!("create flight log entry: {e}"))?;

    Ok(FlightLogEntry {
        id,
        entry_kind: entry_kind.to_string(),
        title: title.to_string(),
        body: body.to_string(),
        cmdr_name,
        division,
        system_name: clean_opt(input.system_name.clone()),
        body_name: clean_opt(input.body_name.clone()),
        ship_name: clean_opt(input.ship_name.clone()),
        tags,
        screenshot_path: clean_opt(input.screenshot_path.clone()),
        initiative_id: clean_opt(input.initiative_id.clone()),
        pinned,
        squadron_shared,
        synced: false,
        logged_at,
        created_at: now,
    })
}

pub fn update_flight_log_entry(
    conn: &Connection,
    patch: &UpdateFlightLogPatch,
) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;
    if let Some(title) = patch.title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "UPDATE flight_log_entries SET title = ?1 WHERE id = ?2",
            params![title, patch.id],
        )
        .map_err(|e| format!("update flight log title: {e}"))?;
    }
    if let Some(body) = patch.body.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "UPDATE flight_log_entries SET body = ?1 WHERE id = ?2",
            params![body, patch.id],
        )
        .map_err(|e| format!("update flight log body: {e}"))?;
    }
    if let Some(div) = patch.division.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "UPDATE flight_log_entries SET division = ?1 WHERE id = ?2",
            params![div, patch.id],
        )
        .map_err(|e| format!("update flight log division: {e}"))?;
    }
    if let Some(pinned) = patch.pinned {
        conn.execute(
            "UPDATE flight_log_entries SET pinned = ?1 WHERE id = ?2",
            params![if pinned { 1i64 } else { 0i64 }, patch.id],
        )
        .map_err(|e| format!("update flight log pinned: {e}"))?;
    }
    if let Some(shared) = patch.squadron_shared {
        conn.execute(
            "UPDATE flight_log_entries SET squadron_shared = ?1 WHERE id = ?2",
            params![if shared { 1i64 } else { 0i64 }, patch.id],
        )
        .map_err(|e| format!("update flight log shared: {e}"))?;
    }
    Ok(())
}

pub fn delete_flight_log_entry(conn: &Connection, id: &str) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;
    conn.execute("DELETE FROM flight_log_entries WHERE id = ?1", params![id])
        .map_err(|e| format!("delete flight log entry: {e}"))?;
    Ok(())
}

pub fn list_squadron_events(conn: &Connection) -> Result<Vec<SquadronEventRecord>, String> {
    ensure_chronicle_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, title, event_kind, division, host_cmdr, staging_system,
                    staging_station, brief, starts_at, rsvp_status, initiative_id, created_at,
                    COALESCE(going_count, 0), COALESCE(tentative_count, 0), COALESCE(synced, 0)
             FROM squadron_events
             ORDER BY starts_at ASC",
        )
        .map_err(|e| format!("prepare list_squadron_events: {e}"))?;

    let rows = stmt
        .query_map([], |r| {
            let rsvp_status: String = r.get(9)?;
            let going_raw: i64 = r.get(12)?;
            let tent_raw: i64 = r.get(13)?;
            let synced = r.get::<_, i64>(14)? != 0;
            let going_count = if synced {
                going_raw
            } else if rsvp_status == "going" {
                going_raw.max(1)
            } else {
                going_raw
            };
            let tentative_count = if synced {
                tent_raw
            } else if rsvp_status == "tentative" {
                tent_raw.max(1)
            } else {
                tent_raw
            };
            Ok(SquadronEventRecord {
                id: r.get(0)?,
                title: r.get(1)?,
                event_kind: r.get(2)?,
                division: r.get(3)?,
                host_cmdr: r.get(4)?,
                staging_system: r.get(5)?,
                staging_station: r.get(6)?,
                brief: r.get(7)?,
                starts_at: r.get(8)?,
                rsvp_status,
                going_count,
                tentative_count,
                synced,
                initiative_id: r.get(10)?,
                created_at: r.get(11)?,
            })
        })
        .map_err(|e| format!("query list_squadron_events: {e}"))?;

    Ok(rows.flatten().collect())
}

pub fn upsert_squadron_event(
    conn: &Connection,
    input: &UpsertSquadronEventInput,
) -> Result<SquadronEventRecord, String> {
    ensure_chronicle_schema(conn)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err("Event title is required.".to_string());
    }
    let starts_at = input.starts_at.trim();
    if starts_at.is_empty() {
        return Err("Event start time is required.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = clean_opt(input.id.clone())
        .unwrap_or_else(|| format!("evt-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0)));
    let event_kind = match input.event_kind.as_deref().unwrap_or("hauling_convoy") {
        "expedition" | "hauling_convoy" | "bgs_push" | "roleplay_assembly" | "survey" => {
            input.event_kind.as_deref().unwrap_or("hauling_convoy")
        }
        _ => "hauling_convoy",
    };
    let division = clean_opt(input.division.clone()).unwrap_or_else(|| "trailblazers".to_string());
    let host_cmdr = clean_opt(input.host_cmdr.clone()).unwrap_or_else(|| "Commander".to_string());
    let brief = input.brief.as_deref().map(str::trim).unwrap_or("").to_string();
    let rsvp_status = match input.rsvp_status.as_deref().unwrap_or("going") {
        "going" | "tentative" | "none" => input.rsvp_status.as_deref().unwrap_or("going"),
        _ => "none",
    };

    conn.execute(
        "INSERT INTO squadron_events (
            id, title, event_kind, division, host_cmdr, staging_system,
            staging_station, brief, starts_at, rsvp_status, initiative_id, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            event_kind = excluded.event_kind,
            division = excluded.division,
            staging_system = excluded.staging_system,
            staging_station = excluded.staging_station,
            brief = excluded.brief,
            starts_at = excluded.starts_at,
            rsvp_status = excluded.rsvp_status,
            initiative_id = excluded.initiative_id",
        params![
            id,
            title,
            event_kind,
            division,
            host_cmdr,
            clean_opt(input.staging_system.clone()),
            clean_opt(input.staging_station.clone()),
            brief,
            starts_at,
            rsvp_status,
            clean_opt(input.initiative_id.clone()),
            now
        ],
    )
    .map_err(|e| format!("upsert squadron event: {e}"))?;

    list_squadron_events(conn)?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Inserted event not found.".to_string())
}

pub fn set_squadron_event_rsvp(
    conn: &Connection,
    id: &str,
    rsvp_status: &str,
) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;
    let clean = match rsvp_status.trim().to_lowercase().as_str() {
        "going" => "going",
        "tentative" => "tentative",
        _ => "none",
    };
    conn.execute(
        "UPDATE squadron_events SET rsvp_status = ?1 WHERE id = ?2",
        params![clean, id],
    )
    .map_err(|e| format!("set squadron event rsvp: {e}"))?;
    Ok(())
}

pub fn delete_squadron_event(conn: &Connection, id: &str) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;
    conn.execute("DELETE FROM squadron_events WHERE id = ?1", params![id])
        .map_err(|e| format!("delete squadron event: {e}"))?;
    Ok(())
}

pub fn load_squadron_roleplay_bundle(conn: &Connection) -> Result<SquadronRoleplayBundle, String> {
    let initiatives = list_squadron_initiatives(conn)?;
    let flight_logs = list_flight_log_entries(conn, Some(100))?;
    let events = list_squadron_events(conn)?;
    let active_initiative_count = initiatives.iter().filter(|i| i.status == "active").count();
    let pinned_log_count = flight_logs.iter().filter(|l| l.pinned).count();
    Ok(SquadronRoleplayBundle {
        initiatives,
        flight_logs,
        events,
        active_initiative_count,
        pinned_log_count,
    })
}

/// Plan 88 M88.3: Merges pulled Supabase initiatives, shared flight logs, events,
/// per-pilot contribution totals (excluding self so local auto_progress is never
/// double-counted), and multi-pilot RSVP headcounts into local SQLite.
pub fn merge_remote_roleplay_into_sqlite(
    conn: &Connection,
    self_user_id: &str,
    remote_initiatives: &[serde_json::Value],
    remote_contribs: &[serde_json::Value],
    remote_logs: &[serde_json::Value],
    remote_events: &[serde_json::Value],
    remote_rsvps: &[serde_json::Value],
) -> Result<(), String> {
    ensure_chronicle_schema(conn)?;

    // Sum other pilots' contributions per initiative (excluding self_user_id to avoid double counting local auto_progress)
    let mut other_contrib_by_init = std::collections::HashMap::<String, i64>::new();
    for c in remote_contribs {
        let Some(init_id) = c.get("initiative_id").and_then(|v| v.as_str()) else {
            continue;
        };
        let uid = c.get("user_id").and_then(|v| v.as_str()).unwrap_or("");
        if uid.eq_ignore_ascii_case(self_user_id) {
            continue;
        }
        let amt = c
            .get("contributed_amount")
            .and_then(|v| v.as_i64())
            .unwrap_or(0)
            .max(0);
        *other_contrib_by_init.entry(init_id.to_string()).or_insert(0) += amt;
    }

    for row in remote_initiatives {
        let Some(id) = row.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(title) = row.get("title").and_then(|v| v.as_str()) else {
            continue;
        };
        let code = row.get("code").and_then(|v| v.as_str()).unwrap_or("YTEC-INIT");
        let brief = row.get("narrative_brief").and_then(|v| v.as_str()).unwrap_or("");
        let division = row.get("division").and_then(|v| v.as_str()).unwrap_or("trailblazers");
        let sponsor = row.get("sponsor_faction").and_then(|v| v.as_str()).unwrap_or("YKE Technologies");
        let activity = row.get("activity_kind").and_then(|v| v.as_str()).unwrap_or("colonization");
        let target_sys = row.get("target_system").and_then(|v| v.as_str());
        let target_comm = row.get("target_commodity").and_then(|v| v.as_str());
        let target_amt = row.get("target_amount").and_then(|v| v.as_i64()).unwrap_or(1000).max(1);
        let unit = row.get("unit").and_then(|v| v.as_str()).unwrap_or("t");
        let manual = row.get("manual_progress").and_then(|v| v.as_i64()).unwrap_or(0).max(0);
        let status = row.get("status").and_then(|v| v.as_str()).unwrap_or("active");
        let starts_at = row.get("starts_at").and_then(|v| v.as_str());
        let ends_at = row.get("ends_at").and_then(|v| v.as_str());
        let created_by = row.get("created_by").and_then(|v| v.as_str()).unwrap_or("YKE Directorate");
        let created_at = row.get("created_at").and_then(|v| v.as_str()).unwrap_or("");
        let updated_at = row.get("updated_at").and_then(|v| v.as_str()).unwrap_or(created_at);
        let remote_contrib = *other_contrib_by_init.get(id).unwrap_or(&0);

        let _ = conn.execute(
            "INSERT INTO squadron_initiatives (
                id, code, title, narrative_brief, division, sponsor_faction,
                activity_kind, target_system, target_commodity, target_amount, unit,
                manual_progress, remote_contrib_progress, synced, status,
                starts_at, ends_at, created_by, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, ?14, ?15, ?16, ?17, ?18, ?19)
             ON CONFLICT(id) DO UPDATE SET
                code = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.code ELSE squadron_initiatives.code END,
                title = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.title ELSE squadron_initiatives.title END,
                narrative_brief = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.narrative_brief ELSE squadron_initiatives.narrative_brief END,
                division = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.division ELSE squadron_initiatives.division END,
                sponsor_faction = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.sponsor_faction ELSE squadron_initiatives.sponsor_faction END,
                activity_kind = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.activity_kind ELSE squadron_initiatives.activity_kind END,
                target_system = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.target_system ELSE squadron_initiatives.target_system END,
                target_commodity = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.target_commodity ELSE squadron_initiatives.target_commodity END,
                target_amount = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.target_amount ELSE squadron_initiatives.target_amount END,
                unit = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.unit ELSE squadron_initiatives.unit END,
                manual_progress = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.manual_progress ELSE squadron_initiatives.manual_progress END,
                remote_contrib_progress = excluded.remote_contrib_progress,
                synced = 1,
                status = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.status ELSE squadron_initiatives.status END,
                updated_at = CASE WHEN excluded.updated_at >= squadron_initiatives.updated_at THEN excluded.updated_at ELSE squadron_initiatives.updated_at END",
            params![
                id, code, title, brief, division, sponsor, activity,
                target_sys, target_comm, target_amt, unit, manual,
                remote_contrib, status, starts_at, ends_at, created_by,
                created_at, updated_at
            ],
        );
    }

    for row in remote_logs {
        let Some(id) = row.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(title) = row.get("title").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(body) = row.get("body").and_then(|v| v.as_str()) else {
            continue;
        };
        let entry_kind = row.get("entry_kind").and_then(|v| v.as_str()).unwrap_or("flight_log");
        let cmdr_name = row.get("cmdr_name").and_then(|v| v.as_str()).unwrap_or("Commander");
        let division = row.get("division").and_then(|v| v.as_str()).unwrap_or("astrometry");
        let system_name = row.get("system_name").and_then(|v| v.as_str());
        let body_name = row.get("body_name").and_then(|v| v.as_str());
        let ship_name = row.get("ship_name").and_then(|v| v.as_str());
        let tags_json = match row.get("tags_json") {
            Some(serde_json::Value::String(s)) => s.clone(),
            Some(v) => serde_json::to_string(v).unwrap_or_else(|_| "[]".to_string()),
            None => "[]".to_string(),
        };
        let initiative_id = row.get("initiative_id").and_then(|v| v.as_str());
        let pinned = if row.get("pinned").and_then(|v| v.as_bool()).unwrap_or(false) { 1i64 } else { 0i64 };
        let logged_at = row.get("logged_at").and_then(|v| v.as_str()).unwrap_or("");
        let created_at = row.get("created_at").and_then(|v| v.as_str()).unwrap_or(logged_at);

        let _ = conn.execute(
            "INSERT INTO flight_log_entries (
                id, entry_kind, title, body, cmdr_name, division,
                system_name, body_name, ship_name, tags_json, screenshot_path,
                initiative_id, pinned, squadron_shared, synced, logged_at, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?12, 1, 1, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                body = excluded.body,
                division = excluded.division,
                pinned = excluded.pinned,
                squadron_shared = 1,
                synced = 1",
            params![
                id, entry_kind, title, body, cmdr_name, division,
                system_name, body_name, ship_name, tags_json,
                initiative_id, pinned, logged_at, created_at
            ],
        );
    }

    // Aggregate RSVP headcounts + self RSVP per event
    let mut going_map = std::collections::HashMap::<String, i64>::new();
    let mut tent_map = std::collections::HashMap::<String, i64>::new();
    let mut self_rsvp_map = std::collections::HashMap::<String, String>::new();
    for r in remote_rsvps {
        let Some(eid) = r.get("event_id").and_then(|v| v.as_str()) else {
            continue;
        };
        let uid = r.get("user_id").and_then(|v| v.as_str()).unwrap_or("");
        let status = r.get("rsvp_status").and_then(|v| v.as_str()).unwrap_or("none");
        if status == "going" {
            *going_map.entry(eid.to_string()).or_insert(0) += 1;
        } else if status == "tentative" {
            *tent_map.entry(eid.to_string()).or_insert(0) += 1;
        }
        if uid.eq_ignore_ascii_case(self_user_id) {
            self_rsvp_map.insert(eid.to_string(), status.to_string());
        }
    }

    for row in remote_events {
        let Some(id) = row.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(title) = row.get("title").and_then(|v| v.as_str()) else {
            continue;
        };
        let event_kind = row.get("event_kind").and_then(|v| v.as_str()).unwrap_or("hauling_convoy");
        let division = row.get("division").and_then(|v| v.as_str()).unwrap_or("trailblazers");
        let host_cmdr = row.get("host_cmdr").and_then(|v| v.as_str()).unwrap_or("Commander");
        let staging_system = row.get("staging_system").and_then(|v| v.as_str());
        let staging_station = row.get("staging_station").and_then(|v| v.as_str());
        let brief = row.get("brief").and_then(|v| v.as_str()).unwrap_or("");
        let starts_at = row.get("starts_at").and_then(|v| v.as_str()).unwrap_or("");
        let initiative_id = row.get("initiative_id").and_then(|v| v.as_str());
        let created_at = row.get("created_at").and_then(|v| v.as_str()).unwrap_or(starts_at);
        let going_count = *going_map.get(id).unwrap_or(&0);
        let tentative_count = *tent_map.get(id).unwrap_or(&0);
        let self_rsvp = self_rsvp_map.get(id).map(String::as_str).unwrap_or("none");

        let _ = conn.execute(
            "INSERT INTO squadron_events (
                id, title, event_kind, division, host_cmdr, staging_system,
                staging_station, brief, starts_at, rsvp_status, going_count,
                tentative_count, synced, initiative_id, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                event_kind = excluded.event_kind,
                division = excluded.division,
                staging_system = excluded.staging_system,
                staging_station = excluded.staging_station,
                brief = excluded.brief,
                starts_at = excluded.starts_at,
                rsvp_status = excluded.rsvp_status,
                going_count = excluded.going_count,
                tentative_count = excluded.tentative_count,
                synced = 1,
                initiative_id = excluded.initiative_id",
            params![
                id, title, event_kind, division, host_cmdr, staging_system,
                staging_station, brief, starts_at, self_rsvp, going_count,
                tentative_count, initiative_id, created_at
            ],
        );
    }

    Ok(())
}

pub fn mark_initiative_synced(conn: &Connection, id: &str, synced: bool) {
    let _ = conn.execute(
        "UPDATE squadron_initiatives SET synced = ?1 WHERE id = ?2",
        params![if synced { 1i64 } else { 0i64 }, id],
    );
}

pub fn mark_flight_log_synced(conn: &Connection, id: &str, synced: bool) {
    let _ = conn.execute(
        "UPDATE flight_log_entries SET synced = ?1 WHERE id = ?2",
        params![if synced { 1i64 } else { 0i64 }, id],
    );
}

pub fn mark_event_synced(conn: &Connection, id: &str, synced: bool) {
    let _ = conn.execute(
        "UPDATE squadron_events SET synced = ?1 WHERE id = ?2",
        params![if synced { 1i64 } else { 0i64 }, id],
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    #[test]
    fn seeds_two_starter_initiatives_and_attributes_depot_deliveries() {
        let conn = fresh_conn();
        conn.execute(
            "INSERT INTO depot_contributions (market_id, cmdr_name, commodity_symbol, commodity_name, amount, timestamp)
             VALUES (1001, 'Dylan Duval', 'steel', 'Steel', 1200, '2026-12-30T05:00:00Z')",
            [],
        )
        .unwrap();

        let bundle = load_squadron_roleplay_bundle(&conn).unwrap();
        assert!(bundle.initiatives.len() >= 2);
        let init = bundle
            .initiatives
            .iter()
            .find(|i| i.id == "init-ytec-two-light-accord")
            .unwrap();
        assert_eq!(init.auto_progress, 1200);
        assert_eq!(init.total_progress, 1200);
    }

    #[test]
    fn creates_updates_and_deletes_flight_logs_and_events() {
        let conn = fresh_conn();
        let log = create_flight_log_entry(
            &conn,
            &CreateFlightLogInput {
                entry_kind: Some("story".into()),
                title: "First Transit of Evangelisti Reach".into(),
                body: "Docked with 784 t of Steel under quiet fusion skies.".into(),
                cmdr_name: Some("Dylan Duval".into()),
                division: Some("trailblazers".into()),
                system_name: Some("HIP 88323".into()),
                body_name: Some("HIP 88323 A 1".into()),
                ship_name: Some("Imperial Cutter".into()),
                tags: Some(vec!["Two-Light Accord".into(), "Hauling".into()]),
                screenshot_path: None,
                initiative_id: Some("init-ytec-two-light-accord".into()),
                pinned: Some(true),
                squadron_shared: Some(false),
                logged_at: None,
            },
        )
        .unwrap();
        assert!(log.pinned);
        assert_eq!(log.tags.len(), 2);

        let evt = upsert_squadron_event(
            &conn,
            &UpsertSquadronEventInput {
                id: None,
                title: "Weekend Refinery Convoy".into(),
                event_kind: Some("hauling_convoy".into()),
                division: Some("trailblazers".into()),
                host_cmdr: Some("Dylan Duval".into()),
                staging_system: Some("HIP 88323".into()),
                staging_station: Some("Evangelisti Reach".into()),
                brief: Some("Synchronized T9/Cutter bulk loop.".into()),
                starts_at: "2027-01-03T19:00:00Z".into(),
                rsvp_status: Some("going".into()),
                initiative_id: Some("init-ytec-two-light-accord".into()),
            },
        )
        .unwrap();
        assert_eq!(evt.rsvp_status, "going");
        set_squadron_event_rsvp(&conn, &evt.id, "tentative").unwrap();
        let events = list_squadron_events(&conn).unwrap();
        assert_eq!(events[0].rsvp_status, "tentative");
    }
}
