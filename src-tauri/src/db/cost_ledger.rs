//! Plan 61: Local-only Crime, Fines & Cost of Mistakes Ledger.
//!
//! Stores verified crime payoffs, assessed fines, ship rebuys, and service
//! costs in a dedicated `pilot_cost_events` table so Plan 15's
//! `pilot_finance_events` rows and `FinanceSnapshot` totals stay untouched.

use rusqlite::{params, Connection};
use serde::Serialize;

pub const COST_LEDGER_BACKFILL_KEY: &str = "cost_ledger_backfill_v1";

pub const CATEGORY_FINE_PAID: &str = "fine_paid";
pub const CATEGORY_BOUNTY_PAID: &str = "bounty_paid";
pub const CATEGORY_FINE_ASSESSED: &str = "fine_assessed";
pub const CATEGORY_REBUY: &str = "rebuy";
pub const CATEGORY_REFUEL: &str = "refuel";
pub const CATEGORY_REPAIR: &str = "repair";
pub const CATEGORY_AMMO: &str = "ammo";
pub const CATEGORY_DRONES: &str = "drones";
pub const CATEGORY_SRV_RESTOCK: &str = "srv_restock";

const ALL_CATEGORIES: [&str; 9] = [
    CATEGORY_FINE_PAID,
    CATEGORY_BOUNTY_PAID,
    CATEGORY_FINE_ASSESSED,
    CATEGORY_REBUY,
    CATEGORY_REFUEL,
    CATEGORY_REPAIR,
    CATEGORY_AMMO,
    CATEGORY_DRONES,
    CATEGORY_SRV_RESTOCK,
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CostCategoryTotal {
    pub category: String,
    pub total: i64,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CostEventRow {
    pub id: i64,
    pub timestamp: String,
    pub category: String,
    pub amount: i64,
    pub faction: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CostOfMistakesSnapshot {
    /// Headline paid mistakes total: fine_paid + bounty_paid + rebuy.
    pub mistakes_total: i64,
    pub fines_paid_total: i64,
    pub fines_paid_count: i64,
    pub bounties_paid_total: i64,
    pub bounties_paid_count: i64,
    pub rebuy_total: i64,
    pub rebuy_count: i64,
    /// Assessed fines from CommitCrime (comparison only; never added to paid totals).
    pub fines_assessed_total: i64,
    pub fines_assessed_count: i64,
    /// Service spending total: refuel + repair + ammo + drones + srv_restock.
    pub service_total: i64,
    pub refuel_total: i64,
    pub refuel_count: i64,
    pub repair_total: i64,
    pub repair_count: i64,
    pub ammo_total: i64,
    pub ammo_count: i64,
    pub drones_total: i64,
    pub drones_count: i64,
    pub srv_restock_total: i64,
    pub srv_restock_count: i64,
    pub categories: Vec<CostCategoryTotal>,
    pub recent_events: Vec<CostEventRow>,
    pub backfill_done: bool,
}

pub fn ensure_cost_ledger_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS pilot_cost_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            category TEXT NOT NULL,
            amount INTEGER NOT NULL,
            faction TEXT,
            detail TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_pilot_cost_events_dedup
            ON pilot_cost_events (
                timestamp,
                category,
                amount,
                COALESCE(faction, ''),
                COALESCE(detail, '')
            );
        CREATE INDEX IF NOT EXISTS idx_pilot_cost_events_category_ts
            ON pilot_cost_events (category, timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_pilot_cost_events_ts
            ON pilot_cost_events (timestamp DESC);
        ",
    )
    .map_err(|e| format!("ensure_cost_ledger_schema: {e}"))
}

fn clean_opt(s: Option<&str>) -> Option<String> {
    s.map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

/// Inserts a positive-credit cost event, deduplicating on
/// (timestamp, category, amount, COALESCE(faction,''), COALESCE(detail,'')).
pub fn record_cost_event(
    conn: &Connection,
    timestamp: &str,
    category: &str,
    amount: i64,
    faction: Option<&str>,
    detail: Option<&str>,
) -> Result<bool, String> {
    let ts = timestamp.trim();
    if ts.is_empty() || amount <= 0 {
        return Ok(false);
    }
    let faction_clean = clean_opt(faction);
    let detail_clean = clean_opt(detail);
    let changed = conn
        .execute(
            "INSERT OR IGNORE INTO pilot_cost_events (timestamp, category, amount, faction, detail)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![ts, category, amount, faction_clean, detail_clean],
        )
        .map_err(|e| format!("record_cost_event({category}): {e}"))?;
    Ok(changed > 0)
}

pub fn load_cost_of_mistakes(conn: &Connection) -> Result<CostOfMistakesSnapshot, String> {
    ensure_cost_ledger_schema(conn)?;

    let mut by_cat = std::collections::HashMap::<String, (i64, i64)>::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT category, COALESCE(SUM(amount), 0), COUNT(*)
                 FROM pilot_cost_events
                 GROUP BY category",
            )
            .map_err(|e| format!("prepare cost category totals: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| format!("query cost category totals: {e}"))?;
        for row in rows {
            let (cat, total, count) =
                row.map_err(|e| format!("read cost category total row: {e}"))?;
            by_cat.insert(cat, (total, count));
        }
    }

    let get = |cat: &str| -> (i64, i64) { by_cat.get(cat).copied().unwrap_or((0, 0)) };

    let (fines_paid_total, fines_paid_count) = get(CATEGORY_FINE_PAID);
    let (bounties_paid_total, bounties_paid_count) = get(CATEGORY_BOUNTY_PAID);
    let (fines_assessed_total, fines_assessed_count) = get(CATEGORY_FINE_ASSESSED);
    let (rebuy_total, rebuy_count) = get(CATEGORY_REBUY);
    let (refuel_total, refuel_count) = get(CATEGORY_REFUEL);
    let (repair_total, repair_count) = get(CATEGORY_REPAIR);
    let (ammo_total, ammo_count) = get(CATEGORY_AMMO);
    let (drones_total, drones_count) = get(CATEGORY_DRONES);
    let (srv_restock_total, srv_restock_count) = get(CATEGORY_SRV_RESTOCK);

    let mistakes_total = fines_paid_total + bounties_paid_total + rebuy_total;
    let service_total =
        refuel_total + repair_total + ammo_total + drones_total + srv_restock_total;

    let categories: Vec<CostCategoryTotal> = ALL_CATEGORIES
        .iter()
        .map(|cat| {
            let (total, count) = get(cat);
            CostCategoryTotal {
                category: (*cat).to_string(),
                total,
                count,
            }
        })
        .collect();

    let mut recent_events = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, timestamp, category, amount, faction, detail
                 FROM pilot_cost_events
                 ORDER BY timestamp DESC, id DESC
                 LIMIT 50",
            )
            .map_err(|e| format!("prepare recent cost events: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CostEventRow {
                    id: r.get(0)?,
                    timestamp: r.get(1)?,
                    category: r.get(2)?,
                    amount: r.get(3)?,
                    faction: r.get(4)?,
                    detail: r.get(5)?,
                })
            })
            .map_err(|e| format!("query recent cost events: {e}"))?;
        for row in rows {
            recent_events.push(row.map_err(|e| format!("read recent cost event: {e}"))?);
        }
    }

    let backfill_done = super::get_setting_bool(conn, COST_LEDGER_BACKFILL_KEY).unwrap_or(false);

    Ok(CostOfMistakesSnapshot {
        mistakes_total,
        fines_paid_total,
        fines_paid_count,
        bounties_paid_total,
        bounties_paid_count,
        rebuy_total,
        rebuy_count,
        fines_assessed_total,
        fines_assessed_count,
        service_total,
        refuel_total,
        refuel_count,
        repair_total,
        repair_count,
        ammo_total,
        ammo_count,
        drones_total,
        drones_count,
        srv_restock_total,
        srv_restock_count,
        categories,
        recent_events,
        backfill_done,
    })
}
