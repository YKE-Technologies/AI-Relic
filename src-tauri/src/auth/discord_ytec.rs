use crate::auth::{keyring as cred, pkce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

const KEYRING_ACCOUNT: &str = "ytec_supabase_session";

pub const ARCHITECT_CONTACT_HINT: &str = "A YTEC Architect is a squadron admin who approves new members. Send your Approval ID to a YTEC Architect through your squadron's Discord.";

pub fn format_unapproved_discord_message(user_id: &str) -> String {
    format!(
        "Your Discord account is signed in (Approval ID: {user_id}), but it is still waiting for approval. {ARCHITECT_CONTACT_HINT} Once approved, sign in again."
    )
}

pub fn format_unapproved_email_message(user_id: &str) -> String {
    format!(
        "Your account is verified (Approval ID: {user_id}), but it is still waiting for approval. {ARCHITECT_CONTACT_HINT} Once approved, sign in again."
    )
}

pub fn format_pending_approval_signup_message() -> String {
    format!(
        "Account created and waiting for approval. {ARCHITECT_CONTACT_HINT} Once approved, sign in with your email and password."
    )
}

pub fn format_confirm_email_signup_message() -> String {
    format!(
        "Account created. Check your email to confirm your address, then wait for approval before signing in. {ARCHITECT_CONTACT_HINT}"
    )
}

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtecEmailSignUpResult {
    /// "signed_in" | "pending_approval" | "confirm_email"
    pub status: String,
    pub user_id: Option<String>,
    pub message: String,
    pub auth_status: Option<YtecAuthStatus>,
}

impl YtecSession {
    pub fn to_auth_status(&self) -> YtecAuthStatus {
        YtecAuthStatus {
            signed_in: true,
            configured: true,
            approved: self.approved,
            role: self.role.clone(),
            cmdr_name: self.cmdr_name.clone(),
            discord_handle: self.discord_handle.clone(),
            supabase_url: Some(self.supabase_url.clone()),
        }
    }
}

// Plan 52 F-10: cache the keyring session in memory so high-frequency callers
// (like the 400 ms Status.json telemetry watcher) never hit Windows Credential Manager repeatedly.
static SESSION_CACHE: std::sync::OnceLock<std::sync::Mutex<Option<Option<YtecSession>>>> =
    std::sync::OnceLock::new();

fn session_cache() -> &'static std::sync::Mutex<Option<Option<YtecSession>>> {
    SESSION_CACHE.get_or_init(|| std::sync::Mutex::new(None))
}

pub fn load_session() -> Option<YtecSession> {
    if let Ok(guard) = session_cache().lock() {
        if let Some(cached) = guard.as_ref() {
            return cached.clone();
        }
    }
    let loaded = cred::load_secret(KEYRING_ACCOUNT)
        .and_then(|raw| serde_json::from_str::<YtecSession>(&raw).ok());
    if let Ok(mut guard) = session_cache().lock() {
        *guard = Some(loaded.clone());
    }
    loaded
}

pub fn save_session(session: &YtecSession) -> Result<(), String> {
    let raw = serde_json::to_string(session).map_err(|e| format!("encode ytec session: {e}"))?;
    cred::store_secret(KEYRING_ACCOUNT, &raw)?;
    if let Ok(mut guard) = session_cache().lock() {
        *guard = Some(Some(session.clone()));
    }
    Ok(())
}

