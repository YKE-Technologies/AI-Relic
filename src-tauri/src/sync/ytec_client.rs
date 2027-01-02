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

/// Merges two depot resource arrays monotonically per commodity (`GREATEST(provided)` and `GREATEST(required)`),
/// so competing haulers delivering different commodities or running with skewed Windows clocks never roll back deliveries.
pub fn merge_depot_resources_monotonic(local_json: &str, remote_json: &str) -> String {
    let local_arr = serde_json::from_str::<Vec<Value>>(local_json).unwrap_or_default();
    let remote_arr = serde_json::from_str::<Vec<Value>>(remote_json).unwrap_or_default();
    if local_arr.is_empty() {
        return remote_json.to_string();
    }
    if remote_arr.is_empty() {
        return local_json.to_string();
    }

    let mut by_key: std::collections::BTreeMap<String, Value> = std::collections::BTreeMap::new();
    let key_of = |v: &Value| -> Option<String> {
        v.get("name")
            .or_else(|| v.get("symbol"))
            .and_then(Value::as_str)
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
    };

    for item in local_arr {
        if let Some(k) = key_of(&item) {
            by_key.insert(k, item);
        }
    }
    for item in remote_arr {
        let Some(k) = key_of(&item) else {
            continue;
        };
        match by_key.get(&k) {
            None => {
                by_key.insert(k, item);
            }
            Some(existing) => {
                let old_prov = existing.get("provided").and_then(Value::as_i64).unwrap_or(0);
                let new_prov = item.get("provided").and_then(Value::as_i64).unwrap_or(0);
                let old_req = existing.get("required").and_then(Value::as_i64).unwrap_or(0);
                let new_req = item.get("required").and_then(Value::as_i64).unwrap_or(0);
                let mut merged = item.clone();
                if let Some(obj) = merged.as_object_mut() {
                    obj.insert("provided".to_string(), json!(old_prov.max(new_prov)));
                    obj.insert("required".to_string(), json!(old_req.max(new_req)));
                }
                by_key.insert(k, merged);
            }
        }
    }
    let merged_vec: Vec<Value> = by_key.into_values().collect();
    serde_json::to_string(&merged_vec).unwrap_or_else(|_| remote_json.to_string())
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
    let remote_depot_meta: Option<std::collections::HashMap<i64, (String, Option<String>, f64, bool)>> = {
        let url = format!("{base}/rest/v1/hip88323_depots?select=market_id,updated_at,plan_id,progress,complete");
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
                    let progress = row
                        .get("progress")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    let complete = row
                        .get("complete")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    map.insert(market_id, (updated_at, plan_id, progress, complete));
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
        let remote_updated_at = remote_entry.map(|(u, _, _, _)| u.as_str());
        let local_advances_progress = remote_entry
            .map(|(_, _, r_prog, r_comp)| {
                (d.complete && !*r_comp) || (d.progress > *r_prog + 1e-6)
            })
            .unwrap_or(true);
        if !local_advances_progress && !local_row_is_newer(&d.updated_at, remote_updated_at) {
            continue;
        }
        let remote_plan_id = remote_entry.and_then(|(_, p, _, _)| p.as_deref());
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
    fetch_ytec_roster_profiles_since(session, None).await
}

pub async fn fetch_ytec_roster_profiles_since(
    session: &YtecSession,
    since_iso: Option<&str>,
) -> Vec<Value> {
    if !session.approved {
        return Vec::new();
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let url = append_gt_watermark_param(
        &format!("{base}/rest/v1/ytec_user_profiles?select=*"),
        "updated_at",
        since_iso,
    );
    let Ok(resp) = client
        .get(&url)
        .timeout(std::time::Duration::from_secs(12))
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
        .timeout(std::time::Duration::from_secs(12))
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
        let remote_res_str = d
            .get("resources_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        let existing_local_res: Option<String> = tx
            .query_row(
                "SELECT resources_json FROM active_depots WHERE market_id = ?1",
                params![mid],
                |r| r.get(0),
            )
            .ok();
        let merged_res_str = match existing_local_res {
            Some(ref local_res) => merge_depot_resources_monotonic(local_res, &remote_res_str),
            None => remote_res_str,
        };
        let remote_prog = d.get("progress").and_then(Value::as_f64).unwrap_or(0.0);
        let remote_complete = if d.get("complete").and_then(Value::as_bool).unwrap_or(false) {
            1
        } else {
            0
        };
        let remote_failed = if d.get("failed").and_then(Value::as_bool).unwrap_or(false) {
            1
        } else {
            0
        };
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
                progress = MAX(active_depots.progress, excluded.progress),
                complete = MAX(active_depots.complete, excluded.complete),
                failed = MAX(active_depots.failed, excluded.failed),
                resources_json = excluded.resources_json,
                source_cmdr = COALESCE(excluded.source_cmdr, active_depots.source_cmdr),
                updated_at = MAX(active_depots.updated_at, excluded.updated_at)
            "#,
            params![
                mid,
                sys_addr,
                d.get("body_id").and_then(Value::as_i64),
                d.get("plan_id").and_then(Value::as_str),
                d.get("build_type").and_then(Value::as_str),
                d.get("station_name").and_then(Value::as_str).unwrap_or("Colony Depot"),
                remote_prog,
                remote_complete,
                remote_failed,
                merged_res_str,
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
    if !session.is_architect_or_above() {
        return Err("Only an approved YTEC Architect or Admin can modify Global HIP 88323 plans.".to_string());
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
    if !session.is_architect_or_above() {
        return Err("Only an approved YTEC Architect or Admin can delete Global HIP 88323 plans.".to_string());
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

/// Plan 95 M95.4: Fetches synced tactical reactions for a bounded set of message IDs.
pub async fn fetch_comms_reactions_for_messages(
    session: &YtecSession,
    message_ids: &[String],
) -> Result<Vec<db::CommsReactionRecord>, String> {
    if !session.approved || message_ids.is_empty() {
        return Ok(Vec::new());
    }
    let clean: Vec<String> = message_ids
        .iter()
        .map(|s| s.trim().replace(['"', ',', '(', ')'], ""))
        .filter(|s| !s.is_empty())
        .take(200)
        .collect();
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    let in_list = clean
        .iter()
        .map(|id| format!("\"{id}\""))
        .collect::<Vec<_>>()
        .join(",");
    let encoded_in: String = url::form_urlencoded::byte_serialize(in_list.as_bytes()).collect();
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let url = format!(
        "{base}/rest/v1/ytec_comms_reactions?select=message_id,user_id,cmdr_name,reaction_key,created_at&message_id=in.({encoded_in})&order=created_at.asc"
    );
    let resp = client
        .get(&url)
        .timeout(std::time::Duration::from_secs(8))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch comms reactions: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("fetch comms reactions HTTP {}", resp.status()));
    }
    let raw = resp.json::<Vec<Value>>().await.unwrap_or_default();
    let mut out = Vec::with_capacity(raw.len());
    for r in raw {
        let Some(message_id) = r.get("message_id").and_then(Value::as_str) else {
            continue;
        };
        let Some(user_id) = r.get("user_id").and_then(Value::as_str) else {
            continue;
        };
        let Some(reaction_key) = r.get("reaction_key").and_then(Value::as_str) else {
            continue;
        };
        out.push(db::CommsReactionRecord {
            message_id: message_id.to_string(),
            user_id: user_id.to_string(),
            cmdr_name: r
                .get("cmdr_name")
                .and_then(Value::as_str)
                .unwrap_or("Commander")
                .to_string(),
            reaction_key: reaction_key.to_string(),
            created_at: r
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
        });
    }
    Ok(out)
}

/// Plan 95 M95.4: Upserts a single tactical reaction for the signed-in commander.
pub async fn push_comms_reaction(
    session: &YtecSession,
    rec: &db::CommsReactionRecord,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "message_id": rec.message_id,
        "user_id": session.user_id,
        "cmdr_name": rec.cmdr_name,
        "reaction_key": rec.reaction_key,
    });
    let resp = client
        .post(format!("{base}/rest/v1/ytec_comms_reactions"))
        .timeout(std::time::Duration::from_secs(8))
        .header("apikey", &session.anon_key)
        .header("Prefer", "resolution=merge-duplicates")
        .bearer_auth(&session.access_token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("push comms reaction: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push comms reaction HTTP {status}: {body}"));
    }
    Ok(())
}

/// Plan 95 M95.4: Removes the signed-in commander's tactical reaction from Supabase.
pub async fn delete_comms_reaction_remote(
    session: &YtecSession,
    message_id: &str,
    reaction_key: &str,
) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let enc_msg: String = url::form_urlencoded::byte_serialize(message_id.as_bytes()).collect();
    let enc_uid: String = url::form_urlencoded::byte_serialize(session.user_id.as_bytes()).collect();
    let enc_key: String = url::form_urlencoded::byte_serialize(reaction_key.as_bytes()).collect();
    let resp = client
        .delete(format!(
            "{base}/rest/v1/ytec_comms_reactions?message_id=eq.{enc_msg}&user_id=eq.{enc_uid}&reaction_key=eq.{enc_key}"
        ))
        .timeout(std::time::Duration::from_secs(8))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete comms reaction: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("delete comms reaction HTTP {status}: {body}"));
    }
    Ok(())
}

