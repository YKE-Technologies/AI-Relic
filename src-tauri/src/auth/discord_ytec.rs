use crate::auth::{keyring as cred, pkce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

const KEYRING_ACCOUNT: &str = "ytec_supabase_session";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtecSession {
    pub supabase_url: String,
    pub anon_key: String,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub user_id: String,
    pub discord_handle: Option<String>,
    pub cmdr_name: Option<String>,
    pub role: String, // "architect" | "hauler" | "pending"
    pub approved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtecAuthStatus {
    pub signed_in: bool,
    pub configured: bool,
    pub approved: bool,
    pub role: String,
    pub cmdr_name: Option<String>,
    pub discord_handle: Option<String>,
    pub supabase_url: Option<String>,
}

pub fn load_session() -> Option<YtecSession> {
    let raw = cred::load_secret(KEYRING_ACCOUNT)?;
    serde_json::from_str(&raw).ok()
}

pub fn save_session(session: &YtecSession) -> Result<(), String> {
    let raw = serde_json::to_string(session).map_err(|e| format!("encode ytec session: {e}"))?;
    cred::store_secret(KEYRING_ACCOUNT, &raw)
}

pub fn sign_out() -> Result<(), String> {
    cred::delete_secret(KEYRING_ACCOUNT)
}

/// Checks a JWT's `exp` claim (without signature verification, purely for proactive refresh).
fn jwt_expires_within_secs(token: &str, margin_secs: i64) -> bool {
    let Some(payload_b64) = token.split('.').nth(1) else {
        return false;
    };
    let Ok(bytes) = URL_SAFE_NO_PAD.decode(payload_b64) else {
        return false;
    };
    let Ok(val) = serde_json::from_slice::<Value>(&bytes) else {
        return false;
    };
    let Some(exp) = val.get("exp").and_then(Value::as_i64) else {
        return false;
    };
    Utc::now().timestamp() + margin_secs >= exp
}

/// Returns the active YTEC Supabase session, transparently refreshing the 1-hour JWT
/// via `grant_type=refresh_token` whenever it is within 3 minutes of expiry.
pub async fn ensure_fresh_session() -> Option<YtecSession> {
    let mut session = load_session()?;
    if !session.approved || !jwt_expires_within_secs(&session.access_token, 180) {
        return Some(session);
    }
    let Some(ref refresh_tok) = session.refresh_token else {
        return Some(session);
    };
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
    else {
        return Some(session);
    };
    let base = session.supabase_url.trim_end_matches('/');
    let Ok(resp) = client
        .post(format!("{base}/auth/v1/token?grant_type=refresh_token"))
        .header("apikey", &session.anon_key)
        .json(&json!({ "refresh_token": refresh_tok }))
        .send()
        .await
    else {
        return Some(session);
    };
    if !resp.status().is_success() {
        return Some(session);
    }
    if let Ok(body) = resp.json::<Value>().await {
        if let Some(new_access) = body.get("access_token").and_then(Value::as_str) {
            session.access_token = new_access.to_string();
            if let Some(new_refresh) = body.get("refresh_token").and_then(Value::as_str) {
                session.refresh_token = Some(new_refresh.to_string());
            }
            let _ = save_session(&session);
        }
    }
    Some(session)
}

/// Pushes the active user's profile preferences to private YTEC Supabase when signed in.
pub async fn push_user_profile_to_supabase(
    session: &YtecSession,
    profile: &crate::db::UserProfile,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let payload = json!({
        "user_id": session.user_id,
        "cmdr_name": profile.cmdr_name,
        "handle": profile.handle,
        "squadron_title": profile.squadron_title,
        "timezone": profile.timezone,
        "bio": profile.bio,
        "avatar_url": profile.avatar_data_url,
        "ship_cargo_capacity": profile.ship_cargo_capacity,
        "default_pad_size": profile.default_pad_size,
        "default_sourcing_ly": profile.default_sourcing_ly,
        "home_carrier_market_id": profile.home_carrier_market_id,
        "pinned_commodities_json": profile.pinned_commodities,
        "updated_at": profile.updated_at,
    });

    let resp = client
        .post(format!("{}/rest/v1/ytec_user_profiles", session.supabase_url))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("sync user profile: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Supabase profile sync HTTP {code}: {txt}"));
    }
    Ok(())
}

