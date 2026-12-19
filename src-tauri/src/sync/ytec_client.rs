use crate::auth::discord_ytec::YtecSession;
use crate::db;
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    pub plans_pulled: usize,
    pub depots_pulled: usize,
    pub carriers_pulled: usize,
    pub claims_pulled: usize,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HaulerClaim {
    pub claim_id: String,
    pub depot_market_id: i64,
    pub commodity_symbol: String,
    pub cmdr_name: String,
    pub claimed_tons: i64,
    pub expires_at: String,
}

/// Synchronizes Global HIP 88323 state (plans, active depots, staged carriers, hauler claims)
/// with the private YTEC Supabase backend for an approved member.
pub async fn sync_global_ytec(
    session: &YtecSession,
    local_depots: &[crate::journal::models::ActiveDepot],
    local_carriers: &[crate::journal::models::FleetCarrier],
) -> Result<(Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>), String> {
    if !session.approved {
        return Err("Cannot sync Global YTEC layer: member is not approved by an Architect.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let base = session.supabase_url.trim_end_matches('/');

    // 1. Push any locally discovered HIP 88323 depots & carriers upstream (allowed for approved architect/hauler)
    for d in local_depots {
        let payload = json!({
            "market_id": d.market_id,
            "body_id": d.body_id,
            "plan_id": d.plan_id,
            "build_type": d.build_type,
            "station_name": d.station_name,
            "progress": d.progress,
            "complete": d.complete,
            "failed": d.failed,
            "resources_json": d.resources,
            "source_cmdr": d.source_cmdr,
            "updated_at": d.updated_at,
        });
        let _ = client
            .post(format!("{base}/rest/v1/hip88323_depots"))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payload)
            .send()
            .await;
    }

    for c in local_carriers {
        if c.current_system.as_deref() != Some("HIP 88323") {
            continue;
        }
        let payload = json!({
            "market_id": c.market_id,
            "callsign": c.callsign,
            "name": c.name,
            "carrier_type": c.carrier_type,
            "owner_user_id": session.user_id,
            "owner_cmdr": c.owner_cmdr,
            "current_system": c.current_system,
            "parked_body_id": c.parked_body_id,
            "tritium": c.tritium,
            "total_capacity": c.total_capacity,
            "cargo_used": c.cargo_used,
            "free_space": c.free_space,
            "cargo_json": c.cargo,
            "source": c.source,
            "updated_at": c.updated_at,
        });
        let _ = client
            .post(format!("{base}/rest/v1/hip88323_carriers"))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payload)
            .send()
            .await;
    }

    // 2. Pull authoritative Global HIP 88323 tables
    let fetch_table = |table: &'static str| {
        let client = client.clone();
        let url = format!("{base}/rest/v1/{table}?select=*");
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            let resp = client
                .get(&url)
                .header("apikey", &apikey)
                .bearer_auth(&token)
                .send()
                .await
                .map_err(|e| format!("fetch {table}: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("fetch {table} HTTP {}", resp.status()));
            }
            resp.json::<Vec<Value>>()
                .await
                .map_err(|e| format!("parse {table}: {e}"))
        }
    };

    let (plans, depots, carriers, claims) = tokio::try_join!(
        fetch_table("hip88323_plans"),
        fetch_table("hip88323_depots"),
        fetch_table("hip88323_carriers"),
        fetch_table("hip88323_hauler_claims")
    )?;

    Ok((plans, depots, carriers, claims))
}