/// Fetches recent messages visible to this commander (channels, depot threads, and own E2EE DMs).
pub async fn fetch_comms_messages(session: &YtecSession) -> Vec<Value> {
    fetch_comms_messages_since(session, None).await
}

pub async fn fetch_comms_messages_since(
    session: &YtecSession,
    since_iso: Option<&str>,
) -> Vec<Value> {
    if !session.approved {
        return Vec::new();
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let url = append_gt_watermark_param(
        &format!("{base}/rest/v1/hip88323_comms_messages?select=*&order=created_at.desc&limit=250"),
        "created_at",
        since_iso,
    );
    let Ok(resp) = client
        .get(&url)
        .timeout(std::time::Duration::from_secs(10))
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

/// Uploads a client-side encrypted E2EE key backup envelope to `public.ytec_e2ee_key_backups`.
/// Protected by strictly owner-only RLS (`auth.uid() = user_id`).
pub async fn push_e2ee_key_backup(
    session: &YtecSession,
    envelope: &crate::crypto::e2ee::EncryptedKeyBackupEnvelope,
) -> Result<(), String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Err("Sign in as an approved YTEC member before backing up your E2EE key.".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let payload = json!({
        "user_id": session.user_id,
        "version": envelope.version,
        "kdf_algo": envelope.kdf_algo,
        "kdf_iterations": envelope.kdf_iterations,
        "salt_b64": envelope.salt_b64,
        "nonce_b64": envelope.nonce_b64,
        "ciphertext_b64": envelope.ciphertext_b64,
        "pubkey_b64": envelope.pubkey_b64,
        "fingerprint": envelope.fingerprint,
        "updated_at": Utc::now().to_rfc3339(),
    });
    let resp = client
        .post(format!("{base}/rest/v1/ytec_e2ee_key_backups"))
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("upload E2EE key backup: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "E2EE key backup upload rejected (HTTP {st}): {}",
            body.trim()
        ));
    }
    Ok(())
}

/// Fetches the signed-in commander's own encrypted E2EE key backup envelope, if one exists.
pub async fn fetch_e2ee_key_backup(
    session: &YtecSession,
) -> Result<Option<crate::crypto::e2ee::EncryptedKeyBackupEnvelope>, String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Ok(None);
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let enc_uid: String =
        url::form_urlencoded::byte_serialize(session.user_id.as_bytes()).collect();
    let resp = client
        .get(format!(
            "{base}/rest/v1/ytec_e2ee_key_backups?user_id=eq.{enc_uid}&select=version,kdf_algo,kdf_iterations,salt_b64,nonce_b64,ciphertext_b64,pubkey_b64,fingerprint,updated_at&limit=1"
        ))
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch E2EE key backup: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "fetch E2EE key backup failed (HTTP {st}): {}",
            body.trim()
        ));
    }
    let rows = resp
        .json::<Vec<Value>>()
        .await
        .map_err(|e| format!("parse E2EE key backup: {e}"))?;
    let Some(r) = rows.first() else {
        return Ok(None);
    };
    let Some(salt_b64) = r.get("salt_b64").and_then(Value::as_str) else {
        return Ok(None);
    };
    let Some(nonce_b64) = r.get("nonce_b64").and_then(Value::as_str) else {
        return Ok(None);
    };
    let Some(ciphertext_b64) = r.get("ciphertext_b64").and_then(Value::as_str) else {
        return Ok(None);
    };
    let Some(pubkey_b64) = r.get("pubkey_b64").and_then(Value::as_str) else {
        return Ok(None);
    };
    Ok(Some(crate::crypto::e2ee::EncryptedKeyBackupEnvelope {
        version: r.get("version").and_then(Value::as_i64).unwrap_or(1),
        kdf_algo: r
            .get("kdf_algo")
            .and_then(Value::as_str)
            .unwrap_or(crate::crypto::e2ee::KEY_BACKUP_KDF_ALGO)
            .to_string(),
        kdf_iterations: r
            .get("kdf_iterations")
            .and_then(Value::as_u64)
            .unwrap_or(crate::crypto::e2ee::KEY_BACKUP_DEFAULT_ITERATIONS as u64)
            as u32,
        salt_b64: salt_b64.to_string(),
        nonce_b64: nonce_b64.to_string(),
        ciphertext_b64: ciphertext_b64.to_string(),
        pubkey_b64: pubkey_b64.to_string(),
        fingerprint: r
            .get("fingerprint")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        updated_at: r
            .get("updated_at")
            .and_then(Value::as_str)
            .map(str::to_string),
    }))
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
static LAST_PRESENCE_PUSH: std::sync::OnceLock<
    std::sync::Mutex<Option<(String, std::time::Instant)>>,
> = std::sync::OnceLock::new();

fn last_presence_push_lock(
) -> &'static std::sync::Mutex<Option<(String, std::time::Instant)>> {
    LAST_PRESENCE_PUSH.get_or_init(|| std::sync::Mutex::new(None))
}