pub fn sign_out() -> Result<(), String> {
    let res = cred::delete_secret(KEYRING_ACCOUNT);
    if let Ok(mut guard) = session_cache().lock() {
        *guard = Some(None);
    }
    res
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

fn build_user_profile_payload(session: &YtecSession, profile: &crate::db::UserProfile) -> Value {
    json!({
        "user_id": session.user_id,
        "cmdr_name": profile.cmdr_name,
        "handle": profile.handle,
        "squadron_title": profile.squadron_title,
        "timezone": profile.timezone,
        "bio": profile.bio,
        "avatar_url": profile.avatar_data_url,
        "encryption_pubkey": profile.encryption_pubkey,
        "ship_cargo_capacity": profile.ship_cargo_capacity,
        "default_pad_size": profile.default_pad_size,
        "default_sourcing_ly": profile.default_sourcing_ly,
        "home_carrier_market_id": profile.home_carrier_market_id,
        "pinned_commodities_json": profile.pinned_commodities,
        "updated_at": profile.updated_at,
    })
}

/// Pushes the active user's profile preferences to private YTEC Supabase when signed in.
pub async fn push_user_profile_to_supabase(
    session: &YtecSession,
    profile: &crate::db::UserProfile,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();

    let payload = build_user_profile_payload(session, profile);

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

fn extract_supabase_error(status: reqwest::StatusCode, body_txt: &str, context: &str) -> String {
    if let Ok(val) = serde_json::from_str::<Value>(body_txt) {
        for key in ["error_description", "msg", "message", "error"] {
            if let Some(msg) = val.get(key).and_then(Value::as_str) {
                let trimmed = msg.trim();
                if !trimmed.is_empty() {
                    return format!("{context}: {trimmed}");
                }
            }
        }
    }
    let trimmed = body_txt.trim();
    if trimmed.is_empty() {
        format!("{context} (HTTP {status})")
    } else {
        format!("{context} (HTTP {status}): {trimmed}")
    }
}

/// Parses a Supabase auth token response and checks `public.ytec_members` under RLS.
async fn verify_membership_and_build_session(
    client: &reqwest::Client,
    base: &str,
    key: &str,
    body: &Value,
) -> Result<YtecSession, String> {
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
        .and_then(|m| {
            m.get("full_name")
                .or_else(|| m.get("name"))
                .or_else(|| m.get("cmdr_name"))
        })
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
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

    Ok(YtecSession {
        supabase_url: base.to_string(),
        anon_key: key.to_string(),
        access_token,
        refresh_token,
        user_id,
        discord_handle,
        cmdr_name,
        role,
        approved,
    })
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

    let client = crate::shared_http_client();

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
        return Err(extract_supabase_error(
            status,
            &body_txt,
            "Supabase Discord auth failed",
        ));
    }

    let body: Value = resp.json().await.map_err(|e| format!("parse session: {e}"))?;
    let session = verify_membership_and_build_session(&client, base, key, &body).await?;
    if !session.approved {
        // Do not overwrite/hijack the user's established local Architect profile with an unapproved pending session.
        let _ = sign_out();
        return Err(format_unapproved_discord_message(&session.user_id));
    }

    save_session(&session)?;
    Ok(session)
}

/// Signs in with Email + Password via Supabase Auth (`/auth/v1/token?grant_type=password`)
/// and verifies YTEC allowlist membership under RLS.
pub async fn sign_in_with_email_password(
    supabase_url: &str,
    anon_key: &str,
    email: &str,
    password: &str,
) -> Result<YtecSession, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    let key = anon_key.trim();
    if base.is_empty() || key.is_empty() {
        return Err(
            "Configure your private YTEC Supabase URL and Anon Key before signing in.".to_string(),
        );
    }
    let clean_email = email.trim();
    if clean_email.is_empty() || !clean_email.contains('@') {
        return Err("Enter a valid email address.".to_string());
    }
    if password.is_empty() {
        return Err("Enter your password.".to_string());
    }

    let client = crate::shared_http_client();

    let resp = client
        .post(format!("{base}/auth/v1/token?grant_type=password"))
        .header("apikey", key)
        .json(&json!({
            "email": clean_email,
            "password": password
        }))
        .send()
        .await
        .map_err(|e| format!("Supabase email sign-in failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body_txt = resp.text().await.unwrap_or_default();
        return Err(extract_supabase_error(status, &body_txt, "Sign-in failed"));
    }

    let body: Value = resp.json().await.map_err(|e| format!("parse session: {e}"))?;
    let session = verify_membership_and_build_session(&client, base, key, &body).await?;
    if !session.approved {
        let _ = sign_out();
        return Err(format_unapproved_email_message(&session.user_id));
    }

    save_session(&session)?;
    Ok(session)
}

/// Creates a new Supabase Auth account via `/auth/v1/signup`.
/// If email confirmation is disabled and the user is already approved in `ytec_members`,
/// signs them in immediately; otherwise returns a clear status for confirmation or Architect approval.
pub async fn sign_up_with_email_password(
    supabase_url: &str,
    anon_key: &str,
    email: &str,
    password: &str,
    cmdr_name: Option<&str>,
) -> Result<YtecEmailSignUpResult, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    let key = anon_key.trim();
    if base.is_empty() || key.is_empty() {
        return Err(
            "Configure your private YTEC Supabase URL and Anon Key before creating an account."
                .to_string(),
        );
    }
    let clean_email = email.trim();
    if clean_email.is_empty() || !clean_email.contains('@') {
        return Err("Enter a valid email address.".to_string());
    }
    if password.len() < 6 {
        return Err("Password must be at least 6 characters.".to_string());
    }

    let client = crate::shared_http_client();

    let trimmed_cmdr = cmdr_name.map(str::trim).filter(|s| !s.is_empty());
    let payload = if let Some(cmdr) = trimmed_cmdr {
        json!({
            "email": clean_email,
            "password": password,
            "data": { "cmdr_name": cmdr }
        })
    } else {
        json!({
            "email": clean_email,
            "password": password
        })
    };

    let resp = client
        .post(format!("{base}/auth/v1/signup"))
        .header("apikey", key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase account creation failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body_txt = resp.text().await.unwrap_or_default();
        return Err(extract_supabase_error(
            status,
            &body_txt,
            "Account creation failed",
        ));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("parse signup response: {e}"))?;

    // If Supabase issued a session immediately (email confirmation disabled), check ytec_members.
    if body.get("access_token").and_then(Value::as_str).is_some() {
        let session = verify_membership_and_build_session(&client, base, key, &body).await?;
        if session.approved {
            save_session(&session)?;
            let auth_status = session.to_auth_status();
            return Ok(YtecEmailSignUpResult {
                status: "signed_in".to_string(),
                user_id: Some(session.user_id),
                message: "Account created and signed in as an approved YTEC member.".to_string(),
                auth_status: Some(auth_status),
            });
        }
        let _ = sign_out();
        let uid = session.user_id;
        return Ok(YtecEmailSignUpResult {
            status: "pending_approval".to_string(),
            user_id: Some(uid),
            message: format_pending_approval_signup_message(),
            auth_status: None,
        });
    }

    // Email confirmation enabled: no access_token yet.
    let user_id = body
        .get("id")
        .or_else(|| body.get("user").and_then(|u| u.get("id")))
        .and_then(Value::as_str)
        .map(str::to_string);

    Ok(YtecEmailSignUpResult {
        status: "confirm_email".to_string(),
        user_id,
        message: format_confirm_email_signup_message(),
        auth_status: None,
    })
}

