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

fn local_row_is_newer(local_updated_at: &str, remote_updated_at: Option<&str>) -> bool {
    let Some(remote_raw) = remote_updated_at else {
        return true;
    };
    let Ok(local_ts) = chrono::DateTime::parse_from_rfc3339(local_updated_at.trim()) else {
        return false;
    };
    let Ok(remote_ts) = chrono::DateTime::parse_from_rfc3339(remote_raw.trim()) else {
        return false;
    };
    local_ts > remote_ts
}

/// Plan 75 M75.6 / D9 / D11: computes the outgoing `plan_id` for a depot push.
/// Local-layer plan ids never leave SQLite; non-cleared local NULL never overwrites a remote link.
pub fn resolve_outgoing_depot_plan_id(
    local_plan_id: Option<&str>,
    plan_link_cleared: bool,
    linked_plan_is_local: bool,
    remote_plan_id: Option<&str>,
) -> Option<String> {
    if linked_plan_is_local {
        return remote_plan_id.map(str::to_string);
    }
    match local_plan_id {
        Some(pid) => Some(pid.to_string()),
        None if plan_link_cleared => None,
        None => remote_plan_id.map(str::to_string),
    }
}

/// Synchronizes Global multi-system YTEC state (plans, active depots, staged carriers, hauler claims)
/// with the private YTEC Supabase backend for an approved member.
pub async fn sync_global_ytec(
    session: &YtecSession,
    managed_system_names: &[String],
    local_depots: &[(i64, crate::journal::models::ActiveDepot)],
    depot_link_meta: &std::collections::HashMap<i64, db::DepotLinkSyncMeta>,
    local_carriers: &[crate::journal::models::FleetCarrier],
) -> Result<(Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>), String> {
    if !session.approved {
        return Err("Cannot sync Global YTEC layer: member is not approved by an Architect.".to_string());
    }

    let client = crate::shared_http_client();

    let base = session.supabase_url.trim_end_matches('/');

    let fetch_remote_timestamps = |table: &'static str| {
        let client = client.clone();
        let url = format!("{base}/rest/v1/{table}?select=market_id,updated_at");
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            let resp = client
                .get(&url)
                .header("apikey", &apikey)
                .bearer_auth(&token)
                .send()
                .await
                .map_err(|e| format!("pre-read {table} timestamps failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "pre-read {table} timestamps HTTP {}",
                    resp.status()
                ));
            }
            let rows = resp
                .json::<Vec<Value>>()
                .await
                .map_err(|e| format!("parse {table} timestamps: {e}"))?;
            let mut map = std::collections::HashMap::with_capacity(rows.len());
            for row in rows {
                if let Some(market_id) = row.get("market_id").and_then(Value::as_i64) {
                    let updated_at = row
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    map.insert(market_id, updated_at);
                }
            }
            Ok::<std::collections::HashMap<i64, String>, String>(map)
        }
    };

    // 1. Push any locally discovered depots across all managed systems using each depot's true system_address
    let remote_depot_meta: Option<std::collections::HashMap<i64, (String, Option<String>)>> = {
        let url = format!("{base}/rest/v1/hip88323_depots?select=market_id,updated_at,plan_id");
        let res = async {
            let resp = client
                .get(&url)
                .header("apikey", &session.anon_key)
                .bearer_auth(&session.access_token)
                .send()
                .await
                .map_err(|e| format!("pre-read hip88323_depots meta failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "pre-read hip88323_depots meta HTTP {}",
                    resp.status()
                ));
            }
            let rows = resp
                .json::<Vec<Value>>()
                .await
                .map_err(|e| format!("parse hip88323_depots meta: {e}"))?;
            let mut map = std::collections::HashMap::with_capacity(rows.len());
            for row in rows {
                if let Some(market_id) = row.get("market_id").and_then(Value::as_i64) {
                    let updated_at = row
                        .get("updated_at")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    let plan_id = row
                        .get("plan_id")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    map.insert(market_id, (updated_at, plan_id));
                }
            }
            Ok::<_, String>(map)
        }
        .await;
        match res {
            Ok(map) => Some(map),
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "sync.ytec",
                    &format!("Skipping depot pushes because remote timestamp pre-read failed: {err}"),
                );
                None
            }
        }
    };

    for (sys_addr, d) in local_depots {
        let Some(ref remote_map) = remote_depot_meta else {
            continue;
        };
        let remote_entry = remote_map.get(&d.market_id);
        let remote_updated_at = remote_entry.map(|(u, _)| u.as_str());
        if !local_row_is_newer(&d.updated_at, remote_updated_at) {
            continue;
        }
        let remote_plan_id = remote_entry.and_then(|(_, p)| p.as_deref());
        let link_meta = depot_link_meta.get(&d.market_id);
        let outgoing_plan_id = resolve_outgoing_depot_plan_id(
            d.plan_id.as_deref(),
            link_meta.map(|m| m.plan_link_cleared).unwrap_or(false),
            link_meta.map(|m| m.linked_plan_is_local).unwrap_or(false),
            remote_plan_id,
        );
        let payload = json!({
            "market_id": d.market_id,
            "system_address": sys_addr,
            "body_id": d.body_id,
            "plan_id": outgoing_plan_id,
            "build_type": d.build_type,
            "station_name": d.station_name,
            "progress": d.progress,
            "complete": d.complete,
            "failed": d.failed,
            "resources_json": d.resources,
            "source_cmdr": d.source_cmdr,
            "updated_at": d.updated_at,
        });
        let resp = client
            .post(format!("{base}/rest/v1/hip88323_depots"))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Supabase write failed: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Supabase write rejected (HTTP {status}): {body}"
            ));
        }
    }

    let remote_carrier_timestamps = match fetch_remote_timestamps("hip88323_carriers").await {
        Ok(map) => Some(map),
        Err(err) => {
            crate::diagnostics::log_line(
                "WARN",
                "sync.ytec",
                &format!("Skipping carrier pushes because remote timestamp pre-read failed: {err}"),
            );
            None
        }
    };

    for c in local_carriers {
        // Never push carriers pulled from other commanders back under our own owner_user_id
        if c.source.eq_ignore_ascii_case("global_ytec") {
            continue;
        }
        if let (Some(owner), Some(my_cmdr)) = (c.owner_cmdr.as_deref(), session.cmdr_name.as_deref())
        {
            if !owner.trim().is_empty()
                && !my_cmdr.trim().is_empty()
                && !owner.eq_ignore_ascii_case(my_cmdr)
            {
                continue;
            }
        }
        let in_managed = c
            .current_system
            .as_deref()
            .map(|sys| {
                managed_system_names
                    .iter()
                    .any(|m| m.eq_ignore_ascii_case(sys))
                    || sys.eq_ignore_ascii_case("HIP 88323")
            })
            .unwrap_or(false);
        if !in_managed {
            continue;
        }
        let Some(ref remote_map) = remote_carrier_timestamps else {
            continue;
        };
        let remote_updated_at = remote_map.get(&c.market_id).map(String::as_str);
        if !local_row_is_newer(&c.updated_at, remote_updated_at) {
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
        let resp = client
            .post(format!("{base}/rest/v1/hip88323_carriers"))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Supabase write failed: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Supabase write rejected (HTTP {status}): {body}"
            ));
        }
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
        let sys_addr = p
            .get("system_address")
            .and_then(Value::as_i64)
            .unwrap_or(560182888811);
        tx.execute(
            r#"
            INSERT INTO construction_plans (
                id, system_address, layer, body_id, slot_kind, slot_index, facility_key,
                custom_name, status, priority, notes, owner_user_id, updated_by, updated_at
            ) VALUES (?1, ?2, 'global', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
            "#,
            params![
                id,
                sys_addr,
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
        let sys_addr = d
            .get("system_address")
            .and_then(Value::as_i64)
            .unwrap_or(560182888811);
        let res_str = d
            .get("resources_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        tx.execute(
            r#"
            INSERT INTO active_depots (
                market_id, system_address, body_id, plan_id, build_type, station_name, progress, complete, failed,
                resources_json, source_cmdr, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
            ON CONFLICT(market_id) DO UPDATE SET
                system_address = excluded.system_address,
                body_id = COALESCE(excluded.body_id, active_depots.body_id),
                plan_id = CASE
                    WHEN excluded.plan_id IS NOT NULL THEN excluded.plan_id
                    WHEN active_depots.plan_link_cleared = 1 THEN NULL
                    ELSE active_depots.plan_id
                END,
                plan_link_cleared = CASE
                    WHEN excluded.plan_id IS NOT NULL THEN 0
                    ELSE active_depots.plan_link_cleared
                END,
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
                sys_addr,
                d.get("body_id").and_then(Value::as_i64),
                d.get("plan_id").and_then(Value::as_str),
                d.get("build_type").and_then(Value::as_str),
                d.get("station_name").and_then(Value::as_str).unwrap_or("Colony Depot"),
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

    // Plan 75 M75.6: clear dangling links whose referenced plan no longer exists locally
    db::clear_dangling_depot_plan_links(&tx)?;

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
    let client = crate::shared_http_client();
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
    let client = crate::shared_http_client();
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
    let client = crate::shared_http_client();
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
    let resp = client
        .post(format!("{base}/rest/v1/hip88323_hauler_claims"))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub async fn delete_hauler_claim_remote(
    session: &YtecSession,
    claim_id: &str,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .delete(format!(
            "{base}/rest/v1/hip88323_hauler_claims?claim_id=eq.{claim_id}"
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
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
    let client = crate::shared_http_client();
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
        "body_text": if msg.room_kind == "dm" || msg.ciphertext_b64.is_some() { None } else { msg.body_text.clone() },
        "ciphertext_b64": msg.ciphertext_b64,
        "nonce_b64": msg.nonce_b64,
        "sender_pubkey_b64": msg.sender_pubkey_b64,
        "recipient_pubkey_b64": msg.recipient_pubkey_b64,
        "key_epoch": msg.key_epoch,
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

/// Validates a PostgREST `Prefer: return=representation` DELETE response body.
/// Treats a non-2xx status or an empty returned array (e.g. RLS-filtered 0-row delete) as failure.
pub fn validate_remote_delete_representation(
    status_ok: bool,
    status_code: u16,
    body_text: &str,
    id: &str,
) -> Result<(), String> {
    if !status_ok {
        return Err(format!(
            "Supabase comms delete rejected (HTTP {status_code})"
        ));
    }
    let rows: Vec<Value> = serde_json::from_str(body_text)
        .map_err(|e| format!("parse Supabase comms delete representation for {id}: {e}"))?;
    if rows.is_empty() {
        return Err(format!(
            "Supabase comms delete removed 0 rows for message {id} (RLS-filtered or absent)"
        ));
    }
    Ok(())
}

/// Deletes a comms message from private YTEC Supabase (enforced by RLS).
/// Plan 54 (D1): sends `Prefer: return=representation` and fails on non-2xx or 0 deleted rows.
pub async fn delete_comms_message_remote(
    session: &YtecSession,
    id: &str,
) -> Result<(), String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Err("Session not approved or Supabase URL unavailable".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let encoded_id: String = url::form_urlencoded::byte_serialize(id.as_bytes()).collect();
    let resp = client
        .delete(format!(
            "{base}/rest/v1/hip88323_comms_messages?id=eq.{encoded_id}"
        ))
        .header("apikey", &session.anon_key)
        .header("Prefer", "return=representation")
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete remote comms message: {e}"))?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    validate_remote_delete_representation(status.is_success(), status.as_u16(), &body, id)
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
    let tombstones = db::load_comms_tombstones(conn);
    let mut count = 0usize;
    for r in rows {
        let Some(id) = r.get("id").and_then(Value::as_str) else {
            continue;
        };
        if tombstones.contains(id) {
            continue;
        }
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
            key_epoch: r.get("key_epoch").and_then(Value::as_i64),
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

/// Fetches wrapped Squadron Channel E2EE key envelopes addressed to this approved member (0010).
/// Plan 54 (D3): returns `Err` on network/HTTP/parse failure so callers never confuse an outage
/// with "no remote keys exist" and mint a diverging local epoch.
pub async fn fetch_channel_key_envelopes(session: &YtecSession) -> Result<Vec<Value>, String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Err("Squadron session is not approved or Supabase URL is not configured".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .get(format!(
            "{base}/rest/v1/ytec_channel_keys?select=*&order=epoch.desc"
        ))
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch channel key envelopes: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "fetch channel key envelopes failed (HTTP {})",
            resp.status()
        ));
    }
    resp.json::<Vec<Value>>()
        .await
        .map_err(|e| format!("parse channel key envelopes: {e}"))
}

/// Pushes wrapped Squadron Channel Key envelopes to `public.ytec_channel_keys`.
pub async fn push_channel_key_envelopes(
    session: &YtecSession,
    records: &[db::SquadronChannelKeyRecord],
    ignore_duplicates: bool,
) -> Result<(), String> {
    if !session.approved || records.is_empty() || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payloads: Vec<Value> = records
        .iter()
        .filter(|r| !r.recipient_user_id.starts_with("local:"))
        .map(|r| {
            json!({
                "epoch": r.epoch,
                "recipient_user_id": r.recipient_user_id,
                "wrapped_key_b64": r.wrapped_key_b64,
                "nonce_b64": r.nonce_b64,
                "sender_pubkey_b64": r.sender_pubkey_b64,
                "created_by": session.user_id,
                "created_at": r.created_at,
            })
        })
        .collect();
    if payloads.is_empty() {
        return Ok(());
    }
    let prefer = if ignore_duplicates {
        "resolution=ignore-duplicates"
    } else {
        "resolution=merge-duplicates"
    };
    let resp = client
        .post(format!("{base}/rest/v1/ytec_channel_keys"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", prefer)
        .json(&payloads)
        .send()
        .await
        .map_err(|e| format!("push channel key envelopes: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Squadron Channel E2EE key push rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub fn merge_channel_key_envelopes_into_sqlite(
    conn: &Connection,
    rows: &[Value],
) -> Result<usize, String> {
    merge_channel_key_envelopes_into_sqlite_with_identity(conn, rows, None)
}

/// Plan 54 (D2): merges remote channel-key envelopes while refusing to overwrite any local
/// envelope whose `sender_pubkey_b64` matches the recipient's current identity public key
/// when the remote envelope's `sender_pubkey_b64` does not.
pub fn merge_channel_key_envelopes_into_sqlite_with_identity(
    conn: &Connection,
    rows: &[Value],
    current_identity_pubkey: Option<&str>,
) -> Result<usize, String> {
    let now = Utc::now().to_rfc3339();
    let mut count = 0usize;
    for r in rows {
        let Some(epoch) = r.get("epoch").and_then(Value::as_i64) else {
            continue;
        };
        let Some(recipient_user_id) = r.get("recipient_user_id").and_then(Value::as_str) else {
            continue;
        };
        let Some(wrapped_key_b64) = r.get("wrapped_key_b64").and_then(Value::as_str) else {
            continue;
        };
        let Some(nonce_b64) = r.get("nonce_b64").and_then(Value::as_str) else {
            continue;
        };
        let Some(sender_pubkey_b64) = r.get("sender_pubkey_b64").and_then(Value::as_str) else {
            continue;
        };
        let rec = db::SquadronChannelKeyRecord {
            epoch,
            recipient_user_id: recipient_user_id.to_string(),
            wrapped_key_b64: wrapped_key_b64.to_string(),
            nonce_b64: nonce_b64.to_string(),
            sender_pubkey_b64: sender_pubkey_b64.to_string(),
            created_by: r.get("created_by").and_then(Value::as_str).map(str::to_string),
            created_at: r
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or(&now)
                .to_string(),
        };
        if db::merge_remote_squadron_channel_key(conn, &rec, current_identity_pubkey)? {
            count += 1;
        }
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');

    let Some(redacted) = crate::journal::status::redact_anchor_for_publish(anchor) else {
        let resp = client
            .delete(format!(
                "{base}/rest/v1/hip88323_pilot_presence?user_id=eq.{}",
                session.user_id
            ))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .send()
            .await
            .map_err(|e| format!("Supabase write failed: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Supabase write rejected (HTTP {status}): {body}"
            ));
        }
        return Ok(());
    };

    let payload = json!({
        "user_id": session.user_id,
        "cmdr_name": redacted.cmdr_name,
        "handle": redacted.handle,
        "ship_type": redacted.ship_type,
        "system_address": redacted.system_address,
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

    let resp = client
        .post(format!("{base}/rest/v1/hip88323_pilot_presence"))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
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
            system_address: r.get("system_address").and_then(Value::as_i64),
            in_hip88323: r
                .get("in_hip88323")
                .and_then(Value::as_bool)
                .unwrap_or_else(|| {
                    r.get("system_address").and_then(Value::as_i64) == Some(560182888811)
                }),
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

/// Best-effort cloud pull for Squadron Charter & Associated Minor Factions (migration 0008).
/// Silently returns `Ok(None)` if the remote Supabase instance has not applied `0008` yet.
pub async fn pull_squadron_registry(
    session: &YtecSession,
) -> Result<Option<(db::SquadronProfile, Vec<db::SquadronFaction>)>, String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Ok(None);
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');

    let sq_resp = client
        .get(format!("{base}/rest/v1/squadrons?select=*&limit=1"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch squadrons: {e}"))?;
    if !sq_resp.status().is_success() {
        return Ok(None);
    }
    let sq_rows: Vec<Value> = sq_resp.json().await.unwrap_or_default();
    let Some(row) = sq_rows.first() else {
        return Ok(None);
    };
    let sq = db::SquadronProfile {
        id: row.get("id").and_then(Value::as_str).unwrap_or("ytec").to_string(),
        tag: row.get("tag").and_then(Value::as_str).unwrap_or("YTEC").to_string(),
        name: row.get("name").and_then(Value::as_str).unwrap_or("YKE Technologies").to_string(),
        home_system_address: row
            .get("home_system_address")
            .and_then(Value::as_i64)
            .unwrap_or(560182888811),
        home_system_name: row
            .get("home_system_name")
            .and_then(Value::as_str)
            .unwrap_or("HIP 88323")
            .to_string(),
        allegiance: row
            .get("allegiance")
            .and_then(Value::as_str)
            .unwrap_or("Independent")
            .to_string(),
        description: row
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        updated_at: row
            .get("updated_at")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
    };

    let fac_resp = client
        .get(format!(
            "{base}/rest/v1/squadron_factions?squadron_id=eq.{}&select=*&order=sort_order.asc",
            sq.id
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch squadron_factions: {e}"))?;
    if !fac_resp.status().is_success() {
        return Ok(Some((sq, Vec::new())));
    }
    let fac_rows: Vec<Value> = fac_resp.json().await.unwrap_or_default();
    let factions: Vec<db::SquadronFaction> = fac_rows
        .iter()
        .filter_map(|r| {
            let id = r.get("id").and_then(Value::as_str)?.to_string();
            let faction_name = r.get("faction_name").and_then(Value::as_str)?.to_string();
            Some(db::SquadronFaction {
                id,
                squadron_id: r
                    .get("squadron_id")
                    .and_then(Value::as_str)
                    .unwrap_or(&sq.id)
                    .to_string(),
                faction_name,
                role: r
                    .get("role")
                    .and_then(Value::as_str)
                    .unwrap_or("secondary")
                    .to_string(),
                accent_hex: r
                    .get("accent_hex")
                    .and_then(Value::as_str)
                    .unwrap_or("#4FB39A")
                    .to_string(),
                notes: r
                    .get("notes")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                is_active: r.get("is_active").and_then(Value::as_bool).unwrap_or(true),
                sort_order: r.get("sort_order").and_then(Value::as_i64).unwrap_or(10),
                updated_at: r
                    .get("updated_at")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            })
        })
        .collect();

    Ok(Some((sq, factions)))
}

pub async fn push_squadron_profile(
    session: &YtecSession,
    sq: &db::SquadronProfile,
    updated_by: &str,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "id": sq.id,
        "tag": sq.tag,
        "name": sq.name,
        "home_system_address": sq.home_system_address,
        "home_system_name": sq.home_system_name,
        "allegiance": sq.allegiance,
        "description": sq.description,
        "updated_by": updated_by,
        "updated_at": sq.updated_at,
    });
    let resp = client
        .post(format!("{base}/rest/v1/squadrons"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub async fn push_squadron_faction(
    session: &YtecSession,
    fac: &db::SquadronFaction,
    updated_by: &str,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "id": fac.id,
        "squadron_id": fac.squadron_id,
        "faction_name": fac.faction_name,
        "role": fac.role,
        "accent_hex": fac.accent_hex,
        "notes": fac.notes,
        "is_active": fac.is_active,
        "sort_order": fac.sort_order,
        "updated_by": updated_by,
        "updated_at": fac.updated_at,
    });
    let resp = client
        .post(format!("{base}/rest/v1/squadron_factions"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub async fn delete_remote_squadron_faction(
    session: &YtecSession,
    id: &str,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .delete(format!("{base}/rest/v1/squadron_factions?id=eq.{id}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

/// Pulls shared multi-system managed colonies (`public.managed_systems`, migration 0009)
/// so approved colleagues receive newly adopted Squadron systems automatically on sync.
pub async fn pull_managed_systems(session: &YtecSession) -> Vec<Value> {
    if !session.approved || session.supabase_url.trim().is_empty() {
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
        .get(format!("{base}/rest/v1/managed_systems?select=*"))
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

pub async fn push_managed_system(
    session: &YtecSession,
    sys: &db::ManagedSystem,
    adopted_by: Option<&str>,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "system_address": sys.system_address,
        "squadron_id": "ytec",
        "name": sys.name,
        "x": sys.star_pos_ly[0],
        "y": sys.star_pos_ly[1],
        "z": sys.star_pos_ly[2],
        "overseen_faction": sys.overseen_faction,
        "is_home": sys.is_home,
        "body_count": sys.body_count,
        "region_id": sys.region_id,
        "control_status": sys.control_status,
        "population": sys.population,
        "primary_economy": sys.primary_economy,
        "hydrated": sys.hydrated,
        "adopted_by": adopted_by,
        "adopted_at": sys.adopted_at,
        "updated_at": Utc::now().to_rfc3339(),
    });
    let resp = client
        .post(format!("{base}/rest/v1/managed_systems"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub fn merge_managed_systems_into_sqlite(
    conn: &Connection,
    rows: &[Value],
) -> Result<usize, String> {
    let now = Utc::now().to_rfc3339();
    let mut count = 0usize;
    for r in rows {
        let Some(addr) = r.get("system_address").and_then(Value::as_i64) else {
            continue;
        };
        let Some(name) = r.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let sys = db::ManagedSystem {
            system_address: addr,
            name: name.to_string(),
            star_pos_ly: [
                r.get("x").and_then(Value::as_f64).unwrap_or(0.0),
                r.get("y").and_then(Value::as_f64).unwrap_or(0.0),
                r.get("z").and_then(Value::as_f64).unwrap_or(0.0),
            ],
            overseen_faction: r
                .get("overseen_faction")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            is_home: addr == 560182888811 || r.get("is_home").and_then(Value::as_bool).unwrap_or(false),
            body_count: r.get("body_count").and_then(Value::as_i64).unwrap_or(0),
            region_id: r.get("region_id").and_then(Value::as_str).map(str::to_string),
            control_status: r
                .get("control_status")
                .and_then(Value::as_str)
                .unwrap_or("controlled")
                .to_string(),
            population: r.get("population").and_then(Value::as_i64).unwrap_or(0),
            primary_economy: r
                .get("primary_economy")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            // `hydrated` is strictly local SQLite body-cache state: never copy remote `true`
            // onto a colleague's machine that has not downloaded local Keplerian bodies yet.
            hydrated: addr == 560182888811,
            adopted_at: r
                .get("adopted_at")
                .and_then(Value::as_str)
                .unwrap_or(&now)
                .to_string(),
        };
        db::upsert_managed_system(conn, &sys)?;
        count += 1;
    }
    Ok(count)
}

pub async fn push_managed_systems_batch(
    session: &YtecSession,
    systems: &[db::ManagedSystem],
    adopted_by: Option<&str>,
) -> Result<(), String> {
    if !session.approved
        || session.role != "architect"
        || session.supabase_url.trim().is_empty()
        || systems.is_empty()
    {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let now = Utc::now().to_rfc3339();
    for chunk in systems.chunks(50) {
        let payloads: Vec<Value> = chunk
            .iter()
            .map(|sys| {
                json!({
                    "system_address": sys.system_address,
                    "squadron_id": "ytec",
                    "name": sys.name,
                    "x": sys.star_pos_ly[0],
                    "y": sys.star_pos_ly[1],
                    "z": sys.star_pos_ly[2],
                    "overseen_faction": sys.overseen_faction,
                    "is_home": sys.is_home,
                    "body_count": sys.body_count,
                    "region_id": sys.region_id,
                    "control_status": sys.control_status,
                    "population": sys.population,
                    "primary_economy": sys.primary_economy,
                    "hydrated": sys.hydrated,
                    "adopted_by": adopted_by,
                    "adopted_at": sys.adopted_at,
                    "updated_at": &now,
                })
            })
            .collect();
        let resp = client
            .post(format!("{base}/rest/v1/managed_systems"))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payloads)
            .send()
            .await
            .map_err(|e| format!("Supabase write failed: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Supabase write rejected (HTTP {status}): {body}"
            ));
        }
    }
    Ok(())
}

pub async fn delete_remote_managed_system(
    session: &YtecSession,
    system_address: i64,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .delete(format!(
            "{base}/rest/v1/managed_systems?system_address=eq.{system_address}"
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub async fn pull_colony_regions(session: &YtecSession) -> Vec<Value> {
    if !session.approved || session.supabase_url.trim().is_empty() {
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
        .get(format!("{base}/rest/v1/colony_regions?select=*&order=sort_order.asc"))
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

pub fn merge_colony_regions_into_sqlite(
    conn: &Connection,
    rows: &[Value],
) -> Result<usize, String> {
    let now = Utc::now().to_rfc3339();
    let mut count = 0usize;
    for r in rows {
        let Some(id) = r.get("id").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(name) = r.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let reg = db::ColonyRegion {
            id: id.to_string(),
            name: name.to_string(),
            color_hex: r
                .get("color_hex")
                .and_then(Value::as_str)
                .unwrap_or("#3B9EFF")
                .to_string(),
            anchor_system_name: r
                .get("anchor_system_name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            description: r
                .get("description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            is_custom: r.get("is_custom").and_then(Value::as_bool).unwrap_or(false),
            sort_order: r.get("sort_order").and_then(Value::as_i64).unwrap_or(10),
            system_count: 0,
            hydrated_count: 0,
            total_population: 0,
            center_ly: [0.0, 0.0, 0.0],
            dist_from_home_ly: 0.0,
            updated_at: r
                .get("updated_at")
                .and_then(Value::as_str)
                .unwrap_or(&now)
                .to_string(),
        };
        db::upsert_colony_region(conn, &reg)?;
        count += 1;
    }
    Ok(count)
}

pub async fn push_colony_regions_batch(
    session: &YtecSession,
    regions: &[db::ColonyRegion],
    updated_by: Option<&str>,
) -> Result<(), String> {
    if !session.approved
        || session.role != "architect"
        || session.supabase_url.trim().is_empty()
        || regions.is_empty()
    {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payloads: Vec<Value> = regions
        .iter()
        .map(|reg| {
            json!({
                "id": reg.id,
                "squadron_id": "ytec",
                "name": reg.name,
                "color_hex": reg.color_hex,
                "anchor_system_name": reg.anchor_system_name,
                "description": reg.description,
                "is_custom": reg.is_custom,
                "sort_order": reg.sort_order,
                "updated_by": updated_by,
                "updated_at": reg.updated_at,
            })
        })
        .collect();
    let resp = client
        .post(format!("{base}/rest/v1/colony_regions"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payloads)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
}

pub async fn push_colony_region(
    session: &YtecSession,
    reg: &db::ColonyRegion,
    updated_by: Option<&str>,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" || session.supabase_url.trim().is_empty() {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "id": reg.id,
        "squadron_id": "ytec",
        "name": reg.name,
        "color_hex": reg.color_hex,
        "anchor_system_name": reg.anchor_system_name,
        "description": reg.description,
        "is_custom": reg.is_custom,
        "sort_order": reg.sort_order,
        "updated_by": updated_by,
        "updated_at": reg.updated_at,
    });
    let resp = client
        .post(format!("{base}/rest/v1/colony_regions"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Supabase write failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Supabase write rejected (HTTP {status}): {body}"
        ));
    }
    Ok(())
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

    #[test]
    fn syncs_multi_system_plans_depots_and_managed_systems_independently() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let hip_88536_addr = 560182999777_i64;
        let managed_rows = vec![json!({
            "system_address": hip_88536_addr,
            "name": "HIP 88536",
            "x": -250.5,
            "y": 141.0,
            "z": 49.0,
            "overseen_faction": "Xenological Protection Agency",
            "is_home": false,
            "body_count": 12,
            "adopted_at": "2026-12-27T12:00:00Z"
        })];
        let merged = merge_managed_systems_into_sqlite(&conn, &managed_rows).unwrap();
        assert_eq!(merged, 1);

        let plans = vec![
            json!({
                "id": "plan-88323-1",
                "system_address": 560182888811_i64,
                "body_id": 23,
                "slot_kind": "orbital",
                "slot_index": 0,
                "facility_key": "starport_coriolis",
                "custom_name": "HIP 88323 Hub",
                "status": "planned",
                "priority": 1,
                "updated_at": "2026-12-27T12:00:00Z"
            }),
            json!({
                "id": "plan-88536-1",
                "system_address": hip_88536_addr,
                "body_id": 4,
                "slot_kind": "orbital",
                "slot_index": 0,
                "facility_key": "outpost_scientific",
                "custom_name": "XPA Xeno Lab",
                "status": "planned",
                "priority": 1,
                "updated_at": "2026-12-27T12:00:00Z"
            }),
        ];
        let depots = vec![
            json!({
                "market_id": 3900001_i64,
                "system_address": 560182888811_i64,
                "body_id": 23,
                "station_name": "HIP 88323 Depot",
                "progress": 0.5,
                "complete": false,
                "failed": false,
                "resources_json": [],
                "updated_at": "2026-12-27T12:00:00Z"
            }),
            json!({
                "market_id": 3900002_i64,
                "system_address": hip_88536_addr,
                "body_id": 4,
                "station_name": "HIP 88536 Depot",
                "progress": 0.2,
                "complete": false,
                "failed": false,
                "resources_json": [],
                "updated_at": "2026-12-27T12:00:00Z"
            }),
        ];

        apply_global_sync_to_sqlite(&conn, &plans, &depots, &[], &[]).unwrap();

        let home_plans = db::load_construction_plans_for_system(&conn, 560182888811, "global").unwrap();
        let xpa_plans = db::load_construction_plans_for_system(&conn, hip_88536_addr, "global").unwrap();
        assert_eq!(home_plans.len(), 1);
        assert_eq!(home_plans[0].id, "plan-88323-1");
        assert_eq!(xpa_plans.len(), 1);
        assert_eq!(xpa_plans[0].id, "plan-88536-1");

        let home_depots = db::load_active_depots_for_system(&conn, 560182888811).unwrap();
        let xpa_depots = db::load_active_depots_for_system(&conn, hip_88536_addr).unwrap();
        assert_eq!(home_depots.len(), 1);
        assert_eq!(home_depots[0].market_id, 3900001);
        assert_eq!(xpa_depots.len(), 1);
        assert_eq!(xpa_depots[0].market_id, 3900002);
    }

    #[test]
    fn remote_managed_sync_never_poisons_local_hydrated_flag_and_merges_regions() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let regions = vec![json!({
            "id": "reg-ursa-core",
            "name": "Ursa Major Core",
            "color_hex": "#F59E0B",
            "anchor_system_name": "74 Ursae Majoris",
            "description": "Heartland HQ",
            "is_custom": true,
            "sort_order": 1,
            "updated_at": "2026-12-27T12:00:00Z"
        })];
        assert_eq!(merge_colony_regions_into_sqlite(&conn, &regions).unwrap(), 1);

        let managed = vec![json!({
            "system_address": 628902365547_i64,
            "name": "HIP 88536",
            "x": -258.0,
            "y": 138.5,
            "z": 46.6,
            "overseen_faction": "Xenological Protection Agency",
            "is_home": false,
            "body_count": 11,
            "region_id": "reg-ursa-core",
            "control_status": "controlled",
            "population": 50000,
            "primary_economy": "Colony",
            "hydrated": true,
            "adopted_at": "2026-12-27T12:00:00Z"
        })];
        assert_eq!(merge_managed_systems_into_sqlite(&conn, &managed).unwrap(), 1);

        let sys = db::get_managed_system(&conn, 628902365547)
            .unwrap()
            .expect("merged system exists");
        assert!(
            !sys.hydrated,
            "remote hydrated=true must not mark a fresh local SQLite cache as hydrated"
        );
        assert_eq!(sys.region_id.as_deref(), Some("reg-ursa-core"));
        let loaded_regions = db::list_colony_regions(&conn).unwrap();
        assert!(loaded_regions
            .iter()
            .any(|r| r.id == "reg-ursa-core" && r.name == "Ursa Major Core" && r.is_custom));
    }

    #[test]
    fn local_row_is_newer_fresher_remote_wins() {
        assert!(!local_row_is_newer(
            "2026-12-20T16:20:57Z",
            Some("2026-12-23T12:07:26+00:00")
        ));
    }

    #[test]
    fn local_row_is_newer_newer_local_pushes() {
        assert!(local_row_is_newer(
            "2026-12-28T20:30:18Z",
            Some("2026-12-28T16:22:28+00:00")
        ));
    }

    #[test]
    fn local_row_is_newer_equal_timestamps_do_not_push() {
        assert!(!local_row_is_newer(
            "2026-12-28T20:30:18Z",
            Some("2026-12-28T20:30:18+00:00")
        ));
    }

    #[test]
    fn local_row_is_newer_fractional_seconds_remote_wins() {
        assert!(!local_row_is_newer(
            "2026-12-28T20:30:18Z",
            Some("2026-12-28T20:30:18.5+00:00")
        ));
    }

    #[test]
    fn local_row_is_newer_missing_remote_row_pushes() {
        assert!(local_row_is_newer("2026-12-20T16:20:57Z", None));
    }

    #[test]
    fn local_row_is_newer_unparseable_timestamp_does_not_push() {
        assert!(!local_row_is_newer(
            "2026-12-28T20:30:18Z",
            Some("garbage")
        ));
        assert!(!local_row_is_newer(
            "garbage",
            Some("2026-12-28T20:30:18+00:00")
        ));
    }
}

// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry (opt-in sharing).
// Callers must enforce the Local-Only Mode and sharing gates before calling.
// ---------------------------------------------------------------------------

/// Uploads local NPC encounters in batches of 50. Upserts on encounter_id so
/// retries and merged re-sightings update the same remote row.
pub async fn push_npc_encounters_batch(
    session: &YtecSession,
    rows: &[db::NpcEncounter],
) -> Result<usize, String> {
    if !session.approved || session.supabase_url.trim().is_empty() || rows.is_empty() {
        return Ok(0);
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let mut sent = 0usize;
    for chunk in rows.chunks(50) {
        let payloads: Vec<Value> = chunk
            .iter()
            // Defence in depth: never upload a player token even if one reached SQLite.
            .filter(|e| {
                !e.pilot_name_token
                    .to_ascii_lowercase()
                    .contains("cmdr_decorate")
            })
            .map(|e| {
                json!({
                    "encounter_id": e.encounter_id,
                    "observer_user_id": session.user_id,
                    "observer_cmdr": e.observer_cmdr,
                    "npc_kind": e.npc_kind,
                    "npc_key": e.npc_key,
                    "pilot_name_token": e.pilot_name_token,
                    "npc_name": e.npc_name,
                    "pilot_rank": e.pilot_rank,
                    "ship": e.ship,
                    "ship_localised": e.ship_localised,
                    "faction": e.faction,
                    "legal_status": e.legal_status,
                    "bounty": e.bounty,
                    "max_scan_stage": e.max_scan_stage,
                    "system_name": e.system_name,
                    "system_address": e.system_address,
                    "body_name": e.body_name,
                    "station_name": e.station_name,
                    "first_seen_at": e.first_seen_at,
                    "last_seen_at": e.last_seen_at,
                    "scan_count": e.scan_count,
                    "outcome": e.outcome,
                    "bounty_reward": e.bounty_reward,
                    "comms_lines_json": e.comms_lines,
                })
            })
            .collect();
        if payloads.is_empty() {
            continue;
        }
        let resp = client
            .post(format!(
                "{base}/rest/v1/npc_encounters?on_conflict=encounter_id"
            ))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .header("Prefer", "resolution=merge-duplicates")
            .json(&payloads)
            .send()
            .await
            .map_err(|e| format!("NPC registry upload failed: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "NPC registry upload rejected (HTTP {status}): {body}"
            ));
        }
        sent += payloads.len();
    }
    Ok(sent)
}

fn remote_str(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|s| !s.is_empty())
}

/// Pulls shared encounters updated after the given cursor (or the latest 1000 when None).
pub async fn pull_npc_encounters(
    session: &YtecSession,
    since: Option<&str>,
) -> Result<Vec<db::NpcEncounter>, String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Ok(Vec::new());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let mut url = format!("{base}/rest/v1/npc_encounters?select=*&order=updated_at.asc&limit=1000");
    if let Some(s) = since.map(str::trim).filter(|s| !s.is_empty()) {
        let encoded: String = url::form_urlencoded::byte_serialize(s.as_bytes()).collect();
        url.push_str(&format!("&updated_at=gt.{encoded}"));
    }
    let resp = client
        .get(url)
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("NPC registry pull failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("NPC registry pull rejected (HTTP {status}): {body}"));
    }
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("NPC registry pull parse failed: {e}"))?;
    let mut out = Vec::new();
    let Some(arr) = body.as_array() else {
        return Ok(out);
    };
    for v in arr {
        let Some(encounter_id) = remote_str(v, "encounter_id") else {
            continue;
        };
        let pilot_name_token = remote_str(v, "pilot_name_token").unwrap_or_default();
        let npc_name = remote_str(v, "npc_name").unwrap_or_default();
        // Never merge player rows, whatever the server returned.
        let name_lower = npc_name.trim().to_ascii_lowercase();
        if pilot_name_token
            .to_ascii_lowercase()
            .contains("cmdr_decorate")
            || name_lower.starts_with("cmdr ")
            || name_lower.starts_with("crew cmdr")
        {
            continue;
        }
        let comms_lines: Vec<String> = match v.get("comms_lines_json") {
            Some(Value::Array(items)) => items
                .iter()
                .filter_map(|i| i.as_str().map(str::to_string))
                .collect(),
            Some(Value::String(s)) => serde_json::from_str(s).unwrap_or_default(),
            _ => Vec::new(),
        };
        out.push(db::NpcEncounter {
            encounter_id,
            npc_key: remote_str(v, "npc_key").unwrap_or_else(|| pilot_name_token.clone()),
            npc_kind: remote_str(v, "npc_kind").unwrap_or_else(|| "named_npc".to_string()),
            pilot_name_token,
            npc_name,
            pilot_rank: remote_str(v, "pilot_rank"),
            ship: remote_str(v, "ship"),
            ship_localised: remote_str(v, "ship_localised"),
            faction: remote_str(v, "faction"),
            legal_status: remote_str(v, "legal_status"),
            bounty: v.get("bounty").and_then(Value::as_i64).unwrap_or(0),
            max_scan_stage: v.get("max_scan_stage").and_then(Value::as_i64).unwrap_or(3),
            scan_count: v.get("scan_count").and_then(Value::as_i64).unwrap_or(1),
            observer_user_id: remote_str(v, "observer_user_id"),
            observer_cmdr: remote_str(v, "observer_cmdr").unwrap_or_else(|| "Unknown CMDR".to_string()),
            system_name: remote_str(v, "system_name"),
            system_address: v.get("system_address").and_then(Value::as_i64),
            body_name: remote_str(v, "body_name"),
            body_id: None,
            station_name: remote_str(v, "station_name"),
            first_seen_at: remote_str(v, "first_seen_at").unwrap_or_default(),
            last_seen_at: remote_str(v, "last_seen_at").unwrap_or_default(),
            outcome: remote_str(v, "outcome"),
            bounty_reward: v.get("bounty_reward").and_then(Value::as_i64),
            comms_lines,
            source: "global_ytec".to_string(),
            sync_state: "synced".to_string(),
            killed_commander_count: None,
            killed_commander_at: Vec::new(),
        });
    }
    Ok(out)
}

// =============================================================================
// Plan 88 M88.2: In-App Architect Member Approvals & Role Manager
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtecMemberAdminRow {
    pub user_id: String,
    pub discord_handle: Option<String>,
    pub cmdr_name: Option<String>,
    pub role: String,
    pub approved: bool,
    pub created_at: Option<String>,
}

pub async fn list_ytec_members_admin(
    session: &YtecSession,
) -> Result<Vec<YtecMemberAdminRow>, String> {
    if !session.approved || session.role != "architect" {
        return Err("Only approved YTEC Architects can manage squadron member approvals.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .get(format!(
            "{base}/rest/v1/ytec_members?select=user_id,discord_handle,cmdr_name,role,approved,created_at&order=approved.asc,created_at.desc"
        ))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch ytec_members: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("fetch ytec_members HTTP {}", resp.status()));
    }
    let rows = resp
        .json::<Vec<Value>>()
        .await
        .map_err(|e| format!("parse ytec_members: {e}"))?;
    Ok(rows
        .into_iter()
        .filter_map(|v| {
            let user_id = v.get("user_id").and_then(Value::as_str)?.to_string();
            Some(YtecMemberAdminRow {
                user_id,
                discord_handle: v.get("discord_handle").and_then(Value::as_str).map(str::to_string),
                cmdr_name: v.get("cmdr_name").and_then(Value::as_str).map(str::to_string),
                role: v
                    .get("role")
                    .and_then(Value::as_str)
                    .unwrap_or("pending")
                    .to_string(),
                approved: v.get("approved").and_then(Value::as_bool).unwrap_or(false),
                created_at: v.get("created_at").and_then(Value::as_str).map(str::to_string),
            })
        })
        .collect())
}

pub async fn set_ytec_member_approval(
    session: &YtecSession,
    target_user_id: &str,
    approved: bool,
    role: &str,
) -> Result<(), String> {
    if !session.approved || session.role != "architect" {
        return Err("Only approved YTEC Architects can update member approvals.".to_string());
    }
    let clean_role = match role {
        "architect" | "hauler" | "pending" => role,
        _ => return Err(format!("Invalid role '{role}'.")),
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let encoded_uid = url::form_urlencoded::byte_serialize(target_user_id.as_bytes())
        .collect::<String>();
    let resp = client
        .patch(format!("{base}/rest/v1/ytec_members?user_id=eq.{encoded_uid}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "return=representation")
        .json(&json!({
            "approved": approved,
            "role": clean_role,
        }))
        .send()
        .await
        .map_err(|e| format!("update ytec_members: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("update ytec_members rejected (HTTP {st}): {body}"));
    }
    Ok(())
}

// =============================================================================
// Plan 88 M88.3: Shared Squadron Initiatives, Flight Chronicles & Events Sync
// =============================================================================

pub async fn push_squadron_initiative_remote(
    session: &YtecSession,
    item: &db::SquadronInitiative,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "id": item.id,
        "squadron_id": "ytec",
        "code": item.code,
        "title": item.title,
        "narrative_brief": item.narrative_brief,
        "division": item.division,
        "sponsor_faction": item.sponsor_faction,
        "activity_kind": item.activity_kind,
        "target_system": item.target_system,
        "target_commodity": item.target_commodity,
        "target_amount": item.target_amount,
        "unit": item.unit,
        "manual_progress": item.manual_progress,
        "status": item.status,
        "starts_at": item.starts_at,
        "ends_at": item.ends_at,
        "created_by": item.created_by,
        "created_by_user_id": session.user_id,
        "updated_at": item.updated_at,
    });
    let resp = client
        .post(format!("{base}/rest/v1/ytec_squadron_initiatives"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("push initiative: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("push initiative HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn push_initiative_contribution_remote(
    session: &YtecSession,
    initiative_id: &str,
    cmdr_name: &str,
    contributed_amount: i64,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_initiative_contributions"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&json!({
            "initiative_id": initiative_id,
            "user_id": session.user_id,
            "cmdr_name": cmdr_name,
            "contributed_amount": contributed_amount.max(0),
            "updated_at": chrono::Utc::now().to_rfc3339(),
        }))
        .send()
        .await
        .map_err(|e| format!("push initiative contrib: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("push initiative contrib HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn delete_squadron_initiative_remote(
    session: &YtecSession,
    id: &str,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_squadron_initiatives?id=eq.{enc}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete initiative: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("delete initiative HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn push_flight_log_remote(
    session: &YtecSession,
    entry: &db::FlightLogEntry,
) -> Result<(), String> {
    if !session.approved || !entry.squadron_shared {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_flight_logs"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&json!({
            "id": entry.id,
            "squadron_id": "ytec",
            "author_user_id": session.user_id,
            "cmdr_name": entry.cmdr_name,
            "entry_kind": entry.entry_kind,
            "title": entry.title,
            "body": entry.body,
            "division": entry.division,
            "system_name": entry.system_name,
            "body_name": entry.body_name,
            "ship_name": entry.ship_name,
            "tags_json": entry.tags,
            "initiative_id": entry.initiative_id,
            "pinned": entry.pinned,
            "logged_at": entry.logged_at,
            "updated_at": chrono::Utc::now().to_rfc3339(),
        }))
        .send()
        .await
        .map_err(|e| format!("push flight log: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("push flight log HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn delete_flight_log_remote(session: &YtecSession, id: &str) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_flight_logs?id=eq.{enc}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete flight log: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("delete flight log HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn push_squadron_event_remote(
    session: &YtecSession,
    evt: &db::SquadronEventRecord,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_squadron_events"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&json!({
            "id": evt.id,
            "squadron_id": "ytec",
            "host_user_id": session.user_id,
            "host_cmdr": evt.host_cmdr,
            "title": evt.title,
            "event_kind": evt.event_kind,
            "division": evt.division,
            "staging_system": evt.staging_system,
            "staging_station": evt.staging_station,
            "brief": evt.brief,
            "starts_at": evt.starts_at,
            "initiative_id": evt.initiative_id,
            "updated_at": chrono::Utc::now().to_rfc3339(),
        }))
        .send()
        .await
        .map_err(|e| format!("push event: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("push event HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn push_event_rsvp_remote(
    session: &YtecSession,
    event_id: &str,
    cmdr_name: &str,
    rsvp_status: &str,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_event_rsvps"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&json!({
            "event_id": event_id,
            "user_id": session.user_id,
            "cmdr_name": cmdr_name,
            "rsvp_status": rsvp_status,
            "updated_at": chrono::Utc::now().to_rfc3339(),
        }))
        .send()
        .await
        .map_err(|e| format!("push rsvp: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("push rsvp HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn delete_squadron_event_remote(session: &YtecSession, id: &str) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_squadron_events?id=eq.{enc}"))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete event: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("delete event HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn pull_squadron_roleplay_tables(
    session: &YtecSession,
) -> (Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>) {
    if !session.approved {
        return (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
    else {
        return (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    };
    let base = session.supabase_url.trim_end_matches('/').to_string();
    let fetch = |table: &'static str| {
        let client = client.clone();
        let url = format!("{base}/rest/v1/{table}?select=*");
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            let Ok(resp) = client
                .get(&url)
                .header("apikey", &apikey)
                .bearer_auth(&token)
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
    };
    tokio::join!(
        fetch("ytec_squadron_initiatives"),
        fetch("ytec_initiative_contributions"),
        fetch("ytec_flight_logs"),
        fetch("ytec_squadron_events"),
        fetch("ytec_event_rsvps"),
    )
}

#[cfg(test)]
mod plan54_e2ee_comms_tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn plan54_b1_zero_row_remote_delete_tombstones_and_blocks_resurrection_on_merge() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let msg_row = json!({
            "id": "msg-del-1",
            "room_id": "channel:colony-ops",
            "room_kind": "channel",
            "sender_id": "u-1",
            "sender_cmdr": "CMDR Dylan D",
            "body_text": "Should stay deleted",
            "created_at": "2026-12-28T12:00:00Z"
        });
        assert_eq!(merge_comms_messages_into_sqlite(&conn, &[msg_row.clone()]).unwrap(), 1);
        assert_eq!(db::list_comms_messages_for_room(&conn, "channel:colony-ops", 10).unwrap().len(), 1);

        // Remote DELETE returned HTTP 200 with 0 rows (RLS-filtered) -> must be treated as Err.
        let remote_res = validate_remote_delete_representation(true, 200, "[]", "msg-del-1");
        assert!(remote_res.is_err(), "0-row remote delete must be treated as failure");

        // Local delete + tombstone on failure prevents resurrection during subsequent sync merge.
        db::delete_comms_message(&conn, "msg-del-1").unwrap();
        db::add_comms_tombstone(&conn, "msg-del-1").unwrap();
        assert_eq!(merge_comms_messages_into_sqlite(&conn, &[msg_row]).unwrap(), 0);
        assert!(
            db::list_comms_messages_for_room(&conn, "channel:colony-ops", 10)
                .unwrap()
                .is_empty(),
            "Tombstoned message must not resurrect on merge"
        );

        // A non-empty representation array confirms delete success.
        assert!(validate_remote_delete_representation(true, 200, r#"[{"id":"msg-del-1"}]"#, "msg-del-1").is_ok());
    }

    #[test]
    fn plan54_b2_rotation_rewrap_unwraps_with_new_secret_and_survives_stale_remote_merge() {
        use crate::crypto::e2ee;
        use base64::Engine as _;

        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let old_secret = x25519_dalek::StaticSecret::random_from_rng(rand::thread_rng());
        let old_pub = base64::engine::general_purpose::STANDARD
            .encode(x25519_dalek::PublicKey::from(&old_secret).as_bytes());
        let new_secret = x25519_dalek::StaticSecret::random_from_rng(rand::thread_rng());
        let new_pub = base64::engine::general_purpose::STANDARD
            .encode(x25519_dalek::PublicKey::from(&new_secret).as_bytes());

        let user_id = "u-rot-1";
        let raw_channel_key: [u8; 32] = [0x42u8; 32];
        let old_wrapped = e2ee::wrap_channel_key(&old_secret, &old_pub, 1, &raw_channel_key).unwrap();
        let new_wrapped = e2ee::wrap_channel_key(&new_secret, &new_pub, 1, &raw_channel_key).unwrap();

        // Verify re-wrapped envelope unwraps with new secret and yields the exact original channel key.
        let unwrapped_new = e2ee::unwrap_channel_key(
            &new_secret,
            &new_wrapped.sender_pubkey_b64,
            1,
            &new_wrapped.wrapped_key_b64,
            &new_wrapped.nonce_b64,
        )
        .expect("re-wrapped envelope must unwrap with new secret");
        assert_eq!(unwrapped_new, raw_channel_key);

        // Persist new local re-wrap + pending marker (simulating failed remote push on rotation).
        db::upsert_squadron_channel_key(
            &conn,
            &db::SquadronChannelKeyRecord {
                epoch: 1,
                recipient_user_id: user_id.to_string(),
                wrapped_key_b64: new_wrapped.wrapped_key_b64.clone(),
                nonce_b64: new_wrapped.nonce_b64.clone(),
                sender_pubkey_b64: new_pub.clone(),
                created_by: Some(user_id.to_string()),
                created_at: "2026-12-28T12:05:00Z".to_string(),
            },
        )
        .unwrap();
        db::set_channel_key_rewrap_pending(&conn, user_id, &new_pub).unwrap();

        // Stale remote sync returns the old envelope wrapped to old_pub.
        let stale_remote = vec![json!({
            "epoch": 1,
            "recipient_user_id": user_id,
            "wrapped_key_b64": old_wrapped.wrapped_key_b64,
            "nonce_b64": old_wrapped.nonce_b64,
            "sender_pubkey_b64": old_pub,
            "created_by": user_id,
            "created_at": "2026-12-28T11:00:00Z"
        })];

        let merged = merge_channel_key_envelopes_into_sqlite(&conn, &stale_remote).unwrap();
        assert_eq!(merged, 0, "Stale remote envelope must not overwrite current-identity local re-wrap");

        let stored = db::load_squadron_channel_keys_for_user(&conn, user_id).unwrap();
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].sender_pubkey_b64, new_pub);
        assert_eq!(stored[0].wrapped_key_b64, new_wrapped.wrapped_key_b64);
    }

    #[test]
    fn plan75_push_and_pull_depot_plan_link_merge_rules() {
        // Push merge helper rules (D9, D11)
        assert_eq!(
            resolve_outgoing_depot_plan_id(Some("plan-g1"), false, false, Some("plan-old")).as_deref(),
            Some("plan-g1")
        );
        assert_eq!(
            resolve_outgoing_depot_plan_id(None, false, false, Some("plan-remote")).as_deref(),
            Some("plan-remote")
        );
        assert_eq!(
            resolve_outgoing_depot_plan_id(None, true, false, Some("plan-remote")),
            None
        );
        assert_eq!(
            resolve_outgoing_depot_plan_id(Some("plan-local"), false, true, Some("plan-remote")).as_deref(),
            Some("plan-remote")
        );
        assert_eq!(
            resolve_outgoing_depot_plan_id(Some("plan-local"), false, true, None),
            None
        );

        // Pull conflict merge & dangling cleanup
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let plans = vec![
            json!({
                "id": "plan-r1",
                "system_address": 560182888811i64,
                "body_id": 1,
                "slot_kind": "orbital",
                "slot_index": 0,
                "facility_key": "outpost_commercial",
                "custom_name": "Alpha",
                "status": "active",
                "updated_at": "2026-12-28T10:00:00Z"
            }),
            json!({
                "id": "plan-r2",
                "system_address": 560182888811i64,
                "body_id": 2,
                "slot_kind": "orbital",
                "slot_index": 0,
                "facility_key": "outpost_commercial",
                "custom_name": "Beta",
                "status": "active",
                "updated_at": "2026-12-28T10:00:00Z"
            }),
        ];
        // Pre-seed 3 local depots:
        // 5001: unlinked locally -> receives remote plan-r1
        // 5002: linked locally to plan-r2 -> newer remote NULL preserves unsynced local link
        // 5003: explicitly unlinked locally (plan_link_cleared=1) -> newer remote NULL stays NULL
        // 5004: linked to plan-deleted (missing remotely) -> dangling cleanup sets NULL
        conn.execute_batch(
            r#"
            INSERT INTO active_depots (market_id, system_address, body_id, plan_id, plan_link_cleared, station_name, updated_at)
            VALUES
              (5001, 560182888811, 1, NULL, 0, 'Orbital Construction Site: Alpha', '2026-12-28T09:00:00Z'),
              (5002, 560182888811, 2, 'plan-r2', 0, 'Orbital Construction Site: Beta', '2026-12-28T09:00:00Z'),
              (5003, 560182888811, 3, NULL, 1, 'Orbital Construction Site: Gamma', '2026-12-28T09:00:00Z'),
              (5004, 560182888811, 4, 'plan-deleted', 0, 'Orbital Construction Site: Delta', '2026-12-28T09:00:00Z');
            "#,
        )
        .unwrap();

        let remote_depots = vec![
            json!({
                "market_id": 5001,
                "system_address": 560182888811i64,
                "body_id": 1,
                "plan_id": "plan-r1",
                "station_name": "Orbital Construction Site: Alpha",
                "updated_at": "2026-12-28T11:00:00Z"
            }),
            json!({
                "market_id": 5002,
                "system_address": 560182888811i64,
                "body_id": 2,
                "plan_id": Value::Null,
                "station_name": "Orbital Construction Site: Beta",
                "updated_at": "2026-12-28T11:00:00Z"
            }),
            json!({
                "market_id": 5003,
                "system_address": 560182888811i64,
                "body_id": 3,
                "plan_id": Value::Null,
                "station_name": "Orbital Construction Site: Gamma",
                "updated_at": "2026-12-28T11:00:00Z"
            }),
        ];

        apply_global_sync_to_sqlite(&conn, &plans, &remote_depots, &[], &[]).unwrap();

        let get_pid = |mid: i64| -> Option<String> {
            conn.query_row("SELECT plan_id FROM active_depots WHERE market_id = ?1", params![mid], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(get_pid(5001).as_deref(), Some("plan-r1"));
        assert_eq!(get_pid(5002).as_deref(), Some("plan-r2"));
        assert_eq!(get_pid(5003), None);
        assert_eq!(get_pid(5004), None);
    }
}
