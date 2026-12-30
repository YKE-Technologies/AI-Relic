//! Plan 82 (M82.1): Local Two-Sided Station Market Book, Delta Ticks &
//! Double-Entry Commodity Treasury Ledger.
//!
//! 100% local SQLite (no outbound telemetry, no Supabase migration required).
//! Retains both Bid (`sell_price`, `demand`, `demand_bracket`) and Ask
//! (`buy_price`, `stock`, `stock_bracket`) plus `mean_price`, `producer`, and
//! `consumer` from every visited station's `Market.json`.

use crate::journal::models::normalize_commodity_symbol;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const MAX_TICKS_PER_PAIR: i64 = 24;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TwoSidedMarketItem {
    pub symbol: String,
    pub name: String,
    pub buy_price: i64,
    pub sell_price: i64,
    pub mean_price: i64,
    pub stock: i64,
    pub demand: i64,
    pub stock_bracket: i64,
    pub demand_bracket: i64,
    pub producer: bool,
    pub consumer: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TwoSidedMarketSnapshot {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub station_type: Option<String>,
    pub star_system: Option<String>,
    pub timestamp: Option<String>,
    pub items: Vec<TwoSidedMarketItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeMarketQuote {
    pub market_id: i64,
    pub system_name: String,
    pub station_name: String,
    pub station_type: String,
    pub pad_size: String,
    pub distance_ls: Option<f64>,
    pub pos_ly: Option<[f64; 3]>,
    pub symbol: String,
    pub name: String,
    pub buy_price: i64,
    pub sell_price: i64,
    pub mean_price: i64,
    pub stock: i64,
    pub demand: i64,
    pub stock_bracket: i64,
    pub demand_bracket: i64,
    pub producer: bool,
    pub consumer: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketTickRecord {
    pub market_id: i64,
    pub symbol: String,
    pub buy_price: i64,
    pub sell_price: i64,
    pub stock: i64,
    pub demand: i64,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeMarketBook {
    pub station_count: usize,
    pub quotes: Vec<TradeMarketQuote>,
    pub ticks: Vec<MarketTickRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommodityCostBasisRow {
    pub symbol: String,
    pub name: String,
    pub bought_tons: i64,
    pub bought_credits: i64,
    pub sold_tons: i64,
    pub sold_credits: i64,
    pub weighted_avg_buy_cr: f64,
    pub weighted_avg_sell_cr: f64,
    pub realized_pnl_credits: i64,
    pub open_position_tons: i64,
    pub carrier_stock_tons: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommodityTreasurySnapshot {
    pub commodities: Vec<CommodityCostBasisRow>,
    pub total_bought_credits: i64,
    pub total_sold_credits: i64,
    pub total_realized_pnl_credits: i64,
    pub carrier_weekly_upkeep_credits: i64,
    pub total_carrier_cargo_tons: i64,
    pub trade_event_count: usize,
}

pub fn ensure_trade_market_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS station_market_quotes (
            market_id INTEGER NOT NULL,
            system_name TEXT NOT NULL DEFAULT '',
            station_name TEXT NOT NULL DEFAULT '',
            station_type TEXT NOT NULL DEFAULT '',
            commodity_symbol TEXT NOT NULL,
            commodity_name TEXT NOT NULL,
            buy_price INTEGER NOT NULL DEFAULT 0,
            sell_price INTEGER NOT NULL DEFAULT 0,
            mean_price INTEGER NOT NULL DEFAULT 0,
            stock INTEGER NOT NULL DEFAULT 0,
            demand INTEGER NOT NULL DEFAULT 0,
            stock_bracket INTEGER NOT NULL DEFAULT 0,
            demand_bracket INTEGER NOT NULL DEFAULT 0,
            producer INTEGER NOT NULL DEFAULT 0,
            consumer INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (market_id, commodity_symbol)
        );
        CREATE INDEX IF NOT EXISTS idx_station_market_quotes_symbol
            ON station_market_quotes(commodity_symbol);
        CREATE TABLE IF NOT EXISTS market_ticks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            market_id INTEGER NOT NULL,
            commodity_symbol TEXT NOT NULL,
            buy_price INTEGER NOT NULL DEFAULT 0,
            sell_price INTEGER NOT NULL DEFAULT 0,
            stock INTEGER NOT NULL DEFAULT 0,
            demand INTEGER NOT NULL DEFAULT 0,
            recorded_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_market_ticks_pair
            ON market_ticks(market_id, commodity_symbol, id DESC);",
    )
    .map_err(|e| format!("ensure trade_market schema: {e}"))
}

fn infer_pad_size(station_type: &str) -> &'static str {
    let lower = station_type.to_ascii_lowercase();
    if lower.contains("outpost") {
        "M"
    } else {
        "L"
    }
}

/// Upserts a full two-sided station market snapshot and appends delta-only ticks
/// when price, stock, or demand changed from the last recorded tick.
pub fn upsert_two_sided_market_quotes(
    conn: &Connection,
    snap: &TwoSidedMarketSnapshot,
) -> Result<usize, String> {
    ensure_trade_market_schema(conn)?;
    let ts = snap
        .timestamp
        .clone()
        .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());
    let sys_name = snap.star_system.as_deref().unwrap_or("").trim();
    let st_name = snap.station_name.as_deref().unwrap_or("").trim();
    let st_type = snap.station_type.as_deref().unwrap_or("").trim();

    let mut changed = 0usize;
    for item in &snap.items {
        if item.stock <= 0 && item.demand <= 0 && item.buy_price <= 0 && item.sell_price <= 0 {
            continue;
        }
        let prev: Option<(i64, i64, i64, i64)> = conn
            .query_row(
                "SELECT buy_price, sell_price, stock, demand
                 FROM station_market_quotes
                 WHERE market_id = ?1 AND commodity_symbol = ?2",
                params![snap.market_id, item.symbol],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| format!("read prior market quote: {e}"))?;

        conn.execute(
            "INSERT INTO station_market_quotes (
                market_id, system_name, station_name, station_type,
                commodity_symbol, commodity_name,
                buy_price, sell_price, mean_price,
                stock, demand, stock_bracket, demand_bracket,
                producer, consumer, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
             ON CONFLICT(market_id, commodity_symbol) DO UPDATE SET
                system_name = CASE WHEN excluded.system_name != '' THEN excluded.system_name ELSE station_market_quotes.system_name END,
                station_name = CASE WHEN excluded.station_name != '' THEN excluded.station_name ELSE station_market_quotes.station_name END,
                station_type = CASE WHEN excluded.station_type != '' THEN excluded.station_type ELSE station_market_quotes.station_type END,
                commodity_name = excluded.commodity_name,
                buy_price = excluded.buy_price,
                sell_price = excluded.sell_price,
                mean_price = excluded.mean_price,
                stock = excluded.stock,
                demand = excluded.demand,
                stock_bracket = excluded.stock_bracket,
                demand_bracket = excluded.demand_bracket,
                producer = excluded.producer,
                consumer = excluded.consumer,
                updated_at = excluded.updated_at",
            params![
                snap.market_id,
                sys_name,
                st_name,
                st_type,
                item.symbol,
                item.name,
                item.buy_price,
                item.sell_price,
                item.mean_price,
                item.stock,
                item.demand,
                item.stock_bracket,
                item.demand_bracket,
                if item.producer { 1 } else { 0 },
                if item.consumer { 1 } else { 0 },
                ts,
            ],
        )
        .map_err(|e| format!("upsert station_market_quotes: {e}"))?;

        let tick_changed = prev
            != Some((item.buy_price, item.sell_price, item.stock, item.demand));
        if tick_changed {
            changed += 1;
            conn.execute(
                "INSERT INTO market_ticks (
                    market_id, commodity_symbol, buy_price, sell_price, stock, demand, recorded_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    snap.market_id,
                    item.symbol,
                    item.buy_price,
                    item.sell_price,
                    item.stock,
                    item.demand,
                    ts,
                ],
            )
            .map_err(|e| format!("insert market_tick: {e}"))?;

            // Keep tick history compact per (market_id, symbol)
            let _ = conn.execute(
                "DELETE FROM market_ticks
                 WHERE market_id = ?1 AND commodity_symbol = ?2
                   AND id NOT IN (
                     SELECT id FROM market_ticks
                     WHERE market_id = ?1 AND commodity_symbol = ?2
                     ORDER BY id DESC LIMIT ?3
                   )",
                params![snap.market_id, item.symbol, MAX_TICKS_PER_PAIR],
            );
        }
    }
    Ok(changed)
}

fn load_system_coords_map(conn: &Connection) -> HashMap<String, [f64; 3]> {
    let mut map = HashMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT name, x, y, z FROM managed_systems") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, f64>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, f64>(3)?,
            ))
        }) {
            for r in rows.flatten() {
                map.insert(r.0.trim().to_ascii_lowercase(), [r.1, r.2, r.3]);
            }
        }
    }
    if let Ok(mut stmt) = conn.prepare("SELECT name, x, y, z FROM visited_systems") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, f64>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, f64>(3)?,
            ))
        }) {
            for r in rows.flatten() {
                map.entry(r.0.trim().to_ascii_lowercase())
                    .or_insert([r.1, r.2, r.3]);
            }
        }
    }
    map
}

