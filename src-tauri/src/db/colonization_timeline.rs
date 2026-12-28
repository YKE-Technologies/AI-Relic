//! Plan 45: Colonization Timeline (SQLite).
//!
//! `colonization_events` holds one row per milestone: `claim`, `beacon`,
//! `depot_first_seen`, `depot_complete`, `depot_failed`. `squadron_bank_snapshots`
//! holds the cumulative `Statistics.Squadron` counters, one row per change.
//!
//! Contribution history is read from the existing `depot_contributions` table
//! (grouped by day and commodity); nothing is copied. `active_depots` and
//! `depot_contributions` are only read here.
//!
//! Dedup: SQLite treats NULLs as distinct inside UNIQUE constraints, and beacon rows
//! carry no market id, so the milestone key is a deterministic text `dedup_key`
//! (`kind|system_address|market_id|timestamp`, missing ids written as `-`).
//! Depot milestones are additionally written at most once per (kind, market id), so a
//! completion that is re-observed at a later timestamp never produces a second row.
//!
//! Everything here is local. No network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

pub const COLONIZATION_TIMELINE_BACKFILL_KEY: &str = "colonization_timeline_backfill_v1";

pub fn ensure_colonization_timeline_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS colonization_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,              -- 'claim' | 'beacon' | 'depot_first_seen' | 'depot_complete' | 'depot_failed'
          system_name TEXT,
          system_address INTEGER,
          market_id INTEGER,
          timestamp TEXT NOT NULL,
          detail_json TEXT,
          dedup_key TEXT NOT NULL UNIQUE
        );
        CREATE INDEX IF NOT EXISTS idx_colonization_events_system ON colonization_events (system_address, timestamp);
        CREATE INDEX IF NOT EXISTS idx_colonization_events_market ON colonization_events (market_id, kind);
        CREATE TABLE IF NOT EXISTS squadron_bank_snapshots (
          recorded_at TEXT PRIMARY KEY,
          commodities_deposited INTEGER,
          credits_deposited INTEGER,
          colonisation_contribution_high INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_squadron_bank_snapshots_recorded ON squadron_bank_snapshots (recorded_at DESC);
        "#,
    )
    .map_err(|e| format!("ensure colonization timeline schema: {e}"))
}

pub fn milestone_dedup_key(
    kind: &str,
    system_address: Option<i64>,
    market_id: Option<i64>,
    timestamp: &str,
) -> String {
    let sys = system_address
        .map(|v| v.to_string())
        .unwrap_or_else(|| "-".to_string());
    let mid = market_id
        .map(|v| v.to_string())
        .unwrap_or_else(|| "-".to_string());
    format!("{kind}|{sys}|{mid}|{timestamp}")
}

/// Inserts a milestone unless an identical one exists. Returns true when a row was added.
pub fn insert_colonization_event(
    conn: &Connection,
    kind: &str,
    system_name: Option<&str>,
    system_address: Option<i64>,
    market_id: Option<i64>,
    timestamp: &str,
    detail_json: Option<&str>,
) -> Result<bool, String> {
    let key = milestone_dedup_key(kind, system_address, market_id, timestamp);
    let n = conn
        .execute(
            "INSERT OR IGNORE INTO colonization_events
               (kind, system_name, system_address, market_id, timestamp, detail_json, dedup_key)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![kind, system_name, system_address, market_id, timestamp, detail_json, key],
        )
        .map_err(|e| format!("insert colonization event {kind}: {e}"))?;
    Ok(n > 0)
}

