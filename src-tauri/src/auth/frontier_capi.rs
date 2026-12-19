use crate::auth::{keyring as cred, pkce};
use crate::journal::models::{normalize_commodity_symbol, CarrierCargoItem};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use url::Url;

const CAPI_AUTH_URL: &str = "https://auth.frontierstore.net/auth";
const CAPI_TOKEN_URL: &str = "https://auth.frontierstore.net/token";
const CAPI_FLEETCARRIER_URL: &str = "https://companion.orerve.net/fleetcarrier";
const KEYRING_ACCOUNT: &str = "frontier_capi_tokens";

pub const BACKGROUND_COOLDOWN_SECS: i64 = 15 * 60;
pub const MANUAL_DEBOUNCE_SECS: i64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontierTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at_utc: i64,
    pub client_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontierAuthStatus {
    pub linked: bool,
    pub client_id_configured: bool,
    pub last_refresh_at: Option<String>,
    pub next_allowed_manual_secs: i64,
    pub next_allowed_auto_secs: i64,
}

pub fn check_cooldown(last_refresh_ts: Option<i64>, now_ts: i64, manual: bool) -> Result<(), i64> {
    let Some(last) = last_refresh_ts else {
        return Ok(());
    };
    let min_wait = if manual {
        MANUAL_DEBOUNCE_SECS
    } else {
        BACKGROUND_COOLDOWN_SECS
    };
    let elapsed = now_ts - last;
    if elapsed < min_wait {
        Err(min_wait - elapsed)
    } else {
        Ok(())
    }
}

pub fn load_tokens() -> Option<FrontierTokens> {
    let raw = cred::load_secret(KEYRING_ACCOUNT)?;
    serde_json::from_str(&raw).ok()
}

pub fn save_tokens(tokens: &FrontierTokens) -> Result<(), String> {
    let raw = serde_json::to_string(tokens).map_err(|e| format!("encode tokens: {e}"))?;
    cred::store_secret(KEYRING_ACCOUNT, &raw)
}

pub fn unlink_frontier() -> Result<(), String> {
    cred::delete_secret(KEYRING_ACCOUNT)
}

/// Runs OAuth2 Authorization Code + PKCE against Frontier's Developer Auth server
/// using an ephemeral localhost loopback callback. Zero client secrets required.
pub async fn run_pkce_login(client_id: &str) -> Result<FrontierTokens, String> {
    let trimmed_id = client_id.trim();
    if trimmed_id.is_empty() {
        return Err(
            "Frontier Developer Portal Client ID is required before linking cAPI.".to_string(),
        );
    }

    let pair = pkce::generate_pkce_pair();
    let (listener, redirect_uri) = pkce::bind_loopback_listener()?;

    let mut auth_url = Url::parse(CAPI_AUTH_URL).map_err(|e| format!("auth url: {e}"))?;
    auth_url
        .query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("audience", "frontier,steam,epic")
        .append_pair("scope", "auth capi")
        .append_pair("client_id", trimmed_id)
        .append_pair("code_challenge", &pair.challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &pair.state)
        .append_pair("redirect_uri", &redirect_uri);

    open::that(auth_url.as_str()).map_err(|e| format!("open browser for Frontier auth: {e}"))?;

    let state_clone = pair.state.clone();
    let cb = tokio::task::spawn_blocking(move || {
        pkce::wait_for_oauth_callback(listener, Some(&state_clone), 180)
    })
    .await
    .map_err(|e| format!("callback join: {e}"))??;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .post(CAPI_TOKEN_URL)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", trimmed_id),
            ("code_verifier", pair.verifier.as_str()),
            ("code", cb.code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Frontier token exchange failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Frontier token exchange HTTP {status}: {text}"));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("parse token json: {e}"))?;
    let access_token = body
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing access_token from Frontier".to_string())?
        .to_string();
    let refresh_token = body
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let expires_in = body
        .get("expires_in")
        .and_then(Value::as_i64)
        .unwrap_or(3600);

    let tokens = FrontierTokens {
        access_token,
        refresh_token,
        expires_at_utc: Utc::now().timestamp() + expires_in - 60,
        client_id: trimmed_id.to_string(),
    };
    save_tokens(&tokens)?;
    Ok(tokens)
}

async fn ensure_fresh_access_token(tokens: &FrontierTokens) -> Result<FrontierTokens, String> {
    if Utc::now().timestamp() < tokens.expires_at_utc {
        return Ok(tokens.clone());
    }
    let Some(ref refresh_tok) = tokens.refresh_token else {
        return Err("Frontier cAPI token expired and no refresh token is available; re-link Frontier Auth.".to_string());
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .post(CAPI_TOKEN_URL)
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", tokens.client_id.as_str()),
            ("refresh_token", refresh_tok.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Frontier token refresh failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Frontier refresh HTTP {} — please re-link Frontier Auth.",
            resp.status()
        ));
    }
    let body: Value = resp.json().await.map_err(|e| format!("parse refresh: {e}"))?;
    let updated = FrontierTokens {
        access_token: body
            .get("access_token")
            .and_then(Value::as_str)
            .ok_or_else(|| "Missing access_token on refresh".to_string())?
            .to_string(),
        refresh_token: body
            .get("refresh_token")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| tokens.refresh_token.clone()),
        expires_at_utc: Utc::now().timestamp()
            + body.get("expires_in").and_then(Value::as_i64).unwrap_or(3600)
            - 60,
        client_id: tokens.client_id.clone(),
    };
    save_tokens(&updated)?;
    Ok(updated)
}