/// Resolves galactic [x, y, z] coordinates (LY) for any system name found in local
/// `managed_systems` or `visited_systems` (case-insensitive). Used to anchor
/// mission-specific commodity sourcing around a contract's turn-in system.
pub fn lookup_system_coords_by_name(conn: &Connection, system_name: &str) -> Option<[f64; 3]> {
    let trimmed = system_name.trim();
    if trimmed.is_empty() {
        return None;
    }
    let from_managed = conn
        .query_row(
            "SELECT x, y, z FROM managed_systems WHERE LOWER(name) = LOWER(?1) LIMIT 1",
            params![trimmed],
            |r| Ok([r.get::<_, f64>(0)?, r.get::<_, f64>(1)?, r.get::<_, f64>(2)?]),
        )
        .optional()
        .ok()
        .flatten();
    if let Some(coords) = from_managed {
        if coords.iter().all(|v| v.is_finite()) {
            return Some(coords);
        }
    }
    let from_visited = conn
        .query_row(
            "SELECT x, y, z FROM visited_systems WHERE LOWER(name) = LOWER(?1) LIMIT 1",
            params![trimmed],
            |r| Ok([r.get::<_, f64>(0)?, r.get::<_, f64>(1)?, r.get::<_, f64>(2)?]),
        )
        .optional()
        .ok()
        .flatten();
    if let Some(coords) = from_visited {
        if coords.iter().all(|v| v.is_finite()) {
            return Some(coords);
        }
    }
    None
}

