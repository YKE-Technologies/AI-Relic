//! Plan 89 — YTEC Discord Relay (Architect-only Tauri IPC commands).
//!
//! Security & Privacy invariants:
//! - Hard-blocked in Local-Only Mode (`db::require_online_mode`).
//! - Never stores, accepts, or returns raw Discord webhook URLs; only server-side
//!   secret names (`webhook_secret_name`) are stored in `public.discord_routes`.
//! - Enforces client-side + server-side audience isolation (`public_partner` may
//!   only emit `galnet` or `public_press`).

use super::*;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRouteDto {
    pub id: String,
    pub slug: String,
    pub label: String,
    pub audience: String,
    pub feed_kind: String,
    pub delivery_mode: String,
    pub language: String,
    pub webhook_secret_name: String,
    pub anchor_message_id: Option<String>,
    pub mention_role_id: Option<String>,
    pub min_interval_seconds: i64,
    pub max_posts_per_24h: i64,
    pub quiet_hours_utc: Option<String>,
    pub last_dispatched_at: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordDispatchDto {
    pub id: String,
    pub route_id: String,
    pub dedupe_key: String,
    pub feed_kind: String,
    pub delivery_action: String,
    pub discord_message_id: Option<String>,
    pub http_status: Option<i64>,
    pub error_summary: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRelaySnapshot {
    pub routes: Vec<DiscordRouteDto>,
    pub recent_dispatches: Vec<DiscordDispatchDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertDiscordRouteInput {
    pub id: Option<String>,
    pub slug: String,
    pub label: String,
    pub audience: String,
    pub feed_kind: String,
    pub delivery_mode: String,
    pub language: String,
    pub webhook_secret_name: String,
    pub mention_role_id: Option<String>,
    pub min_interval_seconds: i64,
    pub max_posts_per_24h: i64,
    pub quiet_hours_utc: Option<String>,
    pub enabled: bool,
}

/// Validates audience isolation and ensures raw webhook URLs are never sent into metadata.
pub fn validate_discord_route_input(input: &UpsertDiscordRouteInput) -> Result<(), String> {
    let audience = input.audience.trim();
    let feed = input.feed_kind.trim();
    if audience != "public_partner" && audience != "ytec_internal" {
        return Err("Audience must be 'public_partner' or 'ytec_internal'.".to_string());
    }
    if audience == "public_partner" && feed != "galnet" && feed != "public_press" {
        return Err(
            "Audience isolation: public_partner routes may only use 'galnet' or 'public_press'."
                .to_string(),
        );
    }
    let secret = input.webhook_secret_name.trim();
    if secret.is_empty()
        || secret.contains("http://")
        || secret.contains("https://")
        || secret.contains("discord.com/api/webhooks")
    {
        return Err(
            "webhookSecretName must be a server-side secret identifier (e.g. DISCORD_WEBHOOK_GALNET), never a raw webhook URL."
                .to_string(),
        );
    }
    if input.min_interval_seconds < 0 || input.min_interval_seconds > 86_400 {
        return Err("minIntervalSeconds must be between 0 and 86400.".to_string());
    }
    if input.max_posts_per_24h < 1 || input.max_posts_per_24h > 100 {
        return Err("maxPostsPer24h must be between 1 and 100.".to_string());
    }
    Ok(())
}

fn require_online_and_session(
    state: &State<'_, AppState>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::require_online_mode(&conn)
}

#[tauri::command]
pub async fn list_discord_routes(
    state: State<'_, AppState>,
) -> Result<DiscordRelaySnapshot, String> {
    require_online_and_session(&state)?;
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in with a YTEC Architect account to manage Discord Relay.".to_string())?;

    let base = session.supabase_url.trim_end_matches('/');
    let client = crate::shared_http_client();

    let routes_url = format!(
        "{base}/rest/v1/discord_routes?select=id,slug,label,audience,feed_kind,delivery_mode,language,webhook_secret_name,anchor_message_id,mention_role_id,min_interval_seconds,max_posts_per_24h,quiet_hours_utc,last_dispatched_at,enabled&order=slug.asc"
    );
    let r_resp = client
        .get(&routes_url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch discord_routes: {e}"))?;
    if !r_resp.status().is_success() {
        let code = r_resp.status();
        let body = r_resp.text().await.unwrap_or_default();
        return Err(format!("discord_routes HTTP {code}: {body}"));
    }
    let raw_routes: Vec<Value> = r_resp
        .json()
        .await
        .map_err(|e| format!("Invalid discord_routes JSON: {e}"))?;

    let routes = raw_routes
        .into_iter()
        .filter_map(|v| {
            Some(DiscordRouteDto {
                id: v.get("id")?.as_str()?.to_string(),
                slug: v.get("slug")?.as_str()?.to_string(),
                label: v.get("label")?.as_str()?.to_string(),
                audience: v.get("audience")?.as_str()?.to_string(),
                feed_kind: v.get("feed_kind")?.as_str()?.to_string(),
                delivery_mode: v.get("delivery_mode")?.as_str()?.to_string(),
                language: v
                    .get("language")
                    .and_then(Value::as_str)
                    .unwrap_or("en-GB")
                    .to_string(),
                webhook_secret_name: v.get("webhook_secret_name")?.as_str()?.to_string(),
                anchor_message_id: v
                    .get("anchor_message_id")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                mention_role_id: v
                    .get("mention_role_id")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                min_interval_seconds: v
                    .get("min_interval_seconds")
                    .and_then(Value::as_i64)
                    .unwrap_or(900),
                max_posts_per_24h: v
                    .get("max_posts_per_24h")
                    .and_then(Value::as_i64)
                    .unwrap_or(6),
                quiet_hours_utc: v
                    .get("quiet_hours_utc")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                last_dispatched_at: v
                    .get("last_dispatched_at")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                enabled: v.get("enabled").and_then(Value::as_bool).unwrap_or(false),
            })
        })
        .collect();

    let disp_url = format!(
        "{base}/rest/v1/discord_dispatches?select=id,route_id,dedupe_key,feed_kind,delivery_action,discord_message_id,http_status,error_summary,created_at&order=created_at.desc&limit=25"
    );
    let d_resp = client
        .get(&disp_url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch discord_dispatches: {e}"))?;
    let recent_dispatches = if d_resp.status().is_success() {
        let raw_disp: Vec<Value> = d_resp.json().await.unwrap_or_default();
        raw_disp
            .into_iter()
            .filter_map(|v| {
                Some(DiscordDispatchDto {
                    id: v.get("id")?.as_str()?.to_string(),
                    route_id: v.get("route_id")?.as_str()?.to_string(),
                    dedupe_key: v.get("dedupe_key")?.as_str()?.to_string(),
                    feed_kind: v.get("feed_kind")?.as_str()?.to_string(),
                    delivery_action: v.get("delivery_action")?.as_str()?.to_string(),
                    discord_message_id: v
                        .get("discord_message_id")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    http_status: v.get("http_status").and_then(Value::as_i64),
                    error_summary: v
                        .get("error_summary")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    created_at: v.get("created_at")?.as_str()?.to_string(),
                })
            })
            .collect()
    } else {
        Vec::new()
    };

    Ok(DiscordRelaySnapshot {
        routes,
        recent_dispatches,
    })
}

#[tauri::command]
pub async fn upsert_discord_route(
    state: State<'_, AppState>,
    input: UpsertDiscordRouteInput,
) -> Result<(), String> {
    require_online_and_session(&state)?;
    validate_discord_route_input(&input)?;
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in with a YTEC Architect account to edit Discord Relay routes.".to_string())?;

    let base = session.supabase_url.trim_end_matches('/');
    let client = crate::shared_http_client();
    let mut payload = json!({
        "slug": input.slug.trim(),
        "label": input.label.trim(),
        "audience": input.audience.trim(),
        "feed_kind": input.feed_kind.trim(),
        "delivery_mode": input.delivery_mode.trim(),
        "language": input.language.trim(),
        "webhook_secret_name": input.webhook_secret_name.trim(),
        "mention_role_id": input.mention_role_id.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        "min_interval_seconds": input.min_interval_seconds,
        "max_posts_per_24h": input.max_posts_per_24h,
        "quiet_hours_utc": input.quiet_hours_utc.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        "enabled": input.enabled,
        "updated_at": Utc::now().to_rfc3339(),
    });
    if let Some(id) = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("id".to_string(), json!(id));
        }
    }

    let url = format!("{base}/rest/v1/discord_routes?on_conflict=slug");
    let resp = client
        .post(&url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates,return=minimal")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to save discord route: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("upsert discord_routes HTTP {code}: {body}"));
    }
    Ok(())
}

#[tauri::command]
pub async fn trigger_discord_relay(
    state: State<'_, AppState>,
    action: String,
    route_id: Option<String>,
    payload: Option<Value>,
) -> Result<Value, String> {
    require_online_and_session(&state)?;
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in with a YTEC Architect account to trigger Discord Relay.".to_string())?;

    let base = session.supabase_url.trim_end_matches('/');
    let url = format!("{base}/functions/v1/discord-relay");
    let client = crate::shared_http_client();

    let body = json!({
        "action": action.trim(),
        "route_id": route_id,
        "payload": payload,
    });

    let resp = client
        .post(&url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Discord relay call failed: {e}"))?;

    let status = resp.status();
    let parsed: Value = resp.json().await.unwrap_or_else(|_| json!({}));
    if !status.is_success() {
        let msg = parsed
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Discord relay returned an error");
        return Err(format!("Discord relay HTTP {status}: {msg}"));
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_route(audience: &str, feed_kind: &str, secret: &str) -> UpsertDiscordRouteInput {
        UpsertDiscordRouteInput {
            id: None,
            slug: "ytec-test".to_string(),
            label: "Test Route".to_string(),
            audience: audience.to_string(),
            feed_kind: feed_kind.to_string(),
            delivery_mode: "event".to_string(),
            language: "en-GB".to_string(),
            webhook_secret_name: secret.to_string(),
            mention_role_id: None,
            min_interval_seconds: 900,
            max_posts_per_24h: 6,
            quiet_hours_utc: None,
            enabled: false,
        }
    }

    #[test]
    fn public_partner_blocks_internal_feeds() {
        let bad = sample_route("public_partner", "hauling_board", "DISCORD_WEBHOOK_HAULING");
        assert!(validate_discord_route_input(&bad).is_err());

        let good = sample_route("public_partner", "galnet", "DISCORD_WEBHOOK_GALNET");
        assert!(validate_discord_route_input(&good).is_ok());
    }

    #[test]
    fn rejects_raw_discord_webhook_urls_in_secret_name() {
        let bad = sample_route(
            "ytec_internal",
            "hauling_board",
            "https://discord.com/api/webhooks/123456/secret",
        );
        assert!(validate_discord_route_input(&bad).is_err());
    }
}