pub type ParsedCarrierPayload = (
    i64,
    String,
    Option<String>,
    Option<String>,
    Option<i64>,
    Option<i64>,
    Vec<CarrierCargoItem>,
);

/// Parses Frontier's `/fleetcarrier` JSON payload into normalized carrier telemetry and hold manifest.
pub fn parse_capi_fleetcarrier_payload(val: &Value) -> Result<ParsedCarrierPayload, String> {
    let market_id = val
        .get("market")
        .and_then(|m| m.get("id"))
        .and_then(Value::as_i64)
        .or_else(|| val.get("marketId").and_then(Value::as_i64))
        .ok_or_else(|| "Missing carrier market.id in Frontier cAPI response".to_string())?;

    let callsign = val
        .get("name")
        .and_then(|n| n.get("callsign"))
        .and_then(Value::as_str)
        .unwrap_or("CARRIER")
        .to_string();

    // Frontier encodes custom carrier names as hex strings in `name.vanityName`
    let vanity_name = val
        .get("name")
        .and_then(|n| n.get("vanityName"))
        .and_then(Value::as_str)
        .map(decode_hex_or_plain);

    let current_system = val
        .get("currentStarSystem")
        .and_then(Value::as_str)
        .map(str::to_string);

    let tritium = val.get("fuel").and_then(Value::as_i64);
    let cargo_used = val
        .get("capacity")
        .and_then(|c| c.get("cargoForSale"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
        + val
            .get("capacity")
            .and_then(|c| c.get("cargoNotForSale"))
            .and_then(Value::as_i64)
            .unwrap_or(0);

    let mut by_symbol: HashMap<String, CarrierCargoItem> = HashMap::new();

    if let Some(cargo_arr) = val.get("cargo").and_then(Value::as_array) {
        for item in cargo_arr {
            let Some(raw) = item.get("commodity").and_then(Value::as_str) else {
                continue;
            };
            let sym = normalize_commodity_symbol(raw);
            let qty = item.get("qty").and_then(Value::as_i64).unwrap_or(0);
            if qty <= 0 {
                continue;
            }
            let display = item
                .get("locName")
                .and_then(Value::as_str)
                .unwrap_or(&sym)
                .to_string();
            let entry = by_symbol.entry(sym.clone()).or_insert(CarrierCargoItem {
                symbol: sym,
                name: display,
                qty: 0,
                for_sale: 0,
                buy_order: 0,
            });
            entry.qty += qty;
        }
    }

    if let Some(orders) = val.get("orders").and_then(|o| o.get("commodities")) {
        if let Some(sales) = orders.get("sales").and_then(Value::as_array) {
            for s in sales {
                if let Some(raw) = s.get("name").and_then(Value::as_str) {
                    let sym = normalize_commodity_symbol(raw);
                    let stock = s.get("stock").and_then(Value::as_i64).unwrap_or(0);
                    let entry = by_symbol.entry(sym.clone()).or_insert(CarrierCargoItem {
                        symbol: sym.clone(),
                        name: sym,
                        qty: stock,
                        for_sale: 0,
                        buy_order: 0,
                    });
                    entry.for_sale = stock;
                    if entry.qty < stock {
                        entry.qty = stock;
                    }
                }
            }
        }
        if let Some(purchases) = orders.get("purchases").and_then(Value::as_array) {
            for p in purchases {
                if let Some(raw) = p.get("name").and_then(Value::as_str) {
                    let sym = normalize_commodity_symbol(raw);
                    let out = p.get("outstanding").and_then(Value::as_i64).unwrap_or(0);
                    if out > 0 {
                        let entry = by_symbol.entry(sym.clone()).or_insert(CarrierCargoItem {
                            symbol: sym.clone(),
                            name: sym,
                            qty: 0,
                            for_sale: 0,
                            buy_order: 0,
                        });
                        entry.buy_order = out;
                    }
                }
            }
        }
    }

    let mut manifest: Vec<CarrierCargoItem> = by_symbol.into_values().collect();
    manifest.sort_by(|a, b| b.qty.cmp(&a.qty).then_with(|| a.symbol.cmp(&b.symbol)));

    Ok((
        market_id,
        callsign,
        vanity_name,
        current_system,
        tritium,
        Some(cargo_used),
        manifest,
    ))
}

fn decode_hex_or_plain(input: &str) -> String {
    if input.len() >= 2 && input.len().is_multiple_of(2) && input.bytes().all(|b| b.is_ascii_hexdigit()) {
        let bytes: Vec<u8> = (0..input.len())
            .step_by(2)
            .filter_map(|i| u8::from_str_radix(&input[i..i + 2], 16).ok())
            .collect();
        if let Ok(decoded) = String::from_utf8(bytes) {
            if !decoded.trim().is_empty() {
                return decoded.trim().to_string();
            }
        }
    }
    input.to_string()
}

pub async fn fetch_fleetcarrier_capi(
    last_refresh_ts: Option<i64>,
    manual: bool,
) -> Result<Value, String> {
    let now = Utc::now().timestamp();
    if let Err(wait) = check_cooldown(last_refresh_ts, now, manual) {
        return Err(format!(
            "Frontier cAPI rate-limit guard active. Try again in {wait}s."
        ));
    }

    let stored = load_tokens()
        .ok_or_else(|| "Frontier cAPI is not linked yet. Connect Frontier Auth first.".to_string())?;
    let fresh = ensure_fresh_access_token(&stored).await?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("AI-Relic-YTEC/0.1")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .get(CAPI_FLEETCARRIER_URL)
        .bearer_auth(&fresh.access_token)
        .send()
        .await
        .map_err(|e| format!("Frontier /fleetcarrier request failed: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Err("No Fleet Carrier is owned by this Frontier account.".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("Frontier /fleetcarrier returned HTTP {}", resp.status()));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("parse /fleetcarrier json: {e}"))
}

pub fn persist_capi_carrier(conn: &Connection, payload: &Value, owner_cmdr: Option<&str>) -> Result<(), String> {
    let (market_id, callsign, name, sys, tritium, cargo_used, manifest) =
        parse_capi_fleetcarrier_payload(payload)?;
    let cargo_json = serde_json::to_string(&manifest).unwrap_or_else(|_| "[]".to_string());
    let now = Utc::now().to_rfc3339();

    conn.execute(
        r#"
        INSERT INTO fleet_carriers (
            market_id, callsign, name, carrier_type, owner_cmdr, current_system,
            tritium, cargo_used, cargo_json, source, updated_at
        ) VALUES (?1, ?2, ?3, 'FleetCarrier', ?4, ?5, ?6, ?7, ?8, 'capi', ?9)
        ON CONFLICT(market_id) DO UPDATE SET
            callsign = excluded.callsign,
            name = COALESCE(excluded.name, fleet_carriers.name),
            owner_cmdr = COALESCE(excluded.owner_cmdr, fleet_carriers.owner_cmdr),
            current_system = COALESCE(excluded.current_system, fleet_carriers.current_system),
            tritium = COALESCE(excluded.tritium, fleet_carriers.tritium),
            cargo_used = COALESCE(excluded.cargo_used, fleet_carriers.cargo_used),
            cargo_json = excluded.cargo_json,
            source = 'capi',
            updated_at = excluded.updated_at
        "#,
        params![
            market_id,
            callsign,
            name,
            owner_cmdr,
            sys,
            tritium,
            cargo_used,
            cargo_json,
            now
        ],
    )
    .map_err(|e| format!("persist capi carrier: {e}"))?;
    Ok(())
}

pub fn parse_rfc3339_ts(ts: Option<&str>) -> Option<i64> {
    ts.and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn enforces_capi_rate_limit_cooldowns() {
        assert!(check_cooldown(None, 1000, false).is_ok());
        assert_eq!(check_cooldown(Some(1000), 1030, true), Err(30));
        assert!(check_cooldown(Some(1000), 1061, true).is_ok());
        assert_eq!(check_cooldown(Some(1000), 1500, false), Err(400));
        assert!(check_cooldown(Some(1000), 1901, false).is_ok());
    }

    #[test]
    fn parses_frontier_capi_fleetcarrier_manifest_and_hex_name() {
        let sample = json!({
            "market": { "id": 3715220224_i64 },
            "name": { "callsign": "YTEC", "vanityName": "414C5441454159555348" },
            "currentStarSystem": "HIP 88323",
            "fuel": 372,
            "capacity": { "cargoForSale": 3000, "cargoNotForSale": 955 },
            "cargo": [
                { "commodity": "Steel", "locName": "Steel", "qty": 2000 },
                { "commodity": "Steel", "locName": "Steel", "qty": 1000 },
                { "commodity": "CMMComposite", "locName": "CMM Composite", "qty": 955 }
            ],
            "orders": {
                "commodities": {
                    "sales": [{ "name": "steel", "stock": 3000 }],
                    "purchases": [{ "name": "titanium", "outstanding": 2500 }]
                }
            }
        });

        let (mid, callsign, name, sys, fuel, used, manifest) =
            parse_capi_fleetcarrier_payload(&sample).unwrap();
        assert_eq!(mid, 3715220224);
        assert_eq!(callsign, "YTEC");
        assert_eq!(name.as_deref(), Some("ALTAEAYUSH"));
        assert_eq!(sys.as_deref(), Some("HIP 88323"));
        assert_eq!(fuel, Some(372));
        assert_eq!(used, Some(3955));

        let steel = manifest.iter().find(|c| c.symbol == "steel").unwrap();
        assert_eq!(steel.qty, 3000);
        assert_eq!(steel.for_sale, 3000);

        let ti = manifest.iter().find(|c| c.symbol == "titanium").unwrap();
        assert_eq!(ti.buy_order, 2500);
    }
}
