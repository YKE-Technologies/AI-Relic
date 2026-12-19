use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const HIP_88323_COORDS: [f64; 3] = [-253.4375, 138.15625, 47.375];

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

/// Strictly one-way read-only query against Spansh's public station search API
/// to locate nearby commodity supply around HIP 88323.
/// Zero CMDR, squadron, carrier, or build plan metadata is ever sent.
pub async fn query_spansh_commodity_sources(
    commodity_name: &str,
    min_supply: i64,
    pad_size: &str,
    max_ly: f64,
    local_only_mode: bool,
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
            "x": HIP_88323_COORDS[0],
            "y": HIP_88323_COORDS[1],
            "z": HIP_88323_COORDS[2]
        }
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent("AI-Relic-ReadOnly-Lookup/0.1")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .post("https://spansh.co.uk/api/stations/search")
        .json(&payload)
        .send()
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