/// True when a milestone of `kind` already exists for this depot.
pub fn depot_milestone_exists(conn: &Connection, kind: &str, market_id: i64) -> bool {
    conn.query_row(
        "SELECT 1 FROM colonization_events WHERE kind = ?1 AND market_id = ?2 LIMIT 1",
        params![kind, market_id],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

/// Stores a squadron-bank snapshot when any tracked counter differs from the latest
/// earlier snapshot. Replays of the same timestamp are ignored.
pub fn record_squadron_bank_snapshot(
    conn: &Connection,
    recorded_at: &str,
    commodities_deposited: Option<i64>,
    credits_deposited: Option<i64>,
    colonisation_contribution_high: Option<i64>,
) -> Result<bool, String> {
    if commodities_deposited.is_none()
        && credits_deposited.is_none()
        && colonisation_contribution_high.is_none()
    {
        return Ok(false);
    }
    let exists: bool = conn
        .query_row(
            "SELECT 1 FROM squadron_bank_snapshots WHERE recorded_at = ?1",
            params![recorded_at],
            |_| Ok(true),
        )
        .optional()
        .map_err(|e| format!("check squadron snapshot: {e}"))?
        .unwrap_or(false);
    if exists {
        return Ok(false);
    }
    let prev: Option<(Option<i64>, Option<i64>, Option<i64>)> = conn
        .query_row(
            "SELECT commodities_deposited, credits_deposited, colonisation_contribution_high
             FROM squadron_bank_snapshots WHERE recorded_at < ?1
             ORDER BY recorded_at DESC LIMIT 1",
            params![recorded_at],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| format!("load previous squadron snapshot: {e}"))?;
    if let Some(p) = prev {
        if p == (
            commodities_deposited,
            credits_deposited,
            colonisation_contribution_high,
        ) {
            return Ok(false);
        }
    }
    conn.execute(
        "INSERT OR IGNORE INTO squadron_bank_snapshots
           (recorded_at, commodities_deposited, credits_deposited, colonisation_contribution_high)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            recorded_at,
            commodities_deposited,
            credits_deposited,
            colonisation_contribution_high
        ],
    )
    .map_err(|e| format!("insert squadron snapshot: {e}"))?;
    Ok(true)
}

// ---------------------------------------------------------------------------
// Query types (camelCase over IPC)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ColonizationMilestone {
    pub kind: String,
    pub timestamp: String,
    pub market_id: Option<i64>,
    pub station_name: Option<String>,
    pub system_name: Option<String>,
    pub system_address: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DepotTimeline {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub build_type: Option<String>,
    pub progress: f64,
    pub complete: bool,
    pub failed: bool,
    pub first_seen_at: Option<String>,
    pub completed_at: Option<String>,
    pub failed_at: Option<String>,
    pub contributed_tons: i64,
    pub contribution_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DailyContribution {
    pub day: String,
    pub commodity_symbol: String,
    pub commodity_name: String,
    pub amount: i64,
    pub contribution_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CommodityContributionTotal {
    pub commodity_symbol: String,
    pub commodity_name: String,
    pub amount: i64,
    pub contribution_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ColonyTimeline {
    pub system_address: Option<i64>,
    pub system_name: Option<String>,
    pub claim_at: Option<String>,
    /// False when the colony has depots or contributions but no claim event in the journals.
    pub claim_known: bool,
    pub beacon_at: Option<String>,
    pub first_depot_at: Option<String>,
    pub completed_at: Option<String>,
    pub milestones: Vec<ColonizationMilestone>,
    pub depots: Vec<DepotTimeline>,
    pub daily_contributions: Vec<DailyContribution>,
    pub commodity_totals: Vec<CommodityContributionTotal>,
    pub contributed_tons: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SquadronBankSnapshot {
    pub recorded_at: String,
    pub commodities_deposited: Option<i64>,
    pub credits_deposited: Option<i64>,
    pub colonisation_contribution_high: Option<i64>,
}

/// Plan 39 hook: a claimed system with its claim date, for faction origin markers.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClaimedSystem {
    pub system_address: Option<i64>,
    pub system_name: Option<String>,
    pub claimed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ColonizationTimeline {
    pub colonies: Vec<ColonyTimeline>,
    pub bank_snapshots: Vec<SquadronBankSnapshot>,
    pub claimed_systems: Vec<ClaimedSystem>,
    pub backfill_done: bool,
}

#[derive(Debug, Clone, Default)]
struct DepotInfo {
    system_address: Option<i64>,
    station_name: Option<String>,
    build_type: Option<String>,
    progress: f64,
    complete: bool,
    failed: bool,
}

fn load_depot_info(conn: &Connection) -> Result<HashMap<i64, DepotInfo>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT market_id, system_address, station_name, build_type, progress, complete, failed
             FROM active_depots",
        )
        .map_err(|e| format!("prepare active_depots: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                DepotInfo {
                    system_address: r.get::<_, Option<i64>>(1)?,
                    station_name: r.get::<_, Option<String>>(2)?,
                    build_type: r.get::<_, Option<String>>(3)?,
                    progress: r.get::<_, Option<f64>>(4)?.unwrap_or(0.0),
                    complete: r.get::<_, Option<i64>>(5)?.unwrap_or(0) != 0,
                    failed: r.get::<_, Option<i64>>(6)?.unwrap_or(0) != 0,
                },
            ))
        })
        .map_err(|e| format!("query active_depots: {e}"))?;
    let mut out = HashMap::new();
    for row in rows {
        let (id, info) = row.map_err(|e| format!("read active_depots: {e}"))?;
        out.insert(id, info);
    }
    Ok(out)
}