/// Pulls YTEC squadron member profiles & merges true roles (`architect`/`hauler`) from `ytec_members`.
pub async fn fetch_ytec_roster_profiles(session: &YtecSession) -> Vec<Value> {
    if !session.approved {
        return Vec::new();
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
    else {
        return Vec::new();
    };
    let base = session.supabase_url.trim_end_matches('/');
    let Ok(resp) = client
        .get(format!("{base}/rest/v1/ytec_user_profiles?select=*"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let mut profiles = resp.json::<Vec<Value>>().await.unwrap_or_default();

    // Hydrate real architect/hauler role & approval flags from `ytec_members`
    if let Ok(mem_resp) = client
        .get(format!("{base}/rest/v1/ytec_members?select=user_id,role,approved"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
    {
        if mem_resp.status().is_success() {
            if let Ok(members) = mem_resp.json::<Vec<Value>>().await {
                let mut role_by_uid = std::collections::HashMap::<String, (String, bool)>::new();
                for m in members {
                    if let Some(uid) = m.get("user_id").and_then(Value::as_str) {
                        let role = m
                            .get("role")
                            .and_then(Value::as_str)
                            .unwrap_or("hauler")
                            .to_string();
                        let approved = m.get("approved").and_then(Value::as_bool).unwrap_or(false);
                        role_by_uid.insert(uid.to_string(), (role, approved));
                    }
                }
                for p in &mut profiles {
                    if let Some(uid) = p.get("user_id").and_then(Value::as_str).map(str::to_string) {
                        if let Some((role, approved)) = role_by_uid.get(&uid) {
                            if let Some(obj) = p.as_object_mut() {
                                obj.insert("role".to_string(), json!(role));
                                obj.insert("approved".to_string(), json!(approved));
                            }
                        }
                    }
                }
            }
        }
    }

    profiles
}

pub fn merge_roster_profiles_into_sqlite(
    conn: &Connection,
    profiles: &[Value],
) -> Result<usize, String> {
    let now = Utc::now().to_rfc3339();
    let mut count = 0;
    for p in profiles {
        let Some(uid) = p.get("user_id").and_then(Value::as_str) else {
            continue;
        };
        let cmdr = p
            .get("cmdr_name")
            .and_then(Value::as_str)
            .unwrap_or("YTEC Pilot");
        let role = p.get("role").and_then(Value::as_str).unwrap_or("hauler");
        let approved = if p.get("approved").and_then(Value::as_bool).unwrap_or(true) {
            1
        } else {
            0
        };
        let pinned = p
            .get("pinned_commodities_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        conn.execute(
            r#"
            INSERT INTO user_profiles (
                user_id, auth_provider, cmdr_name, handle, squadron_title, timezone, bio,
                avatar_data_url, encryption_pubkey, role, approved,
                ship_cargo_capacity, default_pad_size, default_sourcing_ly,
                home_carrier_market_id, pinned_commodities_json, updated_at
            ) VALUES (?1, 'discord_ytec', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
            ON CONFLICT(user_id) DO UPDATE SET
                cmdr_name = excluded.cmdr_name,
                handle = COALESCE(excluded.handle, user_profiles.handle),
                squadron_title = COALESCE(excluded.squadron_title, user_profiles.squadron_title),
                timezone = COALESCE(excluded.timezone, user_profiles.timezone),
                bio = excluded.bio,
                avatar_data_url = COALESCE(excluded.avatar_data_url, user_profiles.avatar_data_url),
                encryption_pubkey = COALESCE(excluded.encryption_pubkey, user_profiles.encryption_pubkey),
                role = excluded.role,
                approved = excluded.approved,
                ship_cargo_capacity = excluded.ship_cargo_capacity,
                default_pad_size = excluded.default_pad_size,
                default_sourcing_ly = excluded.default_sourcing_ly,
                home_carrier_market_id = excluded.home_carrier_market_id,
                pinned_commodities_json = excluded.pinned_commodities_json,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= user_profiles.updated_at
            "#,
            params![
                uid,
                cmdr,
                p.get("handle").and_then(Value::as_str),
                p.get("squadron_title").and_then(Value::as_str),
                p.get("timezone").and_then(Value::as_str),
                p.get("bio").and_then(Value::as_str).unwrap_or(""),
                p.get("avatar_url").and_then(Value::as_str),
                p.get("encryption_pubkey").and_then(Value::as_str),
                role,
                approved,
                p.get("ship_cargo_capacity").and_then(Value::as_i64).unwrap_or(720),
                p.get("default_pad_size").and_then(Value::as_str).unwrap_or("L"),
                p.get("default_sourcing_ly").and_then(Value::as_i64).unwrap_or(50),
                p.get("home_carrier_market_id").and_then(Value::as_i64),
                pinned,
                p.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
            ],
        )
        .map_err(|e| format!("merge roster profile {uid}: {e}"))?;
        count += 1;
    }
    Ok(count)
}

/// Applies pulled Global YTEC records into local SQLite cleanly.
pub fn apply_global_sync_to_sqlite(
    conn: &Connection,
    plans: &[Value],
    depots: &[Value],
    carriers: &[Value],
    claims: &[Value],
) -> Result<SyncSummary, String> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("begin global sync tx: {e}"))?;
    let now = Utc::now().to_rfc3339();

    tx.execute("DELETE FROM construction_plans WHERE layer = 'global'", [])
        .map_err(|e| format!("clear global plans: {e}"))?;

    for p in plans {
        let Some(id) = p.get("id").and_then(Value::as_str) else {
            continue;
        };
        tx.execute(
            r#"
            INSERT INTO construction_plans (
                id, layer, body_id, slot_kind, slot_index, facility_key,
                custom_name, status, priority, notes, owner_user_id, updated_by, updated_at
            ) VALUES (?1, 'global', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
            "#,
            params![
                id,
                p.get("body_id").and_then(Value::as_i64).unwrap_or(1),
                p.get("slot_kind").and_then(Value::as_str).unwrap_or("orbital"),
                p.get("slot_index").and_then(Value::as_i64).unwrap_or(0),
                p.get("facility_key").and_then(Value::as_str).unwrap_or("outpost_commercial"),
                p.get("custom_name").and_then(Value::as_str),
                p.get("status").and_then(Value::as_str).unwrap_or("planned"),
                p.get("priority").and_then(Value::as_i64).unwrap_or(0),
                p.get("notes").and_then(Value::as_str),
                p.get("owner_user_id").and_then(Value::as_str),
                p.get("updated_by").and_then(Value::as_str),
                p.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
            ],
        )
        .map_err(|e| format!("insert global plan {id}: {e}"))?;
    }

    for d in depots {
        let Some(mid) = d.get("market_id").and_then(Value::as_i64) else {
            continue;
        };
        let res_str = d
            .get("resources_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        tx.execute(
            r#"
            INSERT INTO active_depots (
                market_id, body_id, plan_id, build_type, station_name, progress, complete, failed,
                resources_json, source_cmdr, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(market_id) DO UPDATE SET
                body_id = COALESCE(excluded.body_id, active_depots.body_id),
                build_type = COALESCE(excluded.build_type, active_depots.build_type),
                station_name = excluded.station_name,
                progress = excluded.progress,
                complete = excluded.complete,
                failed = excluded.failed,
                resources_json = excluded.resources_json,
                source_cmdr = excluded.source_cmdr,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= active_depots.updated_at
            "#,
            params![
                mid,
                d.get("body_id").and_then(Value::as_i64),
                d.get("plan_id").and_then(Value::as_str),
                d.get("build_type").and_then(Value::as_str),
                d.get("station_name").and_then(Value::as_str).unwrap_or("HIP 88323 Depot"),
                d.get("progress").and_then(Value::as_f64).unwrap_or(0.0),
                if d.get("complete").and_then(Value::as_bool).unwrap_or(false) { 1 } else { 0 },
                if d.get("failed").and_then(Value::as_bool).unwrap_or(false) { 1 } else { 0 },
                res_str,
                d.get("source_cmdr").and_then(Value::as_str),
                d.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
            ],
        )
        .map_err(|e| format!("merge global depot {mid}: {e}"))?;
    }

    for c in carriers {
        let Some(mid) = c.get("market_id").and_then(Value::as_i64) else {
            continue;
        };
        let cargo_str = c
            .get("cargo_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        tx.execute(
            r#"
            INSERT INTO fleet_carriers (
                market_id, callsign, name, carrier_type, owner_cmdr, current_system,
                parked_body_id, tritium, total_capacity, cargo_used, free_space,
                cargo_json, source, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
            ON CONFLICT(market_id) DO UPDATE SET
                callsign = excluded.callsign,
                name = COALESCE(excluded.name, fleet_carriers.name),
                carrier_type = excluded.carrier_type,
                owner_cmdr = COALESCE(excluded.owner_cmdr, fleet_carriers.owner_cmdr),
                current_system = COALESCE(excluded.current_system, fleet_carriers.current_system),
                parked_body_id = COALESCE(excluded.parked_body_id, fleet_carriers.parked_body_id),
                tritium = COALESCE(excluded.tritium, fleet_carriers.tritium),
                total_capacity = COALESCE(excluded.total_capacity, fleet_carriers.total_capacity),
                cargo_used = COALESCE(excluded.cargo_used, fleet_carriers.cargo_used),
                free_space = COALESCE(excluded.free_space, fleet_carriers.free_space),
                cargo_json = excluded.cargo_json,
                source = excluded.source,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= fleet_carriers.updated_at
            "#,
            params![
                mid,
                c.get("callsign").and_then(Value::as_str).unwrap_or("CARRIER"),
                c.get("name").and_then(Value::as_str),
                c.get("carrier_type").and_then(Value::as_str).unwrap_or("FleetCarrier"),
                c.get("owner_cmdr").and_then(Value::as_str),
                c.get("current_system").and_then(Value::as_str),
                c.get("parked_body_id").and_then(Value::as_i64),
                c.get("tritium").and_then(Value::as_i64),
                c.get("total_capacity").and_then(Value::as_i64),
                c.get("cargo_used").and_then(Value::as_i64),
                c.get("free_space").and_then(Value::as_i64),
                cargo_str,
                c.get("source").and_then(Value::as_str).unwrap_or("global_ytec"),
                c.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
            ],
        )
        .map_err(|e| format!("merge global carrier {mid}: {e}"))?;
    }

    tx.execute("DELETE FROM hauler_claims", [])
        .map_err(|e| format!("clear claims: {e}"))?;
    for cl in claims {
        let Some(cid) = cl.get("claim_id").and_then(Value::as_str) else {
            continue;
        };
        let Some(mid) = cl.get("depot_market_id").and_then(Value::as_i64) else {
            continue;
        };
        tx.execute(
            r#"
            INSERT INTO hauler_claims (
                claim_id, depot_market_id, commodity_symbol, cmdr_name,
                owner_user_id, claimed_tons, expires_at, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            "#,
            params![
                cid,
                mid,
                cl.get("commodity_symbol").and_then(Value::as_str).unwrap_or(""),
                cl.get("cmdr_name").and_then(Value::as_str).unwrap_or("CMDR"),
                cl.get("user_id")
                    .or_else(|| cl.get("owner_user_id"))
                    .and_then(Value::as_str),
                cl.get("claimed_tons").and_then(Value::as_i64).unwrap_or(0),
                cl.get("expires_at").and_then(Value::as_str).unwrap_or(&now),
                cl.get("created_at").and_then(Value::as_str).unwrap_or(&now),
            ],
        )
        .map_err(|e| format!("insert global claim {cid}: {e}"))?;
    }

    tx.commit().map_err(|e| format!("commit global sync: {e}"))?;
    let _ = db::set_setting_str(conn, "last_global_sync_at", &now);

    Ok(SyncSummary {
        plans_pulled: plans.len(),
        depots_pulled: depots.len(),
        carriers_pulled: carriers.len(),
        claims_pulled: claims.len(),
        synced_at: now,
    })
}

/// Pushes a single Architect plan item up to private YTEC Supabase (enforced by RLS on server too).
pub async fn push_architect_plan_item(
    session: &YtecSession,
    item: &Value,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" {
        return Err("Only an approved YTEC Architect can modify Global HIP 88323 plans.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/hip88323_plans"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(item)
        .send()
        .await
        .map_err(|e| format!("push global plan: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Global plan write rejected (HTTP {})", resp.status()));
    }
    Ok(())
}

pub async fn delete_architect_plan_item(session: &YtecSession, plan_id: &str) -> Result<(), String> {
    if !session.approved || session.role != "architect" {
        return Err("Only an approved YTEC Architect can delete Global HIP 88323 plans.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .delete(format!("{base}/rest/v1/hip88323_plans?id=eq.{plan_id}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete global plan: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Global plan delete rejected (HTTP {})", resp.status()));
    }
    Ok(())
}

pub async fn push_hauler_claim(
    session: &YtecSession,
    claim: &crate::db::HaulerClaimItem,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "claim_id": claim.claim_id,
        "depot_market_id": claim.depot_market_id,
        "commodity_symbol": claim.commodity_symbol,
        "cmdr_name": claim.cmdr_name,
        "user_id": session.user_id,
        "claimed_tons": claim.claimed_tons,
        "expires_at": claim.expires_at,
    });
    let _ = client
        .post(format!("{base}/rest/v1/hip88323_hauler_claims"))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await;
    Ok(())
}

pub async fn delete_hauler_claim_remote(
    session: &YtecSession,
    claim_id: &str,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let _ = client
        .delete(format!(
            "{base}/rest/v1/hip88323_hauler_claims?claim_id=eq.{claim_id}"
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await;
    Ok(())
}

/// Pushes a single comms message (channel, depot thread, or ciphertext-only E2EE DM) to Supabase.
pub async fn push_comms_message(
    session: &YtecSession,
    msg: &db::CommsMessageRecord,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let attachment_val: Option<Value> = msg
        .attachment_json
        .as_deref()
        .and_then(|raw| serde_json::from_str(raw).ok());

    let payload = json!({
        "id": msg.id,
        "room_id": msg.room_id,
        "room_kind": msg.room_kind,
        "sender_id": msg.sender_id,
        "sender_cmdr": msg.sender_cmdr,
        "sender_handle": msg.sender_handle,
        "recipient_id": msg.recipient_id,
        "body_text": if msg.room_kind == "dm" { None } else { msg.body_text.clone() },
        "ciphertext_b64": msg.ciphertext_b64,
        "nonce_b64": msg.nonce_b64,
        "sender_pubkey_b64": msg.sender_pubkey_b64,
        "recipient_pubkey_b64": msg.recipient_pubkey_b64,
        "attachment_json": attachment_val,
        "created_at": msg.created_at,
    });

    let resp = client
        .post(format!("{base}/rest/v1/hip88323_comms_messages"))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("push comms message: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Supabase comms push error: {txt}"));
    }
    Ok(())
}

/// Fetches recent messages visible to this commander (channels, depot threads, and own E2EE DMs).
pub async fn fetch_comms_messages(session: &YtecSession) -> Vec<Value> {
    if !session.approved {
        return Vec::new();
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
    else {
        return Vec::new();
    };
    let base = session.supabase_url.trim_end_matches('/');
    let Ok(resp) = client
        .get(format!(
            "{base}/rest/v1/hip88323_comms_messages?select=*&order=created_at.desc&limit=250"
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    resp.json::<Vec<Value>>().await.unwrap_or_default()
}

pub fn merge_comms_messages_into_sqlite(
    conn: &Connection,
    rows: &[Value],
) -> Result<usize, String> {
    let mut count = 0usize;
    for r in rows {
        let Some(id) = r.get("id").and_then(Value::as_str) else {
            continue;
        };
        let Some(room_id) = r.get("room_id").and_then(Value::as_str) else {
            continue;
        };
        let room_kind = r
            .get("room_kind")
            .and_then(Value::as_str)
            .unwrap_or("channel");
        let rec = db::CommsMessageRecord {
            id: id.to_string(),
            room_id: room_id.to_string(),
            room_kind: room_kind.to_string(),
            sender_id: r
                .get("sender_id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            sender_cmdr: r
                .get("sender_cmdr")
                .and_then(Value::as_str)
                .unwrap_or("CMDR")
                .to_string(),
            sender_handle: r
                .get("sender_handle")
                .and_then(Value::as_str)
                .map(str::to_string),
            recipient_id: r
                .get("recipient_id")
                .and_then(Value::as_str)
                .map(str::to_string),
            body_text: if room_kind == "dm" {
                None
            } else {
                r.get("body_text").and_then(Value::as_str).map(str::to_string)
            },
            ciphertext_b64: r
                .get("ciphertext_b64")
                .and_then(Value::as_str)
                .map(str::to_string),
            nonce_b64: r
                .get("nonce_b64")
                .and_then(Value::as_str)
                .map(str::to_string),
            sender_pubkey_b64: r
                .get("sender_pubkey_b64")
                .and_then(Value::as_str)
                .map(str::to_string),
            recipient_pubkey_b64: r
                .get("recipient_pubkey_b64")
                .and_then(Value::as_str)
                .map(str::to_string),
            attachment_json: r
                .get("attachment_json")
                .filter(|v| !v.is_null())
                .map(|v| v.to_string()),
            created_at: r
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        };
        db::insert_comms_message(conn, &rec)?;
        count += 1;
    }
    Ok(count)
}

/// Publishes the commander's redacted kinematic anchor to `hip88323_pilot_presence`,
/// or deletes their presence row when `privacy_mode == "off"`.
pub async fn publish_pilot_presence(
    session: &YtecSession,
    anchor: &crate::journal::status::PilotKinematicAnchor,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');

    let Some(redacted) = crate::journal::status::redact_anchor_for_publish(anchor) else {
        let _ = client
            .delete(format!(
                "{base}/rest/v1/hip88323_pilot_presence?user_id=eq.{}",
                session.user_id
            ))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .send()
            .await;
        return Ok(());
    };

    let payload = json!({
        "user_id": session.user_id,
        "cmdr_name": redacted.cmdr_name,
        "handle": redacted.handle,
        "ship_type": redacted.ship_type,
        "in_hip88323": redacted.in_hip88323,
        "mode": redacted.mode,
        "confidence": redacted.confidence,
        "origin_body_id": redacted.origin_body_id,
        "origin_station_name": redacted.origin_station_name,
        "dest_body_id": redacted.dest_body_id,
        "dest_name": redacted.dest_name,
        "departed_at_utc": redacted.departed_at_utc,
        "sco_active": redacted.sco_active,
        "lat_lon_alt_json": redacted.lat_lon_alt,
        "pace_factor": redacted.pace_factor,
        "updated_at": Utc::now().to_rfc3339(),
    });

    let _ = client
        .post(format!("{base}/rest/v1/hip88323_pilot_presence"))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await;
    Ok(())
}

/// Fetches active YTEC colleagues' live kinematic anchors in HIP 88323 (updated within the last 5 minutes).
pub async fn fetch_pilot_presence(
    session: &YtecSession,
) -> Vec<crate::journal::status::PilotKinematicAnchor> {
    if !session.approved {
        return Vec::new();
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
    else {
        return Vec::new();
    };
    let base = session.supabase_url.trim_end_matches('/');
    let cutoff = (Utc::now() - chrono::Duration::minutes(5)).to_rfc3339();
    let url = format!(
        "{base}/rest/v1/hip88323_pilot_presence?select=*&updated_at=gte.{}",
        url::form_urlencoded::byte_serialize(cutoff.as_bytes()).collect::<String>()
    );

    let Ok(resp) = client
        .get(url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let rows = resp.json::<Vec<Value>>().await.unwrap_or_default();
    let mut out = Vec::new();
    for r in rows {
        let Some(uid) = r.get("user_id").and_then(Value::as_str) else {
            continue;
        };
        if uid == session.user_id {
            continue;
        }
        let lat_lon_alt = r
            .get("lat_lon_alt_json")
            .filter(|v| !v.is_null())
            .and_then(|v| serde_json::from_value(v.clone()).ok());
        out.push(crate::journal::status::PilotKinematicAnchor {
            user_id: uid.to_string(),
            cmdr_name: r
                .get("cmdr_name")
                .and_then(Value::as_str)
                .unwrap_or("YTEC Pilot")
                .to_string(),
            handle: r.get("handle").and_then(Value::as_str).map(str::to_string),
            ship_type: r
                .get("ship_type")
                .and_then(Value::as_str)
                .map(str::to_string),
            is_self: false,
            in_hip88323: r
                .get("in_hip88323")
                .and_then(Value::as_bool)
                .unwrap_or(true),
            mode: r
                .get("mode")
                .and_then(Value::as_str)
                .unwrap_or("offline")
                .to_string(),
            confidence: r
                .get("confidence")
                .and_then(Value::as_str)
                .unwrap_or("sector_only")
                .to_string(),
            origin_body_id: r.get("origin_body_id").and_then(Value::as_i64),
            origin_station_name: r
                .get("origin_station_name")
                .and_then(Value::as_str)
                .map(str::to_string),
            dest_body_id: r.get("dest_body_id").and_then(Value::as_i64),
            dest_name: r
                .get("dest_name")
                .and_then(Value::as_str)
                .map(str::to_string),
            departed_at_utc: r
                .get("departed_at_utc")
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            sco_active: r
                .get("sco_active")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            fuel_burn_rate_tps: 0.0,
            lat_lon_alt,
            pace_factor: r
                .get("pace_factor")
                .and_then(Value::as_f64)
                .unwrap_or(1.0),
            privacy_mode: "live_telemetry".to_string(),
            updated_at: r
                .get("updated_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn applies_global_sync_payload_to_fresh_sqlite_with_zero_local_journals() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let plans = vec![json!({
            "id": "plan-ytec-1",
            "body_id": 23,
            "slot_kind": "orbital",
            "slot_index": 0,
            "facility_key": "starport_coriolis",
            "custom_name": "YTEC Foundry",
            "status": "planned",
            "priority": 1,
            "notes": "Primary large pad",
            "updated_by": "CMDR Dylan D",
            "updated_at": "2026-12-13T16:00:00Z"
        })];
        let depots = vec![json!({
            "market_id": 3962369026_i64,
            "body_id": 23,
            "station_name": "Orbital Construction Site: YTEC Foundry",
            "progress": 0.42,
            "complete": false,
            "failed": false,
            "resources_json": [{"symbol":"steel","name":"Steel","required":14800,"provided":6200,"payment":4000}],
            "source_cmdr": "CMDR Dylan D",
            "updated_at": "2026-12-13T16:05:00Z"
        })];
        let carriers = vec![json!({
            "market_id": 3715220224_i64,
            "callsign": "YTEC",
            "name": "ALTAEAYUSH",
            "carrier_type": "SquadronCarrier",
            "owner_cmdr": "CMDR Dylan D",
            "current_system": "HIP 88323",
            "parked_body_id": 49,
            "tritium": 372,
            "total_capacity": 60000,
            "cargo_used": 3955,
            "free_space": 47696,
            "cargo_json": [{"symbol":"steel","name":"Steel","qty":3000,"forSale":3000,"buyOrder":0}],
            "source": "capi",
            "updated_at": "2026-12-13T16:05:00Z"
        })];

        let summary = apply_global_sync_to_sqlite(&conn, &plans, &depots, &carriers, &[]).unwrap();
        assert_eq!(summary.plans_pulled, 1);
        assert_eq!(summary.depots_pulled, 1);
        assert_eq!(summary.carriers_pulled, 1);

        let loaded_depots = db::load_active_depots(&conn).unwrap();
        assert_eq!(loaded_depots.len(), 1);
        assert_eq!(loaded_depots[0].station_name, "Orbital Construction Site: YTEC Foundry");

        let loaded_carriers = db::load_fleet_carriers(&conn).unwrap();
        assert_eq!(loaded_carriers.len(), 1);
        assert_eq!(loaded_carriers[0].parked_body_id, Some(49));
    }
}
