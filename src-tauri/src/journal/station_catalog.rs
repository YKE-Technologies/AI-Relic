//! Plan 48: Station Outfitting & Shipyard Catalogue.
//!
//! Elite Dangerous rewrites 'Outfitting.json' and 'Shipyard.json' in the journal directory
//! whenever the commander opens a station's Outfitting or Shipyard screen. Each file only
//! ever describes the *last* station visited, so every complete snapshot that is read is
//! cached per 'MarketID' in 'app_settings' (keys 'station_outfitting:<market_id>' and
//! 'station_shipyard:<market_id>'), mirroring 'docked_market.rs' for 'Market.json'.
//!
//! The 'Outfitting', 'Shipyard' and 'Market' journal events act as snapshot markers: when one
//! is ingested the matching companion file is re-read (only if its 'MarketID' agrees with the
//! event, when the event carries one).
//!
//! Rules:
//! - Partial / mid-write files (invalid JSON, missing 'MarketID', missing item array) are rejected.
//! - An empty list never replaces an older non-empty snapshot for the same 'MarketID'
//!   (fleet carriers and some stations can write empty lists).
//! - Re-reading an unchanged file does not rewrite the cache or move 'captured_at'.
//! - Station / system names are refreshed from later visits (rename-safe, keyed by 'MarketID').
//!
//! Older snapshots are not recoverable: only the current files exist on disk, so the catalogue
//! starts at the first run that reads them.
//!
//! Everything here is local file/DB access; no network calls are made.

use crate::journal::models::normalize_commodity_symbol;
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