fn load_station_ls_maps(conn: &Connection) -> (HashMap<i64, f64>, HashMap<String, f64>) {
    let mut by_id = HashMap::new();
    let mut by_name = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT market_id, name, distance_to_arrival_ls FROM system_stations WHERE distance_to_arrival_ls IS NOT NULL",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<i64>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, f64>(2)?,
            ))
        }) {
            for (mid, name_opt, ls) in rows.flatten() {
                if let Some(id) = mid {
                    by_id.insert(id, ls);
                }
                if let Some(name) = name_opt {
                    let key = name.trim().to_ascii_lowercase();
                    if !key.is_empty() {
                        by_name.entry(key).or_insert(ls);
                    }
                }
            }
        }
    }
    (by_id, by_name)
}

/// Loads the full local two-sided order book + recent ticks for the Trade Desk.
pub fn load_trade_market_book(conn: &Connection) -> Result<TradeMarketBook, String> {
    ensure_trade_market_schema(conn)?;
    let coords_by_sys = load_system_coords_map(conn);
    let (ls_by_market, ls_by_name) = load_station_ls_maps(conn);

    let mut stmt = conn
        .prepare(
            "SELECT market_id, system_name, station_name, station_type,
                    commodity_symbol, commodity_name,
                    buy_price, sell_price, mean_price,
                    stock, demand, stock_bracket, demand_bracket,
                    producer, consumer, updated_at
             FROM station_market_quotes
             ORDER BY updated_at DESC, market_id ASC, commodity_symbol ASC
             LIMIT 12000",
        )
        .map_err(|e| format!("prepare load_trade_market_book: {e}"))?;

    let mut stations = std::collections::HashSet::new();
    let mut quotes = Vec::new();
    let rows = stmt
        .query_map([], |r| {
            let market_id: i64 = r.get(0)?;
            let system_name: String = r.get(1)?;
            let station_name: String = r.get(2)?;
            let station_type: String = r.get(3)?;
            Ok(TradeMarketQuote {
                market_id,
                pad_size: infer_pad_size(&station_type).to_string(),
                distance_ls: ls_by_market
                    .get(&market_id)
                    .copied()
                    .or_else(|| ls_by_name.get(&station_name.trim().to_ascii_lowercase()).copied()),
                pos_ly: coords_by_sys
                    .get(&system_name.trim().to_ascii_lowercase())
                    .copied(),
                system_name,
                station_name,
                station_type,
                symbol: r.get(4)?,
                name: r.get(5)?,
                buy_price: r.get(6)?,
                sell_price: r.get(7)?,
                mean_price: r.get(8)?,
                stock: r.get(9)?,
                demand: r.get(10)?,
                stock_bracket: r.get(11)?,
                demand_bracket: r.get(12)?,
                producer: r.get::<_, i64>(13)? != 0,
                consumer: r.get::<_, i64>(14)? != 0,
                updated_at: r.get(15)?,
            })
        })
        .map_err(|e| format!("query station_market_quotes: {e}"))?;

    for row in rows.flatten() {
        stations.insert(row.market_id);
        quotes.push(row);
    }

    let mut tick_stmt = conn
        .prepare(
            "SELECT market_id, commodity_symbol, buy_price, sell_price, stock, demand, recorded_at
             FROM market_ticks
             ORDER BY id DESC
             LIMIT 4000",
        )
        .map_err(|e| format!("prepare market_ticks: {e}"))?;
    let ticks: Vec<MarketTickRecord> = tick_stmt
        .query_map([], |r| {
            Ok(MarketTickRecord {
                market_id: r.get(0)?,
                symbol: r.get(1)?,
                buy_price: r.get(2)?,
                sell_price: r.get(3)?,
                stock: r.get(4)?,
                demand: r.get(5)?,
                recorded_at: r.get(6)?,
            })
        })
        .map_err(|e| format!("query market_ticks: {e}"))?
        .flatten()
        .collect();

    Ok(TradeMarketBook {
        station_count: stations.len(),
        quotes,
        ticks,
    })
}