/// Clears cached kinematic presence digest on sign-out or account switch.
pub fn reset_presence_push_cache() {
    if let Ok(mut guard) = last_presence_push_lock().lock() {
        *guard = None;
    }
}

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
        let off_key = format!("offline:{}", session.user_id);
        if let Ok(guard) = last_presence_push_lock().lock() {
            if let Some((ref prev_key, at)) = *guard {
                if prev_key == &off_key && at.elapsed() < std::time::Duration::from_secs(300) {
                    return Ok(());
                }
            }
        }
        let resp = client
            .delete(format!(
                "{base}/rest/v1/hip88323_pilot_presence?user_id=eq.{}",
                session.user_id
            ))
            .timeout(std::time::Duration::from_secs(8))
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
        if let Ok(mut guard) = last_presence_push_lock().lock() {
            *guard = Some((off_key, std::time::Instant::now()));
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

    // Plan 99 M99.4: skip redundant Postgres writes when kinematic state is unchanged
    // within 180s (online/offline status already runs with zero DB writes on WebSocket Presence).
    let digest = compute_sync_digest(&payload);
    if let Ok(guard) = last_presence_push_lock().lock() {
        if let Some((ref prev_digest, at)) = *guard {
            if prev_digest == &digest && at.elapsed() < std::time::Duration::from_secs(180) {
                return Ok(());
            }
        }
    }

    let resp = client
        .post(format!("{base}/rest/v1/hip88323_pilot_presence"))
        .timeout(std::time::Duration::from_secs(8))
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
    if let Ok(mut guard) = last_presence_push_lock().lock() {
        *guard = Some((digest, std::time::Instant::now()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let cutoff = (Utc::now() - chrono::Duration::minutes(5)).to_rfc3339();
    let url = format!(
        "{base}/rest/v1/hip88323_pilot_presence?select=*&updated_at=gte.{}",
        url::form_urlencoded::byte_serialize(cutoff.as_bytes()).collect::<String>()
    );

    let Ok(resp) = client
        .get(url)
        .timeout(std::time::Duration::from_secs(8))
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let Ok(resp) = client
        .get(format!("{base}/rest/v1/managed_systems?select=*"))
        .timeout(std::time::Duration::from_secs(12))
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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
    if !session.is_architect_or_above()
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let Ok(resp) = client
        .get(format!("{base}/rest/v1/colony_regions?select=*&order=sort_order.asc"))
        .timeout(std::time::Duration::from_secs(12))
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
    if !session.is_architect_or_above()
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
    if !session.is_architect_or_above() || session.supabase_url.trim().is_empty() {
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YtecMemberAdminRow {
    pub user_id: String,
    pub discord_handle: Option<String>,
    pub cmdr_name: Option<String>,
    pub role: String,
    pub approved: bool,
    pub created_at: Option<String>,
}

/// Parses `public.ytec_members` rows (`user_id, discord_user_id, cmdr_name, role, approved, created_at`)
/// and enriches `discord_handle` from `public.ytec_user_profiles.handle` when present.
pub fn parse_ytec_members_admin_rows(
    member_rows: &[Value],
    handles_by_uid: &std::collections::HashMap<String, String>,
) -> Vec<YtecMemberAdminRow> {
    member_rows
        .iter()
        .filter_map(|v| {
            let user_id = v.get("user_id").and_then(Value::as_str)?.to_string();
            let discord_handle = handles_by_uid
                .get(&user_id)
                .cloned()
                .or_else(|| {
                    v.get("discord_handle")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                });
            Some(YtecMemberAdminRow {
                user_id,
                discord_handle,
                cmdr_name: v
                    .get("cmdr_name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string),
                role: v
                    .get("role")
                    .and_then(Value::as_str)
                    .unwrap_or("pending")
                    .to_string(),
                approved: v.get("approved").and_then(Value::as_bool).unwrap_or(false),
                created_at: v.get("created_at").and_then(Value::as_str).map(str::to_string),
            })
        })
        .collect()
}

/// Validates PostgREST `Prefer: return=representation` output from an Architect approval PATCH.
/// Fails loudly when RLS or a missing `user_id` silently updated 0 rows.
pub fn validate_member_approval_representation(
    status_ok: bool,
    status_code: u16,
    body_text: &str,
    target_user_id: &str,
) -> Result<(), String> {
    if !status_ok {
        let trimmed = body_text.trim();
        return Err(if trimmed.is_empty() {
            format!("update ytec_members rejected (HTTP {status_code})")
        } else {
            format!("update ytec_members rejected (HTTP {status_code}): {trimmed}")
        });
    }
    let rows: Vec<Value> = serde_json::from_str(body_text)
        .map_err(|e| format!("parse update ytec_members representation: {e}"))?;
    if rows.is_empty() {
        return Err(format!(
            "update ytec_members changed 0 rows for user {target_user_id} (missing account or Architect RLS denied)"
        ));
    }
    Ok(())
}

pub async fn list_ytec_members_admin(
    session: &YtecSession,
) -> Result<Vec<YtecMemberAdminRow>, String> {
    if !session.is_staff() {
        return Err("Only approved YTEC Admins, Moderators, or Architects can view the member approvals queue.".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');

    // `public.ytec_members` columns: user_id, discord_user_id, cmdr_name, role, approved, created_at, squadron_id.
    // Profile display handles live on `public.ytec_user_profiles.handle`; fetch both concurrently.
    let members_url = format!(
        "{base}/rest/v1/ytec_members?select=user_id,discord_user_id,cmdr_name,role,approved,created_at&order=approved.asc,created_at.desc"
    );
    let members_req = client
        .get(&members_url)
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send();
    let handles_req = client
        .get(format!("{base}/rest/v1/ytec_user_profiles?select=user_id,handle"))
        .timeout(std::time::Duration::from_secs(8))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send();

    let (members_res, handles_res) = tokio::join!(members_req, handles_req);
    // Recover transparently if a stale pooled keep-alive socket was dropped by Cloudflare/NAT.
    let resp = match members_res {
        Ok(r) => r,
        Err(_first_err) => client
            .get(&members_url)
            .timeout(std::time::Duration::from_secs(10))
            .header("Connection", "close")
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .send()
            .await
            .map_err(|e| {
                let kind = if e.is_timeout() {
                    "request timed out"
                } else if e.is_connect() {
                    "connection failed"
                } else {
                    "network error"
                };
                format!("fetch ytec_members ({kind}): {e}")
            })?,
    };
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let detail = body.trim();
        return Err(if detail.is_empty() {
            format!("fetch ytec_members HTTP {status}")
        } else {
            format!("fetch ytec_members HTTP {status}: {detail}")
        });
    }
    let rows = resp
        .json::<Vec<Value>>()
        .await
        .map_err(|e| format!("parse ytec_members: {e}"))?;

    let mut handles_by_uid = std::collections::HashMap::<String, String>::new();
    if let Ok(h_resp) = handles_res {
        if h_resp.status().is_success() {
            if let Ok(profile_rows) = h_resp.json::<Vec<Value>>().await {
                for p in profile_rows {
                    if let (Some(uid), Some(handle)) = (
                        p.get("user_id").and_then(Value::as_str),
                        p.get("handle")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty()),
                    ) {
                        handles_by_uid.insert(uid.to_string(), handle.to_string());
                    }
                }
            }
        }
    }

    Ok(parse_ytec_members_admin_rows(&rows, &handles_by_uid))
}

/// Normalizes a member role against `public.ytec_members` CHECK constraint
/// (`admin` | `moderator` | `architect` | `hauler`).
/// Pending approval is tracked via `approved = false`, so `"pending"` maps safely to `"hauler"`.
pub fn normalize_ytec_member_role(role: &str) -> Result<&'static str, String> {
    match role.trim().to_ascii_lowercase().as_str() {
        "admin" => Ok("admin"),
        "moderator" => Ok("moderator"),
        "architect" => Ok("architect"),
        "hauler" | "pending" => Ok("hauler"),
        _ => Err(format!(
            "Invalid role '{role}'. Expected 'admin', 'moderator', 'architect', or 'hauler'."
        )),
    }
}

pub async fn set_ytec_member_approval(
    session: &YtecSession,
    target_user_id: &str,
    approved: bool,
    role: &str,
) -> Result<(), String> {
    if !session.is_staff() {
        return Err("Only approved YTEC staff (Admin, Moderator, or Architect) can update member approvals.".to_string());
    }
    if target_user_id == session.user_id && !approved {
        return Err("You cannot revoke your own active approval.".to_string());
    }
    let clean_role = normalize_ytec_member_role(role)?;
    if !session.is_admin() && clean_role != "hauler" {
        return Err("Only a YTEC Admin can assign Admin, Moderator, or Architect roles.".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let encoded_uid = url::form_urlencoded::byte_serialize(target_user_id.as_bytes())
        .collect::<String>();
    let resp = client
        .patch(format!("{base}/rest/v1/ytec_members?user_id=eq.{encoded_uid}"))
        .timeout(std::time::Duration::from_secs(12))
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
    let st = resp.status();
    let body = resp.text().await.unwrap_or_default();
    validate_member_approval_representation(st.is_success(), st.as_u16(), &body, target_user_id)
}

/// Removes a member entry from `public.ytec_members` under staff/admin RLS (`ytec_members_staff_delete`).
/// Prevents an operator from accidentally deleting their own membership row.
pub async fn remove_ytec_member_admin(
    session: &YtecSession,
    target_user_id: &str,
) -> Result<(), String> {
    if !session.is_staff() {
        return Err("Only approved YTEC staff can remove member accounts.".to_string());
    }
    if target_user_id == session.user_id {
        return Err("You cannot remove your own membership.".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let encoded_uid = url::form_urlencoded::byte_serialize(target_user_id.as_bytes())
        .collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_members?user_id=eq.{encoded_uid}"))
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "return=representation")
        .send()
        .await
        .map_err(|e| format!("delete ytec_members: {e}"))?;
    let st = resp.status();
    let body = resp.text().await.unwrap_or_default();
    validate_member_approval_representation(st.is_success(), st.as_u16(), &body, target_user_id)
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
    let client = crate::shared_http_client();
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
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("push initiative: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push initiative HTTP {st}: {}", body.trim()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_initiative_contributions"))
        .timeout(std::time::Duration::from_secs(10))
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
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push initiative contrib HTTP {st}: {}", body.trim()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_squadron_initiatives?id=eq.{enc}"))
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete initiative: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("delete initiative HTTP {st}: {}", body.trim()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_flight_logs"))
        .timeout(std::time::Duration::from_secs(12))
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
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push flight log HTTP {st}: {}", body.trim()));
    }
    Ok(())
}

pub async fn delete_flight_log_remote(session: &YtecSession, id: &str) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_flight_logs?id=eq.{enc}"))
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete flight log: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("delete flight log HTTP {st}: {}", body.trim()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_squadron_events"))
        .timeout(std::time::Duration::from_secs(12))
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
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push event HTTP {st}: {}", body.trim()));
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
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/rest/v1/ytec_event_rsvps"))
        .timeout(std::time::Duration::from_secs(10))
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
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("push rsvp HTTP {st}: {}", body.trim()));
    }
    Ok(())
}

pub async fn delete_squadron_event_remote(session: &YtecSession, id: &str) -> Result<(), String> {
    if !session.approved {
        return Ok(());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let enc = url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_squadron_events?id=eq.{enc}"))
        .timeout(std::time::Duration::from_secs(10))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete event: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("delete event HTTP {st}: {}", body.trim()));
    }
    Ok(())
}

pub async fn pull_squadron_roleplay_tables(
    session: &YtecSession,
) -> (Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>) {
    if !session.approved {
        return (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/').to_string();
    let fetch = |table: &'static str| {
        let url = format!("{base}/rest/v1/{table}?select=*");
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            let Ok(resp) = client
                .get(&url)
                .timeout(std::time::Duration::from_secs(12))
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

// =============================================================================
// Stage 2: YTEC Collective Database Sync (BGS, Markets, Stations & Activity Totals)
// =============================================================================

pub fn collect_local_bgs_snapshots_for_push(conn: &Connection, limit: usize) -> Vec<Value> {
    let Ok(mut stmt) = conn.prepare(
        r#"
        SELECT s.system_address, s.day_key, s.recorded_at, s.population, s.allegiance,
               s.government, s.security, s.economy, s.second_economy, s.controlling_faction,
               s.factions_json, s.conflicts_json,
               COALESCE(m.name, CASE WHEN s.system_address = 560182888811 THEN 'HIP 88323' ELSE '' END)
        FROM system_bgs_snapshots s
        LEFT JOIN managed_systems m ON m.system_address = s.system_address
        ORDER BY s.recorded_at DESC
        LIMIT ?1
        "#,
    ) else {
        return Vec::new();
    };
    stmt.query_map(params![limit as i64], |r| {
        let sys_addr: i64 = r.get(0)?;
        let day_key: String = r.get(1)?;
        let recorded_at: String = r.get(2)?;
        let population: i64 = r.get(3)?;
        let allegiance: String = r.get(4)?;
        let government: String = r.get(5)?;
        let security: String = r.get(6)?;
        let economy: String = r.get(7)?;
        let second_economy: Option<String> = r.get(8)?;
        let controlling_faction: Option<String> = r.get(9)?;
        let factions_raw: String = r.get(10)?;
        let conflicts_raw: String = r.get(11)?;
        let sys_name: String = r.get(12)?;
        let factions: Value = serde_json::from_str(&factions_raw).unwrap_or_else(|_| json!([]));
        let conflicts: Value = serde_json::from_str(&conflicts_raw).unwrap_or_else(|_| json!([]));
        Ok(json!({
            "system_address": sys_addr,
            "observed_day": day_key,
            "system_name": if sys_name.trim().is_empty() { format!("System {sys_addr}") } else { sys_name },
            "controlling_faction": controlling_faction,
            "allegiance": allegiance,
            "government": government,
            "security": security,
            "economy": economy,
            "second_economy": second_economy,
            "population": population,
            "factions_json": factions,
            "conflicts_json": conflicts,
            "journal_timestamp_utc": recorded_at,
        }))
    })
    .ok()
    .map(|it| it.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

pub fn collect_local_station_markets_for_push(conn: &Connection, limit_stations: usize) -> Vec<Value> {
    let _ = db::ensure_trade_market_schema(conn);
    let Ok(mut st_stmt) = conn.prepare(
        r#"
        SELECT market_id, MAX(system_name), MAX(station_name), MAX(station_type), MAX(updated_at)
        FROM station_market_quotes
        GROUP BY market_id
        ORDER BY MAX(updated_at) DESC
        LIMIT ?1
        "#,
    ) else {
        return Vec::new();
    };
    let stations: Vec<(i64, String, String, String, String)> = st_stmt
        .query_map(params![limit_stations as i64], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .ok()
        .map(|it| it.filter_map(Result::ok).collect())
        .unwrap_or_default();

    let mut out = Vec::with_capacity(stations.len());
    for (mid, sys_name, st_name, st_type, updated_at) in stations {
        let Ok(mut q_stmt) = conn.prepare(
            r#"
            SELECT commodity_symbol, commodity_name, buy_price, sell_price, mean_price,
                   stock, demand, stock_bracket, demand_bracket, producer, consumer
            FROM station_market_quotes
            WHERE market_id = ?1
            "#,
        ) else {
            continue;
        };
        let items: Vec<Value> = q_stmt
            .query_map(params![mid], |r| {
                Ok(json!({
                    "symbol": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "buyPrice": r.get::<_, i64>(2)?,
                    "sellPrice": r.get::<_, i64>(3)?,
                    "meanPrice": r.get::<_, i64>(4)?,
                    "stock": r.get::<_, i64>(5)?,
                    "demand": r.get::<_, i64>(6)?,
                    "stockBracket": r.get::<_, i64>(7)?,
                    "demandBracket": r.get::<_, i64>(8)?,
                    "producer": r.get::<_, i64>(9)? != 0,
                    "consumer": r.get::<_, i64>(10)? != 0,
                }))
            })
            .ok()
            .map(|it| it.filter_map(Result::ok).collect())
            .unwrap_or_default();
        if items.is_empty() {
            continue;
        }
        out.push(json!({
            "market_id": mid,
            "system_name": sys_name,
            "station_name": st_name,
            "station_type": st_type,
            "items_json": items,
            "journal_timestamp_utc": updated_at,
        }));
    }
    out
}

pub fn collect_local_system_stations_for_push(conn: &Connection, limit: usize) -> Vec<Value> {
    let Ok(mut stmt) = conn.prepare(
        r#"
        SELECT system_address, market_id, body_id, name, station_type, controlling_faction,
               primary_economy, economies_json, services_json, distance_to_arrival_ls,
               landing_pads_json, state, latitude_deg, longitude_deg, source, updated_at
        FROM system_stations
        WHERE source != 'baseline'
        ORDER BY updated_at DESC
        LIMIT ?1
        "#,
    ) else {
        return Vec::new();
    };
    stmt.query_map(params![limit as i64], |r| {
        let econ_raw: String = r.get(7)?;
        let svc_raw: String = r.get(8)?;
        let pads_raw: Option<String> = r.get(10)?;
        let economies: Value = serde_json::from_str(&econ_raw).unwrap_or_else(|_| json!([]));
        let services: Value = serde_json::from_str(&svc_raw).unwrap_or_else(|_| json!([]));
        let pads: Value = pads_raw
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(Value::Null);
        Ok(json!({
            "system_address": r.get::<_, i64>(0)?,
            "market_id": r.get::<_, i64>(1)?,
            "body_id": r.get::<_, Option<i64>>(2)?,
            "name": r.get::<_, String>(3)?,
            "station_type": r.get::<_, String>(4)?,
            "controlling_faction": r.get::<_, Option<String>>(5)?,
            "primary_economy": r.get::<_, Option<String>>(6)?,
            "economies_json": economies,
            "services_json": services,
            "distance_to_arrival_ls": r.get::<_, Option<f64>>(9)?,
            "landing_pads_json": pads,
            "state": r.get::<_, Option<String>>(11)?,
            "latitude_deg": r.get::<_, Option<f64>>(12)?,
            "longitude_deg": r.get::<_, Option<f64>>(13)?,
            "source": r.get::<_, String>(14)?,
            "updated_at": r.get::<_, String>(15)?,
        }))
    })
    .ok()
    .map(|it| it.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

pub fn build_local_pilot_activity_totals_for_push(
    conn: &Connection,
    user_id: &str,
    fallback_cmdr: &str,
) -> Vec<Value> {
    let now = Utc::now().to_rfc3339();
    let treasury = db::load_commodity_treasury(conn).ok();
    let (trade_bought_tons, trade_sold_tons, trade_pnl) = match treasury {
        Some(ref t) => {
            let bought: i64 = t.commodities.iter().map(|c| c.bought_tons).sum();
            let sold: i64 = t.commodities.iter().map(|c| c.sold_tons).sum();
            (bought, sold, t.total_realized_pnl_credits)
        }
        None => (0, 0, 0),
    };

    let mut out = Vec::with_capacity(3);
    for win in ["all", "30d", "7d"] {
        let Ok(ov) = db::load_corporation_overview(conn, Some(win)) else {
            continue;
        };
        let cmdr = ov
            .local_cmdr_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(fallback_cmdr);
        let s = &ov.local_summary;
        let share_payouts = ov.sharing.payouts;
        out.push(json!({
            "user_id": user_id,
            "window_key": win,
            "cmdr_name": cmdr,
            "colony_tons": s.colony_tons,
            "colony_deliveries": s.colony_deliveries,
            "colony_built_slots": s.colony_built_slots,
            "mining_refined_tons": s.mining_refined_tons,
            "mining_raw_collected": s.mining_raw_collected,
            "mining_cores_cracked": s.mining_cores_cracked,
            "missions_active": s.missions_active,
            "missions_completed": s.missions_completed,
            "missions_failed": s.missions_failed,
            "missions_abandoned": s.missions_abandoned,
            "missions_reward_credits": if share_payouts { s.missions_reward_credits } else { 0 },
            "missions_donated_credits": if share_payouts { s.missions_donated_credits } else { 0 },
            "trade_bought_tons": if win == "all" { trade_bought_tons } else { 0 },
            "trade_sold_tons": if win == "all" { trade_sold_tons } else { 0 },
            "trade_realized_pnl_credits": if win == "all" && share_payouts { trade_pnl } else { 0 },
            "last_activity_at": s.last_contribution_at,
            "updated_at": &now,
        }));
    }
    out
}

fn strip_volatile_updated_at(v: &Value) -> Value {
    match v {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map
                .keys()
                .filter(|k| k.as_str() != "updated_at")
                .collect();
            keys.sort();
            let mut out = serde_json::Map::new();
            for k in keys {
                out.insert(k.clone(), strip_volatile_updated_at(&map[k]));
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(strip_volatile_updated_at).collect()),
        other => other.clone(),
    }
}

/// Plan 99 M99.1: Deterministic SHA-256 content digest ignoring volatile `updated_at`
/// wall-clock fields so unchanged batches emit zero redundant HTTP POST writes.
pub fn compute_sync_digest(val: &Value) -> String {
    use sha2::{Digest, Sha256};
    let canonical = strip_volatile_updated_at(val);
    let bytes = serde_json::to_vec(&canonical).unwrap_or_default();
    let hash = Sha256::digest(&bytes);
    let mut hex = String::with_capacity(64);
    for b in hash {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

/// Plan 99 M99.2: Appends `&{col}=gt.{encoded}` to a PostgREST query URL when a watermark exists.
pub fn append_gt_watermark_param(base_url: &str, col: &str, watermark: Option<&str>) -> String {
    let Some(wm) = watermark.map(str::trim).filter(|s| !s.is_empty()) else {
        return base_url.to_string();
    };
    let sep = if base_url.contains('?') { '&' } else { '?' };
    let encoded: String = url::form_urlencoded::byte_serialize(wm.as_bytes()).collect();
    format!("{base_url}{sep}{col}=gt.{encoded}")
}

/// Plan 99 M99.2: Advances an RFC 3339 watermark to the newest timestamp observed in `rows`.
pub fn max_iso_watermark(rows: &[Value], col: &str, existing: Option<&str>) -> Option<String> {
    let mut best_str = existing.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let mut best_ts = best_str
        .as_deref()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok());
    for row in rows {
        let Some(candidate) = row.get(col).and_then(Value::as_str).map(str::trim) else {
            continue;
        };
        if candidate.is_empty() {
            continue;
        }
        if let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(candidate) {
            if best_ts.map(|b| parsed > b).unwrap_or(true) {
                best_ts = Some(parsed);
                best_str = Some(candidate.to_string());
            }
        }
    }
    best_str
}

pub async fn push_ytec_collective_tables(
    session: &YtecSession,
    bgs_rows: &[Value],
    market_rows: &[Value],
    station_rows: &[Value],
    activity_rows: &[Value],
) -> (bool, bool, bool, bool) {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return (false, false, false, false);
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/').to_string();
    let cmdr = session.cmdr_name.clone();

    let post_chunks = |table: &'static str, rows: Vec<Value>, chunk_size: usize| {
        let url = format!("{base}/rest/v1/{table}");
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            if rows.is_empty() {
                return true;
            }
            let mut all_ok = true;
            for chunk in rows.chunks(chunk_size) {
                if chunk.is_empty() {
                    continue;
                }
                match client
                    .post(&url)
                    .timeout(std::time::Duration::from_secs(12))
                    .header("apikey", &apikey)
                    .bearer_auth(&token)
                    .header("Prefer", "resolution=merge-duplicates")
                    .json(chunk)
                    .send()
                    .await
                {
                    Ok(resp) if resp.status().is_success() => {}
                    _ => {
                        all_ok = false;
                    }
                }
            }
            all_ok
        }
    };

    let stamp_observer = |rows: &[Value]| -> Vec<Value> {
        rows.iter()
            .map(|r| {
                let mut v = r.clone();
                if let Some(obj) = v.as_object_mut() {
                    obj.insert("observer_user_id".to_string(), json!(session.user_id));
                    if let Some(ref c) = cmdr {
                        obj.insert("observer_cmdr".to_string(), json!(c));
                    }
                }
                v
            })
            .collect()
    };

    let bgs_stamped = stamp_observer(bgs_rows);
    let markets_stamped = stamp_observer(market_rows);
    let stations_stamped: Vec<Value> = station_rows
        .iter()
        .map(|r| {
            let mut v = r.clone();
            if let Some(obj) = v.as_object_mut() {
                obj.insert("observer_user_id".to_string(), json!(session.user_id));
            }
            v
        })
        .collect();

    tokio::join!(
        post_chunks("ytec_system_bgs_snapshots", bgs_stamped, 30),
        post_chunks("ytec_station_markets", markets_stamped, 10),
        post_chunks("ytec_system_stations", stations_stamped, 40),
        post_chunks("ytec_pilot_activity_totals", activity_rows.to_vec(), 10),
    )
}

pub async fn pull_ytec_collective_tables(
    session: &YtecSession,
) -> (Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>) {
    pull_ytec_collective_tables_since(session, None, None, None, None).await
}

pub async fn pull_ytec_collective_tables_since(
    session: &YtecSession,
    bgs_since: Option<&str>,
    markets_since: Option<&str>,
    stations_since: Option<&str>,
    activity_since: Option<&str>,
) -> (Vec<Value>, Vec<Value>, Vec<Value>, Vec<Value>) {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/').to_string();
    let fetch = |query: String| {
        let apikey = session.anon_key.clone();
        let token = session.access_token.clone();
        async move {
            let Ok(resp) = client
                .get(&query)
                .timeout(std::time::Duration::from_secs(12))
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
        fetch(append_gt_watermark_param(
            &format!("{base}/rest/v1/ytec_system_bgs_snapshots?select=*&order=journal_timestamp_utc.desc&limit=120"),
            "updated_at",
            bgs_since,
        )),
        fetch(append_gt_watermark_param(
            &format!("{base}/rest/v1/ytec_station_markets?select=*&order=journal_timestamp_utc.desc&limit=60"),
            "updated_at",
            markets_since,
        )),
        fetch(append_gt_watermark_param(
            &format!("{base}/rest/v1/ytec_system_stations?select=*&order=updated_at.desc&limit=250"),
            "updated_at",
            stations_since,
        )),
        fetch(append_gt_watermark_param(
            &format!("{base}/rest/v1/ytec_pilot_activity_totals?select=*"),
            "updated_at",
            activity_since,
        )),
    )
}

pub fn merge_ytec_collective_into_sqlite(
    conn: &Connection,
    bgs_rows: &[Value],
    market_rows: &[Value],
    station_rows: &[Value],
    activity_rows: &[Value],
) -> Result<usize, String> {
    let mut merged = 0usize;
    let now = Utc::now().to_rfc3339();

    // 1. Merge shared BGS snapshots gated by in-game journal_timestamp_utc
    for r in bgs_rows {
        let Some(sys_addr) = r.get("system_address").and_then(Value::as_i64) else {
            continue;
        };
        let Some(day_key) = r.get("observed_day").and_then(Value::as_str) else {
            continue;
        };
        let recorded_at = r
            .get("journal_timestamp_utc")
            .and_then(Value::as_str)
            .unwrap_or(&now);
        let factions_str = r
            .get("factions_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        let conflicts_str = r
            .get("conflicts_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        let changed = conn
            .execute(
                r#"
                INSERT INTO system_bgs_snapshots (
                    system_address, day_key, recorded_at, population, allegiance,
                    government, security, economy, second_economy, controlling_faction,
                    factions_json, conflicts_json
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                ON CONFLICT(system_address, day_key) DO UPDATE SET
                    recorded_at = excluded.recorded_at,
                    population = excluded.population,
                    allegiance = excluded.allegiance,
                    government = excluded.government,
                    security = excluded.security,
                    economy = excluded.economy,
                    second_economy = excluded.second_economy,
                    controlling_faction = excluded.controlling_faction,
                    factions_json = excluded.factions_json,
                    conflicts_json = excluded.conflicts_json
                WHERE excluded.recorded_at >= system_bgs_snapshots.recorded_at
                "#,
                params![
                    sys_addr,
                    day_key,
                    recorded_at,
                    r.get("population").and_then(Value::as_i64).unwrap_or(0),
                    r.get("allegiance").and_then(Value::as_str).unwrap_or("Independent"),
                    r.get("government").and_then(Value::as_str).unwrap_or("None"),
                    r.get("security").and_then(Value::as_str).unwrap_or(""),
                    r.get("economy").and_then(Value::as_str).unwrap_or(""),
                    r.get("second_economy").and_then(Value::as_str),
                    r.get("controlling_faction").and_then(Value::as_str),
                    factions_str,
                    conflicts_str,
                ],
            )
            .unwrap_or(0);
        merged += changed;
    }

    // 2. Merge shared observed stations (completeness-preserving)
    for r in station_rows {
        let Some(mid) = r.get("market_id").and_then(Value::as_i64) else {
            continue;
        };
        let Some(name) = r.get("name").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        let sys_addr = r
            .get("system_address")
            .and_then(Value::as_i64)
            .unwrap_or(560182888811);
        let econ_str = r
            .get("economies_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        let svc_str = r
            .get("services_json")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "[]".to_string());
        let pads_str = r
            .get("landing_pads_json")
            .filter(|v| !v.is_null())
            .map(|v| v.to_string());
        let changed = conn
            .execute(
                r#"
                INSERT INTO system_stations (
                    market_id, system_address, body_id, name, station_type,
                    controlling_faction, primary_economy, economies_json, services_json,
                    distance_to_arrival_ls, landing_pads_json, state,
                    latitude_deg, longitude_deg, source, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
                ON CONFLICT(market_id) DO UPDATE SET
                    system_address = excluded.system_address,
                    body_id = COALESCE(excluded.body_id, system_stations.body_id),
                    name = excluded.name,
                    station_type = excluded.station_type,
                    controlling_faction = COALESCE(excluded.controlling_faction, system_stations.controlling_faction),
                    primary_economy = COALESCE(excluded.primary_economy, system_stations.primary_economy),
                    economies_json = CASE WHEN excluded.economies_json != '[]' THEN excluded.economies_json ELSE system_stations.economies_json END,
                    services_json = CASE WHEN excluded.services_json != '[]' THEN excluded.services_json ELSE system_stations.services_json END,
                    distance_to_arrival_ls = COALESCE(excluded.distance_to_arrival_ls, system_stations.distance_to_arrival_ls),
                    landing_pads_json = COALESCE(excluded.landing_pads_json, system_stations.landing_pads_json),
                    state = COALESCE(excluded.state, system_stations.state),
                    latitude_deg = COALESCE(excluded.latitude_deg, system_stations.latitude_deg),
                    longitude_deg = COALESCE(excluded.longitude_deg, system_stations.longitude_deg),
                    updated_at = MAX(system_stations.updated_at, excluded.updated_at)
                "#,
                params![
                    mid,
                    sys_addr,
                    r.get("body_id").and_then(Value::as_i64),
                    name,
                    r.get("station_type").and_then(Value::as_str).unwrap_or("Station"),
                    r.get("controlling_faction").and_then(Value::as_str),
                    r.get("primary_economy").and_then(Value::as_str),
                    econ_str,
                    svc_str,
                    r.get("distance_to_arrival_ls").and_then(Value::as_f64),
                    pads_str,
                    r.get("state").and_then(Value::as_str),
                    r.get("latitude_deg").and_then(Value::as_f64),
                    r.get("longitude_deg").and_then(Value::as_f64),
                    r.get("source").and_then(Value::as_str).unwrap_or("ytec_sync"),
                    r.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
                ],
            )
            .unwrap_or(0);
        merged += changed;
    }

    // 3. Merge atomic two-sided station markets gated by journal_timestamp_utc
    if !market_rows.is_empty() {
        let _ = db::ensure_trade_market_schema(conn);
        for r in market_rows {
            let Some(mid) = r.get("market_id").and_then(Value::as_i64) else {
                continue;
            };
            let remote_ts = r
                .get("journal_timestamp_utc")
                .and_then(Value::as_str)
                .unwrap_or(&now);
            let local_ts: Option<String> = conn
                .query_row(
                    "SELECT MAX(updated_at) FROM station_market_quotes WHERE market_id = ?1",
                    params![mid],
                    |row| row.get(0),
                )
                .ok()
                .flatten();
            if let Some(ref lts) = local_ts {
                if local_row_is_newer(lts, Some(remote_ts)) {
                    continue;
                }
            }
            let Some(items_arr) = r.get("items_json").and_then(Value::as_array) else {
                continue;
            };
            let items: Vec<db::TwoSidedMarketItem> = items_arr
                .iter()
                .filter_map(|it| serde_json::from_value::<db::TwoSidedMarketItem>(it.clone()).ok())
                .collect();
            if items.is_empty() {
                continue;
            }
            let snap = db::TwoSidedMarketSnapshot {
                market_id: mid,
                station_name: r.get("station_name").and_then(Value::as_str).map(str::to_string),
                station_type: r.get("station_type").and_then(Value::as_str).map(str::to_string),
                star_system: r.get("system_name").and_then(Value::as_str).map(str::to_string),
                timestamp: Some(remote_ts.to_string()),
                items,
            };
            if db::upsert_two_sided_market_quotes(conn, &snap).is_ok() {
                merged += 1;
            }
        }
    }

    // 4. Merge per-pilot partitioned activity totals
    for r in activity_rows {
        let Some(uid) = r.get("user_id").and_then(Value::as_str) else {
            continue;
        };
        let Some(win) = r.get("window_key").and_then(Value::as_str) else {
            continue;
        };
        let cmdr = r.get("cmdr_name").and_then(Value::as_str).unwrap_or("YTEC Pilot");
        let changed = conn
            .execute(
                r#"
                INSERT INTO squadron_activity_totals (
                    user_id, window_key, cmdr_name,
                    colony_tons, colony_deliveries, colony_built_slots,
                    mining_refined_tons, mining_raw_collected, mining_cores_cracked,
                    missions_active, missions_completed, missions_failed, missions_abandoned,
                    missions_reward_credits, missions_donated_credits,
                    trade_bought_tons, trade_sold_tons, trade_realized_pnl_credits,
                    last_activity_at, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
                ON CONFLICT(user_id, window_key) DO UPDATE SET
                    cmdr_name = excluded.cmdr_name,
                    colony_tons = excluded.colony_tons,
                    colony_deliveries = excluded.colony_deliveries,
                    colony_built_slots = excluded.colony_built_slots,
                    mining_refined_tons = excluded.mining_refined_tons,
                    mining_raw_collected = excluded.mining_raw_collected,
                    mining_cores_cracked = excluded.mining_cores_cracked,
                    missions_active = excluded.missions_active,
                    missions_completed = excluded.missions_completed,
                    missions_failed = excluded.missions_failed,
                    missions_abandoned = excluded.missions_abandoned,
                    missions_reward_credits = excluded.missions_reward_credits,
                    missions_donated_credits = excluded.missions_donated_credits,
                    trade_bought_tons = excluded.trade_bought_tons,
                    trade_sold_tons = excluded.trade_sold_tons,
                    trade_realized_pnl_credits = excluded.trade_realized_pnl_credits,
                    last_activity_at = excluded.last_activity_at,
                    updated_at = excluded.updated_at
                "#,
                params![
                    uid,
                    win,
                    cmdr,
                    r.get("colony_tons").and_then(Value::as_i64).unwrap_or(0),
                    r.get("colony_deliveries").and_then(Value::as_i64).unwrap_or(0),
                    r.get("colony_built_slots").and_then(Value::as_i64).unwrap_or(0),
                    r.get("mining_refined_tons").and_then(Value::as_i64).unwrap_or(0),
                    r.get("mining_raw_collected").and_then(Value::as_i64).unwrap_or(0),
                    r.get("mining_cores_cracked").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_active").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_completed").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_failed").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_abandoned").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_reward_credits").and_then(Value::as_i64).unwrap_or(0),
                    r.get("missions_donated_credits").and_then(Value::as_i64).unwrap_or(0),
                    r.get("trade_bought_tons").and_then(Value::as_i64).unwrap_or(0),
                    r.get("trade_sold_tons").and_then(Value::as_i64).unwrap_or(0),
                    r.get("trade_realized_pnl_credits").and_then(Value::as_i64).unwrap_or(0),
                    r.get("last_activity_at").and_then(Value::as_str),
                    r.get("updated_at").and_then(Value::as_str).unwrap_or(&now),
                ],
            )
            .unwrap_or(0);
        merged += changed;
    }

    Ok(merged)
}

// =============================================================================
// Plan 102 M102.2: Global Lore / Codex Media (Supabase Storage + ytec_lore_media)
// =============================================================================

pub fn sanitize_lore_media_storage_path(target_key: &str, mime_type: &str) -> Result<String, String> {
    let trimmed = target_key.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed.len() > 120 {
        return Err("Invalid lore media target key.".to_string());
    }
    let ext = match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/webp" => "webp",
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        other => {
            return Err(format!(
                "Unsupported portrait MIME type '{other}'. Expected image/webp, image/png, or image/jpeg."
            ))
        }
    };
    let (prefix, rest) = match trimmed.split_once(':') {
        Some((p, r)) => (p, r),
        None => ("codex", trimmed.as_str()),
    };
    let clean_seg = |s: &str| -> String {
        s.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .collect::<String>()
            .trim_matches('_')
            .to_string()
    };
    let p_clean = clean_seg(prefix);
    let r_clean = clean_seg(rest);
    if p_clean.is_empty() || r_clean.is_empty() {
        return Err("Invalid lore media target key segments.".to_string());
    }
    Ok(format!("{p_clean}/{r_clean}.{ext}"))
}

pub async fn fetch_lore_media_remote(
    session: &YtecSession,
) -> Result<Vec<db::LoreMediaItem>, String> {
    if !session.approved || session.supabase_url.trim().is_empty() {
        return Ok(Vec::new());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let resp = client
        .get(format!(
            "{base}/rest/v1/ytec_lore_media?select=target_key,media_url,storage_path,caption,credit,uploaded_by,updated_at&order=target_key.asc"
        ))
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("fetch ytec_lore_media: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("fetch ytec_lore_media HTTP {status}: {}", body.trim()));
    }
    let rows = resp
        .json::<Vec<Value>>()
        .await
        .map_err(|e| format!("parse ytec_lore_media: {e}"))?;
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let Some(target_key) = r.get("target_key").and_then(Value::as_str) else {
            continue;
        };
        let Some(media_url) = r.get("media_url").and_then(Value::as_str) else {
            continue;
        };
        out.push(db::LoreMediaItem {
            target_key: target_key.to_string(),
            media_url: media_url.to_string(),
            storage_path: r
                .get("storage_path")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            caption: r
                .get("caption")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            credit: r
                .get("credit")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            uploaded_by: r
                .get("uploaded_by")
                .and_then(Value::as_str)
                .map(str::to_string),
            updated_at: r
                .get("updated_at")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        });
    }
    Ok(out)
}

pub async fn upload_lore_media_portrait_remote(
    session: &YtecSession,
    target_key: &str,
    image_bytes: Vec<u8>,
    mime_type: &str,
    caption: &str,
    credit: &str,
) -> Result<db::LoreMediaItem, String> {
    if !session.is_moderator_or_above() {
        return Err("Only YTEC Admins or Moderators can upload global Lore Archive media.".to_string());
    }
    if image_bytes.is_empty() || image_bytes.len() > 524_288 {
        return Err("Portrait image must be between 1 byte and 512 KB.".to_string());
    }
    let storage_path = sanitize_lore_media_storage_path(target_key, mime_type)?;
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');

    let upload_url = format!("{base}/storage/v1/object/lore-media/{storage_path}");
    let up_resp = client
        .post(&upload_url)
        .timeout(std::time::Duration::from_secs(20))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Content-Type", mime_type)
        .header("x-upsert", "true")
        .header("cache-control", "public, max-age=86400")
        .body(image_bytes)
        .send()
        .await
        .map_err(|e| format!("upload lore-media portrait: {e}"))?;
    if !up_resp.status().is_success() {
        let st = up_resp.status();
        let body = up_resp.text().await.unwrap_or_default();
        return Err(format!("lore-media upload rejected (HTTP {st}): {}", body.trim()));
    }

    let now = Utc::now().to_rfc3339();
    let ts_bust = Utc::now().timestamp();
    let media_url = format!("{base}/storage/v1/object/public/lore-media/{storage_path}?v={ts_bust}");
    let payload = json!({
        "target_key": target_key.trim(),
        "media_url": media_url,
        "storage_path": storage_path,
        "caption": caption.trim(),
        "credit": credit.trim(),
        "uploaded_by": session.user_id,
        "updated_at": now,
    });

    let meta_resp = client
        .post(format!("{base}/rest/v1/ytec_lore_media"))
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .header("Prefer", "resolution=merge-duplicates,return=representation")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("upsert ytec_lore_media: {e}"))?;
    if !meta_resp.status().is_success() {
        let st = meta_resp.status();
        let body = meta_resp.text().await.unwrap_or_default();
        return Err(format!("upsert ytec_lore_media rejected (HTTP {st}): {}", body.trim()));
    }

    Ok(db::LoreMediaItem {
        target_key: target_key.trim().to_string(),
        media_url,
        storage_path,
        caption: caption.trim().to_string(),
        credit: credit.trim().to_string(),
        uploaded_by: Some(session.user_id.clone()),
        updated_at: now,
    })
}

pub async fn delete_lore_media_remote(
    session: &YtecSession,
    target_key: &str,
    storage_path: Option<&str>,
) -> Result<(), String> {
    if !session.is_moderator_or_above() {
        return Err("Only YTEC Admins or Moderators can delete global Lore Archive media.".to_string());
    }
    let client = crate::shared_http_client();
    let base = session.supabase_url.trim_end_matches('/');
    let encoded_key = url::form_urlencoded::byte_serialize(target_key.trim().as_bytes())
        .collect::<String>();
    let resp = client
        .delete(format!("{base}/rest/v1/ytec_lore_media?target_key=eq.{encoded_key}"))
        .timeout(std::time::Duration::from_secs(12))
        .header("apikey", &session.anon_key)
        .bearer_auth(&session.access_token)
        .send()
        .await
        .map_err(|e| format!("delete ytec_lore_media: {e}"))?;
    if !resp.status().is_success() {
        let st = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("delete ytec_lore_media rejected (HTTP {st}): {}", body.trim()));
    }
    if let Some(path) = storage_path.map(str::trim).filter(|s| !s.is_empty()) {
        let _ = client
            .delete(format!("{base}/storage/v1/object/lore-media/{path}"))
            .timeout(std::time::Duration::from_secs(12))
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .send()
            .await;
    }
    Ok(())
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

    #[test]
    fn ytec_members_admin_parser_maps_real_schema_and_profile_handles() {
        let rows = vec![
            json!({
                "user_id": "uid-pending",
                "discord_user_id": "uid-pending",
                "cmdr_name": "Test",
                "role": "hauler",
                "approved": false,
                "created_at": "2026-12-30T14:20:00Z"
            }),
            json!({
                "user_id": "uid-arch",
                "discord_user_id": "1234567890",
                "cmdr_name": "Dylan Duval",
                "role": "architect",
                "approved": true,
                "created_at": "2026-12-13T00:00:00Z"
            }),
        ];
        let mut handles = std::collections::HashMap::new();
        handles.insert("uid-arch".to_string(), "dylan_ytec".to_string());

        let parsed = parse_ytec_members_admin_rows(&rows, &handles);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].user_id, "uid-pending");
        assert_eq!(parsed[0].cmdr_name.as_deref(), Some("Test"));
        assert_eq!(parsed[0].discord_handle, None);
        assert!(!parsed[0].approved);

        assert_eq!(parsed[1].user_id, "uid-arch");
        assert_eq!(parsed[1].discord_handle.as_deref(), Some("dylan_ytec"));
        assert!(parsed[1].approved);

        assert!(validate_member_approval_representation(true, 200, "[]", "uid-pending").is_err());
        assert!(validate_member_approval_representation(
            true,
            200,
            r#"[{"user_id":"uid-pending","approved":true,"role":"hauler"}]"#,
            "uid-pending"
        )
        .is_ok());
        assert_eq!(normalize_ytec_member_role("pending").unwrap(), "hauler");
        assert_eq!(normalize_ytec_member_role("hauler").unwrap(), "hauler");
        assert_eq!(normalize_ytec_member_role("architect").unwrap(), "architect");
        assert_eq!(normalize_ytec_member_role("moderator").unwrap(), "moderator");
        assert_eq!(normalize_ytec_member_role("admin").unwrap(), "admin");
        assert!(normalize_ytec_member_role("superadmin").is_err());

        assert_eq!(
            sanitize_lore_media_storage_path("codex:kb_individuals_aisling_duval", "image/webp")
                .unwrap(),
            "codex/kb_individuals_aisling_duval.webp"
        );
        assert_eq!(
            sanitize_lore_media_storage_path("corp:yke-technologies", "image/png").unwrap(),
            "corp/yke-technologies.png"
        );
        assert!(sanitize_lore_media_storage_path("codex:test", "image/svg+xml").is_err());
        assert!(sanitize_lore_media_storage_path("", "image/webp").is_err());
    }

    #[test]
    fn monotonic_depot_merge_preserves_competing_haulers_under_clock_skew() {
        let local_res = json!([
            { "name": "steel", "required": 1000, "provided": 600 },
            { "name": "titanium", "required": 500, "provided": 100 }
        ])
        .to_string();
        let remote_res = json!([
            { "name": "steel", "required": 1000, "provided": 400 },
            { "name": "titanium", "required": 500, "provided": 450 }
        ])
        .to_string();

        let merged_str = merge_depot_resources_monotonic(&local_res, &remote_res);
        let merged: Vec<Value> = serde_json::from_str(&merged_str).unwrap();
        let find_prov = |name: &str| {
            merged
                .iter()
                .find(|v| v.get("name").and_then(Value::as_str) == Some(name))
                .and_then(|v| v.get("provided"))
                .and_then(Value::as_i64)
                .unwrap()
        };
        assert_eq!(find_prov("steel"), 600);
        assert_eq!(find_prov("titanium"), 450);

        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        conn.execute(
            r#"
            INSERT INTO active_depots (market_id, system_address, body_id, station_name, progress, complete, failed, resources_json, updated_at)
            VALUES (9001, 560182888811, 1, 'Test Depot', 0.65, 0, 0, ?1, '2026-12-30T12:10:00Z')
            "#,
            params![local_res],
        )
        .unwrap();

        // Remote has an older skewed clock (12:05) but a newer Titanium delivery (450t) and complete=true
        let remote_depot = json!({
            "market_id": 9001,
            "system_address": 560182888811i64,
            "body_id": 1,
            "station_name": "Test Depot",
            "progress": 0.50,
            "complete": true,
            "failed": false,
            "resources_json": serde_json::from_str::<Value>(&remote_res).unwrap(),
            "updated_at": "2026-12-30T12:05:00Z"
        });
        apply_global_sync_to_sqlite(&conn, &[], &[remote_depot], &[], &[]).unwrap();

        let (prog, comp, res_json): (f64, i64, String) = conn
            .query_row(
                "SELECT progress, complete, resources_json FROM active_depots WHERE market_id = 9001",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert!((prog - 0.65).abs() < 1e-6, "progress must never roll back");
        assert_eq!(comp, 1, "complete flag must latch sticky");
        let parsed: Vec<Value> = serde_json::from_str(&res_json).unwrap();
        assert_eq!(
            parsed
                .iter()
                .find(|v| v.get("name").and_then(Value::as_str) == Some("titanium"))
                .and_then(|v| v.get("provided"))
                .and_then(Value::as_i64),
            Some(450)
        );
    }

    #[test]
    fn stage2_collective_merge_gates_bgs_markets_stations_and_sums_pilot_totals() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let bgs_newer = json!({
            "system_address": 560182888811i64,
            "observed_day": "2026-12-30",
            "system_name": "HIP 88323",
            "controlling_faction": "YKE Technologies",
            "population": 120000,
            "factions_json": [{"name": "YKE Technologies", "influence": 0.62}],
            "conflicts_json": [],
            "journal_timestamp_utc": "2026-12-30T14:00:00Z"
        });
        let bgs_stale = json!({
            "system_address": 560182888811i64,
            "observed_day": "2026-12-30",
            "system_name": "HIP 88323",
            "controlling_faction": "Stale Faction",
            "population": 100,
            "factions_json": [{"name": "Stale Faction", "influence": 0.10}],
            "conflicts_json": [],
            "journal_timestamp_utc": "2026-12-30T12:00:00Z"
        });
        let market = json!({
            "market_id": 3999001,
            "system_name": "HIP 88323",
            "station_name": "Chaviano Relay",
            "station_type": "Coriolis",
            "journal_timestamp_utc": "2026-12-30T14:05:00Z",
            "items_json": [{
                "symbol": "steel",
                "name": "Steel",
                "buyPrice": 4200,
                "sellPrice": 3900,
                "meanPrice": 4100,
                "stock": 5000,
                "demand": 0,
                "stockBracket": 3,
                "demandBracket": 0,
                "producer": true,
                "consumer": false
            }]
        });
        let activities = vec![
            json!({
                "user_id": "uid-dylan",
                "window_key": "all",
                "cmdr_name": "Dylan Duval",
                "colony_tons": 45000,
                "colony_deliveries": 60,
                "mining_refined_tons": 1200,
                "missions_completed": 35,
                "trade_sold_tons": 8000,
                "updated_at": "2026-12-30T14:00:00Z"
            }),
            json!({
                "user_id": "uid-test",
                "window_key": "all",
                "cmdr_name": "Test",
                "colony_tons": 1500,
                "colony_deliveries": 3,
                "mining_refined_tons": 250,
                "missions_completed": 4,
                "trade_sold_tons": 500,
                "updated_at": "2026-12-30T14:05:00Z"
            }),
        ];

        merge_ytec_collective_into_sqlite(&conn, &[bgs_newer], &[market], &[], &activities).unwrap();
        // Stale BGS must not overwrite newer observation
        merge_ytec_collective_into_sqlite(&conn, &[bgs_stale], &[], &[], &[]).unwrap();

        let ctrl: String = conn
            .query_row(
                "SELECT controlling_faction FROM system_bgs_snapshots WHERE system_address = 560182888811 AND day_key = '2026-12-30'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(ctrl, "YKE Technologies");

        let totals = db::load_squadron_collective_totals(&conn, "all");
        assert_eq!(totals.pilot_count, 2);
        assert_eq!(totals.colony_tons, 46500);
        assert_eq!(totals.mining_refined_tons, 1450);
        assert_eq!(totals.missions_completed, 39);
        assert_eq!(totals.trade_sold_tons, 8500);
    }

    #[test]
    fn plan99_sync_digest_ignores_volatile_updated_at_and_detects_real_changes() {
        let a = json!([{
            "user_id": "uid-1",
            "colony_tons": 12000,
            "updated_at": "2027-01-01T10:00:00Z"
        }]);
        let b = json!([{
            "colony_tons": 12000,
            "user_id": "uid-1",
            "updated_at": "2027-01-01T10:05:30Z"
        }]);
        let c = json!([{
            "user_id": "uid-1",
            "colony_tons": 12720,
            "updated_at": "2027-01-01T10:05:30Z"
        }]);
        assert_eq!(compute_sync_digest(&a), compute_sync_digest(&b));
        assert_ne!(compute_sync_digest(&a), compute_sync_digest(&c));
    }

    #[test]
    fn plan99_watermark_query_and_max_iso_advance_cleanly() {
        let base = "https://example.supabase.co/rest/v1/ytec_station_markets?select=*";
        assert_eq!(append_gt_watermark_param(base, "updated_at", None), base);
        let q = append_gt_watermark_param(base, "updated_at", Some("2027-01-01T12:00:00+00:00"));
        assert!(q.contains("&updated_at=gt.2027-01-01T12%3A00%3A00%2B00%3A00"));

        let rows = vec![
            json!({ "updated_at": "2027-01-01T12:05:00Z" }),
            json!({ "updated_at": "2027-01-01T12:15:30Z" }),
            json!({ "updated_at": "2027-01-01T11:59:00Z" }),
        ];
        assert_eq!(
            max_iso_watermark(&rows, "updated_at", Some("2027-01-01T12:00:00Z")).as_deref(),
            Some("2027-01-01T12:15:30Z")
        );
        // Empty delta preserves existing watermark
        assert_eq!(
            max_iso_watermark(&[], "updated_at", Some("2027-01-01T12:15:30Z")).as_deref(),
            Some("2027-01-01T12:15:30Z")
        );
    }
}