/// Sends a password recovery email via Supabase Auth (`/auth/v1/recover`).
pub async fn send_password_reset_email(
    supabase_url: &str,
    anon_key: &str,
    email: &str,
) -> Result<String, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    let key = anon_key.trim();
    if base.is_empty() || key.is_empty() {
        return Err(
            "Configure your private YTEC Supabase URL and Anon Key first.".to_string(),
        );
    }
    let clean_email = email.trim();
    if clean_email.is_empty() || !clean_email.contains('@') {
        return Err("Enter a valid email address.".to_string());
    }

    let client = crate::shared_http_client();

    let resp = client
        .post(format!("{base}/auth/v1/recover"))
        .header("apikey", key)
        .json(&json!({ "email": clean_email }))
        .send()
        .await
        .map_err(|e| format!("Supabase password reset request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body_txt = resp.text().await.unwrap_or_default();
        return Err(extract_supabase_error(
            status,
            &body_txt,
            "Password reset failed",
        ));
    }

    Ok(
        "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder."
            .to_string(),
    )
}

/// Sets or updates the password on the currently signed-in Supabase account (`PUT /auth/v1/user`).
/// Works for both Discord-created accounts (attaching a password to the same `user_id`) and
/// Email + Password accounts.
pub async fn update_account_password(new_password: &str) -> Result<String, String> {
    if new_password.len() < 6 {
        return Err("Password must be at least 6 characters.".to_string());
    }
    let session = ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to your YTEC account before setting a password.".to_string())?;

    let base = session.supabase_url.trim().trim_end_matches('/');
    let client = crate::shared_http_client();

    let resp = client
        .put(format!("{base}/auth/v1/user"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .json(&json!({ "password": new_password }))
        .send()
        .await
        .map_err(|e| format!("Supabase password update failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body_txt = resp.text().await.unwrap_or_default();
        return Err(extract_supabase_error(
            status,
            &body_txt,
            "Password update failed",
        ));
    }

    Ok("Password saved on your YTEC account. You can now sign in with Email + Password as well as Discord.".to_string())
}

#[cfg(test)]
mod profile_payload_tests {
    use super::*;

    #[test]
    fn user_profile_supabase_payload_includes_encryption_pubkey() {
        let sess = YtecSession {
            supabase_url: "https://example.supabase.co".to_string(),
            anon_key: "anon".to_string(),
            access_token: "tok".to_string(),
            refresh_token: None,
            user_id: "uid-1".to_string(),
            discord_handle: None,
            cmdr_name: Some("CMDR Test".to_string()),
            role: "architect".to_string(),
            approved: true,
        };
        let prof = crate::db::UserProfile {
            user_id: "uid-1".to_string(),
            auth_provider: "discord_ytec".to_string(),
            cmdr_name: "CMDR Test".to_string(),
            handle: Some("test".to_string()),
            squadron_title: None,
            timezone: None,
            bio: String::new(),
            avatar_data_url: None,
            encryption_pubkey: Some("BASE64PUBKEY==".to_string()),
            discord_handle: None,
            role: "architect".to_string(),
            approved: true,
            ship_cargo_capacity: 720,
            default_pad_size: "L".to_string(),
            default_sourcing_ly: 50,
            home_carrier_market_id: None,
            pinned_commodities: vec![],
            total_delivered_tons: 0,
            updated_at: "2026-12-27T12:00:00Z".to_string(),
        };
        let payload = build_user_profile_payload(&sess, &prof);
        assert_eq!(
            payload.get("encryption_pubkey").and_then(Value::as_str),
            Some("BASE64PUBKEY==")
        );
    }

    #[test]
    fn approval_messages_use_plain_language_and_architect_hint() {
        let uid = "user-1234-abcd";
        let discord_msg = format_unapproved_discord_message(uid);
        let email_msg = format_unapproved_email_message(uid);
        let pending_msg = format_pending_approval_signup_message();
        let confirm_msg = format_confirm_email_signup_message();

        for msg in [&discord_msg, &email_msg, &pending_msg, &confirm_msg] {
            let lower = msg.to_lowercase();
            assert!(!lower.contains("public.ytec_members"), "unexpected table name: {msg}");
            assert!(!lower.contains("supabase"), "unexpected backend name: {msg}");
            assert!(!lower.contains("allowlist"), "unexpected allowlist jargon: {msg}");
            assert!(msg.contains("YTEC Architect"), "missing Architect hint: {msg}");
            assert!(msg.contains("Discord"), "missing Discord contact hint: {msg}");
        }

        // Sign-in errors have no Approval ID box, so they include the ID inline.
        assert!(discord_msg.contains(uid));
        assert!(email_msg.contains(uid));
        // Sign-up notices render alongside the Approval ID + Copy ID box.
        assert!(!pending_msg.contains("user_id:"));
        assert!(!confirm_msg.contains("user_id:"));
    }
}