/// Parses `"Bought 100t Steel"` or `"Sold 40t Bertrandite"` written by `parser.rs`.
fn parse_trade_detail(detail: &str) -> Option<(i64, String)> {
    let trimmed = detail.trim();
    let rest = trimmed
        .strip_prefix("Bought ")
        .or_else(|| trimmed.strip_prefix("Sold "))?;
    let t_idx = rest.find("t ")?;
    let qty: i64 = rest[..t_idx].trim().parse().ok()?;
    let name = rest[t_idx + 2..].trim();
    if qty <= 0 || name.is_empty() {
        return None;
    }
    Some((qty, name.to_string()))
}

#[derive(Default)]
struct RunningCostAcc {
    name: String,
    bought_tons: i64,
    bought_credits: i64,
    sold_tons: i64,
    sold_credits: i64,
    open_tons: i64,
    avg_cost: f64,
    realized_pnl: f64,
    carrier_tons: i64,
}

/// Computes double-entry Weighted-Average Cost Basis & Realized PnL across all local
/// `MarketBuy`/`MarketSell` journal history plus current Fleet Carrier cargo manifests.
pub fn load_commodity_treasury(conn: &Connection) -> Result<CommodityTreasurySnapshot, String> {
    let mut acc_by_sym: HashMap<String, RunningCostAcc> = HashMap::new();
    let mut total_bought_credits: i64 = 0;
    let mut total_sold_credits: i64 = 0;
    let mut trade_event_count: usize = 0;

    if let Ok(mut stmt) = conn.prepare(
        "SELECT event_kind, credits_delta, detail
         FROM pilot_finance_events
         WHERE event_kind IN ('market_buy', 'market_sell')
         ORDER BY timestamp ASC, id ASC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        }) {
            for (kind, delta, detail_opt) in rows.flatten() {
                let Some(detail) = detail_opt else { continue };
                let Some((qty, name)) = parse_trade_detail(&detail) else {
                    continue;
                };
                trade_event_count += 1;
                let sym = normalize_commodity_symbol(&name);
                let entry = acc_by_sym.entry(sym).or_insert_with(|| RunningCostAcc {
                    name: name.clone(),
                    ..Default::default()
                });
                if !name.is_empty() {
                    entry.name = name;
                }

                if kind == "market_buy" {
                    let spend = (-delta).max(0);
                    total_bought_credits += spend;
                    let unit_cost = spend as f64 / qty as f64;
                    let prev_tons = entry.open_tons.max(0) as f64;
                    let next_tons = prev_tons + qty as f64;
                    if next_tons > 0.0 {
                        entry.avg_cost =
                            (prev_tons * entry.avg_cost + qty as f64 * unit_cost) / next_tons;
                    }
                    entry.open_tons += qty;
                    entry.bought_tons += qty;
                    entry.bought_credits += spend;
                } else if kind == "market_sell" {
                    let rev = delta.max(0);
                    total_sold_credits += rev;
                    let unit_rev = rev as f64 / qty as f64;
                    let matched = qty.min(entry.open_tons.max(0));
                    if matched > 0 {
                        entry.realized_pnl += (unit_rev - entry.avg_cost) * matched as f64;
                        entry.open_tons = (entry.open_tons - matched).max(0);
                    } else if entry.avg_cost > 0.0 {
                        entry.realized_pnl += (unit_rev - entry.avg_cost) * qty as f64;
                    } else {
                        // Mined or mission reward sold with 0 direct purchase basis
                        entry.realized_pnl += rev as f64;
                    }
                    entry.sold_tons += qty;
                    entry.sold_credits += rev;
                }
            }
        }
    }

    // Merge live carrier stock manifests from fleet_carriers
    let mut total_carrier_cargo_tons: i64 = 0;
    if let Ok(mut stmt) = conn.prepare("SELECT cargo_json FROM fleet_carriers") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for raw_json in rows.flatten() {
                if let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(&raw_json) {
                    for it in items {
                        let qty = it
                            .get("qty")
                            .and_then(|v| v.as_i64())
                            .unwrap_or(0)
                            .max(it.get("forSale").and_then(|v| v.as_i64()).unwrap_or(0));
                        if qty <= 0 {
                            continue;
                        }
                        let sym = it
                            .get("symbol")
                            .and_then(|v| v.as_str())
                            .map(normalize_commodity_symbol)
                            .unwrap_or_default();
                        let name = it
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or(&sym)
                            .to_string();
                        if sym.is_empty() {
                            continue;
                        }
                        total_carrier_cargo_tons += qty;
                        let entry = acc_by_sym.entry(sym).or_insert_with(|| RunningCostAcc {
                            name: name.clone(),
                            ..Default::default()
                        });
                        entry.carrier_tons += qty;
                    }
                }
            }
        }
    }

    let carrier_weekly_upkeep_credits = super::get_setting_str(conn, "carrier_finance_weekly_upkeep")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&v| v > 0)
        .or_else(|| {
            super::get_setting_str(conn, "squadron_bank_json")
                .and_then(|s| serde_json::from_str::<super::SquadronBankState>(&s).ok())
                .map(|bank| bank.weekly_upkeep)
                .filter(|&v| v > 0)
        })
        .unwrap_or(0);

    let mut commodities: Vec<CommodityCostBasisRow> = acc_by_sym
        .into_iter()
        .map(|(symbol, a)| CommodityCostBasisRow {
            symbol,
            name: a.name,
            bought_tons: a.bought_tons,
            bought_credits: a.bought_credits,
            sold_tons: a.sold_tons,
            sold_credits: a.sold_credits,
            weighted_avg_buy_cr: if a.bought_tons > 0 {
                a.bought_credits as f64 / a.bought_tons as f64
            } else {
                0.0
            },
            weighted_avg_sell_cr: if a.sold_tons > 0 {
                a.sold_credits as f64 / a.sold_tons as f64
            } else {
                0.0
            },
            realized_pnl_credits: a.realized_pnl.round() as i64,
            open_position_tons: a.open_tons,
            carrier_stock_tons: a.carrier_tons,
        })
        .collect();

    commodities.sort_by(|a, b| {
        b.carrier_stock_tons
            .cmp(&a.carrier_stock_tons)
            .then_with(|| (b.bought_credits + b.sold_credits).cmp(&(a.bought_credits + a.sold_credits)))
    });

    let total_realized_pnl_credits: i64 =
        commodities.iter().map(|c| c.realized_pnl_credits).sum();

    Ok(CommodityTreasurySnapshot {
        commodities,
        total_bought_credits,
        total_sold_credits,
        total_realized_pnl_credits,
        carrier_weekly_upkeep_credits,
        total_carrier_cargo_tons,
        trade_event_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
             CREATE TABLE managed_systems (system_address INTEGER PRIMARY KEY, name TEXT, x REAL, y REAL, z REAL);
             CREATE TABLE visited_systems (system_address INTEGER PRIMARY KEY, name TEXT, x REAL, y REAL, z REAL);
             CREATE TABLE system_stations (market_id INTEGER, name TEXT, distance_to_arrival_ls REAL);
             CREATE TABLE fleet_carriers (market_id INTEGER PRIMARY KEY, cargo_json TEXT NOT NULL DEFAULT '[]');
             CREATE TABLE pilot_finance_events (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 timestamp TEXT NOT NULL,
                 event_kind TEXT NOT NULL,
                 credits_delta INTEGER NOT NULL,
                 balance_after INTEGER,
                 detail TEXT
             );",
        )
        .unwrap();
        conn
    }

    #[test]
    fn plan82_upserts_two_sided_quotes_with_delta_ticks_and_computes_weighted_cost_basis() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO managed_systems VALUES (560182888811, 'HIP 88323', -253.4, 138.1, 47.3)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO system_stations VALUES (370001, 'YTEC Foundry', 157.0)",
            [],
        )
        .unwrap();

        let snap = TwoSidedMarketSnapshot {
            market_id: 370001,
            station_name: Some("YTEC Foundry".into()),
            station_type: Some("Coriolis".into()),
            star_system: Some("HIP 88323".into()),
            timestamp: Some("2026-12-29T07:00:00Z".into()),
            items: vec![TwoSidedMarketItem {
                symbol: "steel".into(),
                name: "Steel".into(),
                buy_price: 4200,
                sell_price: 4000,
                mean_price: 4500,
                stock: 15000,
                demand: 0,
                stock_bracket: 3,
                demand_bracket: 0,
                producer: true,
                consumer: false,
            }],
        };

        // First write records 1 tick; identical write records 0 new ticks
        assert_eq!(upsert_two_sided_market_quotes(&conn, &snap).unwrap(), 1);
        assert_eq!(upsert_two_sided_market_quotes(&conn, &snap).unwrap(), 0);

        let book = load_trade_market_book(&conn).unwrap();
        assert_eq!(book.station_count, 1);
        assert_eq!(book.quotes.len(), 1);
        assert_eq!(book.ticks.len(), 1);
        assert_eq!(book.quotes[0].pos_ly, Some([-253.4, 138.1, 47.3]));
        assert_eq!(book.quotes[0].distance_ls, Some(157.0));
        assert_eq!(
            lookup_system_coords_by_name(&conn, "hip 88323"),
            Some([-253.4, 138.1, 47.3])
        );
        assert_eq!(lookup_system_coords_by_name(&conn, "Unknown System"), None);

        // Double-entry cost basis test: buy 100t @ 4000, buy 100t @ 6000 (avg 5000), sell 100t @ 8000 (+300,000 PnL)
        conn.execute(
            "INSERT INTO pilot_finance_events (timestamp, event_kind, credits_delta, detail)
             VALUES ('2026-12-29T01:00:00Z', 'market_buy', -400000, 'Bought 100t Steel'),
                    ('2026-12-29T02:00:00Z', 'market_buy', -600000, 'Bought 100t Steel'),
                    ('2026-12-29T03:00:00Z', 'market_sell', 800000, 'Sold 100t Steel')",
            [],
        )
        .unwrap();

        let treasury = load_commodity_treasury(&conn).unwrap();
        assert_eq!(treasury.commodities.len(), 1);
        let steel = &treasury.commodities[0];
        assert_eq!(steel.bought_tons, 200);
        assert_eq!(steel.sold_tons, 100);
        assert_eq!(steel.open_position_tons, 100);
        assert_eq!(steel.realized_pnl_credits, 300_000);
        assert!((steel.weighted_avg_buy_cr - 5000.0).abs() < 0.01);
    }
}
