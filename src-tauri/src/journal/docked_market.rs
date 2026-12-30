//! Docked-station commodity market availability for the Construction tab.
//!
//! Elite Dangerous rewrites `Market.json` in the journal directory whenever the commander
//! opens a station's Commodity Market. That file can still describe a *previous* station, so
//! it is only treated as live when its `MarketID` (or station + system name when the docked
//! MarketID is unknown) matches the station the pilot is currently docked at.
//!
//! Every Market.json snapshot that is read is cached per MarketID in `app_settings`, so a
//! station visited earlier can still be shown (tagged as cached) before the Commodity Market
//! is opened again. Everything here is local file/DB access; no network calls are made.

use crate::db;
use crate::journal::models::normalize_commodity_symbol;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

const CACHE_PREFIX: &str = "station_market_cache:";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketCommodity {
    pub symbol: String,
    pub name: String,
    pub stock: i64,
    pub buy_price: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationMarketSnapshot {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub station_type: Option<String>,
    pub star_system: Option<String>,
    pub timestamp: Option<String>,
    /// Only commodities with Stock > 0 (i.e. buyable by the commander).
    pub items: Vec<MarketCommodity>,
}

/// `"live"` | `"cached"` | `"unavailable"` | `"undocked"`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockedStationMarket {
    pub docked: bool,
    pub station_name: Option<String>,
    pub system_name: Option<String>,
    pub market_id: Option<i64>,
    pub station_type: Option<String>,
    pub source: String,
    /// Timestamp written by the game into the Market.json snapshot being shown.
    pub market_timestamp: Option<String>,
    /// Station that the current Market.json on disk describes (useful when it is stale).
    pub market_file_station: Option<String>,
    pub items: Vec<MarketCommodity>,
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Parses a Market.json document into a buyable-commodity snapshot.
pub fn parse_market_json(raw: &str) -> Option<StationMarketSnapshot> {
    if raw.trim().is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    let market_id = val.get("MarketID").and_then(Value::as_i64)?;
    let mut items: Vec<MarketCommodity> = val
        .get("Items")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let stock = item.get("Stock").and_then(Value::as_i64).unwrap_or(0);
                    if stock <= 0 {
                        return None;
                    }
                    let raw_name = item.get("Name").and_then(Value::as_str)?;
                    let symbol = normalize_commodity_symbol(raw_name);
                    let name = item
                        .get("Name_Localised")
                        .and_then(Value::as_str)
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or(raw_name)
                        .to_string();
                    let buy_price = item.get("BuyPrice").and_then(Value::as_i64).unwrap_or(0);
                    Some(MarketCommodity {
                        symbol,
                        name,
                        stock,
                        buy_price,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    items.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    Some(StationMarketSnapshot {
        market_id,
        station_name: str_field(&val, "StationName"),
        station_type: str_field(&val, "StationType"),
        star_system: str_field(&val, "StarSystem"),
        timestamp: str_field(&val, "timestamp"),
        items,
    })
}

/// Plan 82 (M82.1): Parses a full two-sided `Market.json` document retaining BOTH
/// Ask (BuyPrice/Stock) and Bid (SellPrice/Demand) plus MeanPrice/Producer/Consumer.
pub fn parse_two_sided_market_json(raw: &str) -> Option<db::TwoSidedMarketSnapshot> {
    if raw.trim().is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    let market_id = val.get("MarketID").and_then(Value::as_i64)?;
    let mut items: Vec<db::TwoSidedMarketItem> = val
        .get("Items")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let raw_name = item.get("Name").and_then(Value::as_str)?;
                    let symbol = normalize_commodity_symbol(raw_name);
                    if symbol.is_empty() {
                        return None;
                    }
                    let stock = item.get("Stock").and_then(Value::as_i64).unwrap_or(0);
                    let demand = item.get("Demand").and_then(Value::as_i64).unwrap_or(0);
                    let buy_price = item.get("BuyPrice").and_then(Value::as_i64).unwrap_or(0);
                    let sell_price = item.get("SellPrice").and_then(Value::as_i64).unwrap_or(0);
                    if stock <= 0 && demand <= 0 && buy_price <= 0 && sell_price <= 0 {
                        return None;
                    }
                    let name = item
                        .get("Name_Localised")
                        .and_then(Value::as_str)
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or(raw_name)
                        .to_string();
                    Some(db::TwoSidedMarketItem {
                        symbol,
                        name,
                        buy_price,
                        sell_price,
                        mean_price: item.get("MeanPrice").and_then(Value::as_i64).unwrap_or(0),
                        stock,
                        demand,
                        stock_bracket: item
                            .get("StockBracket")
                            .and_then(Value::as_i64)
                            .unwrap_or(0),
                        demand_bracket: item
                            .get("DemandBracket")
                            .and_then(Value::as_i64)
                            .unwrap_or(0),
                        producer: item
                            .get("Producer")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                        consumer: item
                            .get("Consumer")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    items.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    Some(db::TwoSidedMarketSnapshot {
        market_id,
        station_name: str_field(&val, "StationName"),
        station_type: str_field(&val, "StationType"),
        star_system: str_field(&val, "StarSystem"),
        timestamp: str_field(&val, "timestamp"),
        items,
    })
}

fn same_name(a: Option<&str>, b: Option<&str>) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => x.trim().eq_ignore_ascii_case(y.trim()),
        _ => false,
    }
}

/// True when `market` describes the station the pilot is docked at.
pub fn market_matches_docked_station(
    market: &StationMarketSnapshot,
    docked_market_id: Option<i64>,
    docked_station: Option<&str>,
    current_system: Option<&str>,
) -> bool {
    if let Some(id) = docked_market_id {
        return market.market_id == id;
    }
    // No docked MarketID recorded: fall back to station name (+ system when both known).
    if !same_name(market.station_name.as_deref(), docked_station) {
        return false;
    }
    match (market.star_system.as_deref(), current_system) {
        (Some(_), Some(_)) => same_name(market.star_system.as_deref(), current_system),
        _ => true,
    }
}

fn cache_key(market_id: i64) -> String {
    format!("{CACHE_PREFIX}{market_id}")
}

pub fn load_cached_market(conn: &Connection, market_id: i64) -> Option<StationMarketSnapshot> {
    let raw: String = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![cache_key(market_id)],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()?;
    serde_json::from_str(&raw).ok()
}

/// Stores the snapshot if it differs from the cached one. Returns true when the cache changed.
pub fn store_cached_market(
    conn: &Connection,
    snap: &StationMarketSnapshot,
) -> Result<bool, String> {
    if load_cached_market(conn, snap.market_id).as_ref() == Some(snap) {
        return Ok(false);
    }
    let encoded =
        serde_json::to_string(snap).map_err(|e| format!("encode station market cache: {e}"))?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![cache_key(snap.market_id), encoded],
    )
    .map_err(|e| format!("store station market cache: {e}"))?;
    Ok(true)
}

/// Reads `Market.json` from the journal directory and caches it. Returns true when the
/// cached snapshot changed (so the UI should refresh).
pub fn cache_market_file(conn: &Connection, dir: &Path) -> Result<bool, String> {
    let path = dir.join("Market.json");
    if !path.exists() {
        return Ok(false);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("read Market.json: {e}"))?;
    // Plan 82: persist full two-sided order book & delta ticks alongside the legacy buyable cache.
    if let Some(two_sided) = parse_two_sided_market_json(&raw) {
        let _ = db::upsert_two_sided_market_quotes(conn, &two_sided);
    }
    match parse_market_json(&raw) {
        Some(snap) => store_cached_market(conn, &snap),
        None => Ok(false),
    }
}

fn read_market_file(dir: &Path) -> Option<StationMarketSnapshot> {
    let raw = fs::read_to_string(dir.join("Market.json")).ok()?;
    parse_market_json(&raw)
}

/// Resolves the commodity market for the station the pilot is currently docked at.
pub fn resolve_docked_station_market(
    conn: &Connection,
    dir: &Path,
) -> Result<DockedStationMarket, String> {
    let pilot = db::load_pilot_state(conn)?;
    let file_market = read_market_file(dir);
    if let Some(snap) = &file_market {
        let _ = store_cached_market(conn, snap);
    }
    let market_file_station = file_market.as_ref().and_then(|m| m.station_name.clone());

    if !pilot.docked {
        return Ok(DockedStationMarket {
            docked: false,
            station_name: None,
            system_name: pilot.current_system.clone(),
            market_id: None,
            station_type: None,
            source: "undocked".to_string(),
            market_timestamp: None,
            market_file_station,
            items: Vec::new(),
        });
    }

    let station = pilot.docked_station.clone();
    let system = pilot.current_system.clone();
    let mid = pilot.docked_market_id;

    if let Some(snap) = file_market {
        if market_matches_docked_station(&snap, mid, station.as_deref(), system.as_deref()) {
            return Ok(DockedStationMarket {
                docked: true,
                station_name: station.or(snap.station_name.clone()),
                system_name: system.or(snap.star_system.clone()),
                market_id: mid.or(Some(snap.market_id)),
                station_type: snap.station_type.clone(),
                source: "live".to_string(),
                market_timestamp: snap.timestamp.clone(),
                market_file_station,
                items: snap.items,
            });
        }
    }

    if let Some(cached) = mid.and_then(|id| load_cached_market(conn, id)) {
        return Ok(DockedStationMarket {
            docked: true,
            station_name: station.or(cached.station_name.clone()),
            system_name: system,
            market_id: mid,
            station_type: cached.station_type.clone(),
            source: "cached".to_string(),
            market_timestamp: cached.timestamp.clone(),
            market_file_station,
            items: cached.items,
        });
    }

    Ok(DockedStationMarket {
        docked: true,
        station_name: station,
        system_name: system,
        market_id: mid,
        station_type: None,
        source: "unavailable".to_string(),
        market_timestamp: None,
        market_file_station,
        items: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MARKET: &str = r#"{
        "timestamp":"2026-12-18T18:37:21Z","event":"Market","MarketID":4375062787,
        "StationName":"Quantum Research Lab","StationType":"Coriolis","StarSystem":"Col 285 Sector BN-I c10-16",
        "Items":[
          {"Name":"$steel_name;","Name_Localised":"Steel","BuyPrice":4200,"Stock":12450},
          {"Name":"$CMMComposite_name;","Name_Localised":"CMM Composite","BuyPrice":3100,"Stock":900},
          {"Name":"$platinum_name;","Name_Localised":"Platinum","BuyPrice":0,"Stock":0},
          {"Name":"LiquidOxygen","Name_Localised":"Liquid oxygen","BuyPrice":150,"Stock":40}
        ]}"#;

    #[test]
    fn parses_buyable_items_and_normalizes_symbols() {
        let snap = parse_market_json(MARKET).expect("parse");
        assert_eq!(snap.market_id, 4375062787);
        let symbols: Vec<&str> = snap.items.iter().map(|i| i.symbol.as_str()).collect();
        assert_eq!(symbols, vec!["cmmcomposite", "liquidoxygen", "steel"]);
        let steel = snap.items.iter().find(|i| i.symbol == "steel").unwrap();
        assert_eq!(steel.stock, 12450);
        assert_eq!(steel.buy_price, 4200);
        assert_eq!(steel.name, "Steel");
    }

    #[test]
    fn rejects_empty_or_partial_market_json() {
        assert!(parse_market_json("").is_none());
        assert!(parse_market_json(r#"{ "timestamp": "#).is_none());
        assert!(parse_market_json(r#"{"event":"Market"}"#).is_none());
    }

    #[test]
    fn matches_docked_station_by_market_id_and_rejects_stale_file() {
        let snap = parse_market_json(MARKET).unwrap();
        assert!(market_matches_docked_station(
            &snap,
            Some(4375062787),
            Some("Quantum Research Lab"),
            Some("Col 285 Sector BN-I c10-16")
        ));
        // Same station name but different MarketID must not match.
        assert!(!market_matches_docked_station(
            &snap,
            Some(1234),
            Some("Quantum Research Lab"),
            Some("Col 285 Sector BN-I c10-16")
        ));
    }

    #[test]
    fn falls_back_to_station_and_system_names_when_market_id_unknown() {
        let snap = parse_market_json(MARKET).unwrap();
        assert!(market_matches_docked_station(
            &snap,
            None,
            Some("quantum research lab"),
            Some("COL 285 SECTOR BN-I C10-16")
        ));
        assert!(!market_matches_docked_station(
            &snap,
            None,
            Some("Quantum Research Lab"),
            Some("HIP 88323")
        ));
        assert!(!market_matches_docked_station(&snap, None, Some("Other"), None));
    }
}