const OUTFITTING_PREFIX: &str = "station_outfitting:";
const SHIPYARD_PREFIX: &str = "station_shipyard:";
/// D3: snapshots older than this many days are marked stale in search results.
pub const STALE_AFTER_DAYS: i64 = 30;
const MAX_RESULTS: usize = 2000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutfittingItem {
    /// Normalised internal symbol (lowercase, '$' / '_name;' wrappers stripped).
    pub symbol: String,
    /// Raw 'Name' as written by the game.
    pub name: String,
    /// Readable label: 'Name_Localised' when present, otherwise derived from the symbol.
    pub label: String,
    pub buy_price: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShipyardHull {
    /// Normalised 'ShipType'.
    pub symbol: String,
    pub ship_type: String,
    pub label: String,
    pub ship_price: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationOutfittingSnapshot {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub star_system: Option<String>,
    /// 'timestamp' written by the game into the file.
    pub timestamp: Option<String>,
    /// When this app cached the snapshot (RFC 3339).
    pub captured_at: String,
    pub items: Vec<OutfittingItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationShipyardSnapshot {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub star_system: Option<String>,
    pub timestamp: Option<String>,
    pub captured_at: String,
    pub allow_cobra_mk_iv: Option<bool>,
    pub ships: Vec<ShipyardHull>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationModuleHit {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub star_system: Option<String>,
    pub symbol: String,
    pub label: String,
    pub buy_price: i64,
    pub snapshot_at: Option<String>,
    pub age_days: Option<i64>,
    pub stale: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationShipHit {
    pub market_id: i64,
    pub station_name: Option<String>,
    pub star_system: Option<String>,
    pub symbol: String,
    pub label: String,
    pub ship_price: i64,
    pub snapshot_at: Option<String>,
    pub age_days: Option<i64>,
    pub stale: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationModuleSearch {
    /// Stations with a cached outfitting snapshot.
    pub stations_cached: usize,
    pub total_matches: usize,
    pub truncated: bool,
    pub results: Vec<StationModuleHit>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationShipSearch {
    /// Stations with a cached shipyard snapshot.
    pub stations_cached: usize,
    pub total_matches: usize,
    pub truncated: bool,
    pub results: Vec<StationShipHit>,
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn localised(v: &Value, key: &str) -> Option<String> {
    str_field(v, key)
}

/// Turns an internal module symbol into a readable label.
/// 'int_cargorack_size7_class1' -> 'Cargorack 7E'; 'hpt_pulselaser_fixed_small' -> 'Pulselaser Fixed Small'.
pub fn readable_module_label(symbol: &str) -> String {
    let mut s = normalize_commodity_symbol(symbol);
    for prefix in ["int_", "hpt_", "modular_"] {
        if let Some(rest) = s.strip_prefix(prefix) {
            s = rest.to_string();
            break;
        }
    }
    let free = s.ends_with("_free");
    if free {
        s.truncate(s.len() - "_free".len());
    }
    let parts: Vec<&str> = s.split('_').filter(|p| !p.is_empty()).collect();
    let mut words: Vec<String> = Vec::new();
    let mut size: Option<String> = None;
    let mut class: Option<String> = None;
    let mut i = 0;
    while i < parts.len() {
        let p = parts[i];
        if let Some(n) = p.strip_prefix("size").filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())) {
            size = Some(n.to_string());
            i += 1;
            continue;
        }
        if p == "size" && i + 1 < parts.len() && parts[i + 1].chars().all(|c| c.is_ascii_digit()) {
            size = Some(parts[i + 1].to_string());
            i += 2;
            continue;
        }
        if let Some(n) = p.strip_prefix("class").filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())) {
            class = Some(n.to_string());
            i += 1;
            continue;
        }
        if p == "class" && i + 1 < parts.len() && parts[i + 1].chars().all(|c| c.is_ascii_digit()) {
            class = Some(parts[i + 1].to_string());
            i += 2;
            continue;
        }
        let mut chars = p.chars();
        let word = match chars.next() {
            Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
            None => String::new(),
        };
        words.push(word);
        i += 1;
    }
    if let Some(sz) = size {
        let rating = class
            .as_deref()
            .and_then(|c| c.parse::<usize>().ok())
            .and_then(|n| "EDCBA".chars().nth(n.saturating_sub(1)))
            .map(|c| c.to_string())
            .or(class.clone())
            .unwrap_or_default();
        words.push(format!("{sz}{rating}"));
    } else if let Some(c) = class {
        words.push(format!("Class {c}"));
    }
    if free {
        words.push("(Free)".to_string());
    }
    if words.is_empty() {
        symbol.to_string()
    } else {
        words.join(" ")
    }
}

fn readable_ship_label(ship_type: &str) -> String {
    let s = normalize_commodity_symbol(ship_type);
    let mut chars = s.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
        None => ship_type.to_string(),
    }
}

/// Parses an Outfitting.json document. Returns None for partial / invalid files.
pub fn parse_outfitting_json(raw: &str) -> Option<StationOutfittingSnapshot> {
    if raw.trim().is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    let market_id = val.get("MarketID").and_then(Value::as_i64)?;
    let arr = val.get("Items").and_then(Value::as_array)?;
    let mut items: Vec<OutfittingItem> = arr
        .iter()
        .filter_map(|item| {
            let raw_name = item.get("Name").and_then(Value::as_str)?;
            let symbol = normalize_commodity_symbol(raw_name);
            if symbol.is_empty() {
                return None;
            }
            let label = localised(item, "Name_Localised")
                .unwrap_or_else(|| readable_module_label(&symbol));
            Some(OutfittingItem {
                symbol,
                name: raw_name.to_string(),
                label,
                buy_price: item.get("BuyPrice").and_then(Value::as_i64).unwrap_or(0),
            })
        })
        .collect();
    items.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    items.dedup_by(|a, b| a.symbol == b.symbol);
    Some(StationOutfittingSnapshot {
        market_id,
        station_name: str_field(&val, "StationName"),
        star_system: str_field(&val, "StarSystem"),
        timestamp: str_field(&val, "timestamp"),
        captured_at: Utc::now().to_rfc3339(),
        items,
    })
}

/// Parses a Shipyard.json document ('PriceList' holds the hulls). Returns None for partial files.
pub fn parse_shipyard_json(raw: &str) -> Option<StationShipyardSnapshot> {
    if raw.trim().is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(raw).ok()?;
    let market_id = val.get("MarketID").and_then(Value::as_i64)?;
    let arr = val
        .get("PriceList")
        .or_else(|| val.get("Ships"))
        .and_then(Value::as_array)?;
    let mut ships: Vec<ShipyardHull> = arr
        .iter()
        .filter_map(|item| {
            let raw_type = item.get("ShipType").and_then(Value::as_str)?;
            let symbol = normalize_commodity_symbol(raw_type);
            if symbol.is_empty() {
                return None;
            }
            let label = localised(item, "ShipType_Localised")
                .unwrap_or_else(|| readable_ship_label(&symbol));
            Some(ShipyardHull {
                symbol,
                ship_type: raw_type.to_string(),
                label,
                ship_price: item.get("ShipPrice").and_then(Value::as_i64).unwrap_or(0),
            })
        })
        .collect();
    ships.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    ships.dedup_by(|a, b| a.symbol == b.symbol);
    Some(StationShipyardSnapshot {
        market_id,
        station_name: str_field(&val, "StationName"),
        star_system: str_field(&val, "StarSystem"),
        timestamp: str_field(&val, "timestamp"),
        captured_at: Utc::now().to_rfc3339(),
        allow_cobra_mk_iv: val.get("AllowCobraMkIV").and_then(Value::as_bool),
        ships,
    })
}

fn load_setting<T: for<'de> Deserialize<'de>>(conn: &Connection, key: &str) -> Option<T> {
    let raw: String = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .ok()?;
    serde_json::from_str(&raw).ok()
}

fn save_setting<T: Serialize>(conn: &Connection, key: &str, value: &T) -> Result<(), String> {
    let encoded = serde_json::to_string(value).map_err(|e| format!("encode {key}: {e}"))?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![key, encoded],
    )
    .map_err(|e| format!("store {key}: {e}"))?;
    Ok(())
}

fn list_keys(conn: &Connection, prefix: &str) -> Vec<String> {
    // substr avoids LIKE '_' wildcards in the key prefixes.
    let Ok(mut stmt) =
        conn.prepare("SELECT key FROM app_settings WHERE substr(key, 1, ?1) = ?2 ORDER BY key")
    else {
        return Vec::new();
    };
    stmt.query_map(params![prefix.len() as i64, prefix], |r| r.get::<_, String>(0))
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
}

pub fn load_cached_outfitting(conn: &Connection, market_id: i64) -> Option<StationOutfittingSnapshot> {
    load_setting(conn, &format!("{OUTFITTING_PREFIX}{market_id}"))
}

pub fn load_cached_shipyard(conn: &Connection, market_id: i64) -> Option<StationShipyardSnapshot> {
    load_setting(conn, &format!("{SHIPYARD_PREFIX}{market_id}"))
}

fn same_content_outfitting(a: &StationOutfittingSnapshot, b: &StationOutfittingSnapshot) -> bool {
    a.market_id == b.market_id
        && a.station_name == b.station_name
        && a.star_system == b.star_system
        && a.timestamp == b.timestamp
        && a.items == b.items
}

fn same_content_shipyard(a: &StationShipyardSnapshot, b: &StationShipyardSnapshot) -> bool {
    a.market_id == b.market_id
        && a.station_name == b.station_name
        && a.star_system == b.star_system
        && a.timestamp == b.timestamp
        && a.allow_cobra_mk_iv == b.allow_cobra_mk_iv
        && a.ships == b.ships
}

/// Stores an outfitting snapshot under its MarketID. Returns true when the cache changed.
pub fn store_outfitting(conn: &Connection, snap: &StationOutfittingSnapshot) -> Result<bool, String> {
    let key = format!("{OUTFITTING_PREFIX}{}", snap.market_id);
    if let Some(existing) = load_cached_outfitting(conn, snap.market_id) {
        if same_content_outfitting(&existing, snap) {
            return Ok(false);
        }
        if snap.items.is_empty() && !existing.items.is_empty() {
            // Empty list for a station that previously had stock: keep the older data,
            // but refresh names if the station was renamed.
            if existing.station_name != snap.station_name || existing.star_system != snap.star_system
            {
                let mut refreshed = existing.clone();
                if snap.station_name.is_some() {
                    refreshed.station_name = snap.station_name.clone();
                }
                if snap.star_system.is_some() {
                    refreshed.star_system = snap.star_system.clone();
                }
                save_setting(conn, &key, &refreshed)?;
                return Ok(true);
            }
            return Ok(false);
        }
    }
    save_setting(conn, &key, snap)?;
    Ok(true)
}

/// Stores a shipyard snapshot under its MarketID. Returns true when the cache changed.
pub fn store_shipyard(conn: &Connection, snap: &StationShipyardSnapshot) -> Result<bool, String> {
    let key = format!("{SHIPYARD_PREFIX}{}", snap.market_id);
    if let Some(existing) = load_cached_shipyard(conn, snap.market_id) {
        if same_content_shipyard(&existing, snap) {
            return Ok(false);
        }
        if snap.ships.is_empty() && !existing.ships.is_empty() {
            if existing.station_name != snap.station_name || existing.star_system != snap.star_system
            {
                let mut refreshed = existing.clone();
                if snap.station_name.is_some() {
                    refreshed.station_name = snap.station_name.clone();
                }
                if snap.star_system.is_some() {
                    refreshed.star_system = snap.star_system.clone();
                }
                save_setting(conn, &key, &refreshed)?;
                return Ok(true);
            }
            return Ok(false);
        }
    }
    save_setting(conn, &key, snap)?;
    Ok(true)
}

fn read_file(dir: &Path, name: &str) -> Option<String> {
    let path = dir.join(name);
    if !path.exists() {
        return None;
    }
    fs::read_to_string(&path).ok()
}

/// Reads and caches 'Outfitting.json'. 'expect_market_id' (from an 'Outfitting' event) must
/// match the file when given. Returns true when the cache changed.
pub fn cache_outfitting_file(
    conn: &Connection,
    dir: &Path,
    expect_market_id: Option<i64>,
) -> Result<bool, String> {
    let Some(raw) = read_file(dir, "Outfitting.json") else {
        return Ok(false);
    };
    let Some(snap) = parse_outfitting_json(&raw) else {
        return Ok(false);
    };
    if let Some(id) = expect_market_id {
        if id != snap.market_id {
            return Ok(false);
        }
    }
    store_outfitting(conn, &snap)
}

/// Reads and caches 'Shipyard.json'. Returns true when the cache changed.
pub fn cache_shipyard_file(
    conn: &Connection,
    dir: &Path,
    expect_market_id: Option<i64>,
) -> Result<bool, String> {
    let Some(raw) = read_file(dir, "Shipyard.json") else {
        return Ok(false);
    };
    let Some(snap) = parse_shipyard_json(&raw) else {
        return Ok(false);
    };
    if let Some(id) = expect_market_id {
        if id != snap.market_id {
            return Ok(false);
        }
    }
    store_shipyard(conn, &snap)
}

/// Reads both companion files (startup / watcher ingest). Returns true when either cache changed.
pub fn cache_station_catalog_files(conn: &Connection, dir: &Path) -> Result<bool, String> {
    let a = cache_outfitting_file(conn, dir, None)?;
    let b = cache_shipyard_file(conn, dir, None)?;
    Ok(a || b)
}

pub fn is_station_catalog_event(name: &str) -> bool {
    matches!(name, "Outfitting" | "Shipyard" | "Market")
}

/// Journal snapshot markers. Never fails ingest of other events.
pub fn handle_journal_event(
    conn: &Connection,
    dir: &Path,
    event_name: &str,
    ev: &Value,
) -> Result<bool, String> {
    if !is_station_catalog_event(event_name) {
        return Ok(false);
    }
    let marker = ev.get("MarketID").and_then(Value::as_i64);
    match event_name {
        "Outfitting" => cache_outfitting_file(conn, &dir, marker),
        "Shipyard" => cache_shipyard_file(conn, &dir, marker),
        // Market marks a station visit; the outfitting/shipyard files may have been written
        // for the same station without their own event being seen yet.
        "Market" => {
            let a = cache_outfitting_file(conn, &dir, marker)?;
            let b = cache_shipyard_file(conn, &dir, marker)?;
            Ok(a || b)
        }
        _ => Ok(false),
    }
}

/// Re-reads the current companion files. Older snapshots cannot be recovered from journals,
/// so this only captures whatever the game last wrote. Returns the number of cached stations
/// (outfitting + shipyard snapshots).
pub fn refresh_from_disk(conn: &Connection, dir: &Path) -> Result<usize, String> {
    let _ = cache_station_catalog_files(conn, dir)?;
    Ok(list_keys(conn, OUTFITTING_PREFIX).len() + list_keys(conn, SHIPYARD_PREFIX).len())
}

fn norm_filter(s: Option<&str>) -> Option<String> {
    s.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase())
}

fn contains_ci(hay: Option<&str>, needle: &Option<String>) -> bool {
    match needle {
        None => true,
        Some(n) => hay.map(|h| h.to_lowercase().contains(n.as_str())).unwrap_or(false),
    }
}

fn snapshot_age(timestamp: Option<&str>, captured_at: &str) -> (Option<String>, Option<i64>, bool) {
    let at = timestamp
        .filter(|t| !t.trim().is_empty())
        .unwrap_or(captured_at)
        .to_string();
    let age = DateTime::parse_from_rfc3339(&at)
        .ok()
        .map(|d| (Utc::now() - d.with_timezone(&Utc)).num_days().max(0));
    let stale = age.map(|d| d > STALE_AFTER_DAYS).unwrap_or(false);
    (Some(at), age, stale)
}

/// Search cached outfitting snapshots. 'query' matches module label, symbol or raw name;
/// 'station' and 'system' narrow by station / system name (case-insensitive substring).
pub fn search_modules(
    conn: &Connection,
    query: Option<&str>,
    station: Option<&str>,
    system: Option<&str>,
) -> StationModuleSearch {
    let q = norm_filter(query);
    let st = norm_filter(station);
    let sy = norm_filter(system);
    let keys = list_keys(conn, OUTFITTING_PREFIX);
    let mut stations_cached = 0usize;
    let mut hits: Vec<StationModuleHit> = Vec::new();
    for key in keys {
        let Some(snap) = load_setting::<StationOutfittingSnapshot>(conn, &key) else {
            continue;
        };
        stations_cached += 1;
        if !contains_ci(snap.station_name.as_deref(), &st)
            || !contains_ci(snap.star_system.as_deref(), &sy)
        {
            continue;
        }
        let (snapshot_at, age_days, stale) =
            snapshot_age(snap.timestamp.as_deref(), &snap.captured_at);
        for item in &snap.items {
            if let Some(q) = &q {
                let matched = item.label.to_lowercase().contains(q.as_str())
                    || item.symbol.contains(q.as_str())
                    || item.name.to_lowercase().contains(q.as_str());
                if !matched {
                    continue;
                }
            }
            hits.push(StationModuleHit {
                market_id: snap.market_id,
                station_name: snap.station_name.clone(),
                star_system: snap.star_system.clone(),
                symbol: item.symbol.clone(),
                label: item.label.clone(),
                buy_price: item.buy_price,
                snapshot_at: snapshot_at.clone(),
                age_days,
                stale,
            });
        }
    }
    hits.sort_by(|a, b| {
        a.label
            .to_lowercase()
            .cmp(&b.label.to_lowercase())
            .then(a.buy_price.cmp(&b.buy_price))
            .then(a.station_name.cmp(&b.station_name))
    });
    let total_matches = hits.len();
    let truncated = total_matches > MAX_RESULTS;
    hits.truncate(MAX_RESULTS);
    StationModuleSearch {
        stations_cached,
        total_matches,
        truncated,
        results: hits,
    }
}

/// Search cached shipyard snapshots for hulls.
pub fn search_ships(
    conn: &Connection,
    query: Option<&str>,
    station: Option<&str>,
    system: Option<&str>,
) -> StationShipSearch {
    let q = norm_filter(query);
    let st = norm_filter(station);
    let sy = norm_filter(system);
    let keys = list_keys(conn, SHIPYARD_PREFIX);
    let mut stations_cached = 0usize;
    let mut hits: Vec<StationShipHit> = Vec::new();
    for key in keys {
        let Some(snap) = load_setting::<StationShipyardSnapshot>(conn, &key) else {
            continue;
        };
        stations_cached += 1;
        if !contains_ci(snap.station_name.as_deref(), &st)
            || !contains_ci(snap.star_system.as_deref(), &sy)
        {
            continue;
        }
        let (snapshot_at, age_days, stale) =
            snapshot_age(snap.timestamp.as_deref(), &snap.captured_at);
        for hull in &snap.ships {
            if let Some(q) = &q {
                let matched = hull.label.to_lowercase().contains(q.as_str())
                    || hull.symbol.contains(q.as_str())
                    || hull.ship_type.to_lowercase().contains(q.as_str());
                if !matched {
                    continue;
                }
            }
            hits.push(StationShipHit {
                market_id: snap.market_id,
                station_name: snap.station_name.clone(),
                star_system: snap.star_system.clone(),
                symbol: hull.symbol.clone(),
                label: hull.label.clone(),
                ship_price: hull.ship_price,
                snapshot_at: snapshot_at.clone(),
                age_days,
                stale,
            });
        }
    }
    hits.sort_by(|a, b| {
        a.label
            .to_lowercase()
            .cmp(&b.label.to_lowercase())
            .then(a.ship_price.cmp(&b.ship_price))
            .then(a.station_name.cmp(&b.station_name))
    });
    let total_matches = hits.len();
    let truncated = total_matches > MAX_RESULTS;
    hits.truncate(MAX_RESULTS);
    StationShipSearch {
        stations_cached,
        total_matches,
        truncated,
        results: hits,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ai_relic_catalog_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    const OUTFITTING: &str = r#"{ "timestamp":"2026-12-28T07:53:07Z", "event":"Outfitting", "MarketID":3715220224, "StationName":"YTEC", "StarSystem":"HIP 88323", "Items":[
        { "id":1, "Name":"Int_CargoRack_Size7_Class1", "BuyPrice":1260910 },
        { "id":2, "Name":"$hpt_pulselaser_fixed_small_name;", "Name_Localised":"Pulse Laser", "BuyPrice":2000 }
    ] }"#;

    const SHIPYARD: &str = r#"{ "timestamp":"2026-12-28T07:52:15Z", "event":"Shipyard", "MarketID":3715220224, "StationName":"YTEC", "StarSystem":"HIP 88323", "AllowCobraMkIV":false, "PriceList":[
        { "id":0, "ShipType":"panthermkii", "ShipType_Localised":"Panther Clipper Mk II", "ShipPrice":581307228 }
    ] }"#;

    #[test]
    fn parses_and_normalises_outfitting_and_shipyard() {
        let out = parse_outfitting_json(OUTFITTING).unwrap();
        assert_eq!(out.market_id, 3715220224);
        assert_eq!(out.station_name.as_deref(), Some("YTEC"));
        assert_eq!(out.items.len(), 2);
        assert_eq!(out.items[0].symbol, "hpt_pulselaser_fixed_small");
        assert_eq!(out.items[0].label, "Pulse Laser");
        assert_eq!(out.items[1].symbol, "int_cargorack_size7_class1");
        assert_eq!(out.items[1].label, "Cargorack 7E");
        assert_eq!(readable_module_label("int_fueltank_size1_class3"), "Fueltank 1C");

        let yard = parse_shipyard_json(SHIPYARD).unwrap();
        assert_eq!(yard.ships.len(), 1);
        assert_eq!(yard.ships[0].label, "Panther Clipper Mk II");
        assert_eq!(yard.allow_cobra_mk_iv, Some(false));

        // Partial / mid-write files are rejected.
        assert!(parse_outfitting_json(&OUTFITTING[..OUTFITTING.len() / 2]).is_none());
        assert!(parse_outfitting_json(r#"{ "event":"Outfitting", "Items": [] }"#).is_none());
        assert!(parse_shipyard_json(r#"{ "MarketID": 1 }"#).is_none());
    }

    #[test]
    fn replay_is_idempotent_and_empty_lists_keep_older_stock() {
        let conn = test_conn();
        let snap = parse_outfitting_json(OUTFITTING).unwrap();
        assert!(store_outfitting(&conn, &snap).unwrap());
        // Same file read again (replay / backfill): no change, captured_at preserved.
        let again = parse_outfitting_json(OUTFITTING).unwrap();
        assert!(!store_outfitting(&conn, &again).unwrap());
        let cached = load_cached_outfitting(&conn, 3715220224).unwrap();
        assert_eq!(cached.captured_at, snap.captured_at);
        assert_eq!(cached.items.len(), 2);

        let empty = parse_outfitting_json(
            r#"{ "timestamp":"2026-12-28T08:00:00Z", "event":"Outfitting", "MarketID":3715220224, "StationName":"YTEC", "StarSystem":"HIP 88323", "Items":[] }"#,
        )
        .unwrap();
        assert!(!store_outfitting(&conn, &empty).unwrap());
        assert_eq!(load_cached_outfitting(&conn, 3715220224).unwrap().items.len(), 2);

        // Empty list for a station never seen before is stored.
        let other_empty = parse_outfitting_json(
            r#"{ "MarketID": 42, "StationName":"Carrier", "StarSystem":"Sol", "Items":[] }"#,
        )
        .unwrap();
        assert!(store_outfitting(&conn, &other_empty).unwrap());

        let yard = parse_shipyard_json(SHIPYARD).unwrap();
        assert!(store_shipyard(&conn, &yard).unwrap());
        assert!(!store_shipyard(&conn, &parse_shipyard_json(SHIPYARD).unwrap()).unwrap());
    }

    #[test]
    fn search_returns_station_price_and_filters() {
        let conn = test_conn();
        store_outfitting(&conn, &parse_outfitting_json(OUTFITTING).unwrap()).unwrap();
        store_shipyard(&conn, &parse_shipyard_json(SHIPYARD).unwrap()).unwrap();

        let all = search_modules(&conn, None, None, None);
        assert_eq!(all.stations_cached, 1);
        assert_eq!(all.total_matches, 2);

        let cargo = search_modules(&conn, Some("cargo"), Some("ytec"), Some("hip 88323"));
        assert_eq!(cargo.results.len(), 1);
        assert_eq!(cargo.results[0].buy_price, 1260910);
        assert_eq!(cargo.results[0].station_name.as_deref(), Some("YTEC"));
        assert!(cargo.results[0].snapshot_at.is_some());

        assert!(search_modules(&conn, Some("cargo"), Some("nowhere"), None)
            .results
            .is_empty());

        let ships = search_ships(&conn, Some("panther"), None, None);
        assert_eq!(ships.results.len(), 1);
        assert_eq!(ships.results[0].ship_price, 581307228);
    }

    #[test]
    fn event_marker_only_caches_matching_market_id() {
        let conn = test_conn();
        let dir = temp_dir("marker");
        fs::write(dir.join("Outfitting.json"), OUTFITTING).unwrap();
        fs::write(dir.join("Shipyard.json"), SHIPYARD).unwrap();

        assert!(!cache_outfitting_file(&conn, &dir, Some(999)).unwrap());
        assert!(load_cached_outfitting(&conn, 3715220224).is_none());

        assert!(cache_outfitting_file(&conn, &dir, Some(3715220224)).unwrap());
        assert!(!cache_outfitting_file(&conn, &dir, None).unwrap());
        assert_eq!(refresh_from_disk(&conn, &dir).unwrap(), 2);
        assert_eq!(refresh_from_disk(&conn, &dir).unwrap(), 2);
        let _ = fs::remove_dir_all(&dir);
    }
}