/// Runs Supabase Discord OAuth PKCE sign-in via local loopback callback and checks
/// the user's membership & role in `public.ytec_members` under RLS.
pub async fn run_discord_oauth_login(
    supabase_url: &str,
    anon_key: &str,
) -> Result<YtecSession, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    let key = anon_key.trim();
    if base.is_empty() || key.is_empty() {
        return Err(
            "Configure your private YTEC Supabase URL and Anon Key before signing in with Discord."
                .to_string(),
        );
    }

    let pair = pkce::generate_pkce_pair();
    let (listener, redirect_uri) = pkce::bind_loopback_listener()?;

    let mut auth_url = Url::parse(&format!("{base}/auth/v1/authorize"))
        .map_err(|e| format!("supabase auth url: {e}"))?;
    auth_url
        .query_pairs_mut()
        .append_pair("provider", "discord")
        .append_pair("redirect_to", &redirect_uri)
        .append_pair("code_challenge", &pair.challenge)
        .append_pair("code_challenge_method", "S256");

    open::that(auth_url.as_str()).map_err(|e| format!("open browser for Discord login: {e}"))?;

    let cb = tokio::task::spawn_blocking(move || pkce::wait_for_oauth_callback(listener, None, 180))
        .await
        .map_err(|e| format!("callback join: {e}"))??;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let resp = client
        .post(format!("{base}/auth/v1/token?grant_type=pkce"))
        .header("apikey", key)
        .json(&json!({
            "auth_code": cb.code,
            "code_verifier": pair.verifier
        }))
        .send()
        .await
        .map_err(|e| format!("Supabase PKCE exchange failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body_txt = resp.text().await.unwrap_or_default();
        return Err(format!("Supabase Discord auth HTTP {status}: {body_txt}"));
    }

    let body: Value = resp.json().await.map_err(|e| format!("parse session: {e}"))?;
    let access_token = body
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing access_token in Supabase response".to_string())?
        .to_string();
    let refresh_token = body
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let user = body.get("user");
    let user_id = user
        .and_then(|u| u.get("id"))
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing user.id in Supabase response".to_string())?
        .to_string();
    let discord_handle = user
        .and_then(|u| u.get("user_metadata"))
        .and_then(|m| m.get("full_name").or_else(|| m.get("name")))
        .and_then(Value::as_str)
        .map(str::to_string);

    // Verify YTEC allowlist membership & role via PostgREST under RLS
    let member_resp = client
        .get(format!(
            "{base}/rest/v1/ytec_members?user_id=eq.{user_id}&select=cmdr_name,role,approved"
        ))
        .header("apikey", key)
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|e| format!("verify YTEC membership: {e}"))?;

    let mut role = "pending".to_string();
    let mut approved = false;
    let mut cmdr_name = None;

    if member_resp.status().is_success() {
        if let Ok(rows) = member_resp.json::<Vec<Value>>().await {
            if let Some(row) = rows.first() {
                approved = row
                    .get("approved")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                role = row
                    .get("role")
                    .and_then(Value::as_str)
                    .unwrap_or("hauler")
                    .to_string();
                cmdr_name = row
                    .get("cmdr_name")
                    .and_then(Value::as_str)
                    .map(str::to_string);
            }
        }
    }

    let session = YtecSession {
        supabase_url: base.to_string(),
        anon_key: key.to_string(),
        access_token,
        refresh_token,
        user_id,
        discord_handle,
        cmdr_name,
        role,
        approved,
    };
    if !session.approved {
        // Do not overwrite/hijack the user's established local Architect profile with an unapproved pending session.
        let _ = sign_out();
        return Err(
            "Discord account authenticated on Supabase, but is not yet approved on the YTEC member allowlist. Run supabase/bootstrap_all.sql in Supabase SQL Editor, then click Sign in with Discord again."
                .to_string(),
        );
    }

    save_session(&session)?;
    Ok(session)
}
