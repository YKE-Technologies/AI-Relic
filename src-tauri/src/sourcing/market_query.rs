use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

pub const HIP_88323_COORDS: [f64; 3] = [-253.4375, 138.15625, 47.375];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommoditySourceResult {
    pub system_name: String,
    pub station_name: String,
    pub station_type: String,
    pub distance_ly: f64,
    pub distance_to_arrival_ls: f64,
    pub max_pad_size: String,
    pub supply: i64,
    pub buy_price: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiCommodityQueryItem {
    pub name: String,
    pub min_supply: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationCommodityStock {
    pub name: String,
    pub supply: i64,
    pub buy_price: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiCommoditySourceResult {
    pub system_name: String,
    pub station_name: String,
    pub station_type: String,
    pub distance_ly: f64,
    pub distance_to_arrival_ls: f64,
    pub max_pad_size: String,
    pub updated_at: String,
    pub age_hours: Option<f64>,
    pub matched_count: usize,
    pub requested_count: usize,
    pub commodities: Vec<StationCommodityStock>,
}

/// Upper bound for the Spansh `market_updated_at` range filter (far future).
const SPANSH_FRESHNESS_UPPER_BOUND: &str = "2099-01-01T00:00:00Z";

/// Formats the freshness cutoff for Spansh's `market_updated_at` station filter.
/// Spansh only accepts ISO-8601 timestamps here (`YYYY-MM-DDTHH:MM:SSZ`); the
/// space-separated form (`YYYY-MM-DD HH:MM:SS`) is rejected with
/// HTTP 400 `{"error":"Invalid request"}`.
fn spansh_freshness_cutoff(max_age_hours: Option<i64>, now: DateTime<Utc>) -> Option<String> {
    max_age_hours
        .filter(|h| *h > 0)
        .map(|h| (now - Duration::hours(h)).format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

fn parse_age_hours(updated_at: &str) -> Option<f64> {
    let trimmed = updated_at.trim();
    if trimmed.is_empty() {
        return None;
    }
    let dt = DateTime::parse_from_rfc3339(trimmed)
        .ok()
        .map(|d| d.with_timezone(&Utc))
        .or_else(|| {
            chrono::NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S%Z")
                .or_else(|_| chrono::NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S"))
                .ok()
                .map(|n| n.and_utc())
        })?;
    let secs = (Utc::now() - dt).num_seconds().max(0) as f64;
    Some((secs / 3600.0 * 10.0).round() / 10.0)
}

fn is_fleet_carrier_type(station_type: &str) -> bool {
    let l = station_type.to_ascii_lowercase();
    l.contains("carrier") || l.contains("drake")
}

/// Multi-commodity one-stop station search via Spansh's read-only API.
/// First searches for stations stocking ALL requested commodities within the freshness window;
/// if fewer than 5 all-in-one stations exist, merges per-commodity results and ranks by
/// highest commodity coverage first, then shortest distance (minimizing CMDR hauling trips).
pub async fn query_spansh_multi_commodity_sources(
    items: &[MultiCommodityQueryItem],
    pad_size: &str,
    max_ly: f64,
    max_age_hours: Option<i64>,
    exclude_carriers: bool,
    local_only_mode: bool,
    reference_coords: [f64; 3],
) -> Result<Vec<MultiCommoditySourceResult>, String> {
    if local_only_mode {
        return Err(
            "Local-Only Mode is active: external read-only market lookups are disabled."
                .to_string(),
        );
    }

    let clean_items: Vec<MultiCommodityQueryItem> = items
        .iter()
        .filter(|it| !it.name.trim().is_empty())
        .take(6)
        .map(|it| MultiCommodityQueryItem {
            name: it.name.trim().to_string(),
            min_supply: it.min_supply.max(1),
        })
        .collect();

    if clean_items.is_empty() {
        return Err("Select at least one commodity to search.".to_string());
    }

    let client = crate::shared_http_client();

    let min_updated_iso = spansh_freshness_cutoff(max_age_hours, Utc::now());

    let run_spansh_query = |market_items: &[MultiCommodityQueryItem], size: usize| {
        let mut filters = serde_json::Map::new();
        filters.insert(
            "distance".to_string(),
            json!({ "min": "0", "max": format!("{:.1}", max_ly.clamp(5.0, 250.0)) }),
        );
        let market_arr: Vec<Value> = market_items
            .iter()
            .map(|it| {
                json!({
                    "name": it.name,
                    "supply": { "value": [it.min_supply, 999_999_999], "comparison": "<=>" }
                })
            })
            .collect();
        filters.insert("market".to_string(), Value::Array(market_arr));

        if pad_size.eq_ignore_ascii_case("L") {
            filters.insert("has_large_pad".to_string(), json!({ "value": true }));
        }
        if let Some(ref cutoff) = min_updated_iso {
            filters.insert(
                "market_updated_at".to_string(),
                json!({ "value": [cutoff, SPANSH_FRESHNESS_UPPER_BOUND], "comparison": "<=>" }),
            );
        }

        let payload = json!({
            "filters": filters,
            "sort": [{ "distance": { "direction": "asc" } }],
            "size": size,
            "page": 0,
            "reference_coords": {
                "x": reference_coords[0],
                "y": reference_coords[1],
                "z": reference_coords[2]
            }
        });
        let c = client.clone();
        async move {
            let resp = crate::net_etiquette::polite_send(
                c.post("https://spansh.co.uk/api/stations/search")
                    .json(&payload),
            )
            .await
            .map_err(|e| format!("Spansh query failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Spansh returned HTTP {}", resp.status()));
            }
            let body: Value = resp
                .json()
                .await
                .map_err(|e| format!("parse Spansh json: {e}"))?;
            Ok(body
                .get("results")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default())
        }
    };

    let mut by_station: HashMap<String, MultiCommoditySourceResult> = HashMap::new();
    let requested_count = clean_items.len();

    let ingest_rows = |rows: Vec<Value>,
                       map: &mut HashMap<String, MultiCommoditySourceResult>,
                       targets: &[MultiCommodityQueryItem]| {
        for st in rows {
            let station_type = st
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("Station")
                .to_string();
            if exclude_carriers && is_fleet_carrier_type(&station_type) {
                continue;
            }
            let station_name = st
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("Unknown")
                .to_string();
            let system_name = st
                .get("system_name")
                .and_then(Value::as_str)
                .unwrap_or("Unknown")
                .to_string();
            let key = format!(
                "{}::{}",
                system_name.to_ascii_lowercase(),
                station_name.to_ascii_lowercase()
            );
            let distance_ly = st.get("distance").and_then(Value::as_f64).unwrap_or(0.0);
            let dist_ls = st
                .get("distance_to_arrival")
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            let has_large = st
                .get("has_large_pad")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let max_pad_size = if has_large { "L" } else { "M" }.to_string();
            let updated_at = st
                .get("market_updated_at")
                .or_else(|| st.get("updated_at"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let age_hours = parse_age_hours(&updated_at);
            if let (Some(max_h), Some(age)) = (max_age_hours, age_hours) {
                if max_h > 0 && age > max_h as f64 {
                    continue;
                }
            }

            let entry = map.entry(key).or_insert_with(|| MultiCommoditySourceResult {
                system_name,
                station_name,
                station_type,
                distance_ly,
                distance_to_arrival_ls: dist_ls,
                max_pad_size,
                updated_at,
                age_hours,
                matched_count: 0,
                requested_count,
                commodities: Vec::new(),
            });

            if let Some(market) = st.get("market").and_then(Value::as_array) {
                for target in targets {
                    let t_lower = target.name.to_ascii_lowercase();
                    if entry
                        .commodities
                        .iter()
                        .any(|c| c.name.eq_ignore_ascii_case(&target.name))
                    {
                        continue;
                    }
                    if let Some(m_row) = market.iter().find(|m| {
                        m.get("commodity")
                            .or_else(|| m.get("name"))
                            .and_then(Value::as_str)
                            .map(|s| s.to_ascii_lowercase() == t_lower)
                            .unwrap_or(false)
                    }) {
                        let supply = m_row.get("supply").and_then(Value::as_i64).unwrap_or(0);
                        let buy_price = m_row.get("buy_price").and_then(Value::as_i64).unwrap_or(0);
                        if supply >= target.min_supply {
                            entry.commodities.push(StationCommodityStock {
                                name: target.name.clone(),
                                supply,
                                buy_price,
                            });
                        }
                    }
                }
            }
            entry.matched_count = entry.commodities.len();
        }
    };

    // Pass 1: Strict all-in-one query (stations stocking EVERY selected commodity)
    let all_rows = run_spansh_query(&clean_items, 20).await?;
    ingest_rows(all_rows, &mut by_station, &clean_items);

    // Pass 2: If multi-item and fewer than 5 all-in-one stations exist, query individual
    // commodities and merge by station so we find the best 2-stop / partial-bundle stations.
    if clean_items.len() > 1 && by_station.len() < 5 {
        for item in &clean_items {
            if let Ok(rows) = run_spansh_query(std::slice::from_ref(item), 15).await {
                ingest_rows(rows, &mut by_station, &clean_items);
            }
        }
    }

    let mut out: Vec<MultiCommoditySourceResult> = by_station
        .into_values()
        .filter(|s| s.matched_count > 0)
        .collect();

    // Rank: highest commodity coverage first (cuts total trips), then closest jump distance, then supercruise LS
    out.sort_by(|a, b| {
        b.matched_count
            .cmp(&a.matched_count)
            .then_with(|| {
                a.distance_ly
                    .partial_cmp(&b.distance_ly)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| {
                a.distance_to_arrival_ls
                    .partial_cmp(&b.distance_to_arrival_ls)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });
    out.truncate(20);
    Ok(out)
}

/// Strictly one-way read-only query against Spansh's public station search API
/// to locate nearby commodity supply around HIP 88323.
/// Zero CMDR, squadron, carrier, or build plan metadata is ever sent.
pub async fn query_spansh_commodity_sources(
    commodity_name: &str,
    min_supply: i64,
    pad_size: &str,
    max_ly: f64,
    local_only_mode: bool,
    reference_coords: [f64; 3],
) -> Result<Vec<CommoditySourceResult>, String> {
    if local_only_mode {
        return Err(
            "Local-Only Mode is active: external read-only market lookups are disabled."
                .to_string(),
        );
    }

    let trimmed = commodity_name.trim();
    if trimmed.is_empty() {
        return Err("Commodity name is required.".to_string());
    }

    let mut filters = serde_json::Map::new();
    filters.insert(
        "distance".to_string(),
        json!({ "min": "0", "max": format!("{:.1}", max_ly.clamp(5.0, 250.0)) }),
    );
    filters.insert(
        "market".to_string(),
        json!([
            {
                "name": trimmed,
                "supply": { "value": [min_supply.max(1), 999_999_999], "comparison": "<=>" }
            }
        ]),
    );

    if pad_size.eq_ignore_ascii_case("L") {
        filters.insert("has_large_pad".to_string(), json!({ "value": true }));
    }

    let payload = json!({
        "filters": filters,
        "sort": [{ "distance": { "direction": "asc" } }],
        "size": 15,
        "page": 0,
        "reference_coords": {
            "x": reference_coords[0],
            "y": reference_coords[1],
            "z": reference_coords[2]
        }
    });

    let client = crate::shared_http_client();

    let resp = crate::net_etiquette::polite_send(
        client
            .post("https://spansh.co.uk/api/stations/search")
            .json(&payload),
    )
    .await
    .map_err(|e| format!("Spansh query failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Spansh returned HTTP {}", resp.status()));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("parse Spansh json: {e}"))?;

    let results = body
        .get("results")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let target_lower = trimmed.to_ascii_lowercase();
    let mut out = Vec::new();
    for st in results {
        let station_name = st
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Unknown")
            .to_string();
        let system_name = st
            .get("system_name")
            .and_then(Value::as_str)
            .unwrap_or("Unknown")
            .to_string();
        let station_type = st
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("Station")
            .to_string();
        let distance_ly = st.get("distance").and_then(Value::as_f64).unwrap_or(0.0);
        let dist_ls = st
            .get("distance_to_arrival")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        let has_large = st
            .get("has_large_pad")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let max_pad_size = if has_large { "L" } else { "M" }.to_string();
        let updated_at = st
            .get("market_updated_at")
            .or_else(|| st.get("updated_at"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        let (mut supply, mut buy_price) = (0_i64, 0_i64);
        if let Some(market) = st.get("market").and_then(Value::as_array) {
            if let Some(entry) = market.iter().find(|m| {
                m.get("commodity")
                    .or_else(|| m.get("name"))
                    .and_then(Value::as_str)
                    .map(|s| s.to_ascii_lowercase() == target_lower)
                    .unwrap_or(false)
            }) {
                supply = entry.get("supply").and_then(Value::as_i64).unwrap_or(0);
                buy_price = entry.get("buy_price").and_then(Value::as_i64).unwrap_or(0);
            }
        }

        out.push(CommoditySourceResult {
            system_name,
            station_name,
            station_type,
            distance_ly,
            distance_to_arrival_ls: dist_ls,
            max_pad_size,
            supply,
            buy_price,
            updated_at,
        });
    }

    Ok(out)
}

#[cfg(test)]
mod spansh_freshness_tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn freshness_cutoff_is_iso8601_utc() {
        let now = Utc.with_ymd_and_hms(2026, 12, 27, 19, 0, 0).unwrap();
        assert_eq!(
            spansh_freshness_cutoff(Some(24), now).as_deref(),
            Some("2026-12-26T19:00:00Z")
        );
        assert_eq!(SPANSH_FRESHNESS_UPPER_BOUND, "2099-01-01T00:00:00Z");
    }

    #[test]
    fn freshness_cutoff_disabled_when_unset_or_zero() {
        let now = Utc::now();
        assert!(spansh_freshness_cutoff(None, now).is_none());
        assert!(spansh_freshness_cutoff(Some(0), now).is_none());
        assert!(spansh_freshness_cutoff(Some(-5), now).is_none());
    }
}