fn managed_names(conn: &Connection) -> HashMap<i64, String> {
    let mut out = HashMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT system_address, name FROM managed_systems") {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
            for row in rows.flatten() {
                out.insert(row.0, row.1);
            }
        }
    }
    out
}

/// Key used to group a colony: address when known, otherwise the lowercased name.
fn colony_key(address: Option<i64>, name: Option<&str>) -> String {
    match address {
        Some(a) if a != 0 => format!("a:{a}"),
        _ => match name {
            Some(n) if !n.trim().is_empty() => format!("n:{}", n.trim().to_lowercase()),
            _ => "unknown".to_string(),
        },
    }
}

fn matches_filter(filter: &str, address: Option<i64>, name: Option<&str>) -> bool {
    let f = filter.trim();
    if f.is_empty() {
        return true;
    }
    if let Ok(a) = f.parse::<i64>() {
        return address == Some(a);
    }
    name.map(|n| n.eq_ignore_ascii_case(f)).unwrap_or(false)
}

/// Builds the per-colony timeline. `system` optionally filters by system name or SystemAddress.
pub fn colonization_timeline(
    conn: &Connection,
    system: Option<&str>,
) -> Result<ColonizationTimeline, String> {
    ensure_colonization_timeline_schema(conn)?;
    let depots = load_depot_info(conn)?;
    let names = managed_names(conn);
    let filter = system.unwrap_or("").trim().to_string();

    let mut colonies: BTreeMap<String, ColonyTimeline> = BTreeMap::new();
    let mut claimed: Vec<ClaimedSystem> = Vec::new();

    // Milestones
    {
        let mut stmt = conn
            .prepare(
                "SELECT kind, system_name, system_address, market_id, timestamp
                 FROM colonization_events ORDER BY timestamp ASC, id ASC",
            )
            .map_err(|e| format!("prepare colonization_events: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ColonizationMilestone {
                    kind: r.get(0)?,
                    system_name: r.get(1)?,
                    system_address: r.get(2)?,
                    market_id: r.get(3)?,
                    timestamp: r.get(4)?,
                    station_name: None,
                })
            })
            .map_err(|e| format!("query colonization_events: {e}"))?;
        for row in rows {
            let mut m = row.map_err(|e| format!("read colonization_events: {e}"))?;
            // Depot milestones inherit the depot's current system when the event had none.
            if m.system_address.is_none() {
                if let Some(info) = m.market_id.and_then(|id| depots.get(&id)) {
                    m.system_address = info.system_address;
                }
            }
            if m.system_name.is_none() {
                m.system_name = m.system_address.and_then(|a| names.get(&a).cloned());
            }
            if let Some(info) = m.market_id.and_then(|id| depots.get(&id)) {
                m.station_name = info.station_name.clone();
            }
            if m.kind == "claim" {
                claimed.push(ClaimedSystem {
                    system_address: m.system_address,
                    system_name: m.system_name.clone(),
                    claimed_at: m.timestamp.clone(),
                });
            }
            let key = colony_key(m.system_address, m.system_name.as_deref());
            let c = colonies.entry(key).or_default();
            if c.system_address.is_none() {
                c.system_address = m.system_address;
            }
            if c.system_name.is_none() {
                c.system_name = m.system_name.clone();
            }
            match m.kind.as_str() {
                "claim" => {
                    if c.claim_at.is_none() {
                        c.claim_at = Some(m.timestamp.clone());
                    }
                }
                "beacon" => {
                    if c.beacon_at.is_none() {
                        c.beacon_at = Some(m.timestamp.clone());
                    }
                }
                "depot_first_seen" => {
                    if c.first_depot_at.is_none() {
                        c.first_depot_at = Some(m.timestamp.clone());
                    }
                }
                "depot_complete" => {
                    if c.completed_at.as_deref().map(|t| m.timestamp.as_str() > t).unwrap_or(true) {
                        c.completed_at = Some(m.timestamp.clone());
                    }
                }
                _ => {}
            }
            c.milestones.push(m);
        }
    }

    // Depots nested under their system (D4).
    let mut depot_ids: Vec<i64> = depots.keys().copied().collect();
    depot_ids.sort();
    for id in depot_ids {
        let info = &depots[&id];
        let name = info.system_address.and_then(|a| names.get(&a).cloned());
        let key = colony_key(info.system_address, name.as_deref());
        // Only list depots for colonies that have timeline activity, plus any depot whose
        // milestones were not recorded yet (e.g. before the first backfill).
        let c = colonies.entry(key).or_default();
        if c.system_address.is_none() {
            c.system_address = info.system_address;
        }
        if c.system_name.is_none() {
            c.system_name = name;
        }
        let find_ts = |kind: &str| -> Option<String> {
            c.milestones
                .iter()
                .find(|m| m.kind == kind && m.market_id == Some(id))
                .map(|m| m.timestamp.clone())
        };
        let first_seen_at = find_ts("depot_first_seen");
        let completed_at = find_ts("depot_complete");
        let failed_at = find_ts("depot_failed");
        c.depots.push(DepotTimeline {
            market_id: id,
            station_name: info.station_name.clone(),
            build_type: info.build_type.clone(),
            progress: info.progress,
            complete: info.complete,
            failed: info.failed,
            first_seen_at,
            completed_at,
            failed_at,
            contributed_tons: 0,
            contribution_count: 0,
        });
    }

    // Contribution history from depot_contributions, grouped by day + commodity.
    {
        let mut stmt = conn
            .prepare(
                "SELECT market_id, commodity_symbol, commodity_name, amount, timestamp
                 FROM depot_contributions ORDER BY timestamp ASC, id ASC",
            )
            .map_err(|e| format!("prepare depot_contributions: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })
            .map_err(|e| format!("query depot_contributions: {e}"))?;

        // colony key -> (day, symbol) -> aggregate, preserving insertion order via BTreeMap
        let mut daily: HashMap<String, BTreeMap<(String, String), DailyContribution>> = HashMap::new();
        let mut totals: HashMap<String, BTreeMap<String, CommodityContributionTotal>> = HashMap::new();

        for row in rows {
            let (market_id, symbol, cname, amount, ts) =
                row.map_err(|e| format!("read depot_contributions: {e}"))?;
            let info = depots.get(&market_id);
            let address = info.and_then(|i| i.system_address);
            let name = address.and_then(|a| names.get(&a).cloned());
            let key = if info.is_some() {
                colony_key(address, name.as_deref())
            } else {
                // Contribution whose depot row is gone: attach by milestone if we have one.
                let from_milestone = colonies
                    .iter()
                    .find(|(_, c)| c.milestones.iter().any(|m| m.market_id == Some(market_id)))
                    .map(|(k, _)| k.clone());
                from_milestone.unwrap_or_else(|| "unknown".to_string())
            };
            let c = colonies.entry(key.clone()).or_default();
            if c.system_address.is_none() {
                c.system_address = address;
            }
            if c.system_name.is_none() {
                c.system_name = name;
            }
            c.contributed_tons += amount;
            if let Some(d) = c.depots.iter_mut().find(|d| d.market_id == market_id) {
                d.contributed_tons += amount;
                d.contribution_count += 1;
            }
            let day = ts.get(0..10).unwrap_or(ts.as_str()).to_string();
            let d = daily
                .entry(key.clone())
                .or_default()
                .entry((day.clone(), symbol.clone()))
                .or_insert_with(|| DailyContribution {
                    day,
                    commodity_symbol: symbol.clone(),
                    commodity_name: cname.clone(),
                    amount: 0,
                    contribution_count: 0,
                });
            d.amount += amount;
            d.contribution_count += 1;
            let t = totals
                .entry(key)
                .or_default()
                .entry(symbol.clone())
                .or_insert_with(|| CommodityContributionTotal {
                    commodity_symbol: symbol.clone(),
                    commodity_name: cname.clone(),
                    amount: 0,
                    contribution_count: 0,
                });
            t.amount += amount;
            t.contribution_count += 1;
        }
        for (key, map) in daily {
            if let Some(c) = colonies.get_mut(&key) {
                c.daily_contributions = map.into_values().collect();
            }
        }
        for (key, map) in totals {
            if let Some(c) = colonies.get_mut(&key) {
                let mut v: Vec<CommodityContributionTotal> = map.into_values().collect();
                v.sort_by(|a, b| b.amount.cmp(&a.amount).then(a.commodity_name.cmp(&b.commodity_name)));
                c.commodity_totals = v;
            }
        }
    }

    let mut list: Vec<ColonyTimeline> = colonies
        .into_values()
        .map(|mut c| {
            c.claim_known = c.claim_at.is_some();
            c.milestones.sort_by(|a, b| a.timestamp.cmp(&b.timestamp));
            c.depots.sort_by(|a, b| {
                a.first_seen_at
                    .cmp(&b.first_seen_at)
                    .then(a.market_id.cmp(&b.market_id))
            });
            c
        })
        .filter(|c| matches_filter(&filter, c.system_address, c.system_name.as_deref()))
        .collect();

    // Colonies ordered by their earliest known moment.
    let earliest = |c: &ColonyTimeline| -> String {
        let mut candidates: Vec<String> = Vec::new();
        if let Some(t) = &c.claim_at {
            candidates.push(t.clone());
        }
        if let Some(m) = c.milestones.first() {
            candidates.push(m.timestamp.clone());
        }
        candidates.sort();
        candidates.into_iter().next().unwrap_or_else(|| "~".to_string())
    };
    list.sort_by(|a, b| earliest(a).cmp(&earliest(b)));

    let mut bank_snapshots = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT recorded_at, commodities_deposited, credits_deposited, colonisation_contribution_high
                 FROM squadron_bank_snapshots ORDER BY recorded_at ASC",
            )
            .map_err(|e| format!("prepare squadron_bank_snapshots: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SquadronBankSnapshot {
                    recorded_at: r.get(0)?,
                    commodities_deposited: r.get(1)?,
                    credits_deposited: r.get(2)?,
                    colonisation_contribution_high: r.get(3)?,
                })
            })
            .map_err(|e| format!("query squadron_bank_snapshots: {e}"))?;
        for row in rows {
            bank_snapshots.push(row.map_err(|e| format!("read squadron_bank_snapshots: {e}"))?);
        }
    }

    let backfill_done = crate::db::get_setting_bool(conn, COLONIZATION_TIMELINE_BACKFILL_KEY).unwrap_or(false);

    Ok(ColonizationTimeline {
        colonies: list,
        bank_snapshots,
        claimed_systems: claimed,
        backfill_done,
    })
}

/// Plan 39 hook: claimed systems (`kind = 'claim'`) with claim dates.
pub fn list_claimed_systems(conn: &Connection) -> Result<Vec<ClaimedSystem>, String> {
    Ok(colonization_timeline(conn, None)?.claimed_systems)
}
