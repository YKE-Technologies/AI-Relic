#[cfg(feature = "ai-core")]
use crate::ai_core::{self, AiCoreStatus, RelicQueryReply};
use crate::auth::{
    discord_ytec::{self, YtecAuthStatus, YtecEmailSignUpResult},
    frontier_capi::{self, FrontierAuthStatus},
};
use crate::crypto::e2ee::{self, E2eeIdentityInfo};
use crate::db::{
    self, CommsMessageRecord, ConstructionPlanItem, HaulerClaimItem, SystemSnapshot, UserProfile,
    UserProfilePatch,
};
use crate::journal::{
    self,
    models::JournalStatus,
    status::{read_status_json_file, LiveTelemetrySnapshot},
};
use crate::sourcing::{
    market_query::{self, CommoditySourceResult},
    system_assets::{self, PublicAssetsSyncSummary},
};
use crate::sync::ytec_client::{self, SyncSummary};
use crate::AppState;
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildCapabilities {
    pub ai_core_compiled: bool,
    pub dev_bridge_compiled: bool,
    pub debug_build: bool,
    pub build_profile: &'static str,
}

#[tauri::command]
pub fn get_build_capabilities() -> BuildCapabilities {
    let ai_core_compiled = cfg!(feature = "ai-core");
    let dev_bridge_compiled = cfg!(any(debug_assertions, feature = "dev-bridge"));
    let debug_build = cfg!(debug_assertions);
    let build_profile = if ai_core_compiled && dev_bridge_compiled {
        "lab"
    } else if dev_bridge_compiled {
        "dev"
    } else {
        "main"
    };
    BuildCapabilities {
        ai_core_compiled,
        dev_bridge_compiled,
        debug_build,
        build_profile,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusBundle {
    pub frontier: FrontierAuthStatus,
    pub ytec: YtecAuthStatus,
    pub last_global_sync_at: Option<String>,
}

#[tauri::command]
pub fn get_system_snapshot(
    state: State<'_, AppState>,
    layer: Option<String>,
) -> Result<SystemSnapshot, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::load_system_snapshot(&conn, layer)
}

#[tauri::command]
pub fn get_active_profile(state: State<'_, AppState>) -> Result<UserProfile, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let pilot = db::load_pilot_state(&conn)?;
    let session = discord_ytec::load_session();
    db::resolve_active_profile(&conn, session.as_ref(), &pilot)
}

#[tauri::command]
pub async fn update_user_profile(
    state: State<'_, AppState>,
    patch: UserProfilePatch,
) -> Result<UserProfile, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let updated = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::update_user_profile(&conn, session.as_ref(), patch)?
    };
    if let Some(ref s) = session {
        let _ = discord_ytec::push_user_profile_to_supabase(s, &updated).await;
    }
    Ok(updated)
}

#[tauri::command]
pub fn set_active_layer(state: State<'_, AppState>, layer: String) -> Result<String, String> {
    if layer != "local" && layer != "global" {
        return Err("Invalid layer: expected 'local' or 'global'".to_string());
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_setting_str(&conn, "active_layer", &layer)?;
    Ok(layer)
}

#[tauri::command]
pub fn set_local_only_mode(state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_setting_bool(&conn, "local_only_mode", enabled)?;
    Ok(enabled)
}

#[tauri::command]
pub fn get_journal_status(state: State<'_, AppState>) -> Result<JournalStatus, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let rt = state
        .journal
        .lock()
        .map_err(|_| "Journal state lock poisoned".to_string())?;
    Ok(journal::build_status(&conn, &rt))
}

#[tauri::command]
pub async fn import_local_journals(
    app: AppHandle,
    full_reset: Option<bool>,
) -> Result<JournalStatus, String> {
    let app_bg = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_bg.state::<AppState>();
        let report = {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            if full_reset.unwrap_or(false) {
                db::reset_journal_replay_state(&conn)?;
            }
            let dir = journal::resolve_journal_dir(&conn);
            journal::parser::ingest_directory(&conn, &dir)?
        };

        if report.journal_changed || report.lines_processed > 0 {
            if let Ok(mut rt) = state.journal.lock() {
                rt.last_event_at = Some(Utc::now().to_rfc3339());
                rt.last_error = None;
            }
            journal::emit_ingest_events(&app_bg, &report);
        }

        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let rt = state
            .journal
            .lock()
            .map_err(|_| "Journal state lock poisoned".to_string())?;
        Ok(journal::build_status(&conn, &rt))
    })
    .await
    .map_err(|e| format!("import_local_journals task failed: {e}"))?
}

#[tauri::command]
pub fn set_journal_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<JournalStatus, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_setting_str(&conn, "ed_journal_path", path.trim())?;
        db::reset_journal_replay_state(&conn)?;
    }

    journal::start_watcher(app);

    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let rt = state
        .journal
        .lock()
        .map_err(|_| "Journal state lock poisoned".to_string())?;
    Ok(journal::build_status(&conn, &rt))
}

/// Live docked-station state plus buyable commodities at that station (Market.json matched
/// by MarketID, falling back to the locally cached snapshot for that station).
#[tauri::command]
pub fn get_docked_station_market(
    state: State<'_, AppState>,
) -> Result<crate::journal::docked_market::DockedStationMarket, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let dir = journal::resolve_journal_dir(&conn);
    crate::journal::docked_market::resolve_docked_station_market(&conn, &dir)
}

// --- Phase 4: Construction Planner & Read-Only Sourcing ---

#[tauri::command]
pub fn get_trailblazers_catalog() -> Result<Value, String> {
    let raw = db::load_trailblazers_catalog_json();
    serde_json::from_str(&raw).map_err(|e| format!("parse trailblazers catalog: {e}"))
}

#[tauri::command]
pub async fn upsert_plan_item(
    state: State<'_, AppState>,
    mut item: ConstructionPlanItem,
    link_market_id: Option<i64>,
) -> Result<ConstructionPlanItem, String> {
    item.updated_at = Utc::now().to_rfc3339();
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        if item.layer == "global" {
            db::require_online_mode(&conn)?;
        }
        db::is_local_only_mode(&conn)
    };
    let session = if local_only {
        None
    } else {
        discord_ytec::ensure_fresh_session().await
    };
    let (profile, active_sys) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        (
            db::resolve_active_profile(&conn, session.as_ref(), &pilot)?,
            db::get_active_system_address(&conn),
        )
    };
    if item.owner_user_id.is_none() {
        item.owner_user_id = Some(profile.user_id.clone());
    }
    if item.updated_by.is_none() {
        item.updated_by = Some(profile.cmdr_name.clone());
    }
    if item.layer == "global" {
        if let Some(ref s) = session {
            let payload = serde_json::json!({
                "id": item.id,
                "system_address": active_sys,
                "body_id": item.body_id,
                "slot_kind": item.slot_kind,
                "slot_index": item.slot_index,
                "facility_key": item.facility_key,
                "custom_name": item.custom_name,
                "status": item.status,
                "priority": item.priority,
                "notes": item.notes,
                "owner_user_id": s.user_id,
                "updated_by": s.cmdr_name.clone().or(item.updated_by.clone()),
                "updated_at": item.updated_at,
            });
            ytec_client::push_architect_plan_item(s, &payload).await?;
        }
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::upsert_construction_plan(&conn, &item)?;
    if let Some(mid) = link_market_id {
        let _ = db::link_depot_to_plan_if_unlinked(&conn, mid, &item.id);
    }
    let _ = db::auto_link_unlinked_depots_on_body(&conn, active_sys, item.body_id);
    Ok(item)
}

#[tauri::command]
pub fn set_depot_plan_link(
    state: State<'_, AppState>,
    market_id: i64,
    plan_id: Option<String>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    match plan_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(pid) => db::link_depot_to_plan(&conn, market_id, pid),
        None => db::unlink_depot_plan(&conn, market_id),
    }
}

#[tauri::command]
pub async fn delete_plan_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let (layer, local_only): (Option<String>, bool) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let layer: Option<String> = conn
            .query_row(
                "SELECT layer FROM construction_plans WHERE id = ?1",
                rusqlite::params![id],
                |r| r.get(0),
            )
            .ok();
        if layer.as_deref() == Some("global") {
            db::require_online_mode(&conn)?;
        }
        (layer, db::is_local_only_mode(&conn))
    };
    if !local_only && layer.as_deref() == Some("global") {
        if let Some(session) = discord_ytec::ensure_fresh_session().await {
            ytec_client::delete_architect_plan_item(&session, &id).await?;
        }
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_construction_plan(&conn, &id)?;
    let _ = db::clear_depot_links_for_plan(&conn, &id);
    Ok(())
}

#[tauri::command]
pub fn update_body_slots(
    state: State<'_, AppState>,
    body_id: i64,
    orbital_slots: Option<i64>,
    surface_slots: Option<i64>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::update_body_slot_counts(&conn, body_id, orbital_slots, surface_slots)
}

#[tauri::command]
pub fn set_depot_build_type(
    state: State<'_, AppState>,
    market_id: i64,
    build_type: Option<String>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_depot_build_type(&conn, market_id, build_type.as_deref())
}

#[tauri::command]
pub fn bind_station_to_body(
    state: State<'_, AppState>,
    market_id: i64,
    body_id: Option<i64>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::bind_station_to_body(&conn, market_id, body_id)
}

#[tauri::command]
pub fn bind_signal_to_body(
    state: State<'_, AppState>,
    signal_key: String,
    body_id: Option<i64>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::bind_signal_to_body(&conn, &signal_key, body_id)
}

#[tauri::command]
pub async fn sync_hip_88323_public_assets(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PublicAssetsSyncSummary, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };

    let (records, spansh_stations, ardent_stations, warnings) =
        system_assets::fetch_hip_88323_public_assets(local_only).await?;
    let synced_at = Utc::now().to_rfc3339();

    let (stations_upserted, bodies_matched) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        system_assets::persist_public_station_records(&conn, &records, &synced_at)?
    };

    let _ = app.emit("journal://updated", &synced_at);

    Ok(PublicAssetsSyncSummary {
        spansh_stations,
        ardent_stations,
        stations_upserted,
        bodies_matched,
        synced_at,
        warnings,
    })
}

#[tauri::command]
pub async fn claim_hauling_task(
    state: State<'_, AppState>,
    depot_market_id: i64,
    commodity_symbol: String,
    tons: i64,
) -> Result<HaulerClaimItem, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    let session = if local_only {
        None
    } else {
        discord_ytec::ensure_fresh_session().await
    };
    let claim = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        let effective_tons = if tons > 0 {
            tons
        } else {
            profile.ship_cargo_capacity
        };
        let now = Utc::now();
        let claim = HaulerClaimItem {
            claim_id: format!("claim-{}-{}", now.timestamp_millis(), depot_market_id),
            depot_market_id,
            commodity_symbol: crate::journal::models::normalize_commodity_symbol(&commodity_symbol),
            cmdr_name: profile.cmdr_name,
            owner_user_id: Some(profile.user_id),
            claimed_tons: effective_tons,
            expires_at: (now + chrono::Duration::hours(4)).to_rfc3339(),
            created_at: now.to_rfc3339(),
        };
        db::insert_hauler_claim(&conn, &claim)?;
        claim
    };
    if let Some(ref s) = session {
        let _ = ytec_client::push_hauler_claim(s, &claim).await;
    }
    Ok(claim)
}

#[tauri::command]
pub async fn release_hauling_task(
    state: State<'_, AppState>,
    claim_id: String,
) -> Result<(), String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if !local_only {
        if let Some(session) = discord_ytec::ensure_fresh_session().await {
            let _ = ytec_client::delete_hauler_claim_remote(&session, &claim_id).await;
        }
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_hauler_claim(&conn, &claim_id)
}

#[tauri::command]
pub async fn query_commodity_sources(
    state: State<'_, AppState>,
    commodity: String,
    min_supply: i64,
    pad_size: String,
    max_ly: f64,
) -> Result<Vec<CommoditySourceResult>, String> {
    let (local_only, ref_coords) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let active_sys = db::get_active_system_address(&conn);
        let coords = db::get_managed_system(&conn, active_sys)
            .ok()
            .flatten()
            .map(|m| m.star_pos_ly)
            .unwrap_or(market_query::HIP_88323_COORDS);
        (local_only, coords)
    };
    market_query::query_spansh_commodity_sources(
        &commodity,
        min_supply,
        &pad_size,
        max_ly,
        local_only,
        ref_coords,
    )
    .await
}

#[tauri::command]
pub async fn query_multi_commodity_sources(
    state: State<'_, AppState>,
    items: Vec<market_query::MultiCommodityQueryItem>,
    pad_size: String,
    max_ly: f64,
    max_age_hours: Option<i64>,
    exclude_carriers: bool,
    reference_system: Option<String>,
) -> Result<Vec<market_query::MultiCommoditySourceResult>, String> {
    let (local_only, ref_coords) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let override_coords = reference_system
            .as_deref()
            .and_then(|name| db::lookup_system_coords_by_name(&conn, name));
        let active_sys = db::get_active_system_address(&conn);
        let coords = override_coords
            .or_else(|| {
                db::get_managed_system(&conn, active_sys)
                    .ok()
                    .flatten()
                    .map(|m| m.star_pos_ly)
            })
            .unwrap_or(market_query::HIP_88323_COORDS);
        (local_only, coords)
    };
    market_query::query_spansh_multi_commodity_sources(
        &items,
        &pad_size,
        max_ly,
        max_age_hours,
        exclude_carriers,
        local_only,
        ref_coords,
    )
    .await
}

// --- Phase 5 & 6: Frontier cAPI PKCE & Private YTEC Discord Sync ---

#[tauri::command]
pub fn get_auth_status(state: State<'_, AppState>) -> Result<AuthStatusBundle, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;

    let capi_client_id = db::get_setting_str(&conn, "frontier_capi_client_id")
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let last_capi_str = db::get_setting_str(&conn, "last_capi_refresh_at");
    let last_capi_ts = frontier_capi::parse_rfc3339_ts(last_capi_str.as_deref());
    let now = Utc::now().timestamp();

    let next_manual = match frontier_capi::check_cooldown(last_capi_ts, now, true) {
        Ok(()) => 0,
        Err(wait) => wait,
    };
    let next_auto = match frontier_capi::check_cooldown(last_capi_ts, now, false) {
        Ok(()) => 0,
        Err(wait) => wait,
    };

    let frontier = FrontierAuthStatus {
        linked: frontier_capi::load_tokens().is_some(),
        client_id_configured: capi_client_id,
        last_refresh_at: last_capi_str,
        next_allowed_manual_secs: next_manual,
        next_allowed_auto_secs: next_auto,
    };

    let sb_url = db::get_setting_str(&conn, "ytec_supabase_url");
    let sb_anon = db::get_setting_str(&conn, "ytec_supabase_anon_key");
    let configured = sb_url.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
        && sb_anon.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let session = discord_ytec::load_session();

    let ytec = YtecAuthStatus {
        signed_in: session.is_some(),
        configured,
        approved: session.as_ref().map(|s| s.approved).unwrap_or(false),
        role: session
            .as_ref()
            .map(|s| s.role.clone())
            .unwrap_or_else(|| "guest".to_string()),
        cmdr_name: session.as_ref().and_then(|s| s.cmdr_name.clone()),
        discord_handle: session.as_ref().and_then(|s| s.discord_handle.clone()),
        supabase_url: sb_url,
    };

    let last_global_sync_at = db::get_setting_str(&conn, "last_global_sync_at");
    Ok(AuthStatusBundle {
        frontier,
        ytec,
        last_global_sync_at,
    })
}

#[tauri::command]
pub fn set_frontier_client_id(state: State<'_, AppState>, client_id: String) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_setting_str(&conn, "frontier_capi_client_id", client_id.trim())
}

#[tauri::command]
pub async fn link_frontier_capi(state: State<'_, AppState>) -> Result<(), String> {
    let client_id = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_str(&conn, "frontier_capi_client_id").unwrap_or_default()
    };
    frontier_capi::run_pkce_login(&client_id).await?;
    Ok(())
}

#[tauri::command]
pub fn unlink_frontier_capi() -> Result<(), String> {
    frontier_capi::unlink_frontier()
}

#[tauri::command]
pub async fn refresh_frontier_carrier(
    app: AppHandle,
    state: State<'_, AppState>,
    manual: bool,
) -> Result<(), String> {
    let (last_ts, owner_cmdr) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
        let last_str = db::get_setting_str(&conn, "last_capi_refresh_at");
        let pilot = db::load_pilot_state(&conn)?;
        (
            frontier_capi::parse_rfc3339_ts(last_str.as_deref()),
            pilot.cmdr_name,
        )
    };

    let payload = frontier_capi::fetch_fleetcarrier_capi(last_ts, manual).await?;
    let now = Utc::now().to_rfc3339();
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        frontier_capi::persist_capi_carrier(&conn, &payload, owner_cmdr.as_deref())?;
        db::set_setting_str(&conn, "last_capi_refresh_at", &now)?;
    }
    let _ = app.emit("carrier://updated", &now);
    Ok(())
}

#[tauri::command]
pub fn set_ytec_supabase_config(
    state: State<'_, AppState>,
    supabase_url: String,
    anon_key: String,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_setting_str(&conn, "ytec_supabase_url", supabase_url.trim())?;
    db::set_setting_str(&conn, "ytec_supabase_anon_key", anon_key.trim())?;
    Ok(())
}

fn load_ytec_supabase_config(state: &State<'_, AppState>) -> Result<(String, String), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    Ok((
        db::get_setting_str(&conn, "ytec_supabase_url").unwrap_or_default(),
        db::get_setting_str(&conn, "ytec_supabase_anon_key").unwrap_or_default(),
    ))
}

#[tauri::command]
pub async fn sign_in_discord_ytec(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<YtecAuthStatus, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let session = discord_ytec::run_discord_oauth_login(&url, &anon).await?;
    sync_ai_core_to_active_account(&app, &state);
    Ok(session.to_auth_status())
}

#[tauri::command]
pub async fn sign_in_email_ytec(
    app: AppHandle,
    state: State<'_, AppState>,
    email: String,
    password: String,
) -> Result<YtecAuthStatus, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let session =
        discord_ytec::sign_in_with_email_password(&url, &anon, &email, &password).await?;
    sync_ai_core_to_active_account(&app, &state);
    Ok(session.to_auth_status())
}

#[tauri::command]
pub async fn sign_up_email_ytec(
    app: AppHandle,
    state: State<'_, AppState>,
    email: String,
    password: String,
    cmdr_name: Option<String>,
) -> Result<YtecEmailSignUpResult, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let result = discord_ytec::sign_up_with_email_password(
        &url,
        &anon,
        &email,
        &password,
        cmdr_name.as_deref(),
    )
    .await?;
    if result.status == "signed_in" {
        sync_ai_core_to_active_account(&app, &state);
    }
    Ok(result)
}

#[tauri::command]
pub async fn reset_password_ytec(
    state: State<'_, AppState>,
    email: String,
) -> Result<String, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    discord_ytec::send_password_reset_email(&url, &anon, &email).await
}

#[tauri::command]
pub async fn verify_email_signup_ytec(
    app: AppHandle,
    state: State<'_, AppState>,
    email: String,
    code_or_link: String,
) -> Result<YtecEmailSignUpResult, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let result =
        discord_ytec::verify_email_signup_code(&url, &anon, &email, &code_or_link).await?;
    if result.status == "signed_in" {
        sync_ai_core_to_active_account(&app, &state);
    }
    Ok(result)
}

#[tauri::command]
pub async fn complete_password_reset_ytec(
    state: State<'_, AppState>,
    email: String,
    code_or_link: String,
    new_password: String,
) -> Result<String, String> {
    let (url, anon) = load_ytec_supabase_config(&state)?;
    discord_ytec::complete_password_recovery_with_code(
        &url,
        &anon,
        &email,
        &code_or_link,
        &new_password,
    )
    .await
}

#[tauri::command]
pub async fn update_ytec_password(new_password: String) -> Result<String, String> {
    discord_ytec::update_account_password(&new_password).await
}

#[tauri::command]
pub fn sign_out_ytec(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    discord_ytec::sign_out()?;
    sync_ai_core_to_active_account(&app, &state);
    Ok(())
}

#[tauri::command]
pub async fn sync_global_state(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncSummary, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in with Discord (YTEC) before syncing Global HIP 88323 state.".to_string())?;

    // Plan 75 M75.3: push queued global plan 'built' status transitions BEFORE pulling plans
    let pending_plan_ids = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::load_pending_plan_status_pushes(&conn)
    };
    for pid in pending_plan_ids {
        let plan_row = {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            db::load_construction_plan_row_with_system(&conn, &pid)?
        };
        let Some((sys_addr, plan)) = plan_row else {
            if let Ok(conn) = state.db.lock() {
                let _ = db::remove_pending_plan_status_push(&conn, &pid);
            }
            continue;
        };
        if plan.layer != "global" {
            if let Ok(conn) = state.db.lock() {
                let _ = db::remove_pending_plan_status_push(&conn, &pid);
            }
            continue;
        }
        let payload = serde_json::json!({
            "id": plan.id,
            "system_address": sys_addr,
            "body_id": plan.body_id,
            "slot_kind": plan.slot_kind,
            "slot_index": plan.slot_index,
            "facility_key": plan.facility_key,
            "custom_name": plan.custom_name,
            "status": plan.status,
            "priority": plan.priority,
            "notes": plan.notes,
            "owner_user_id": plan.owner_user_id.as_deref().unwrap_or(&session.user_id),
            "updated_by": session.cmdr_name.clone().or(plan.updated_by.clone()),
            "updated_at": plan.updated_at,
        });
        match ytec_client::push_architect_plan_item(&session, &payload).await {
            Ok(()) => {
                if let Ok(conn) = state.db.lock() {
                    let _ = db::remove_pending_plan_status_push(&conn, &pid);
                }
            }
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "sync.ytec",
                    &format!("Deferred global plan status push for '{pid}' (kept pending): {err}"),
                );
            }
        }
    }

    let (managed_names, depots, depot_link_meta, carriers) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let managed_names: Vec<String> = db::list_managed_systems(&conn)
            .unwrap_or_default()
            .into_iter()
            .map(|m| m.name)
            .collect();
        (
            managed_names,
            db::load_all_active_depots_with_system(&conn)?,
            db::load_depot_link_sync_meta(&conn)?,
            db::load_fleet_carriers(&conn)?,
        )
    };

    let (plans, g_depots, g_carriers, g_claims) = ytec_client::sync_global_ytec(
        &session,
        &managed_names,
        &depots,
        &depot_link_meta,
        &carriers,
    )
    .await?;
    // Plan 54 (D1 & D2): retry any pending remote comms deletes and pending E2EE channel-key
    // re-wraps BEFORE fetching and merging remote state so neither can resurrect or overwrite.
    retry_pending_comms_deletes(&state, &session).await;
    retry_pending_channel_key_rewrap(&state, &session).await;

    let (g_regions, g_managed, g_squadron, g_profiles, g_channel_keys, g_comms, g_roleplay) = tokio::join!(
        ytec_client::pull_colony_regions(&session),
        ytec_client::pull_managed_systems(&session),
        ytec_client::pull_squadron_registry(&session),
        ytec_client::fetch_ytec_roster_profiles(&session),
        ytec_client::fetch_channel_key_envelopes(&session),
        ytec_client::fetch_comms_messages(&session),
        ytec_client::pull_squadron_roleplay_tables(&session),
    );
    let current_pubkey = e2ee::load_or_create_identity()
        .ok()
        .map(|(_, info)| info.public_key_b64);

    let (summary, local_initiatives_for_push, cmdr_for_push) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let s = ytec_client::apply_global_sync_to_sqlite(
            &conn, &plans, &g_depots, &g_carriers, &g_claims,
        )?;
        let _ = ytec_client::merge_colony_regions_into_sqlite(&conn, &g_regions);
        let _ = ytec_client::merge_managed_systems_into_sqlite(&conn, &g_managed);
        if let Ok(Some((sq, facs))) = g_squadron {
            let _ = db::save_squadron_profile(&conn, &sq);
            for f in &facs {
                let _ = db::upsert_squadron_faction(&conn, f);
            }
        }
        let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &g_profiles);
        match g_channel_keys {
            Ok(ref keys) => {
                let _ = ytec_client::merge_channel_key_envelopes_into_sqlite_with_identity(
                    &conn,
                    keys,
                    current_pubkey.as_deref(),
                );
            }
            Err(ref err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "e2ee.sync",
                    &format!("Skipping channel key merge because remote fetch failed: {err}"),
                );
            }
        }
        let _ = ytec_client::merge_comms_messages_into_sqlite(&conn, &g_comms);
        let _ = db::merge_remote_roleplay_into_sqlite(
            &conn,
            &session.user_id,
            &g_roleplay.0,
            &g_roleplay.1,
            &g_roleplay.2,
            &g_roleplay.3,
            &g_roleplay.4,
        );
        let inits = db::list_squadron_initiatives(&conn).unwrap_or_default();
        let cmdr = session
            .cmdr_name
            .clone()
            .unwrap_or_else(|| "Commander".to_string());
        (s, inits, cmdr)
    };

    // Plan 88 M88.3: publish own auto-attributed progress for synced active initiatives
    for init in &local_initiatives_for_push {
        if init.synced && init.status == "active" && init.auto_progress > 0 {
            let _ = ytec_client::push_initiative_contribution_remote(
                &session,
                &init.id,
                &cmdr_for_push,
                init.auto_progress,
            )
            .await;
        }
    }

    let _ = app.emit("sync://status", &summary);
    Ok(summary)
}

// --- Phase 7: Opt-In Local AI Relic Core (Strictly OFF by default, per-account persistent) ---

#[cfg(feature = "ai-core")]
fn resolve_active_account_and_prefs(
    state: &State<'_, AppState>,
) -> Result<(String, db::AccountAiCorePrefs), String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let pilot = db::load_pilot_state(&conn)?;
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
    let prefs = db::load_account_ai_core_prefs(&conn, &profile.user_id);
    Ok((profile.user_id, prefs))
}

fn sync_ai_core_to_active_account(app: &AppHandle, state: &State<'_, AppState>) {
    #[cfg(feature = "ai-core")]
    {
        if let Ok((user_id, prefs)) = resolve_active_account_and_prefs(state) {
            if let Ok(conn) = state.db.lock() {
                let budget = db::load_account_ai_budget_prefs(&conn, &user_id);
                drop(conn);
                if let Ok(mut ai) = state.ai_core.lock() {
                    ai.apply_account_prefs(&user_id, &prefs);
                    ai.apply_budget_prefs(budget);
                    let need_start = ai.should_autostart();
                    let status = ai.status();
                    drop(ai);
                    let _ = app.emit("ai-core://status", &status);
                    if need_start {
                        crate::spawn_ai_core_autostart(app.clone());
                    }
                }
            }
        }
    }
    #[cfg(any(debug_assertions, feature = "dev-bridge"))]
    {
        // Plan 53 M53.1 / Plan 86 M86.1: re-evaluate per-account Local Control Bridge on active-account switch
        crate::control_bridge::spawn_sync_control_bridge_to_active_account(app.clone());
    }
    let _ = (app, state);
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_ai_core_status(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AiCoreStatus, String> {
    let (user_id, prefs) = resolve_active_account_and_prefs(&state)?;
    let (status, should_autostart) = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if ai.account_user_id != user_id
            || ai.enabled != prefs.enabled
            || ai.compute_mode != prefs.compute_mode
        {
            ai.apply_account_prefs(&user_id, &prefs);
            if let Ok(conn) = state.db.lock() {
                ai.apply_budget_prefs(db::load_account_ai_budget_prefs(&conn, &user_id));
            }
        }
        let need_start = ai.should_autostart();
        (ai.status(), need_start)
    };
    if should_autostart {
        crate::spawn_ai_core_autostart(app);
    }
    Ok(status)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn set_ai_core_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    compute_mode: Option<String>,
) -> Result<AiCoreStatus, String> {
    let (user_id, prefs) = {
        let session = discord_ytec::load_session();
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        let saved = db::save_account_ai_core_enabled(
            &conn,
            &profile.user_id,
            enabled,
            compute_mode.as_deref(),
        )?;
        (profile.user_id, saved)
    };
    let (status, should_autostart) = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.last_error = None;
        ai.manually_stopped = false;
        ai.apply_account_prefs(&user_id, &prefs);
        let need_start = ai.should_autostart();
        (ai.status(), need_start)
    };
    let _ = app.emit("ai-core://status", &status);
    if should_autostart {
        crate::spawn_ai_core_autostart(app);
    }
    Ok(status)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub async fn start_ai_core_verified(
    app: AppHandle,
    state: State<'_, AppState>,
    binary_sha256: String,
    model_sha256: String,
) -> Result<AiCoreStatus, String> {
    // Plan 54 (D4): check opt-in and snapshot compute_mode briefly, then release the lock
    // before SHA-256 hashing the 2.55 GB GGUF model on a blocking worker thread.
    let compute_mode = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if !ai.enabled {
            return Err(
                "AI Relic Core is OFF by default. Explicitly opt in before starting.".to_string(),
            );
        }
        ai.manually_stopped = false;
        ai.starting = true;
        let st = ai.status();
        let mode = ai.compute_mode.clone();
        drop(ai);
        let _ = app.emit("ai-core://status", &st);
        mode
    };

    let mode_for_worker = compute_mode.clone();
    let bin_sha = binary_sha256.clone();
    let mod_sha = model_sha256.clone();
    let spawned = tauri::async_runtime::spawn_blocking(move || {
        crate::ai_core::verify_and_spawn_sidecar_unlocked(&mode_for_worker, &bin_sha, &mod_sha)
    })
    .await
    .map_err(|e| format!("AI core start task failed: {e}"))?;

    let status = match spawned {
        Ok((child, port, token, effective_mode, reason)) => {
            let mut ai = state
                .ai_core
                .lock()
                .map_err(|_| "AI core lock poisoned".to_string())?;
            if !ai.enabled || ai.manually_stopped {
                let mut discarded = child;
                let _ = discarded.kill();
                let _ = discarded.wait();
                ai.stop_sidecar();
                ai.starting = false;
                let st = ai.status();
                drop(ai);
                let _ = app.emit("ai-core://status", &st);
                return Err("AI Relic Core was stopped or disabled while starting.".to_string());
            }
            ai.binary_verified = true;
            ai.model_verified = true;
            ai.stop_sidecar();
            ai.effective_compute_mode = Some(effective_mode);
            ai.compute_decision_reason = Some(reason);
            ai.idle_unloaded = false;
            ai.touch_activity();
            ai.set_sidecar_child(child);
            ai.port = Some(port);
            ai.bearer_token = Some(token);
            ai.starting = false;
            ai.manually_stopped = false;
            ai.running_compute_mode = Some(compute_mode);
            ai.pinned_binary_sha256 = binary_sha256.trim().to_ascii_lowercase();
            ai.pinned_model_sha256 = model_sha256.trim().to_ascii_lowercase();
            ai.last_error = None;
            ai.status()
        }
        Err(err) => {
            if let Ok(mut ai) = state.ai_core.lock() {
                ai.starting = false;
                ai.last_error = Some(err.clone());
                let st = ai.status();
                drop(ai);
                let _ = app.emit("ai-core://status", &st);
            }
            return Err(err);
        }
    };

    if let Ok((user_id, _)) = resolve_active_account_and_prefs(&state) {
        if let Ok(conn) = state.db.lock() {
            let _ = db::save_account_ai_core_shas(&conn, &user_id, &binary_sha256, &model_sha256);
        }
    }
    let _ = app.emit("ai-core://status", &status);
    Ok(status)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn stop_ai_core(app: AppHandle, state: State<'_, AppState>) -> Result<AiCoreStatus, String> {
    let status = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.stop_sidecar();
        ai.starting = false;
        ai.manually_stopped = true;
        // Plan 29: a manual Stop is distinct from an idle unload and cancels any pending reply.
        ai.idle_unloaded = false;
        ai.cancel_queries();
        ai.status()
    };
    let _ = app.emit("ai-core://status", &status);
    Ok(status)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn execute_relic_tool_check(tool_name: String) -> Result<bool, String> {
    ai_core::validate_relic_tool_call(&tool_name)?;
    Ok(true)
}

/// Plan 28 — read-only search_lore tool backend. Reads the local lore vault
/// (relic-lore-v1.sqlite, opened read-only by query_vault_prompt_block) and returns the
/// formatted lore block, or None when the vault is absent or nothing matches.
/// Refuses while Nadir is disabled so Zero-AI Mode performs no AI-side work.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn search_lore_vault(
    state: State<'_, AppState>,
    query: String,
) -> Result<Option<String>, String> {
    let enabled = {
        let ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.enabled
    };
    if !enabled {
        return Err("Nadir is disabled; lore search is unavailable in Zero-AI Mode.".to_string());
    }
    let q = query.trim();
    if q.is_empty() {
        return Ok(None);
    }
    let q: String = q.chars().take(400).collect();
    Ok(ai_core::lore_vault::query_vault_prompt_block(
        &ai_core::default_vault_path(),
        &q,
        4,
        2,
        900,
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub async fn download_ai_core_asset(
    state: State<'_, AppState>,
    url: String,
    expected_sha256: String,
    kind: String,
) -> Result<AiCoreStatus, String> {
    let enabled = {
        let ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.enabled
    };
    ai_core::download_verified_asset(enabled, &url, &expected_sha256, &kind).await?;
    let ai = state
        .ai_core
        .lock()
        .map_err(|_| "AI core lock poisoned".to_string())?;
    Ok(ai.status())
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub async fn query_ai_core(
    app: AppHandle,
    state: State<'_, AppState>,
    prompt: String,
    system_context: String,
    history: Option<Vec<ai_core::RelicHistoryMessage>>,
) -> Result<RelicQueryReply, String> {
    run_ai_core_query(
        app,
        state,
        prompt,
        system_context,
        None,
        None,
        history.unwrap_or_default(),
    )
    .await
}

/// Plan 25 M25.3 — one tool-result feedback round-trip. Appends a labeled [TOOL_RESULT <name>]
/// block and asks Nadir for the final grounded answer. Shares Plan 29 cancellation, idle-restart,
/// and Zero-AI guards with query_ai_core. since_cancel_epoch is the cancelEpoch returned by the
/// first pass; if Cancel (or Stop / disable) bumped the epoch since then, the follow-up is refused.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub async fn query_ai_core_with_tool_result(
    app: AppHandle,
    state: State<'_, AppState>,
    prompt: String,
    system_context: String,
    tool_name: String,
    tool_result: String,
    since_cancel_epoch: Option<u64>,
    history: Option<Vec<ai_core::RelicHistoryMessage>>,
) -> Result<RelicQueryReply, String> {
    ai_core::validate_relic_tool_call(tool_name.trim())?;
    run_ai_core_query(
        app,
        state,
        prompt,
        system_context,
        Some((tool_name.trim().to_string(), tool_result)),
        since_cancel_epoch,
        history.unwrap_or_default(),
    )
    .await
}

#[cfg(feature = "ai-core")]
async fn run_ai_core_query(
    app: AppHandle,
    state: State<'_, AppState>,
    prompt: String,
    system_context: String,
    tool_feedback: Option<(String, String)>,
    since_cancel_epoch: Option<u64>,
    history: Vec<ai_core::RelicHistoryMessage>,
) -> Result<RelicQueryReply, String> {
    enum QueryTarget {
        Ready(u16, String),
        RestartIdle {
            compute_mode: String,
            bin_sha: String,
            mod_sha: String,
        },
    }

    let (target, cancel_rx, start_epoch) = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if !ai.enabled {
            return Err("AI Relic Core is OFF by default.".to_string());
        }
        let cancel_rx = ai.query_cancel_receiver();
        let start_epoch = *cancel_rx.borrow();
        if let Some(since) = since_cancel_epoch {
            if since != start_epoch {
                return Err(ai_core::resource_budget::QUERY_CANCELLED_MESSAGE.to_string());
            }
        }
        if ai.child.is_some() {
            let port = ai
                .port
                .ok_or_else(|| "Local llama-server sidecar is not running.".to_string())?;
            let token = ai
                .bearer_token
                .clone()
                .ok_or_else(|| "Missing local sidecar session token.".to_string())?;
            ai.touch_activity();
            (QueryTarget::Ready(port, token), cancel_rx, start_epoch)
        } else if ai.can_restart_after_idle_unload() {
            // Plan 29 M29.2: transparent restart through the existing checksum-verified path.
            ai.starting = true;
            (
                QueryTarget::RestartIdle {
                    compute_mode: ai.compute_mode.clone(),
                    bin_sha: ai.pinned_binary_sha256.clone(),
                    mod_sha: ai.pinned_model_sha256.clone(),
                },
                cancel_rx,
                start_epoch,
            )
        } else if ai.starting {
            return Err(
                "Local llama-server sidecar is verifying SHA-256 checksums and loading Nadir weights."
                    .to_string(),
            );
        } else {
            return Err("Local llama-server sidecar is not running.".to_string());
        }
    };

    let (port, token) = match target {
        QueryTarget::Ready(port, token) => (port, token),
        QueryTarget::RestartIdle {
            compute_mode,
            bin_sha,
            mod_sha,
        } => {
            let starting_status = {
                let ai = state
                    .ai_core
                    .lock()
                    .map_err(|_| "AI core lock poisoned".to_string())?;
                ai.status()
            };
            let _ = app.emit("ai-core://status", &starting_status);
            let spawned = tauri::async_runtime::spawn_blocking(move || {
                ai_core::verify_and_spawn_sidecar_unlocked(&compute_mode, &bin_sha, &mod_sha)
                    .map(|(child, port, token, effective, reason)| {
                        (child, port, token, effective, reason, compute_mode)
                    })
            })
            .await
            .map_err(|e| {
                if let Ok(mut ai) = state.ai_core.lock() {
                    ai.starting = false;
                }
                format!("idle restart task failed: {e}")
            })?;

            let mut ai = state
                .ai_core
                .lock()
                .map_err(|_| "AI core lock poisoned".to_string())?;
            match spawned {
                Ok((child, port, token, effective, reason, compute_mode)) => {
                    // Zero-AI guard: never attach a sidecar that finished loading after Nadir was
                    // turned off or the commander pressed Stop meanwhile.
                    if !ai.enabled || ai.manually_stopped {
                        let mut discarded = child;
                        let _ = discarded.kill();
                        let _ = discarded.wait();
                        ai.starting = false;
                        return Err("AI Relic Core is OFF by default.".to_string());
                    }
                    ai.stop_sidecar();
                    ai.set_sidecar_child(child);
                    ai.port = Some(port);
                    ai.bearer_token = Some(token.clone());
                    ai.binary_verified = true;
                    ai.model_verified = true;
                    ai.running_compute_mode = Some(compute_mode);
                    ai.effective_compute_mode = Some(effective);
                    ai.compute_decision_reason = Some(reason);
                    ai.idle_unloaded = false;
                    ai.starting = false;
                    ai.last_error = None;
                    ai.touch_activity();
                    let status = ai.status();
                    drop(ai);
                    let _ = app.emit("ai-core://status", &status);
                    (port, token)
                }
                Err(err) => {
                    ai.starting = false;
                    ai.last_error = Some(err.clone());
                    let status = ai.status();
                    drop(ai);
                    let _ = app.emit("ai-core://status", &status);
                    return Err(err);
                }
            }
        }
    };

    {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if !ai.enabled {
            return Err("AI Relic Core is OFF by default.".to_string());
        }
        ai.in_flight_queries = ai.in_flight_queries.saturating_add(1);
        ai.touch_activity();
    }

    // Plan 25: a Cancel during an idle restart (before this pass subscribed... subscribed at start)
    // is still observed because cancel_rx was subscribed before the restart.
    let cancelled_meanwhile = since_cancel_epoch
        .map(|since| *cancel_rx.borrow() != since)
        .unwrap_or(false);

    let mut result = if cancelled_meanwhile {
        Err(ai_core::resource_budget::QUERY_CANCELLED_MESSAGE.to_string())
    } else {
        match tool_feedback.as_ref() {
            Some((tool_name, tool_result)) => {
                ai_core::query_running_sidecar_with_tool_result_and_history_cancellable(
                    port,
                    &token,
                    &prompt,
                    &system_context,
                    tool_name,
                    tool_result,
                    cancel_rx,
                    &history,
                )
                .await
            }
            None => {
                ai_core::query_running_sidecar_with_history_cancellable(
                    port,
                    &token,
                    &prompt,
                    &system_context,
                    cancel_rx,
                    &history,
                )
                .await
            }
        }
    };

    if let Ok(mut ai) = state.ai_core.lock() {
        ai.in_flight_queries = ai.in_flight_queries.saturating_sub(1);
        ai.touch_activity();
    }
    if let Ok(reply) = result.as_mut() {
        reply.cancel_epoch = start_epoch;
    }
    result
}

/// Plan 29 M29.3 — drops the in-flight sidecar request so a pending reply ends cleanly.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn cancel_ai_core_query(state: State<'_, AppState>) -> Result<AiCoreStatus, String> {
    let ai = state
        .ai_core
        .lock()
        .map_err(|_| "AI core lock poisoned".to_string())?;
    ai.cancel_queries();
    Ok(ai.status())
}

/// Plan 29 — saves thread cap / idle unload / VRAM floor for the active account.
/// threadCap = null or 0 restores the automatic cap. Does not change the Nadir opt-in.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn set_ai_resource_budget(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_cap: Option<u32>,
    idle_unload_minutes: Option<u32>,
    vram_floor_mib: Option<u32>,
) -> Result<AiCoreStatus, String> {
    let (user_id, _) = resolve_active_account_and_prefs(&state)?;
    let saved = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let current = db::load_account_ai_budget_prefs(&conn, &user_id);
        db::save_account_ai_budget_prefs(
            &conn,
            &user_id,
            thread_cap,
            idle_unload_minutes.unwrap_or(current.idle_unload_minutes),
            vram_floor_mib.unwrap_or(current.vram_floor_mib),
        )?
    };
    let status = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.apply_budget_prefs(saved);
        ai.status()
    };
    let _ = app.emit("ai-core://status", &status);
    Ok(status)
}

/// Plan 29 M29.5 — hook for Plan 34 sleep-time compute: true only when Nadir is enabled,
/// memory is available, and Elite Dangerous is closed or the commander is docked.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_ai_background_compute_allowed(state: State<'_, AppState>) -> Result<bool, String> {
    use crate::ai_core::resource_budget as rb;
    let enabled = {
        let ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.enabled
    };
    if !enabled {
        return Ok(false);
    }
    let elite = rb::elite_dangerous_running();
    let dir = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        journal::resolve_journal_dir(&conn)
    };
    let flags = read_status_json_file(&dir).and_then(|raw| raw.get("Flags").and_then(Value::as_u64));
    let mode = state
        .live_telemetry
        .lock()
        .ok()
        .and_then(|rt| rt.self_anchor.as_ref().map(|a| a.mode.clone()));
    let activity = rb::classify_game_activity(elite, flags, mode.as_deref());
    Ok(rb::background_compute_allowed(
        enabled,
        activity,
        rb::memory_pressure_detected(),
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn rate_relic_turn(
    turn_id: String,
    rating: String,
    note: Option<String>,
    ideal_reply: Option<String>,
) -> Result<(), String> {
    ai_core::record_turn_feedback(
        &ai_core::default_transcripts_dir(),
        &turn_id,
        &rating,
        note.as_deref(),
        ideal_reply.as_deref(),
    )
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_relic_transcripts_path() -> String {
    ai_core::default_transcripts_dir()
        .to_string_lossy()
        .to_string()
}

// Plan 86 M86.1: Main-release compile-time stubs (zero ai_core symbols compiled in).
#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_ai_core_status() -> Result<Value, String> {
    Ok(serde_json::json!({
        "enabled": false,
        "running": false,
        "starting": false,
        "boundEndpoint": null,
        "computeMode": "cpu",
        "binaryPresent": false,
        "modelPresent": false,
        "vaultPresent": false,
        "binaryVerified": false,
        "modelVerified": false,
        "lastError": null,
        "accountUserId": "local:default",
        "pinnedBinarySha256": "",
        "pinnedModelSha256": ""
    }))
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn set_ai_core_enabled(_enabled: bool, _compute_mode: Option<String>) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub async fn start_ai_core_verified(_binary_sha256: String, _model_sha256: String) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn stop_ai_core() -> Result<Value, String> {
    get_ai_core_status()
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn execute_relic_tool_check(_tool_name: String) -> Result<bool, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn search_lore_vault(_query: String) -> Result<Option<String>, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub async fn download_ai_core_asset(_url: String, _expected_sha256: String, _kind: String) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub async fn query_ai_core(_prompt: String, _system_context: String, _history: Option<Vec<Value>>) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub async fn query_ai_core_with_tool_result(
    _prompt: String,
    _system_context: String,
    _tool_name: String,
    _tool_result: String,
    _since_cancel_epoch: Option<u64>,
    _history: Option<Vec<Value>>,
) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn cancel_ai_core_query() -> Result<Value, String> {
    get_ai_core_status()
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn set_ai_resource_budget(
    _thread_cap: Option<u32>,
    _idle_unload_minutes: Option<u32>,
    _vram_floor_mib: Option<u32>,
) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_ai_background_compute_allowed() -> Result<bool, String> {
    Ok(false)
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn rate_relic_turn(_turn_id: String, _rating: String, _note: Option<String>, _ideal_reply: Option<String>) -> Result<(), String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_relic_transcripts_path() -> String {
    String::new()
}

// --- Phase 8: Social Hub, Squadron Comms & Native Rust E2EE DMs ---

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsMessageDto {
    pub id: String,
    pub room_id: String,
    pub room_kind: String,
    pub sender_id: String,
    pub sender_cmdr: String,
    pub sender_handle: Option<String>,
    pub recipient_id: Option<String>,
    pub text: String,
    pub encrypted: bool,
    pub decryption_failed: bool,
    pub attachment: Option<Value>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsRoomBundle {
    pub messages: Vec<CommsMessageDto>,
    pub safety_number: Option<String>,
    pub voice_wing_url: Option<String>,
    pub channel_key_epoch: Option<i64>,
    pub channel_key_fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronChannelKeyInfo {
    pub epoch: i64,
    pub fingerprint: String,
    pub wrapped_members: usize,
}

fn load_unwrapped_channel_keys(
    conn: &rusqlite::Connection,
    user_id: &str,
    secret: &x25519_dalek::StaticSecret,
) -> std::collections::HashMap<i64, [u8; 32]> {
    let mut map = std::collections::HashMap::new();
    let Ok(rows) = db::load_squadron_channel_keys_for_user(conn, user_id) else {
        return map;
    };
    for row in rows {
        if let Ok(key) = e2ee::unwrap_channel_key(
            secret,
            &row.sender_pubkey_b64,
            row.epoch,
            &row.wrapped_key_b64,
            &row.nonce_b64,
        ) {
            map.insert(row.epoch, key);
        }
    }
    map
}

fn ensure_or_create_channel_key_locked(
    conn: &rusqlite::Connection,
    profile: &UserProfile,
    secret: &x25519_dalek::StaticSecret,
    info: &E2eeIdentityInfo,
    force_rotate: bool,
    allow_mint: bool,
) -> Result<(i64, [u8; 32], Vec<db::SquadronChannelKeyRecord>), String> {
    if !force_rotate {
        let keys = load_unwrapped_channel_keys(conn, &profile.user_id, secret);
        if let Some((&epoch, &key)) = keys.iter().max_by_key(|(ep, _)| *ep) {
            return Ok((epoch, key, Vec::new()));
        }
    }

    if !allow_mint {
        return Err(
            "No Squadron Channel E2EE key has been wrapped for your account yet. Your public key has been published; ask a Squadron Architect to sync or rotate keys."
                .to_string(),
        );
    }

    let next_epoch = db::get_latest_channel_key_epoch(conn).max(0) + 1;
    let raw_key = e2ee::generate_channel_key_bytes();
    let now = Utc::now().to_rfc3339();

    let mut targets: Vec<(String, String)> = vec![(profile.user_id.clone(), info.public_key_b64.clone())];
    if let Ok(roster) = db::load_roster_profiles(conn) {
        for m in roster {
            if m.user_id == profile.user_id || !m.approved {
                continue;
            }
            if let Some(pub_b64) = m.encryption_pubkey.as_deref().filter(|s| !s.trim().is_empty()) {
                targets.push((m.user_id, pub_b64.to_string()));
            }
        }
    }

    let mut envelopes = Vec::with_capacity(targets.len());
    for (uid, pub_b64) in targets {
        if let Ok(wrapped) = e2ee::wrap_channel_key(secret, &pub_b64, next_epoch, &raw_key) {
            let rec = db::SquadronChannelKeyRecord {
                epoch: next_epoch,
                recipient_user_id: uid,
                wrapped_key_b64: wrapped.wrapped_key_b64,
                nonce_b64: wrapped.nonce_b64,
                sender_pubkey_b64: wrapped.sender_pubkey_b64,
                created_by: Some(profile.user_id.clone()),
                created_at: now.clone(),
            };
            db::upsert_squadron_channel_key(conn, &rec)?;
            envelopes.push(rec);
        }
    }

    Ok((next_epoch, raw_key, envelopes))
}

/// Plan 54 (D1): retries any locally tombstoned comms message deletes against Supabase.
async fn retry_pending_comms_deletes(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) {
    let tombstones: Vec<String> = {
        let Ok(conn) = state.db.lock() else {
            return;
        };
        db::load_comms_tombstones(&conn).into_iter().collect()
    };
    if tombstones.is_empty() {
        return;
    }
    let mut confirmed = Vec::new();
    for tid in tombstones {
        match ytec_client::delete_comms_message_remote(session, &tid).await {
            Ok(()) => confirmed.push(tid),
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "comms.sync",
                    &format!("Deferred remote delete retry for message {tid} still pending: {err}"),
                );
            }
        }
    }
    if !confirmed.is_empty() {
        if let Ok(conn) = state.db.lock() {
            for tid in confirmed {
                let _ = db::remove_comms_tombstone(&conn, &tid);
            }
        }
    }
}

/// Plan 54 (D2): retries pushing locally re-wrapped channel-key envelopes from a prior
/// identity rotation before any remote channel-key merge runs.
async fn retry_pending_channel_key_rewrap(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) {
    let (pending, matching_envelopes) = {
        let Ok(conn) = state.db.lock() else {
            return;
        };
        let Some(pending) = db::get_channel_key_rewrap_pending(&conn) else {
            return;
        };
        let envelopes: Vec<db::SquadronChannelKeyRecord> =
            db::load_squadron_channel_keys_for_user(&conn, &pending.user_id)
                .unwrap_or_default()
                .into_iter()
                .filter(|rec| rec.sender_pubkey_b64 == pending.pubkey_b64)
                .collect();
        (pending, envelopes)
    };
    if matching_envelopes.is_empty() {
        if let Ok(conn) = state.db.lock() {
            let _ = db::clear_channel_key_rewrap_pending(&conn);
        }
        return;
    }
    match ytec_client::push_channel_key_envelopes(session, &matching_envelopes, false).await {
        Ok(()) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::clear_channel_key_rewrap_pending(&conn);
            }
        }
        Err(err) => {
            crate::diagnostics::log_line(
                "WARN",
                "e2ee.rotate",
                &format!(
                    "Pending channel-key re-wrap push for {} failed; keeping marker: {err}",
                    pending.user_id
                ),
            );
        }
    }
}

/// Plan 54 (D3): validates a remote channel-key fetch result before any minting path runs.
/// When the fetch failed, refuses to proceed (so callers never mint a diverging local epoch)
/// and returns a clear offline retry error.
fn merge_fetched_channel_keys_before_mint(
    conn: &rusqlite::Connection,
    fetch_res: Result<Vec<serde_json::Value>, String>,
    current_identity_pubkey: Option<&str>,
) -> Result<usize, String> {
    let remote_keys = match fetch_res {
        Ok(keys) => keys,
        Err(err) => {
            crate::diagnostics::log_line(
                "WARN",
                "e2ee.sync",
                &format!("Remote channel key fetch failed; blocking mint: {err}"),
            );
            return Err("Channel keys unavailable, retry when online.".to_string());
        }
    };
    if remote_keys.is_empty() {
        return Ok(0);
    }
    ytec_client::merge_channel_key_envelopes_into_sqlite_with_identity(
        conn,
        &remote_keys,
        current_identity_pubkey,
    )
}

#[tauri::command]
pub async fn rotate_squadron_channel_key(
    state: State<'_, AppState>,
) -> Result<SquadronChannelKeyInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref sess) = session {
        if sess.role != "architect" {
            return Err("Only Squadron Architects can rotate the shared Squadron Channel E2EE key.".to_string());
        }
        retry_pending_channel_key_rewrap(&state, sess).await;
        // Pull latest remote channel keys and roster public keys before minting the next epoch
        let (remote_keys_res, remote_profiles) = tokio::join!(
            ytec_client::fetch_channel_key_envelopes(sess),
            ytec_client::fetch_ytec_roster_profiles(sess),
        );
        let current_pubkey = e2ee::load_or_create_identity()
            .ok()
            .map(|(_, info)| info.public_key_b64);
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        if !remote_profiles.is_empty() {
            let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &remote_profiles);
        }
        merge_fetched_channel_keys_before_mint(
            &conn,
            remote_keys_res,
            current_pubkey.as_deref(),
        )?;
    }
    let (epoch, fp, envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let (ep, key, envs) =
            ensure_or_create_channel_key_locked(&conn, &profile, &secret, &info, true, true)?;
        (ep, e2ee::channel_key_fingerprint(&key), envs)
    };
    if let Some(ref sess) = session {
        ytec_client::push_channel_key_envelopes(sess, &envelopes, false).await?;
    }
    Ok(SquadronChannelKeyInfo {
        epoch,
        fingerprint: fp,
        wrapped_members: envelopes.len(),
    })
}

fn ensure_profile_pubkey(
    conn: &rusqlite::Connection,
    session: Option<&discord_ytec::YtecSession>,
) -> Result<(UserProfile, x25519_dalek::StaticSecret, E2eeIdentityInfo), String> {
    let pilot = db::load_pilot_state(conn)?;
    let mut profile = db::resolve_active_profile(conn, session, &pilot)?;
    let (secret, info) = e2ee::load_or_create_identity()?;
    if profile.encryption_pubkey.as_deref() != Some(info.public_key_b64.as_str()) {
        db::set_user_encryption_pubkey(conn, &profile.user_id, &info.public_key_b64)?;
        profile.encryption_pubkey = Some(info.public_key_b64.clone());
    }
    Ok((profile, secret, info))
}

#[tauri::command]
pub async fn get_e2ee_identity(state: State<'_, AppState>) -> Result<E2eeIdentityInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let (profile, info) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (p, _sec, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        (p, info)
    };
    if let Some(sess) = session.as_ref() {
        let _ = discord_ytec::push_user_profile_to_supabase(sess, &profile).await;
    }
    Ok(info)
}

#[tauri::command]
pub async fn rotate_e2ee_identity(state: State<'_, AppState>) -> Result<E2eeIdentityInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    // Unwrap all existing local channel keys with the old secret before overwriting keyring
    let existing_channel_keys: Vec<(i64, [u8; 32])> = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        match e2ee::load_or_create_identity() {
            Ok((old_sec, _)) => load_unwrapped_channel_keys(&conn, &p.user_id, &old_sec)
                .into_iter()
                .collect(),
            Err(_) => Vec::new(),
        }
    };

    let (new_sec, info) = e2ee::rotate_identity()?;
    let now = Utc::now().to_rfc3339();
    let (profile, rewrapped_envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let mut p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        db::set_user_encryption_pubkey(&conn, &p.user_id, &info.public_key_b64)?;
        p.encryption_pubkey = Some(info.public_key_b64.clone());

        let mut rewrapped = Vec::with_capacity(existing_channel_keys.len());
        for (epoch, raw_key) in &existing_channel_keys {
            if let Ok(wrapped) =
                e2ee::wrap_channel_key(&new_sec, &info.public_key_b64, *epoch, raw_key)
            {
                let rec = db::SquadronChannelKeyRecord {
                    epoch: *epoch,
                    recipient_user_id: p.user_id.clone(),
                    wrapped_key_b64: wrapped.wrapped_key_b64,
                    nonce_b64: wrapped.nonce_b64,
                    sender_pubkey_b64: wrapped.sender_pubkey_b64,
                    created_by: Some(p.user_id.clone()),
                    created_at: now.clone(),
                };
                db::upsert_squadron_channel_key(&conn, &rec)?;
                rewrapped.push(rec);
            }
        }
        (p, rewrapped)
    };
    if let Some(sess) = session.as_ref() {
        let _ = discord_ytec::push_user_profile_to_supabase(sess, &profile).await;
        if !rewrapped_envelopes.is_empty() {
            match ytec_client::push_channel_key_envelopes(sess, &rewrapped_envelopes, false).await {
                Ok(()) => {
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::clear_channel_key_rewrap_pending(&conn);
                    }
                }
                Err(err) => {
                    crate::diagnostics::log_line(
                        "WARN",
                        "e2ee.rotate",
                        &format!(
                            "Channel-key re-wrap push failed after identity rotation; marking pending: {err}"
                        ),
                    );
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::set_channel_key_rewrap_pending(
                            &conn,
                            &profile.user_id,
                            &info.public_key_b64,
                        );
                    }
                }
            }
        }
    } else if !rewrapped_envelopes.is_empty() {
        if let Ok(conn) = state.db.lock() {
            let _ = db::set_channel_key_rewrap_pending(
                &conn,
                &profile.user_id,
                &info.public_key_b64,
            );
        }
    }
    Ok(info)
}

#[tauri::command]
pub fn list_comms_messages(
    state: State<'_, AppState>,
    room_id: String,
    peer_pubkey_b64: Option<String>,
) -> Result<CommsRoomBundle, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
    let records = db::list_comms_messages_for_room(&conn, &room_id, 200)?;
    let voice_wing_url = db::get_setting_str(&conn, "ytec_voice_wing_url");

    let safety_number = if room_id.starts_with("dm:") {
        peer_pubkey_b64
            .as_deref()
            .and_then(|peer| e2ee::compute_pair_safety_number_b64(&info.public_key_b64, peer).ok())
    } else {
        None
    };

    let channel_keys = load_unwrapped_channel_keys(&conn, &profile.user_id, &secret);
    let latest_channel_key = channel_keys.iter().max_by_key(|(ep, _)| *ep);
    let channel_key_epoch = latest_channel_key.map(|(&ep, _)| ep);
    let channel_key_fingerprint = latest_channel_key.map(|(_, k)| e2ee::channel_key_fingerprint(k));

    let mut messages = Vec::with_capacity(records.len());
    for rec in records {
        let attachment = rec
            .attachment_json
            .as_deref()
            .and_then(|raw| serde_json::from_str::<Value>(raw).ok());
        if rec.room_kind == "dm" {
            let dec = match (
                rec.recipient_id.as_deref(),
                rec.sender_pubkey_b64.as_deref(),
                rec.recipient_pubkey_b64.as_deref(),
                rec.ciphertext_b64.as_deref(),
                rec.nonce_b64.as_deref(),
            ) {
                (Some(rid), Some(spub), Some(rpub), Some(ct), Some(nonce)) => e2ee::decrypt_dm(
                    &secret,
                    &profile.user_id,
                    &rec.sender_id,
                    rid,
                    spub,
                    rpub,
                    ct,
                    nonce,
                ),
                _ => Err("Malformed encrypted envelope".to_string()),
            };
            let (text, failed) = match dec {
                Ok(plain) => (plain, false),
                Err(_) => (
                    "[Encrypted with a previous or mismatched key — unable to decrypt on this device]"
                        .to_string(),
                    true,
                ),
            };
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text,
                encrypted: true,
                decryption_failed: failed,
                attachment,
                created_at: rec.created_at,
            });
        } else if let (Some(ct), Some(nonce)) =
            (rec.ciphertext_b64.as_deref(), rec.nonce_b64.as_deref())
        {
            let epoch = rec.key_epoch.unwrap_or(1);
            let dec = channel_keys
                .get(&epoch)
                .ok_or_else(|| format!("Missing Squadron Channel Key epoch {epoch}"))
                .and_then(|k| {
                    e2ee::decrypt_channel_message(k, epoch, &rec.room_id, &rec.sender_id, ct, nonce)
                });
            let (text, failed) = match dec {
                Ok(plain) => (plain, false),
                Err(_) => (
                    format!("[Encrypted channel dispatch (Epoch #{epoch}) — awaiting Squadron key sync]"),
                    true,
                ),
            };
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text,
                encrypted: true,
                decryption_failed: failed,
                attachment,
                created_at: rec.created_at,
            });
        } else {
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text: rec.body_text.unwrap_or_default(),
                encrypted: false,
                decryption_failed: false,
                attachment,
                created_at: rec.created_at,
            });
        }
    }

    Ok(CommsRoomBundle {
        messages,
        safety_number,
        voice_wing_url,
        channel_key_epoch,
        channel_key_fingerprint,
    })
}

#[tauri::command]
pub async fn send_channel_message(
    state: State<'_, AppState>,
    room_id: String,
    room_kind: String,
    text: String,
    attachment: Option<Value>,
) -> Result<CommsMessageDto, String> {
    let clean = text.trim();
    if clean.is_empty() && attachment.is_none() {
        return Err("Message cannot be empty.".to_string());
    }
    if room_kind != "channel" && room_kind != "depot" {
        return Err("room_kind must be 'channel' or 'depot'.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }

    let session = discord_ytec::ensure_fresh_session().await;
    let now = Utc::now().to_rfc3339();
    let id = format!(
        "msg-{}-{}",
        Utc::now().timestamp_millis(),
        rand::random::<u32>()
    );
    let attachment_json = attachment
        .as_ref()
        .and_then(|v| serde_json::to_string(v).ok());

    // If signed in and no local channel key is present yet, pull remote keys + roster pubkeys first
    // so an unsynced client never mints a conflicting epoch 1 key.
    if let Some(ref sess) = session {
        let has_local_key = {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            let (profile, secret, _info) = ensure_profile_pubkey(&conn, Some(sess))?;
            !load_unwrapped_channel_keys(&conn, &profile.user_id, &secret).is_empty()
        };
        if !has_local_key {
            retry_pending_channel_key_rewrap(&state, sess).await;
            let (remote_keys_res, remote_profiles) = tokio::join!(
                ytec_client::fetch_channel_key_envelopes(sess),
                ytec_client::fetch_ytec_roster_profiles(sess),
            );
            let current_pubkey = e2ee::load_or_create_identity()
                .ok()
                .map(|(_, info)| info.public_key_b64);
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            if !remote_profiles.is_empty() {
                let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &remote_profiles);
            }
            merge_fetched_channel_keys_before_mint(
                &conn,
                remote_keys_res,
                current_pubkey.as_deref(),
            )?;
        }
    }

    let allow_mint = match session.as_ref() {
        Some(sess) => sess.role == "architect",
        None => true,
    };

    let (rec, new_envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let (epoch, channel_key, new_envs) =
            ensure_or_create_channel_key_locked(&conn, &profile, &secret, &info, false, allow_mint)?;
        let enc = e2ee::encrypt_channel_message(
            &channel_key,
            epoch,
            &room_id,
            &profile.user_id,
            clean,
        )?;
        let r = CommsMessageRecord {
            id: id.clone(),
            room_id: room_id.clone(),
            room_kind: room_kind.clone(),
            sender_id: profile.user_id,
            sender_cmdr: profile.cmdr_name,
            sender_handle: profile.handle,
            recipient_id: None,
            body_text: None, // Universal E2EE: never persist plaintext for encrypted channel dispatches
            ciphertext_b64: Some(enc.ciphertext_b64),
            nonce_b64: Some(enc.nonce_b64),
            sender_pubkey_b64: Some(info.public_key_b64),
            recipient_pubkey_b64: None,
            key_epoch: Some(epoch),
            attachment_json,
            created_at: now.clone(),
        };
        db::insert_comms_message(&conn, &r)?;
        (r, new_envs)
    };

    if let Some(sess) = session.as_ref() {
        if !new_envelopes.is_empty() {
            ytec_client::push_channel_key_envelopes(sess, &new_envelopes, true).await?;
        }
        ytec_client::push_comms_message(sess, &rec).await?;
    }

    Ok(CommsMessageDto {
        id: rec.id,
        room_id: rec.room_id,
        room_kind: rec.room_kind,
        sender_id: rec.sender_id,
        sender_cmdr: rec.sender_cmdr,
        sender_handle: rec.sender_handle,
        recipient_id: None,
        text: clean.to_string(),
        encrypted: true,
        decryption_failed: false,
        attachment,
        created_at: rec.created_at,
    })
}

#[tauri::command]
pub async fn send_encrypted_dm(
    state: State<'_, AppState>,
    recipient_user_id: String,
    recipient_pubkey_b64: String,
    text: String,
    attachment: Option<Value>,
) -> Result<CommsMessageDto, String> {
    let clean = text.trim();
    if clean.is_empty() && attachment.is_none() {
        return Err("Encrypted DM cannot be empty.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }

    let session = discord_ytec::ensure_fresh_session().await;
    let now = Utc::now().to_rfc3339();
    let id = format!(
        "dm-{}-{}",
        Utc::now().timestamp_millis(),
        rand::random::<u32>()
    );
    let attachment_json = attachment
        .as_ref()
        .and_then(|v| serde_json::to_string(v).ok());

    let rec = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, _info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let room_id = e2ee::canonical_dm_room(&profile.user_id, &recipient_user_id);
        let env = e2ee::encrypt_dm(
            &secret,
            &recipient_pubkey_b64,
            &profile.user_id,
            &recipient_user_id,
            clean,
        )?;
        let r = CommsMessageRecord {
            id: id.clone(),
            room_id,
            room_kind: "dm".to_string(),
            sender_id: profile.user_id,
            sender_cmdr: profile.cmdr_name,
            sender_handle: profile.handle,
            recipient_id: Some(recipient_user_id.clone()),
            body_text: None, // STRICT E2EE: Never persist plaintext for DMs
            ciphertext_b64: Some(env.ciphertext_b64),
            nonce_b64: Some(env.nonce_b64),
            sender_pubkey_b64: Some(env.sender_pubkey_b64),
            recipient_pubkey_b64: Some(env.recipient_pubkey_b64),
            key_epoch: None,
            attachment_json,
            created_at: now.clone(),
        };
        db::insert_comms_message(&conn, &r)?;
        r
    };

    if let Some(sess) = session.as_ref() {
        let _ = ytec_client::push_comms_message(sess, &rec).await;
    }

    Ok(CommsMessageDto {
        id: rec.id,
        room_id: rec.room_id,
        room_kind: rec.room_kind,
        sender_id: rec.sender_id,
        sender_cmdr: rec.sender_cmdr,
        sender_handle: rec.sender_handle,
        recipient_id: rec.recipient_id,
        text: clean.to_string(),
        encrypted: true,
        decryption_failed: false,
        attachment,
        created_at: rec.created_at,
    })
}

#[tauri::command]
pub async fn delete_comms_message(state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::delete_comms_message(&conn, &id)?;
    }
    let remote_confirmed = if let Some(sess) = discord_ytec::ensure_fresh_session().await {
        match ytec_client::delete_comms_message_remote(&sess, &id).await {
            Ok(()) => true,
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "comms.delete",
                    &format!("Remote comms delete failed for {id}; recording local tombstone: {err}"),
                );
                false
            }
        }
    } else {
        false
    };
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    if remote_confirmed {
        db::remove_comms_tombstone(&conn, &id)?;
    } else {
        db::add_comms_tombstone(&conn, &id)?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_voice_wing_url(
    state: State<'_, AppState>,
    url: Option<String>,
) -> Result<Option<String>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let clean = url.map(|u| u.trim().to_string()).filter(|u| !u.is_empty());
    if let Some(ref u) = clean {
        if !u.starts_with("https://discord.gg/")
            && !u.starts_with("https://discord.com/channels/")
            && !u.starts_with("discord://")
        {
            return Err(
                "Voice Wing URL must be a discord://, https://discord.gg/, or https://discord.com/channels/ link."
                    .to_string(),
            );
        }
        db::set_setting_str(&conn, "ytec_voice_wing_url", u)?;
    } else {
        db::set_setting_str(&conn, "ytec_voice_wing_url", "")?;
    }
    Ok(clean)
}

// --- Phase 10A: Live Ship & Multi-Commander System Map Tracking ---

#[tauri::command]
pub fn get_live_telemetry(state: State<'_, AppState>) -> Result<LiveTelemetrySnapshot, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let dir = journal::resolve_journal_dir(&conn);
    let pilot = db::load_pilot_state(&conn)?;
    let session = discord_ytec::load_session();
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
    let mut rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;

    if let Some(raw_status) = read_status_json_file(&dir) {
        rt.ingest_status_json(&conn, &raw_status, &pilot, &profile);
    } else {
        rt.seed_from_pilot_state(&pilot, &profile);
    }
    Ok(rt.snapshot())
}

#[tauri::command]
pub async fn set_telemetry_privacy(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: String,
) -> Result<LiveTelemetrySnapshot, String> {
    if mode != "off" && mode != "docked_only" && mode != "live_telemetry" {
        return Err("Privacy mode must be 'off', 'docked_only', or 'live_telemetry'.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_setting_str(&conn, "telemetry_privacy_mode", &mode)?;
    }
    let (snap, anchor_opt) = {
        let mut rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        rt.privacy_mode = mode.clone();
        if let Some(ref mut a) = rt.self_anchor {
            a.privacy_mode = mode;
        }
        (rt.snapshot(), rt.self_anchor.clone())
    };
    if let (Some(sess), Some(anchor)) = (discord_ytec::ensure_fresh_session().await, anchor_opt) {
        let _ = ytec_client::publish_pilot_presence(&sess, &anchor).await;
    }
    let _ = app.emit("telemetry://updated", &snap);
    Ok(snap)
}

#[tauri::command]
pub fn update_sc_pace_factor(
    state: State<'_, AppState>,
    pace_factor: f64,
) -> Result<f64, String> {
    let clamped = pace_factor.clamp(0.45, 2.4);
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_setting_str(&conn, "sc_pace_factor", &format!("{clamped:.4}"))?;
    }
    let mut rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;
    rt.pace_factor = clamped;
    if let Some(ref mut a) = rt.self_anchor {
        a.pace_factor = clamped;
    }
    Ok(clamped)
}

#[tauri::command]
pub async fn sync_live_presence(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<LiveTelemetrySnapshot, String> {
    // Plan 52 F-05: Hard Local-Only Mode must never publish live coordinates or hit Supabase.
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if local_only {
        let rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        return Ok(rt.snapshot());
    }
    let session = discord_ytec::ensure_fresh_session().await;
    let self_anchor = {
        let rt = state
            .live_telemetry
            .lock()
            .map_err(|_| "Telemetry lock poisoned".to_string())?;
        rt.self_anchor.clone()
    };

    if let Some(sess) = session {
        if sess.approved {
            if let Some(anchor) = self_anchor.as_ref() {
                let _ = ytec_client::publish_pilot_presence(&sess, anchor).await;
            }
            let remotes = ytec_client::fetch_pilot_presence(&sess).await;
            let snap = {
                let mut rt = state
                    .live_telemetry
                    .lock()
                    .map_err(|_| "Telemetry lock poisoned".to_string())?;
                rt.remote_anchors = remotes;
                rt.snapshot()
            };
            let _ = app.emit("telemetry://updated", &snap);
            return Ok(snap);
        }
    }

    let rt = state
        .live_telemetry
        .lock()
        .map_err(|_| "Telemetry lock poisoned".to_string())?;
    Ok(rt.snapshot())
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdScreenshotEntry {
    pub path: String,
    pub file_name: String,
    pub modified_epoch_s: i64,
    pub size_bytes: u64,
}

fn default_ed_screenshots_dir() -> Option<std::path::PathBuf> {
    let profile = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))?;
    Some(
        std::path::PathBuf::from(profile)
            .join("Pictures")
            .join("Frontier Developments")
            .join("Elite Dangerous"),
    )
}

#[tauri::command]
pub async fn list_recent_ed_screenshots(
    limit: Option<usize>,
) -> Result<Vec<EdScreenshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let Some(dir) = default_ed_screenshots_dir() else {
        return Ok(Vec::new());
    };
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let read_dir = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read ED screenshots directory: {e}"))?;
    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if !matches!(ext.as_str(), "bmp" | "png" | "jpg" | "jpeg" | "webp") {
            continue;
        }
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_epoch_s = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();
        entries.push(EdScreenshotEntry {
            path: path.to_string_lossy().to_string(),
            file_name,
            modified_epoch_s,
            size_bytes: meta.len(),
        });
    }
    entries.sort_by_key(|a| std::cmp::Reverse(a.modified_epoch_s));
    entries.truncate(limit.unwrap_or(16).min(48));
    Ok(entries)
    })
    .await
    .map_err(|e| format!("list_recent_ed_screenshots task failed: {e}"))?
}

#[tauri::command]
pub async fn read_ed_screenshot_data_url(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
    use base64::Engine as _;
    let base_dir = default_ed_screenshots_dir()
        .ok_or_else(|| "Unable to resolve Elite Dangerous screenshots folder".to_string())?;
    let canon_base = std::fs::canonicalize(&base_dir)
        .map_err(|e| format!("Screenshots folder unavailable: {e}"))?;
    let canon_target = std::fs::canonicalize(&path)
        .map_err(|e| format!("Screenshot file not found: {e}"))?;
    if !canon_target.starts_with(&canon_base) {
        return Err("Refused to read file outside Elite Dangerous screenshots folder".to_string());
    }
    let ext = canon_target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "bmp" => "image/bmp",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err("Unsupported image format".to_string()),
    };
    let bytes = std::fs::read(&canon_target)
        .map_err(|e| format!("Failed to read screenshot: {e}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
    })
    .await
    .map_err(|e| format!("read_ed_screenshot_data_url task failed: {e}"))?
}

#[tauri::command]
pub fn get_ed_graphics_fov() -> Option<f64> {
    crate::journal::screenshots::read_ed_graphics_fov()
}

#[tauri::command]
pub fn list_planet_captures(
    state: State<'_, AppState>,
    body_id: Option<i64>,
    limit: Option<i64>,
) -> Result<Vec<db::PlanetCaptureRecord>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_planet_captures(&conn, body_id, limit.unwrap_or(32).clamp(1, 100))
}

#[tauri::command]
pub fn list_gallery_photo_pins(
    state: State<'_, AppState>,
    system_address: i64,
    body_id: i64,
) -> Result<Vec<db::GalleryPhotoPin>, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;

    // Decrypt any E2EE channel:gallery captions locally (zero network calls; works in Local-Only Mode).
    let mut captions = std::collections::HashMap::<String, String>::new();
    if let Ok((profile, secret, _info)) = ensure_profile_pubkey(&conn, session.as_ref()) {
        let channel_keys = load_unwrapped_channel_keys(&conn, &profile.user_id, &secret);
        if let Ok(records) = db::list_comms_messages_for_room(&conn, "channel:gallery", 200) {
            for rec in records {
                if let (Some(ct), Some(nonce)) =
                    (rec.ciphertext_b64.as_deref(), rec.nonce_b64.as_deref())
                {
                    let epoch = rec.key_epoch.unwrap_or(1);
                    if let Some(key) = channel_keys.get(&epoch) {
                        if let Ok(plain) = e2ee::decrypt_channel_message(
                            key,
                            epoch,
                            &rec.room_id,
                            &rec.sender_id,
                            ct,
                            nonce,
                        ) {
                            captions.insert(rec.id, plain);
                        }
                    }
                }
            }
        }
    }

    db::build_gallery_photo_pins_for_body(&conn, system_address, body_id, &captions)
}


#[tauri::command]
pub fn delete_planet_capture(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_planet_capture(&conn, &file_path)
}

#[tauri::command]
pub fn delete_ed_screenshot_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let base_dir = default_ed_screenshots_dir()
        .ok_or_else(|| "Unable to resolve Elite Dangerous screenshots folder".to_string())?;
    let canon_base = std::fs::canonicalize(&base_dir)
        .map_err(|e| format!("Screenshots folder unavailable: {e}"))?;
    let canon_target = std::fs::canonicalize(&path)
        .map_err(|e| format!("Screenshot file not found: {e}"))?;
    if !canon_target.starts_with(&canon_base) || !canon_target.is_file() {
        return Err("Refused to delete file outside Elite Dangerous screenshots folder".to_string());
    }
    std::fs::remove_file(&canon_target)
        .map_err(|e| format!("Failed to delete screenshot file: {e}"))?;
    if let Ok(conn) = state.db.lock() {
        let _ = db::delete_planet_capture(&conn, &path);
        let _ = db::delete_planet_capture(&conn, &canon_target.to_string_lossy());
    }
    Ok(())
}

fn resolve_ui_captures_dir() -> std::path::PathBuf {
    crate::capture::resolve_ui_captures_dir()
}

#[tauri::command]
pub async fn capture_ui_review_snapshot(
    app: AppHandle,
    view_name: String,
    telemetry_json: Option<String>,
) -> Result<String, String> {
    // Plan 53 F6: match capture_view and refuse to save a blank minimized surface.
    if let Some(win) = app.get_webview_window("main") {
        if win.is_minimized().unwrap_or(false) {
            return Err(
                "Main window is minimized; cannot capture a blank minimized surface. Restore the window and try again."
                    .to_string(),
            );
        }
    }
    let outcome =
        crate::capture::capture_window_snapshot(&app, &view_name, telemetry_json, false).await?;
    Ok(outcome.path)
}

#[tauri::command]
pub fn send_windows_toast(title: String, body: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let xml_escape = |s: &str| -> String {
            s.replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
                .replace('\'', "&apos;")
        };
        let safe_title = xml_escape(&title).replace('\'', "''");
        let safe_body = xml_escape(&body).replace('\'', "''");

        let ps_script = format!(
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
             [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; \
             $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; \
             $xml.LoadXml('<toast><visual><binding template=\"ToastGeneric\"><text>AI-Relic · {t}</text><text>{b}</text></binding></visual></toast>'); \
             $toast = New-Object Windows.UI.Notifications.ToastNotification $xml; \
             $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\WindowsPowerShell\\v1.0\\powershell.exe'); \
             $notifier.Show($toast);",
            t = safe_title,
            b = safe_body
        );

        let _ = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    Ok(())
}

// --- v1.1: Minecraft-Style Sound Packs (%APPDATA%\YTEC\AI-Relic\soundpacks\<pack>\) ---

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundPackInfo {
    pub id: String,
    pub name: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub cues: Vec<String>,
}

fn resolve_sound_packs_dir() -> std::path::PathBuf {
    let base = if let Some(appdata) = std::env::var_os("APPDATA") {
        std::path::PathBuf::from(appdata).join("YTEC").join("AI-Relic")
    } else {
        std::path::PathBuf::from(".")
    };
    let dir = base.join("soundpacks");
    let _ = std::fs::create_dir_all(&dir);
    let readme = dir.join("README.txt");
    if !readme.exists() {
        let guide = "AI-Relic Sound Packs (Minecraft-style)\r\n\
=======================================\r\n\
Drop any folder inside this directory to create a custom sound pack.\r\n\
Supported audio formats: .ogg, .wav, .mp3\r\n\r\n\
Optional pack.json inside your pack folder:\r\n\
  { \"name\": \"My Sci-Fi Pack\", \"author\": \"CMDR Name\", \"description\": \"Custom HUD cues\" }\r\n\r\n\
Recognized cue filenames (omit any you want silent):\r\n\
  - construction_started.(ogg|wav|mp3)\r\n\
  - construction_completed.(ogg|wav|mp3)\r\n\
  - construction_milestone.(ogg|wav|mp3)\r\n\
  - conflict_detected.(ogg|wav|mp3)\r\n\
  - bgs_state_changed.(ogg|wav|mp3)\r\n\
  - carrier_moved.(ogg|wav|mp3)\r\n\
  - trade_opportunity.(ogg|wav|mp3)\r\n\
  - system_info.(ogg|wav|mp3)\r\n";
        let _ = std::fs::write(&readme, guide);
    }
    dir
}

const VALID_SOUND_EXTS: &[&str] = &["ogg", "wav", "mp3"];

#[tauri::command]
pub fn list_sound_packs() -> Result<Vec<SoundPackInfo>, String> {
    let root = resolve_sound_packs_dir();
    let mut packs = Vec::new();
    let entries = std::fs::read_dir(&root)
        .map_err(|e| format!("Failed to read soundpacks directory: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(id) = path.file_name().and_then(|s| s.to_str()).map(|s| s.to_string()) else {
            continue;
        };

        let mut name = id.clone();
        let mut author: Option<String> = None;
        let mut description: Option<String> = None;
        let meta_path = path.join("pack.json");
        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
                    if !n.trim().is_empty() {
                        name = n.trim().to_string();
                    }
                }
                author = val
                    .get("author")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                description = val
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
            }
        }

        let mut cues = Vec::new();
        if let Ok(files) = std::fs::read_dir(&path) {
            for f in files.flatten() {
                let fp = f.path();
                if !fp.is_file() {
                    continue;
                }
                let ext = fp
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .unwrap_or_default();
                if !VALID_SOUND_EXTS.contains(&ext.as_str()) {
                    continue;
                }
                if let Some(stem) = fp.file_stem().and_then(|s| s.to_str()) {
                    let cue = stem.to_ascii_lowercase();
                    if !cues.contains(&cue) {
                        cues.push(cue);
                    }
                }
            }
        }
        cues.sort();
        packs.push(SoundPackInfo {
            id,
            name,
            author,
            description,
            cues,
        });
    }

    packs.sort_by_key(|a| a.name.to_lowercase());
    Ok(packs)
}

/// Plan 35 M35.3a: Layer 1 ship-voice clips may live in the pack's `voice/` subfolder
/// (e.g. `voice/gear_deployed`). Only that single, flat subfolder is allowed.
fn is_voice_clip_name(cue_name: &str) -> bool {
    match cue_name.strip_prefix("voice/") {
        Some(rest) => {
            !rest.is_empty()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        }
        None => false,
    }
}

/// Plan 35 M35.3b — Layer 2 voice gate state, sourced from Plan 29's teardown hooks.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer2VoiceGate {
    pub enabled: bool,
    pub memory_pressure: bool,
    pub teardown_requested: bool,
    pub allowed: bool,
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_layer2_voice_gate(state: State<'_, AppState>) -> Result<Layer2VoiceGate, String> {
    use crate::ai_core::resource_budget as rb;
    let enabled = state
        .ai_core
        .lock()
        .map(|ai| ai.enabled)
        .unwrap_or(false);
    let memory_pressure = rb::memory_pressure_detected();
    Ok(Layer2VoiceGate {
        enabled,
        memory_pressure,
        teardown_requested: rb::voice_teardown_requested(),
        allowed: enabled && rb::voice_restart_allowed(enabled, memory_pressure),
    })
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_layer2_voice_gate() -> Result<Layer2VoiceGate, String> {
    Ok(Layer2VoiceGate {
        enabled: false,
        memory_pressure: false,
        teardown_requested: false,
        allowed: false,
    })
}

#[tauri::command]
pub fn read_sound_pack_cue(pack_id: String, cue_name: String) -> Result<Option<String>, String> {
    use base64::Engine as _;
    let root = resolve_sound_packs_dir();
    let canon_root = std::fs::canonicalize(&root)
        .map_err(|e| format!("Failed to resolve soundpacks root: {e}"))?;

    // Reject path traversal tokens strictly
    if pack_id.contains("..")
        || pack_id.contains('/')
        || pack_id.contains('\\')
        || cue_name.contains("..")
        || (cue_name.contains('/') && !is_voice_clip_name(&cue_name))
        || cue_name.contains('\\')
    {
        return Err("Invalid sound pack or cue identifier".to_string());
    }

    let pack_dir = root.join(&pack_id);
    if !pack_dir.is_dir() {
        return Ok(None);
    }

    for ext in VALID_SOUND_EXTS {
        let candidate = pack_dir.join(format!("{cue_name}.{ext}"));
        if candidate.is_file() {
            let canon = std::fs::canonicalize(&candidate)
                .map_err(|e| format!("Failed to resolve cue file: {e}"))?;
            if !canon.starts_with(&canon_root) {
                return Err("Refused to read file outside soundpacks directory".to_string());
            }
            let bytes = std::fs::read(&canon)
                .map_err(|e| format!("Failed to read cue audio: {e}"))?;
            if bytes.len() > 8 * 1024 * 1024 {
                return Err("Sound cue exceeds 8 MB limit".to_string());
            }
            let mime = match *ext {
                "ogg" => "audio/ogg",
                "wav" => "audio/wav",
                _ => "audio/mpeg",
            };
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            return Ok(Some(format!("data:{mime};base64,{b64}")));
        }
    }

    Ok(None)
}

#[tauri::command]
pub fn open_sound_packs_folder() -> Result<String, String> {
    let root = resolve_sound_packs_dir();
    open::that(&root).map_err(|e| format!("Failed to open soundpacks folder: {e}"))?;
    Ok(root.to_string_lossy().to_string())
}

// ---------------------------------------------------------------------------
// Dev-Only UI Capture Gallery & Canvas Annotator (ui-captures/)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiReviewSnapshotInfo {
    pub file_name: String,
    pub stem: String,
    pub view_name: String,
    pub modified_ms: u64,
    pub has_annotated: bool,
    pub has_notes: bool,
    pub note_preview: String,
    pub annotation_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiReviewSnapshotDetail {
    pub file_name: String,
    pub stem: String,
    pub image_data_url: String,
    pub sidecar_json: Option<String>,
    pub has_annotated: bool,
}

fn validate_capture_stem(stem: &str) -> Result<(), String> {
    if stem.is_empty()
        || stem.len() > 128
        || stem.contains("..")
        || !stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("Invalid UI capture stem".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn list_ui_review_snapshots() -> Result<Vec<UiReviewSnapshotInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let dir = resolve_ui_captures_dir();
    if !dir.is_dir() {
        return Ok(Vec::new());
    }

    let entries = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read ui-captures dir: {e}"))?;

    let mut out: Vec<UiReviewSnapshotInfo> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "png" {
            continue;
        }
        let file_name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        let stem = match path.file_stem().and_then(|n| n.to_str()) {
            Some(s) => s.to_string(),
            None => continue,
        };
        // Annotated outputs are paired with their base screenshot rather than listed separately
        if stem.ends_with("_annotated") {
            continue;
        }

        let modified_ms = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let has_annotated = dir.join(format!("{stem}_annotated.png")).is_file();
        let meta_path = dir.join(format!("{stem}.json"));
        let mut view_name = stem
            .split('_')
            .next()
            .unwrap_or("capture")
            .to_string();
        let mut has_notes = false;
        let mut note_preview = String::new();
        let mut annotation_count = 0usize;

        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(av) = val.get("activeView").and_then(|v| v.as_str()) {
                    if !av.is_empty() {
                        view_name = av.to_string();
                    }
                }
                if let Some(notes) = val.get("userNotes").and_then(|v| v.as_str()) {
                    let trimmed = notes.trim();
                    if !trimmed.is_empty() {
                        has_notes = true;
                        note_preview = trimmed.chars().take(80).collect();
                    }
                }
                if let Some(arr) = val.get("annotations").and_then(|v| v.as_array()) {
                    annotation_count = arr.len();
                }
            }
        }

        out.push(UiReviewSnapshotInfo {
            file_name,
            stem,
            view_name,
            modified_ms,
            has_annotated,
            has_notes,
            note_preview,
            annotation_count,
        });
    }

    out.sort_by_key(|a| std::cmp::Reverse(a.modified_ms));
    Ok(out)
    })
    .await
    .map_err(|e| format!("list_ui_review_snapshots task failed: {e}"))?
}

#[tauri::command]
pub async fn read_ui_review_snapshot(stem: String) -> Result<UiReviewSnapshotDetail, String> {
    tauri::async_runtime::spawn_blocking(move || {
    use base64::Engine as _;
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    let png_path = dir.join(format!("{stem}.png"));
    if !png_path.is_file() {
        return Err(format!("Screenshot not found: {stem}.png"));
    }

    let bytes =
        std::fs::read(&png_path).map_err(|e| format!("Failed to read screenshot: {e}"))?;
    if bytes.len() > 24 * 1024 * 1024 {
        return Err("Screenshot exceeds 24 MB limit".to_string());
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let sidecar_json = std::fs::read_to_string(dir.join(format!("{stem}.json"))).ok();
    let has_annotated = dir.join(format!("{stem}_annotated.png")).is_file();

    Ok(UiReviewSnapshotDetail {
        file_name: format!("{stem}.png"),
        stem,
        image_data_url: format!("data:image/png;base64,{b64}"),
        sidecar_json,
        has_annotated,
    })
    })
    .await
    .map_err(|e| format!("read_ui_review_snapshot task failed: {e}"))?
}

#[tauri::command]
pub fn save_ui_review_annotation(
    stem: String,
    annotated_png_base64: String,
    annotations_json: String,
    user_notes: String,
) -> Result<String, String> {
    use base64::Engine as _;
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to access ui-captures dir: {e}"))?;

    let raw_b64 = annotated_png_base64
        .split_once(',')
        .map(|(_, rhs)| rhs)
        .unwrap_or(&annotated_png_base64);
    let png_bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Invalid PNG base64 payload: {e}"))?;
    if png_bytes.len() > 24 * 1024 * 1024 {
        return Err("Annotated PNG exceeds 24 MB limit".to_string());
    }

    let annotated_path = dir.join(format!("{stem}_annotated.png"));
    std::fs::write(&annotated_path, &png_bytes)
        .map_err(|e| format!("Failed to write annotated PNG: {e}"))?;

    let meta_path = dir.join(format!("{stem}.json"));
    let mut meta: serde_json::Value = std::fs::read_to_string(&meta_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));

    if let Some(obj) = meta.as_object_mut() {
        obj.insert("userNotes".to_string(), serde_json::Value::String(user_notes));
        if let Ok(parsed_ann) = serde_json::from_str::<serde_json::Value>(&annotations_json) {
            obj.insert("annotations".to_string(), parsed_ann);
        }
        obj.insert(
            "annotatedFile".to_string(),
            serde_json::Value::String(format!("{stem}_annotated.png")),
        );
        obj.insert(
            "annotatedAtUtc".to_string(),
            serde_json::Value::String(chrono::Utc::now().to_rfc3339()),
        );
    }

    let pretty = serde_json::to_string_pretty(&meta)
        .map_err(|e| format!("Failed to serialize sidecar JSON: {e}"))?;
    std::fs::write(&meta_path, pretty)
        .map_err(|e| format!("Failed to write sidecar JSON: {e}"))?;

    Ok(annotated_path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn delete_ui_review_snapshot(stem: String) -> Result<(), String> {
    validate_capture_stem(&stem)?;
    let dir = resolve_ui_captures_dir();
    for suffix in [".png", "_annotated.png", ".json"] {
        let p = dir.join(format!("{stem}{suffix}"));
        if p.is_file() {
            let _ = std::fs::remove_file(&p);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_mining_snapshot(state: State<'_, AppState>) -> Result<db::MiningSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_mining_snapshot(&conn)
}

#[tauri::command]
pub fn reset_mining_session(state: State<'_, AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::reset_mining_session_now(&conn)
}

#[tauri::command]
pub fn get_hauler_stats(state: State<'_, AppState>) -> Result<db::HaulerStatsSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_hauler_stats(&conn)
}

#[tauri::command]
pub fn list_galnet_articles(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::GalnetArticle>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_galnet_articles(&conn, limit.unwrap_or(1000))
}

fn strip_galnet_html(raw: &str) -> String {
    let with_breaks = raw
        .replace("</p>", "\n\n")
        .replace("</P>", "\n\n")
        .replace("<br />", "\n")
        .replace("<br/>", "\n")
        .replace("<br>", "\n");
    let mut out = String::with_capacity(with_breaks.len());
    let mut in_tag = false;
    for ch in with_breaks.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&rsquo;", "'")
        .replace("&lsquo;", "'")
        .replace("&rdquo;", "\"")
        .replace("&ldquo;", "\"")
        .replace("&mdash;", " - ")
        .replace("&ndash;", "-")
        .trim()
        .to_string()
}

#[tauri::command]
pub async fn sync_live_galnet(state: State<'_, AppState>) -> Result<db::GalnetSyncResult, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        if db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false) {
            let total_cached = db::count_galnet_articles(&conn);
            return Ok(db::GalnetSyncResult {
                fetched: 0,
                newly_added: 0,
                total_cached,
                skipped_local_only: true,
            });
        }
    }

    let client = crate::shared_http_client();

    let now = chrono::Utc::now().to_rfc3339();
    let mut newly_added = 0usize;
    let mut fetched = 0usize;
    let mut next_url: Option<String> = Some(
        "https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article?sort=-field_galnet_date&page[limit]=50".to_string(),
    );
    let mut pages = 0usize;

    // Paginate through Frontier's full GalNet archive (~905+ articles); stops early on startup once caught up
    while let Some(url) = next_url.take() {
        pages += 1;
        if pages > 30 {
            break;
        }
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("GalNet fetch failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GalNet HTTP {}", resp.status()));
        }
        let payload: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("GalNet JSON parse failed: {e}"))?;

        let data = payload
            .get("data")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if data.is_empty() {
            break;
        }

        let mut page_added = 0usize;
        let current_total: usize;
        {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            for node in &data {
                let Some(attrs) = node.get("attributes") else {
                    continue;
                };
                let uid = attrs
                    .get("field_galnet_guid")
                    .or_else(|| node.get("id"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let title = attrs
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let galnet_date = attrs
                    .get("field_galnet_date")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let body_raw = attrs
                    .get("body")
                    .and_then(|b| b.get("value"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if uid.is_empty() || title.is_empty() {
                    continue;
                }
                let body = strip_galnet_html(body_raw);
                fetched += 1;
                if db::upsert_galnet_article(&conn, uid, title, galnet_date, &body, &now)? {
                    newly_added += 1;
                    page_added += 1;
                }
            }
            current_total = db::count_galnet_articles(&conn);
        }

        // If archive is already hydrated (>500) and this whole page was already cached, stop early
        if page_added == 0 && current_total >= 500 {
            break;
        }

        next_url = payload
            .get("links")
            .and_then(|l| l.get("next"))
            .and_then(|n| {
                n.as_str()
                    .or_else(|| n.get("href").and_then(|h| h.as_str()))
            })
            .map(|s| s.to_string());
    }

    let total_cached = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::count_galnet_articles(&conn)
    };
    Ok(db::GalnetSyncResult {
        fetched,
        newly_added,
        total_cached,
        skipped_local_only: false,
    })
}

#[tauri::command]
pub fn get_finance_snapshot(state: State<'_, AppState>) -> Result<db::FinanceSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_finance_snapshot(&conn)
}

#[tauri::command]
pub fn save_squadron_bank_state(
    state: State<'_, AppState>,
    bank: db::SquadronBankState,
) -> Result<db::SquadronBankState, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::save_squadron_bank(&conn, bank)
}

#[tauri::command]
pub fn get_multi_discipline_stats(
    state: State<'_, AppState>,
) -> Result<db::MultiDisciplineStats, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_multi_discipline_stats(&conn)
}

#[tauri::command]
pub fn list_tourist_beacons(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::TouristBeacon>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_tourist_beacons(&conn, limit.unwrap_or(2000))
}

#[tauri::command]
pub fn list_codex_entries(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::CodexEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_codex_entries(&conn, limit.unwrap_or(2000))
}

#[tauri::command]
pub fn search_lore_crossref(
    state: State<'_, AppState>,
    query: String,
    per_source_limit: Option<usize>,
) -> Result<db::CrossRefSearchResult, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::search_lore_crossref(&conn, &query, per_source_limit.unwrap_or(80))
}

#[tauri::command]
pub fn list_timeline_events(
    state: State<'_, AppState>,
) -> Result<Vec<db::TimelineEvent>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_timeline_events(&conn)
}

#[tauri::command]
pub fn get_lore_source_record(
    state: State<'_, AppState>,
    source_ref: String,
) -> Result<Option<db::CrossRefHit>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_lore_source_by_ref(&conn, &source_ref)
}

#[tauri::command]
pub fn list_field_logs(state: State<'_, AppState>) -> Result<Vec<db::FieldLogEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_field_logs(&conn)
}

#[tauri::command]
pub fn list_ytec_territory(
    state: State<'_, AppState>,
) -> Result<Vec<db::YtecTerritorySystem>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_ytec_territory(&conn)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RealtimeAuthTicket {
    pub supabase_url: String,
    pub anon_key: String,
    pub access_token: String,
    pub user_id: String,
}

/// Returns a short-lived Realtime WebSocket ticket for approved YTEC accounts.
/// Refresh tokens remain strictly inside Windows Credential Manager.
#[tauri::command]
pub async fn get_realtime_auth_ticket(
    state: State<'_, AppState>,
) -> Result<Option<RealtimeAuthTicket>, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if local_only {
        return Ok(None);
    }
    let Some(session) = crate::auth::discord_ytec::ensure_fresh_session().await else {
        return Ok(None);
    };
    if !session.approved || session.supabase_url.trim().is_empty() || session.access_token.is_empty() {
        return Ok(None);
    }
    Ok(Some(RealtimeAuthTicket {
        supabase_url: session.supabase_url,
        anon_key: session.anon_key,
        access_token: session.access_token,
        user_id: session.user_id,
    }))
}

/// Strictly one-way read-only Spansh lookup across ALL active Squadron overseen minor factions
/// (e.g. YKE Technologies + Xenological Protection Agency + any Architect-added allied factions).
#[tauri::command]
pub async fn sync_ytec_territory(
    state: State<'_, AppState>,
) -> Result<Vec<db::YtecTerritorySystem>, String> {
    let (local_only, active_factions) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs: Vec<db::SquadronFaction> = db::load_squadron_factions(&conn, &sq.id)?
            .into_iter()
            .filter(|f| f.is_active && !f.faction_name.trim().is_empty())
            .collect();
        (lo, facs)
    };
    if local_only {
        return Err("Skipped Spansh territory lookup (Hard Local-Only Mode enabled).".to_string());
    }
    if active_factions.is_empty() {
        return Err("No active minor factions configured in Squadron registry.".to_string());
    }

    let client = crate::shared_http_client();

    let mut by_address: std::collections::HashMap<i64, db::YtecTerritorySystem> =
        std::collections::HashMap::new();
    let now = chrono::Utc::now().to_rfc3339();

    for fac in &active_factions {
        for page in 0..8usize {
            let body = serde_json::json!({
                "filters": {
                    "minor_faction_presences": [
                        { "name": { "value": [&fac.faction_name] } }
                    ]
                },
                "sort": [{ "population": { "direction": "desc" } }],
                "size": 100,
                "page": page
            });
            let resp = client
                .post("https://spansh.co.uk/api/systems/search")
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Spansh request failed ({}): {e}", fac.faction_name))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Spansh returned HTTP {} for {}",
                    resp.status(),
                    fac.faction_name
                ));
            }
            let payload: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| format!("Spansh JSON parse: {e}"))?;
            let results = payload
                .get("results")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if results.is_empty() {
                break;
            }
            for item in &results {
                let sys_addr = item.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
                let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if sys_addr == 0 || name.is_empty() {
                    continue;
                }
                // Factions are already sorted primary -> secondary -> allied -> watch;
                // keep the highest-priority overseen faction if multiple share one system.
                if by_address.contains_key(&sys_addr) {
                    continue;
                }
                let x = item.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let y = item.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let z = item.get("z").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let population = item.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
                let ctrl = item
                    .get("controlling_minor_faction")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let fac_ctrl = ctrl.eq_ignore_ascii_case(&fac.faction_name);

                let mut fac_inf = 0.0f64;
                let mut active_state = "None".to_string();
                let mut conflict_state = String::new();
                if let Some(factions) = item.get("minor_faction_presences").and_then(|v| v.as_array()) {
                    for f in factions {
                        if f.get("name")
                            .and_then(|v| v.as_str())
                            .map(|n| n.eq_ignore_ascii_case(&fac.faction_name))
                            .unwrap_or(false)
                        {
                            fac_inf = f.get("influence").and_then(|v| v.as_f64()).unwrap_or(0.0);
                            let mut states_list: Vec<String> = Vec::new();
                            if let Some(arr) = f.get("active_states").and_then(|v| v.as_array()) {
                                for s in arr {
                                    if let Some(txt) = s.as_str() {
                                        if !txt.eq_ignore_ascii_case("None") && !txt.is_empty() {
                                            states_list.push(txt.to_string());
                                        }
                                    }
                                }
                            }
                            if states_list.is_empty() {
                                if let Some(st) = f.get("state").and_then(|v| v.as_str()) {
                                    if !st.is_empty() {
                                        states_list.push(st.to_string());
                                    }
                                }
                            }
                            if !states_list.is_empty() {
                                active_state = states_list.join(", ");
                                for st in &states_list {
                                    let low = st.to_lowercase();
                                    if low.contains("war")
                                        || low.contains("election")
                                        || low.contains("retreat")
                                    {
                                        conflict_state = st.clone();
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }

                by_address.insert(
                    sys_addr,
                    db::YtecTerritorySystem {
                        system_address: sys_addr,
                        name,
                        x,
                        y,
                        z,
                        population,
                        controlling_faction: ctrl,
                        ytec_controlling: fac_ctrl,
                        ytec_influence: fac_inf,
                        active_state,
                        conflict_state,
                        overseen_faction: fac.faction_name.clone(),
                        overseen_role: fac.role.clone(),
                        updated_at: now.clone(),
                    },
                );
            }
            if results.len() < 100 {
                break;
            }
        }
    }

    let all_systems: Vec<db::YtecTerritorySystem> = by_address.into_values().collect();
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::replace_ytec_territory(&conn, &all_systems)?;
    db::load_ytec_territory(&conn)
}

// ---------------------------------------------------------------------------
// Squadron Registry, Associated Minor Factions & Dynamic System Intake Probe
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_squadron_overview(
    state: State<'_, AppState>,
) -> Result<db::SquadronOverview, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let local_only = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };

    if !local_only {
        if let Some(ref s) = session {
            if let Ok(Some((remote_sq, remote_facs))) = ytec_client::pull_squadron_registry(s).await {
                if let Ok(conn) = state.db.lock() {
                    let _ = db::save_squadron_profile(&conn, &remote_sq);
                    for f in &remote_facs {
                        let _ = db::upsert_squadron_faction(&conn, f);
                    }
                }
            }
        }
    }

    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let squadron = db::load_squadron_profile(&conn)?;
    let factions = db::load_squadron_factions(&conn, &squadron.id)?;
    let (can_edit, member_role) = match session.as_ref() {
        Some(s) if s.approved => (s.role == "architect", s.role.clone()),
        Some(s) => (false, format!("pending ({})", s.role)),
        None => (true, "local-architect".to_string()),
    };

    Ok(db::SquadronOverview {
        squadron,
        factions,
        can_edit,
        member_role,
    })
}

#[tauri::command]
pub async fn update_squadron_profile(
    state: State<'_, AppState>,
    mut squadron: db::SquadronProfile,
) -> Result<db::SquadronProfile, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.approved || s.role != "architect" {
            return Err("Only an approved Squadron Architect can edit the Squadron Charter.".to_string());
        }
    }
    squadron.name = squadron.name.trim().to_string();
    squadron.tag = squadron.tag.trim().to_uppercase();
    if squadron.name.is_empty() || squadron.tag.is_empty() {
        return Err("Squadron name and 4-letter tag are required.".to_string());
    }
    squadron.updated_at = Utc::now().to_rfc3339();

    let updated_by = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::save_squadron_profile(&conn, &squadron)?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        db::resolve_active_profile(&conn, session.as_ref(), &pilot)
            .map(|p| p.cmdr_name)
            .unwrap_or_else(|_| "Architect".to_string())
    };
    if let Some(ref s) = session {
        let _ = ytec_client::push_squadron_profile(s, &squadron, &updated_by).await;
    }
    Ok(squadron)
}

#[tauri::command]
pub async fn upsert_squadron_faction(
    state: State<'_, AppState>,
    mut faction: db::SquadronFaction,
) -> Result<Vec<db::SquadronFaction>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.approved || s.role != "architect" {
            return Err("Only an approved Squadron Architect can modify overseen minor factions.".to_string());
        }
    }
    faction.faction_name = faction.faction_name.trim().to_string();
    if faction.faction_name.is_empty() {
        return Err("Minor faction name cannot be empty.".to_string());
    }
    if faction.id.trim().is_empty() {
        let slug: String = faction
            .faction_name
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        faction.id = format!("fac-{}-{}", slug.trim_matches('-'), Utc::now().timestamp());
    }
    faction.updated_at = Utc::now().to_rfc3339();

    let (updated_by, list) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let sq = db::load_squadron_profile(&conn)?;
        if faction.squadron_id.trim().is_empty() {
            faction.squadron_id = sq.id.clone();
        }
        db::upsert_squadron_faction(&conn, &faction)?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        let actor = db::resolve_active_profile(&conn, session.as_ref(), &pilot)
            .map(|p| p.cmdr_name)
            .unwrap_or_else(|_| "Architect".to_string());
        let facs = db::load_squadron_factions(&conn, &faction.squadron_id)?;
        (actor, facs)
    };
    if let Some(ref s) = session {
        let _ = ytec_client::push_squadron_faction(s, &faction, &updated_by).await;
    }
    Ok(list)
}

#[tauri::command]
pub async fn delete_squadron_faction(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<db::SquadronFaction>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.approved || s.role != "architect" {
            return Err("Only an approved Squadron Architect can remove overseen minor factions.".to_string());
        }
    }
    let list = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_faction(&conn, &id)?;
        let sq = db::load_squadron_profile(&conn)?;
        db::load_squadron_factions(&conn, &sq.id)?
    };
    if let Some(ref s) = session {
        let _ = ytec_client::delete_remote_squadron_faction(s, &id).await;
    }
    Ok(list)
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemBodySummary {
    pub body_id: i64,
    pub name: String,
    pub body_type: String,
    pub sub_type: String,
    pub distance_to_arrival_ls: f64,
    pub landable: bool,
    pub gravity_g: Option<f64>,
    pub surface_temp_k: Option<f64>,
    pub atmosphere: Option<String>,
    pub volcanism: Option<String>,
    pub ring_count: usize,
    pub bio_signals: i64,
    pub geo_signals: i64,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemStationSummary {
    pub name: String,
    pub station_type: String,
    pub controlling_faction: String,
    pub primary_economy: String,
    pub distance_to_arrival_ls: Option<f64>,
    pub large_pads: i64,
    pub medium_pads: i64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemFactionSummary {
    pub name: String,
    pub influence: f64,
    pub state: String,
    pub government: String,
    pub allegiance: String,
    pub is_controlling: bool,
    pub overseen_role: Option<String>,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemProbeResult {
    pub system_address: i64,
    pub name: String,
    pub coords_ly: [f64; 3],
    pub dist_from_hip_88323_ly: f64,
    pub population: i64,
    pub allegiance: String,
    pub government: String,
    pub security: String,
    pub primary_economy: String,
    pub secondary_economy: String,
    pub controlling_faction: String,
    pub star_count: usize,
    pub planet_count: usize,
    pub landable_count: usize,
    pub ringed_count: usize,
    pub bio_signal_total: i64,
    pub geo_signal_total: i64,
    pub max_distance_ls: f64,
    pub bodies: Vec<DynamicSystemBodySummary>,
    pub stations: Vec<DynamicSystemStationSummary>,
    pub factions: Vec<DynamicSystemFactionSummary>,
    pub source_notes: Vec<String>,
}

/// Dynamically ingests any Elite Dangerous star system read-only from Spansh + Ardent
/// (zero hardcoded system stats), matching minor factions against the Squadron registry.
#[tauri::command]
pub async fn probe_dynamic_system(
    state: State<'_, AppState>,
    system_name: String,
    system_address: Option<i64>,
) -> Result<DynamicSystemProbeResult, String> {
    let (local_only, overseen_map) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs = db::load_squadron_factions(&conn, &sq.id)?;
        let map: std::collections::HashMap<String, String> = facs
            .into_iter()
            .filter(|f| f.is_active)
            .map(|f| (f.faction_name.to_lowercase(), f.role))
            .collect();
        (lo, map)
    };
    if local_only {
        return Err("Dynamic system probe disabled while Hard Local-Only Mode is active.".to_string());
    }

    let clean_name = system_name.trim().to_string();
    let client = crate::shared_http_client();

    let mut source_notes: Vec<String> = Vec::new();
    let mut resolved_addr = system_address.filter(|&a| a > 0).unwrap_or(0);

    // Resolve id64 via Spansh name search when only the system name (e.g. "HIP 88536") is provided
    if resolved_addr == 0 {
        if clean_name.is_empty() {
            return Err("Provide a star system name or SystemAddress.".to_string());
        }
        let search_body = serde_json::json!({
            "filters": { "name": { "value": &clean_name } },
            "size": 5,
            "page": 0
        });
        let resp = client
            .post("https://spansh.co.uk/api/systems/search")
            .json(&search_body)
            .send()
            .await
            .map_err(|e| format!("Spansh system lookup failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh lookup HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh lookup JSON: {e}"))?;
        if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
            let exact = arr.iter().find(|r| {
                r.get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n.eq_ignore_ascii_case(&clean_name))
                    .unwrap_or(false)
            });
            let chosen = exact.or_else(|| arr.first());
            if let Some(c) = chosen {
                resolved_addr = c.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
            }
        }
        if resolved_addr == 0 {
            return Err(format!("Could not locate '{clean_name}' in Spansh public archive."));
        }
    }

    let dump_url = format!("https://spansh.co.uk/api/dump/{resolved_addr}");
    let dump_resp = client
        .get(&dump_url)
        .send()
        .await
        .map_err(|e| format!("Spansh dump fetch failed: {e}"))?;
    if !dump_resp.status().is_success() {
        return Err(format!(
            "Spansh dump HTTP {} for id64 {resolved_addr}",
            dump_resp.status()
        ));
    }
    let payload: serde_json::Value = dump_resp
        .json()
        .await
        .map_err(|e| format!("Spansh dump JSON parse: {e}"))?;
    let sys = payload.get("system").unwrap_or(&payload);
    source_notes.push(format!("Spansh dump id64:{resolved_addr}"));

    let name = sys
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&clean_name)
        .to_string();
    let coords = sys.get("coords");
    let x = coords.and_then(|c| c.get("x")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let y = coords.and_then(|c| c.get("y")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let z = coords.and_then(|c| c.get("z")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let dx = x - (-253.4375);
    let dy = y - 138.15625;
    let dz = z - 47.375;
    let dist_from_hip_88323_ly = (dx * dx + dy * dy + dz * dz).sqrt();

    let population = sys.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
    let allegiance = sys.get("allegiance").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let government = sys.get("government").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let security = sys.get("security").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let primary_economy = sys.get("primaryEconomy").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let secondary_economy = sys.get("secondaryEconomy").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let controlling_faction = sys
        .get("controllingFaction")
        .and_then(|v| v.get("name").and_then(|n| n.as_str()).or_else(|| v.as_str()))
        .unwrap_or("")
        .to_string();

    let mut star_count = 0usize;
    let mut planet_count = 0usize;
    let mut landable_count = 0usize;
    let mut ringed_count = 0usize;
    let mut bio_signal_total = 0i64;
    let mut geo_signal_total = 0i64;
    let mut max_distance_ls = 0.0f64;
    let mut bodies: Vec<DynamicSystemBodySummary> = Vec::new();
    let mut stations: Vec<DynamicSystemStationSummary> = Vec::new();
    let mut seen_stations: std::collections::HashSet<String> = std::collections::HashSet::new();

    let push_spansh_station = |st: &serde_json::Value,
                               stations: &mut Vec<DynamicSystemStationSummary>,
                               seen: &mut std::collections::HashSet<String>| {
        let sname = st.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        let stype = st.get("type").and_then(|v| v.as_str()).unwrap_or("Station").to_string();
        if sname.is_empty() || stype.to_lowercase().contains("carrier") {
            return;
        }
        if !seen.insert(sname.to_lowercase()) {
            return;
        }
        let pads = st.get("landingPads");
        stations.push(DynamicSystemStationSummary {
            name: sname,
            station_type: stype,
            controlling_faction: st
                .get("controllingFaction")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            primary_economy: st
                .get("primaryEconomy")
                .and_then(|v| v.as_str())
                .unwrap_or("Colony")
                .to_string(),
            distance_to_arrival_ls: st.get("distanceToArrival").and_then(|v| v.as_f64()),
            large_pads: pads.and_then(|p| p.get("large")).and_then(|v| v.as_i64()).unwrap_or(0),
            medium_pads: pads.and_then(|p| p.get("medium")).and_then(|v| v.as_i64()).unwrap_or(0),
            source: "spansh".to_string(),
        });
    };

    if let Some(arr) = sys.get("stations").and_then(|v| v.as_array()) {
        for st in arr {
            push_spansh_station(st, &mut stations, &mut seen_stations);
        }
    }

    if let Some(arr) = sys.get("bodies").and_then(|v| v.as_array()) {
        for b in arr {
            let btype = b.get("type").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if btype.eq_ignore_ascii_case("Barycentre") {
                continue;
            }
            if btype.eq_ignore_ascii_case("Star") {
                star_count += 1;
            } else {
                planet_count += 1;
            }
            let landable = b.get("isLandable").and_then(|v| v.as_bool()).unwrap_or(false);
            if landable {
                landable_count += 1;
            }
            let ring_count = b
                .get("rings")
                .and_then(|v| v.as_array())
                .map(|r| r.len())
                .unwrap_or(0);
            if ring_count > 0 {
                ringed_count += 1;
            }
            let dist = b.get("distanceToArrival").and_then(|v| v.as_f64()).unwrap_or(0.0);
            if dist > max_distance_ls {
                max_distance_ls = dist;
            }
            let mut bio = 0i64;
            let mut geo = 0i64;
            if let Some(sig_map) = b.get("signals").and_then(|s| s.get("signals")).and_then(|v| v.as_object()) {
                for (k, v) in sig_map {
                    let cnt = v.as_i64().unwrap_or(0);
                    let kl = k.to_lowercase();
                    if kl.contains("biological") {
                        bio += cnt;
                    } else if kl.contains("geological") {
                        geo += cnt;
                    }
                }
            }
            bio_signal_total += bio;
            geo_signal_total += geo;

            if let Some(bst) = b.get("stations").and_then(|v| v.as_array()) {
                for st in bst {
                    push_spansh_station(st, &mut stations, &mut seen_stations);
                }
            }

            bodies.push(DynamicSystemBodySummary {
                body_id: b.get("bodyId").and_then(|v| v.as_i64()).unwrap_or(0),
                name: b.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                body_type: btype,
                sub_type: b.get("subType").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                distance_to_arrival_ls: dist,
                landable,
                gravity_g: b.get("gravity").and_then(|v| v.as_f64()),
                surface_temp_k: b.get("surfaceTemperature").and_then(|v| v.as_f64()),
                atmosphere: b.get("atmosphereType").and_then(|v| v.as_str()).map(str::to_string),
                volcanism: b.get("volcanismType").and_then(|v| v.as_str()).map(str::to_string),
                ring_count,
                bio_signals: bio,
                geo_signals: geo,
            });
        }
    }
    bodies.sort_by_key(|b| b.body_id);

    // Best-effort Ardent station overlay for newly constructed Trailblazers stations/depots
    let ardent_url = ardent_stations_url(&name);
    if let Ok(resp) = client.get(&ardent_url).send().await {
        if resp.status().is_success() {
            if let Ok(arr) = resp.json::<Vec<serde_json::Value>>().await {
                let mut added = 0usize;
                for st in arr {
                    let sname = st.get("stationName").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                    let stype = st.get("stationType").and_then(|v| v.as_str()).unwrap_or("Station").to_string();
                    if sname.is_empty() || stype.to_lowercase().contains("carrier") {
                        continue;
                    }
                    if seen_stations.insert(sname.to_lowercase()) {
                        added += 1;
                        stations.push(DynamicSystemStationSummary {
                            name: sname,
                            station_type: stype,
                            controlling_faction: String::new(),
                            primary_economy: st
                                .get("economy")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Colony")
                                .to_string(),
                            distance_to_arrival_ls: st.get("distanceToArrival").and_then(|v| v.as_f64()),
                            large_pads: 0,
                            medium_pads: 0,
                            source: "ardent".to_string(),
                        });
                    }
                }
                if added > 0 {
                    source_notes.push(format!("Ardent +{added} live stations"));
                }
            }
        }
    }

    let mut factions: Vec<DynamicSystemFactionSummary> = Vec::new();
    if let Some(arr) = sys.get("factions").and_then(|v| v.as_array()) {
        for f in arr {
            let fname = f.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if fname.is_empty() {
                continue;
            }
            let overseen_role = overseen_map.get(&fname.to_lowercase()).cloned();
            factions.push(DynamicSystemFactionSummary {
                is_controlling: fname.eq_ignore_ascii_case(&controlling_faction),
                name: fname,
                influence: f.get("influence").and_then(|v| v.as_f64()).unwrap_or(0.0),
                state: f.get("state").and_then(|v| v.as_str()).unwrap_or("None").to_string(),
                government: f.get("government").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                allegiance: f.get("allegiance").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                overseen_role,
            });
        }
    }
    factions.sort_by(|a, b| b.influence.total_cmp(&a.influence));

    Ok(DynamicSystemProbeResult {
        system_address: resolved_addr,
        name,
        coords_ly: [x, y, z],
        dist_from_hip_88323_ly,
        population,
        allegiance,
        government,
        security,
        primary_economy,
        secondary_economy,
        controlling_faction,
        star_count,
        planet_count,
        landable_count,
        ringed_count,
        bio_signal_total,
        geo_signal_total,
        max_distance_ls,
        bodies,
        stations,
        factions,
        source_notes,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkControlledImportSummary {
    pub total_systems: usize,
    pub newly_added: usize,
    pub regions_count: usize,
    pub by_faction: std::collections::HashMap<String, usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionHydrationSummary {
    pub region_id: String,
    pub hydrated_now: usize,
    pub remaining_unhydrated: usize,
    pub failed: usize,
}

static ACTIVE_SYSTEM_SWITCH_SEQ: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

fn ardent_stations_url(system_name: &str) -> String {
    crate::sourcing::import_pipeline::ardent_stations_url(system_name)
}

#[tauri::command]
pub fn list_managed_systems(state: State<'_, AppState>) -> Result<Vec<db::ManagedSystem>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_managed_systems(&conn)
}

#[tauri::command]
pub async fn set_active_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<SystemSnapshot, String> {
    let req_seq = ACTIVE_SYSTEM_SWITCH_SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let (target_meta, has_local_bodies, local_only) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let meta = db::get_managed_system(&conn, system_address)?.ok_or_else(|| {
            format!("SystemAddress {system_address} is not registered in managed_systems.")
        })?;
        let has_bodies = db::has_hydrated_system_bodies(&conn, system_address);
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        (meta, has_bodies, local_only)
    };

    // Plan 39 F1 / D10 (b): Local-Only Mode never switches to a system with no local bodies,
    // whichever UI path requested the switch (Galactic Map, TitleBar, region map).
    if local_only && !has_local_bodies {
        return Err("Not cached · Local-Only Mode".to_string());
    }

    let mut import_warning: Option<String> = None;

    // Unified Enriched Import Pipeline (Plan 39 M39.4a): lazy switch / Galactic Map drill-down
    // runs the exact same enriched Spansh + Ardent import as manual adopt with in-flight dedupe.
    if (!target_meta.hydrated || !has_local_bodies) && !local_only {
        let import_res = crate::sourcing::import_pipeline::import_system_enriched(
            &app,
            &state,
            system_address,
            crate::sourcing::import_pipeline::ImportSystemOptions {
                fallback_name: target_meta.name.clone(),
                overseen_faction_hint: if target_meta.overseen_faction.is_empty() {
                    None
                } else {
                    Some(target_meta.overseen_faction.clone())
                },
                recluster: true,
            },
        )
        .await;
        if let Err(err) = import_res {
            if !has_local_bodies {
                return Err(format!("Failed to import {}: {err}", target_meta.name));
            }
            crate::diagnostics::log_line(
                "ERROR",
                "system.import",
                &format!(
                    "Unified enriched import fallback to cached bodies for {system_address}: {err}"
                ),
            );
            // Plan 39 F2: keep the switch, but surface the failure so the overlay offers Retry.
            import_warning = Some(format!(
                "Spansh import failed for {}; showing cached bodies. {err}",
                target_meta.name
            ));
        }
    }

    let is_latest =
        ACTIVE_SYSTEM_SWITCH_SEQ.load(std::sync::atomic::Ordering::SeqCst) == req_seq;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        if is_latest {
            db::set_active_system_address(&conn, system_address)?;
        }
        db::load_system_snapshot(&conn, None)?
    };
    if is_latest {
        let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    }
    let mut snap = snap;
    if is_latest {
        snap.import_warning = import_warning;
    }
    Ok(snap)
}

#[tauri::command]
pub async fn refresh_active_system_astrometry(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SystemSnapshot, String> {
    let (active_sys, fallback_name, faction_hint) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let addr = db::get_active_system_address(&conn);
        let meta = db::get_managed_system(&conn, addr)?;
        let name = meta
            .as_ref()
            .map(|m| m.name.clone())
            .unwrap_or_else(|| "HIP 88323".to_string());
        let fac = meta.map(|m| m.overseen_faction).unwrap_or_default();
        (addr, name, fac)
    };
    let _outcome = crate::sourcing::import_pipeline::import_system_enriched(
        &app,
        &state,
        active_sys,
        crate::sourcing::import_pipeline::ImportSystemOptions {
            fallback_name,
            overseen_faction_hint: if faction_hint.is_empty() {
                None
            } else {
                Some(faction_hint)
            },
            recluster: true,
        },
    )
    .await?;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::load_system_snapshot(&conn, None)?
    };
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}

#[tauri::command]
pub async fn import_all_controlled_systems(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<BulkControlledImportSummary, String> {
    let (local_only, active_factions, existing_addrs) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs: Vec<String> = db::load_squadron_factions(&conn, &sq.id)?
            .into_iter()
            .filter(|f| f.is_active)
            .map(|f| f.faction_name)
            .collect();
        let existing: std::collections::HashSet<i64> = db::list_managed_systems(&conn)?
            .into_iter()
            .map(|m| m.system_address)
            .collect();
        (local_only, facs, existing)
    };

    if local_only {
        return Err("Local-Only Mode is active. Disable it in Settings to import controlled systems from Spansh.".to_string());
    }
    if active_factions.is_empty() {
        return Err("No active overseen minor factions configured in Squadron Registry.".to_string());
    }

    let client = crate::shared_http_client();

    let mut fetched: Vec<serde_json::Value> = Vec::new();
    let mut expected_total: Option<usize> = None;
    for page in 0..40 {
        let body = serde_json::json!({
            "filters": {
                "controlling_minor_faction": { "value": &active_factions }
            },
            "sort": [
                { "population": { "direction": "desc" } },
                { "id64": { "direction": "asc" } }
            ],
            "size": 50,
            "page": page
        });
        let resp = client
            .post("https://spansh.co.uk/api/systems/search")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Spansh controlled-systems search failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh controlled-systems HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh search JSON: {e}"))?;
        if expected_total.is_none() {
            expected_total = json
                .get("count")
                .and_then(|v| v.as_u64())
                .map(|c| c as usize);
        }
        let arr = json
            .get("results")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let batch_len = arr.len();
        fetched.extend(arr);
        if batch_len < 50 || expected_total.map(|tot| fetched.len() >= tot).unwrap_or(false) {
            break;
        }
    }

    let now = Utc::now().to_rfc3339();
    let mut newly_added = 0usize;
    let mut by_faction: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut seen_addrs: std::collections::HashSet<i64> = std::collections::HashSet::new();

    let (all_managed, regions) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        for r in &fetched {
            let Some(addr) = r.get("id64").and_then(|v| v.as_i64()).filter(|&a| a > 0) else {
                continue;
            };
            if !seen_addrs.insert(addr) {
                continue;
            }
            let Some(name) = r.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let ctrl = r
                .get("controlling_minor_faction")
                .and_then(|v| v.as_str())
                .unwrap_or("YKE Technologies")
                .to_string();
            *by_faction.entry(ctrl.clone()).or_insert(0) += 1;
            if !existing_addrs.contains(&addr) {
                newly_added += 1;
            }
            let x = r.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let y = r.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let z = r.get("z").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let pop = r.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
            let econ = r
                .get("primary_economy")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let body_count = r.get("body_count").and_then(|v| v.as_i64()).unwrap_or(0);

            let sys = db::ManagedSystem {
                system_address: addr,
                name: name.to_string(),
                star_pos_ly: [x, y, z],
                overseen_faction: ctrl,
                is_home: addr == 560182888811,
                body_count,
                region_id: None,
                control_status: "controlled".to_string(),
                population: pop,
                primary_economy: econ,
                hydrated: addr == 560182888811,
                adopted_at: now.clone(),
            };
            db::upsert_managed_system(&conn, &sys)?;
        }

        let regions = crate::sourcing::regions::assign_spatial_regions(&conn, 15.0)?;
        let all_managed = db::list_managed_systems(&conn)?;
        (all_managed, regions)
    };

    // Best-effort batch propagate imported regions & controlled systems for Architects
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        if session.approved && session.role == "architect" {
            let _ = ytec_client::push_colony_regions_batch(
                &session,
                &regions,
                session.cmdr_name.as_deref(),
            )
            .await;
            let _ = ytec_client::push_managed_systems_batch(
                &session,
                &all_managed,
                session.cmdr_name.as_deref(),
            )
            .await;
        }
    }

    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(BulkControlledImportSummary {
        total_systems: all_managed.len(),
        newly_added,
        regions_count: regions.len(),
        by_faction,
    })
}

#[tauri::command]
pub async fn hydrate_region_systems(
    app: AppHandle,
    state: State<'_, AppState>,
    region_id: String,
    max_count: Option<usize>,
) -> Result<RegionHydrationSummary, String> {
    let limit = max_count.unwrap_or(10).clamp(1, 25);
    let (local_only, pending) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let list: Vec<db::ManagedSystem> = db::list_managed_systems(&conn)?
            .into_iter()
            .filter(|m| {
                m.region_id.as_deref() == Some(region_id.as_str())
                    && (!m.hydrated || !db::has_hydrated_system_bodies(&conn, m.system_address))
            })
            .collect();
        (local_only, list)
    };
    if local_only {
        return Err("Local-Only Mode is active. Disable it in Settings to hydrate region systems.".to_string());
    }

    let mut hydrated_now = 0usize;
    let mut failed = 0usize;
    for (idx, sys) in pending.iter().take(limit).enumerate() {
        if idx > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(320)).await;
        }
        match crate::sourcing::import_pipeline::import_system_enriched(
            &app,
            &state,
            sys.system_address,
            crate::sourcing::import_pipeline::ImportSystemOptions {
                fallback_name: sys.name.clone(),
                overseen_faction_hint: if sys.overseen_faction.is_empty() {
                    None
                } else {
                    Some(sys.overseen_faction.clone())
                },
                recluster: false,
            },
        )
        .await
        {
            Ok(_) => {
                hydrated_now += 1;
            }
            Err(_) => {
                failed += 1;
            }
        }
    }

    if hydrated_now > 0 {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let _ = crate::sourcing::regions::assign_spatial_regions(&conn, 15.0);
    }

    let remaining_unhydrated = pending.len().saturating_sub(hydrated_now);
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(RegionHydrationSummary {
        region_id,
        hydrated_now,
        remaining_unhydrated,
        failed,
    })
}

#[tauri::command]
pub async fn update_colony_region(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    name: String,
    color_hex: String,
    description: String,
) -> Result<Vec<db::ColonyRegion>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if s.role != "architect" {
            return Err("Only Squadron Architects can customize shared Colony Regions.".to_string());
        }
    }
    let (regions, updated_reg) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::update_colony_region_meta(&conn, &id, &name, &color_hex, &description)?;
        let list = db::list_colony_regions(&conn)?;
        let target = list.iter().find(|r| r.id == id).cloned();
        (list, target)
    };
    if let (Some(ref s), Some(ref reg)) = (session, updated_reg) {
        let _ = ytec_client::push_colony_region(s, reg, s.cmdr_name.as_deref()).await;
    }
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(regions)
}

#[tauri::command]
pub async fn remove_managed_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<SystemSnapshot, String> {
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::delete_managed_system(&conn, system_address)?;
        db::load_system_snapshot(&conn, None)?
    };
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        let _ = ytec_client::delete_remote_managed_system(&session, system_address).await;
    }
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}

#[tauri::command]
pub async fn adopt_managed_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_name: String,
    system_address: Option<i64>,
    overseen_faction: Option<String>,
) -> Result<SystemSnapshot, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    if local_only {
        return Err(
            "Local-Only Mode is active. Disable Local-Only Mode in Settings to adopt new systems from Spansh."
                .to_string(),
        );
    }

    let clean_name = system_name.trim().to_string();
    let client = crate::shared_http_client();

    let mut resolved_addr = system_address.filter(|&a| a > 0).unwrap_or(0);
    if resolved_addr == 0 {
        if clean_name.is_empty() {
            return Err("Provide a star system name or SystemAddress to adopt.".to_string());
        }
        let search_body = serde_json::json!({
            "filters": { "name": { "value": &clean_name } },
            "size": 5,
            "page": 0
        });
        let resp = client
            .post("https://spansh.co.uk/api/systems/search")
            .json(&search_body)
            .send()
            .await
            .map_err(|e| format!("Spansh system lookup failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh lookup HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh lookup JSON: {e}"))?;
        if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
            let exact = arr.iter().find(|r| {
                r.get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n.eq_ignore_ascii_case(&clean_name))
                    .unwrap_or(false)
            });
            if let Some(c) = exact.or_else(|| arr.first()) {
                resolved_addr = c.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
            }
        }
        if resolved_addr == 0 {
            return Err(format!(
                "Could not locate '{clean_name}' in Spansh public archive."
            ));
        }
    }

    let outcome = crate::sourcing::import_pipeline::import_system_enriched(
        &app,
        &state,
        resolved_addr,
        crate::sourcing::import_pipeline::ImportSystemOptions {
            fallback_name: clean_name,
            overseen_faction_hint: overseen_faction,
            recluster: true,
        },
    )
    .await?;

    let managed = outcome.managed;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_active_system_address(&conn, managed.system_address)?;
        db::load_system_snapshot(&conn, None)?
    };

    // Best-effort propagate newly adopted system to YTEC Supabase managed_systems for Architects
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        let _ = ytec_client::push_managed_system(
            &session,
            &managed,
            session.cmdr_name.as_deref(),
        )
        .await;
    }

    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}

// ---------------------------------------------------------------------------
// Plan 53: Release-Ready Local Control Bridge (OFF by default, per-account)
// ---------------------------------------------------------------------------

fn resolve_active_account_id(state: &State<'_, AppState>) -> Result<String, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let pilot = db::load_pilot_state(&conn)?;
    let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
    Ok(profile.user_id)
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn get_control_bridge_status(
    state: State<'_, AppState>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let user_id = resolve_active_account_id(&state)?;
    let prefs = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::load_account_control_bridge_prefs(&conn, &user_id)
    };
    let mut rt = state
        .control_bridge
        .lock()
        .map_err(|_| "control_bridge lock poisoned".to_string())?;
    rt.account_user_id = user_id;
    if !rt.running {
        rt.port = prefs.port;
    }
    Ok(rt.status())
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub async fn set_control_bridge_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let user_id = resolve_active_account_id(&state)?;
    let target_port = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let current = db::load_account_control_bridge_prefs(&conn, &user_id);
        port.unwrap_or(current.port).max(1024)
    };

    if !enabled {
        {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            let _ = db::save_account_control_bridge_prefs(&conn, &user_id, false, Some(target_port));
        }
        return crate::control_bridge::stop_control_bridge_server(&app);
    }

    match crate::control_bridge::start_control_bridge_server(app, user_id.clone(), target_port).await {
        Ok(status) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::save_account_control_bridge_prefs(&conn, &user_id, true, Some(target_port));
            }
            Ok(status)
        }
        Err(err) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::save_account_control_bridge_prefs(&conn, &user_id, false, Some(target_port));
            }
            Err(err)
        }
    }
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn regenerate_control_bridge_token(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<crate::control_bridge::ControlBridgeStatus, String> {
    let status = {
        let mut rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.regenerate_token()?;
        rt.status()
    };
    let _ = app.emit("control-bridge://status", &status);
    Ok(status)
}

#[cfg(any(debug_assertions, feature = "dev-bridge"))]
#[tauri::command]
pub fn control_bridge_reply(
    state: State<'_, AppState>,
    request_id: String,
    ok: bool,
    payload: Option<serde_json::Value>,
    error: Option<String>,
) -> Result<(), String> {
    let pending = {
        let rt = state
            .control_bridge
            .lock()
            .map_err(|_| "control_bridge lock poisoned".to_string())?;
        rt.pending_replies.clone()
    };
    let result = if ok {
        Ok(payload.unwrap_or_else(|| serde_json::json!({})))
    } else {
        Err(error.unwrap_or_else(|| "Frontend bridge request failed.".to_string()))
    };
    let _ = pending.resolve(&request_id, result);
    Ok(())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn get_control_bridge_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "available": false,
        "enabled": false,
        "running": false,
        "endpoint": null,
        "port": 47321,
        "bearerToken": "",
        "lastError": null,
        "accountUserId": "local:default",
        "discoveryFilePath": "",
        "startedAt": null
    }))
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub async fn set_control_bridge_enabled(
    _enabled: bool,
    _port: Option<u16>,
) -> Result<serde_json::Value, String> {
    Err("Local Control Bridge is excluded from this release build.".to_string())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn regenerate_control_bridge_token() -> Result<serde_json::Value, String> {
    Err("Local Control Bridge is excluded from this release build.".to_string())
}

#[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
#[tauri::command]
pub fn control_bridge_reply(
    _request_id: String,
    _ok: bool,
    _payload: Option<serde_json::Value>,
    _error: Option<String>,
) -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Dev-Only Localhost MCP Status Aliases & 3-Way Relic Forum (stripped in release)
// ---------------------------------------------------------------------------

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn get_dev_mcp_status(
    state: State<'_, AppState>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    let cb = state
        .control_bridge
        .lock()
        .map_err(|_| "control_bridge lock poisoned".to_string())?
        .status();
    let forum_count = state
        .dev_mcp
        .lock()
        .map(|m| m.forum_messages.len())
        .unwrap_or(0);
    Ok(crate::ai_core::dev_mcp::DevMcpStatus {
        available: true,
        enabled: cb.enabled,
        running: cb.running,
        endpoint: cb.endpoint,
        port: cb.port,
        bearer_token: cb.bearer_token,
        last_error: cb.last_error,
        forum_message_count: forum_count,
    })
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn get_dev_mcp_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "available": false,
        "enabled": false,
        "running": false,
        "endpoint": null,
        "port": 47321,
        "bearerToken": "",
        "lastError": null,
        "forumMessageCount": 0
    }))
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    let cb = set_control_bridge_enabled(app, state.clone(), enabled, port).await?;
    let forum_count = state
        .dev_mcp
        .lock()
        .map(|m| m.forum_messages.len())
        .unwrap_or(0);
    Ok(crate::ai_core::dev_mcp::DevMcpStatus {
        available: true,
        enabled: cb.enabled,
        running: cb.running,
        endpoint: cb.endpoint,
        port: cb.port,
        bearer_token: cb.bearer_token,
        last_error: cb.last_error,
        forum_message_count: forum_count,
    })
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    _enabled: bool,
    _port: Option<u16>,
) -> Result<serde_json::Value, String> {
    Err("Dev MCP Server is disabled unless built with --features ai-core.".to_string())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn list_dev_forum_messages(
    state: State<'_, AppState>,
) -> Result<Vec<crate::ai_core::dev_mcp::DevForumMessage>, String> {
    let mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    Ok(mcp.forum_messages.clone())
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn list_dev_forum_messages() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn post_dev_forum_message(
    app: AppHandle,
    state: State<'_, AppState>,
    role: String,
    sender: String,
    text: String,
    thinking: Option<String>,
) -> Result<crate::ai_core::dev_mcp::DevForumMessage, String> {
    let msg = {
        let mut mcp = state
            .dev_mcp
            .lock()
            .map_err(|_| "dev_mcp lock poisoned".to_string())?;
        mcp.push_forum_message(&role, &sender, &text, thinking)
    };
    let _ = app.emit("dev-forum-message", &msg);
    Ok(msg)
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn post_dev_forum_message(
    _role: String,
    _sender: String,
    _text: String,
    _thinking: Option<String>,
) -> Result<serde_json::Value, String> {
    Err("Dev Forum is disabled unless built with --features ai-core.".to_string())
}

#[cfg(all(debug_assertions, feature = "ai-core"))]
#[tauri::command]
pub fn clear_dev_forum_messages(state: State<'_, AppState>) -> Result<(), String> {
    let mut mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    mcp.forum_messages.clear();
    Ok(())
}

#[cfg(not(all(debug_assertions, feature = "ai-core")))]
#[tauri::command]
pub fn clear_dev_forum_messages() -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Dev-Only Page-Scoped Quick Notes (ui-captures/DEV_NOTES.md)
// ---------------------------------------------------------------------------

#[cfg(debug_assertions)]
#[tauri::command]
pub fn append_dev_note(page: String, context: String, text: String) -> Result<String, String> {
    use std::io::Write;
    let clean = text.trim();
    if clean.is_empty() {
        return Err("Note text is empty.".to_string());
    }
    let dir = resolve_ui_captures_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create ui-captures dir: {e}"))?;
    let path = dir.join("DEV_NOTES.md");
    let now = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
    let entry = format!(
        "## [{now}] Page: `{page}`\n> {context}\n\n{clean}\n\n---\n\n"
    );
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("Failed to open DEV_NOTES.md: {e}"))?;
    file.write_all(entry.as_bytes())
        .map_err(|e| format!("Failed to write DEV_NOTES.md: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn append_dev_note(_page: String, _context: String, _text: String) -> Result<String, String> {
    Err("Dev Notes are disabled in release builds.".to_string())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn read_dev_notes() -> Result<String, String> {
    let path = resolve_ui_captures_dir().join("DEV_NOTES.md");
    if !path.is_file() {
        return Ok(String::new());
    }
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read DEV_NOTES.md: {e}"))
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn read_dev_notes() -> Result<String, String> {
    Ok(String::new())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn clear_dev_notes() -> Result<(), String> {
    let path = resolve_ui_captures_dir().join("DEV_NOTES.md");
    if path.is_file() {
        std::fs::write(&path, "").map_err(|e| format!("Failed to clear DEV_NOTES.md: {e}"))?;
    }
    Ok(())
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn clear_dev_notes() -> Result<(), String> {
    Ok(())
}

// ---------------------------------------------------------------------------
// Per-Display Viewport & True WebView Zoom (Plan 30)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_current_display(app: AppHandle) -> Result<Option<crate::display::DisplayInfo>, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(None);
    };
    Ok(crate::display::resolve_current_display(&win))
}

#[tauri::command]
pub fn list_displays(app: AppHandle) -> Result<Vec<crate::display::DisplayInfo>, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(Vec::new());
    };
    Ok(crate::display::list_window_displays(&win))
}

#[tauri::command]
pub fn set_ui_zoom(app: AppHandle, scale: f64) -> Result<f64, String> {
    let clamped = crate::display::clamp_ui_zoom(scale);
    if let Some(win) = app.get_webview_window("main") {
        win.set_zoom(clamped)
            .map_err(|e| format!("Failed to apply WebView zoom ({clamped}): {e}"))?;
    }
    Ok(clamped)
}

#[tauri::command]
pub fn adapt_window_to_display(app: AppHandle, zoom: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        crate::display::adapt_window_bounds_for_display(&win, zoom)?;
    }
    Ok(())
}

#[cfg(test)]
mod command_url_tests {
    use super::*;

    #[test]
    fn ardent_stations_url_percent_encodes_special_characters() {
        let u = ardent_stations_url("BD+22 3878 #1 'Alpha'");
        assert_eq!(
            u,
            "https://api.ardent-insight.com/v2/system/name/BD+22%203878%20%231%20'Alpha'/stations"
        );
        // Ensure `+` in star designations and `#` fragments never break the URL path
        let parsed = url::Url::parse(&u).expect("valid encoded URL");
        let segs: Vec<&str> = parsed.path_segments().unwrap().collect();
        assert_eq!(segs.last().copied(), Some("stations"));
        assert!(parsed.fragment().is_none());
    }
}

// ---- Plan 37: colony asset planned names & ARX rename calculator ----

#[tauri::command]
pub fn list_asset_planned_names(
    state: State<'_, AppState>,
    system_address: Option<i64>,
) -> Result<Vec<db::AssetPlannedName>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_asset_planned_names(&conn, system_address)
}

#[tauri::command]
pub fn upsert_asset_planned_name(
    state: State<'_, AppState>,
    entry: db::AssetPlannedName,
) -> Result<db::AssetPlannedName, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::upsert_asset_planned_name(&conn, entry)
}

#[tauri::command]
pub fn delete_asset_planned_name(
    state: State<'_, AppState>,
    system_address: i64,
    asset_key: String,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::delete_asset_planned_name(&conn, system_address, &asset_key)
}

#[tauri::command]
pub fn get_arx_rename_settings(
    state: State<'_, AppState>,
) -> Result<db::ArxRenameSettings, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(db::get_arx_rename_settings(&conn))
}

#[tauri::command]
pub fn set_arx_rename_rate(
    state: State<'_, AppState>,
    rate: Option<i64>,
) -> Result<db::ArxRenameSettings, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_arx_rename_rate(&conn, rate)
}

#[tauri::command]
pub fn mark_arx_rename_legacy_migrated(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::mark_arx_rename_legacy_migrated(&conn)
}

#[tauri::command]
pub fn get_arx_rename_calc_state(
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<Option<String>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::get_arx_rename_calc_state(&conn, system_address)
}

#[tauri::command]
pub fn save_arx_rename_calc_state(
    state: State<'_, AppState>,
    system_address: i64,
    calc_state: db::ArxRenameCalcState,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::save_arx_rename_calc_state(&conn, system_address, &calc_state)
}

#[tauri::command]
pub fn list_colony_rename_assets(
    state: State<'_, AppState>,
) -> Result<Vec<db::ColonyRenameSystemAssets>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_colony_rename_assets(&conn)
}

// ---------------------------------------------------------------------------
// Plan 33 — Nadir domain intelligence: episodic memory, compute tier, staged model gate.
// All commands refuse while Nadir is disabled so Zero-AI Mode performs no AI-side work.
// ---------------------------------------------------------------------------

#[cfg(feature = "ai-core")]
fn plan33_require_nadir_enabled(state: &State<'_, AppState>) -> Result<(), String> {
    let ai = state
        .ai_core
        .lock()
        .map_err(|_| "AI core lock poisoned".to_string())?;
    if !ai.enabled {
        return Err("Nadir is disabled; this is unavailable in Zero-AI Mode.".to_string());
    }
    Ok(())
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn list_nadir_memory(
    state: State<'_, AppState>,
) -> Result<Vec<ai_core::domain_intel::MemoryEpisode>, String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    let conn = di::open_memory(&di::default_memory_path())?;
    let _ = di::sync_memory_from_transcripts(&conn, &ai_core::default_transcripts_dir());
    di::list_episodes(&conn)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn update_nadir_memory_episode(
    state: State<'_, AppState>,
    id: i64,
    summary: String,
) -> Result<(), String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    let conn = di::open_memory(&di::default_memory_path())?;
    di::update_episode(&conn, id, &summary)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn delete_nadir_memory_episode(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    let conn = di::open_memory(&di::default_memory_path())?;
    di::delete_episode(&conn, id)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn clear_nadir_memory(state: State<'_, AppState>) -> Result<(), String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    let conn = di::open_memory(&di::default_memory_path())?;
    di::clear_memory(&conn)?;
    // Plan 34: clearing memory also drops the associative graph and idle briefs.
    ai_core::moonshot::ensure_moonshot_schema(&conn)?;
    ai_core::moonshot::clear_graph_and_briefs(&conn)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_nadir_compute_tier(
    state: State<'_, AppState>,
) -> Result<ai_core::domain_intel::ComputeTierStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    Ok(di::resolve_compute_tier(
        &di::load_requested_tier(),
        ai_core::resource_budget::elite_dangerous_running(),
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn set_nadir_compute_tier(
    state: State<'_, AppState>,
    tier: String,
) -> Result<ai_core::domain_intel::ComputeTierStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    use crate::ai_core::domain_intel as di;
    let saved = di::save_requested_tier(&tier)?;
    Ok(di::resolve_compute_tier(
        &saved,
        ai_core::resource_budget::elite_dangerous_running(),
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_nadir_staged_model(
    state: State<'_, AppState>,
) -> Result<ai_core::domain_intel::StagedModelStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    Ok(ai_core::domain_intel::staged_model_status(
        &ai_core::default_model_path(),
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn approve_nadir_staged_model(
    state: State<'_, AppState>,
) -> Result<ai_core::domain_intel::StagedModelStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    ai_core::domain_intel::approve_staged_model()?;
    Ok(ai_core::domain_intel::staged_model_status(
        &ai_core::default_model_path(),
    ))
}

#[cfg(feature = "ai-core")]
fn plan33_persist_pin(state: &State<'_, AppState>, model_sha: &str) -> Result<(), String> {
    let binary_sha = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.stop_sidecar();
        ai.pinned_model_sha256 = model_sha.to_string();
        ai.model_verified = false;
        ai.pinned_binary_sha256.clone()
    };
    if let Ok((user_id, _)) = resolve_active_account_and_prefs(state) {
        if let Ok(conn) = state.db.lock() {
            let _ = db::save_account_ai_core_shas(&conn, &user_id, &binary_sha, model_sha);
        }
    }
    Ok(())
}

/// Activates an approved, checksum-matching staged model. The previous model is kept for rollback.
/// The sidecar is stopped; the next start re-verifies the new pinned checksum.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn activate_nadir_staged_model(
    state: State<'_, AppState>,
) -> Result<ai_core::domain_intel::StagedModelStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    let current_pin = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if ai.in_flight_queries > 0 {
            return Err("A Nadir query is in flight; try again when it finishes.".to_string());
        }
        // Release the model file before replacing it (Windows locks files held by llama-server).
        ai.stop_sidecar();
        ai.pinned_model_sha256.clone()
    };
    let new_sha =
        ai_core::domain_intel::activate_staged_model(&ai_core::default_model_path(), &current_pin)?;
    plan33_persist_pin(&state, &new_sha)?;
    Ok(ai_core::domain_intel::staged_model_status(
        &ai_core::default_model_path(),
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn rollback_nadir_model(
    state: State<'_, AppState>,
) -> Result<ai_core::domain_intel::StagedModelStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if ai.in_flight_queries > 0 {
            return Err("A Nadir query is in flight; try again when it finishes.".to_string());
        }
        ai.stop_sidecar();
    }
    let restored = ai_core::domain_intel::rollback_model(&ai_core::default_model_path())?;
    plan33_persist_pin(&state, &restored)?;
    Ok(ai_core::domain_intel::staged_model_status(
        &ai_core::default_model_path(),
    ))
}

// ---------------------------------------------------------------------------
// Plan 34 — Nadir Moonshot: sleep-time briefs, associative graph memory,
// micro-LoRA adapter gate, cockpit-speed options. All local; all refuse in Zero-AI Mode.
// ---------------------------------------------------------------------------

#[cfg(feature = "ai-core")]
fn plan34_pinned_model_sha(state: &State<'_, AppState>) -> Result<String, String> {
    let ai = state
        .ai_core
        .lock()
        .map_err(|_| "AI core lock poisoned".to_string())?;
    Ok(ai.pinned_model_sha256.clone())
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn get_nadir_moonshot_status(
    state: State<'_, AppState>,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    let pinned = plan34_pinned_model_sha(&state)?;
    ai_core::moonshot::moonshot_status(&pinned)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn set_nadir_moonshot_prefs(
    state: State<'_, AppState>,
    prefs: ai_core::moonshot::MoonshotPrefs,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    ai_core::moonshot::save_prefs(&prefs)?;
    let pinned = plan34_pinned_model_sha(&state)?;
    ai_core::moonshot::moonshot_status(&pinned)
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn clear_nadir_sleep_briefs(
    state: State<'_, AppState>,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    let conn = ai_core::moonshot::open_store()?;
    ai_core::moonshot::clear_sleep_briefs(&conn)?;
    drop(conn);
    let pinned = plan34_pinned_model_sha(&state)?;
    ai_core::moonshot::moonshot_status(&pinned)
}

/// Rebuilds episode-to-lore links and returns associative recall for a prompt (Settings preview).
#[cfg(feature = "ai-core")]
#[tauri::command]
pub async fn rebuild_nadir_memory_graph(
    state: State<'_, AppState>,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    let pinned = plan34_pinned_model_sha(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let conn = ai_core::moonshot::open_store()?;
        ai_core::moonshot::consolidate_memory_graph(&conn)?;
        drop(conn);
        ai_core::moonshot::moonshot_status(&pinned)
    })
    .await
    .map_err(|e| format!("rebuild_nadir_memory_graph task failed: {e}"))?
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn preview_nadir_associative_recall(
    state: State<'_, AppState>,
    prompt: String,
) -> Result<Vec<ai_core::moonshot::GraphRecallHit>, String> {
    plan33_require_nadir_enabled(&state)?;
    let conn = ai_core::moonshot::open_store()?;
    Ok(ai_core::moonshot::associative_recall(
        &conn,
        &prompt,
        "",
        ai_core::moonshot::GRAPH_RECALL_LIMIT,
    ))
}

/// Deterministic router readout for the current prompt (no model call).
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn preview_nadir_router(
    state: State<'_, AppState>,
    prompt: String,
    system_context: Option<String>,
) -> Result<ai_core::moonshot::RouterDecision, String> {
    plan33_require_nadir_enabled(&state)?;
    Ok(ai_core::moonshot::route(
        &prompt,
        system_context.as_deref().unwrap_or(""),
        None,
    ))
}

#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn approve_nadir_adapter(
    state: State<'_, AppState>,
    specialty: String,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    let pinned = plan34_pinned_model_sha(&state)?;
    ai_core::moonshot::approve_adapter(specialty.trim(), &pinned)?;
    ai_core::moonshot::moonshot_status(&pinned)
}

/// Rollback: un-approves every adapter. Takes effect on the next sidecar start.
#[cfg(feature = "ai-core")]
#[tauri::command]
pub fn rollback_nadir_adapters(
    state: State<'_, AppState>,
) -> Result<ai_core::moonshot::MoonshotStatus, String> {
    plan33_require_nadir_enabled(&state)?;
    ai_core::moonshot::rollback_adapters()?;
    let pinned = plan34_pinned_model_sha(&state)?;
    ai_core::moonshot::moonshot_status(&pinned)
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn list_nadir_memory() -> Result<Vec<Value>, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn update_nadir_memory_episode(_id: i64, _summary: String) -> Result<(), String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn delete_nadir_memory_episode(_id: i64) -> Result<(), String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn clear_nadir_memory() -> Result<(), String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_nadir_compute_tier() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn set_nadir_compute_tier(_tier: String) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_nadir_staged_model() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn approve_nadir_staged_model() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn activate_nadir_staged_model() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn rollback_nadir_model() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn get_nadir_moonshot_status() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn set_nadir_moonshot_prefs(_prefs: Value) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn clear_nadir_sleep_briefs() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub async fn rebuild_nadir_memory_graph() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn preview_nadir_associative_recall(_prompt: String) -> Result<Vec<Value>, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn preview_nadir_router(_prompt: String, _system_context: Option<String>) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn approve_nadir_adapter(_specialty: String) -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

#[cfg(not(feature = "ai-core"))]
#[tauri::command]
pub fn rollback_nadir_adapters() -> Result<Value, String> {
    Err("AI Core (Nadir) is excluded from this release build.".to_string())
}

// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpcSyncResult {
    pub uploaded: usize,
    pub pulled: usize,
    pub upload_allowed: bool,
    pub pull_allowed: bool,
    pub throttled: bool,
    pub message: String,
    pub prefs: db::NpcRegistryPrefs,
}

#[tauri::command]
pub fn list_npc_encounters(
    state: State<'_, AppState>,
    filter: Option<db::NpcEncounterFilter>,
    scope: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<db::NpcEncounter>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let filter = filter.unwrap_or_default();
    let scope = scope.unwrap_or_else(|| "global".to_string());
    db::list_npc_encounters(&conn, &filter, &scope, limit.unwrap_or(500), offset.unwrap_or(0))
}

#[tauri::command]
pub fn get_npc_dossier(
    state: State<'_, AppState>,
    npc_key_or_name: String,
) -> Result<db::NpcDossier, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::get_npc_dossier(&conn, &npc_key_or_name)
}

#[tauri::command]
pub fn list_recent_npc_encounters(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<db::NpcEncounter>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_recent_npc_encounters(&conn, limit.unwrap_or(50))
}

#[tauri::command]
pub fn get_npc_registry_prefs(state: State<'_, AppState>) -> Result<db::NpcRegistryPrefs, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(db::load_npc_registry_prefs(&conn))
}

#[tauri::command]
pub fn set_npc_registry_prefs(
    state: State<'_, AppState>,
    share: Option<bool>,
    include_role_npcs: Option<bool>,
    cooldown_min: Option<i64>,
) -> Result<db::NpcRegistryPrefs, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::save_npc_registry_prefs(&conn, share, include_role_npcs, cooldown_min)
}

/// Plan 54 (D7): runs a manual full-history journal backfill on a dedicated WAL SQLite
/// connection so `AppState::db` is held only for the brief directory lookup, never across
/// all 39+ journal files.
async fn run_manual_backfill<F>(
    app: AppHandle,
    scope: &'static str,
    replay: F,
) -> Result<usize, String>
where
    F: FnOnce(&rusqlite::Connection, &std::path::Path) -> Result<usize, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (db_path, dir) = {
            let t_lock = std::time::Instant::now();
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            let dir = journal::resolve_journal_dir(&conn);
            drop(conn);
            crate::diagnostics::warn_if_slow_lock(scope, t_lock.elapsed().as_millis());
            (state.db_path.clone(), dir)
        };
        let worker_conn = db::open_worker_connection(&db_path)?;
        replay(&worker_conn, &dir)
    })
    .await
    .map_err(|e| format!("{scope} task failed: {e}"))?
}

#[tauri::command]
pub async fn backfill_npc_encounters(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_npc_encounters", |conn, dir| {
        journal::npc_encounters::backfill_history(conn, dir)
    })
    .await
}

/// Manual or automatic shared-registry sync. force = true bypasses the 60 s throttle.
/// Upload requires: signed in, approved, Local-Only Mode off, sharing on.
/// Pull requires: signed in, approved, Local-Only Mode off.
/// With Local-Only Mode on, no network request is made at all.
#[tauri::command]
pub async fn sync_npc_encounters(
    state: State<'_, AppState>,
    force: Option<bool>,
) -> Result<NpcSyncResult, String> {
    let force = force.unwrap_or(false);
    let (local_only, share, last_flush, last_pull) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        if local_only {
            db::hold_unsent_npc_uploads(&conn)?;
        } else {
            db::release_held_npc_uploads_if_allowed(&conn)?;
        }
        (
            local_only,
            db::npc_share_enabled(&conn),
            db::get_setting_str(&conn, db::NPC_LAST_FLUSH_KEY),
            db::get_setting_str(&conn, db::NPC_LAST_PULL_KEY).filter(|s| !s.is_empty()),
        )
    };

    let session = discord_ytec::load_session();
    let signed_ok = session
        .as_ref()
        .map(|s| s.approved && !s.supabase_url.trim().is_empty())
        .unwrap_or(false);
    let pull_allowed = !local_only && signed_ok;
    let upload_allowed = pull_allowed && share;

    let throttled = !force
        && last_flush
            .as_deref()
            .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
            .map(|t| (Utc::now() - t.with_timezone(&Utc)).num_seconds() < 60)
            .unwrap_or(false);

    let mut uploaded = 0usize;
    let mut pulled = 0usize;
    let mut message = String::new();

    if local_only {
        message = "Hard Local-Only Mode: nothing uploaded".to_string();
    } else if !signed_ok {
        message = "Not signed in to an approved YTEC account; registry stays local".to_string();
    } else if throttled {
        message = "Sync throttled; try again in under a minute".to_string();
    } else if let Some(session) = session.as_ref() {
        {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            db::set_setting_str(&conn, db::NPC_LAST_FLUSH_KEY, &Utc::now().to_rfc3339())?;
        }
        if upload_allowed {
            loop {
                let pending = {
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    // Re-check the gates right before each upload batch.
                    let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
                    if lo || !db::npc_share_enabled(&conn) {
                        Vec::new()
                    } else {
                        db::pending_npc_uploads(&conn, 500)?
                    }
                };
                if pending.is_empty() {
                    break;
                }
                ytec_client::push_npc_encounters_batch(session, &pending).await?;
                let ids: Vec<String> = pending.iter().map(|e| e.encounter_id.clone()).collect();
                let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                db::mark_npc_uploads_synced(&conn, &ids)?;
                uploaded += ids.len();
                if pending.len() < 500 {
                    break;
                }
            }
        }
        if pull_allowed {
            let remote = ytec_client::pull_npc_encounters(session, last_pull.as_deref()).await?;
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            for row in &remote {
                if db::merge_remote_npc_encounter(&conn, row)? {
                    pulled += 1;
                }
            }
            db::set_setting_str(&conn, db::NPC_LAST_PULL_KEY, &Utc::now().to_rfc3339())?;
        }
        message = if share {
            "Sharing on".to_string()
        } else {
            "Sharing off: reading the shared registry without contributing".to_string()
        };
    }

    let prefs = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::load_npc_registry_prefs(&conn)
    };
    Ok(NpcSyncResult {
        uploaded,
        pulled,
        upload_allowed,
        pull_allowed,
        throttled,
        message,
        prefs,
    })
}

// ---------------------------------------------------------------------------
// Plan 43: Ship Hangar & Stored Modules registry (local only, no network).
// ---------------------------------------------------------------------------

/// Ships (with fitted loadouts) plus stored modules.
#[tauri::command]
pub fn get_hangar_summary(state: State<'_, AppState>) -> Result<db::HangarSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::hangar_summary(&conn)
}

#[tauri::command]
pub fn get_hangar_ships(state: State<'_, AppState>) -> Result<Vec<db::HangarShip>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_hangar_ships(&conn)
}

#[tauri::command]
pub fn get_stored_modules(state: State<'_, AppState>) -> Result<Vec<db::HangarStoredModule>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_hangar_stored_modules(&conn)
}

/// Manual rebuild of the hangar tables from every journal on disk. Returns the ship count.
/// Touches hangar tables only; journal_cursor is left unchanged.
#[tauri::command]
pub async fn backfill_hangar(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_hangar", |conn, dir| journal::hangar::backfill_history(conn, dir)).await
}

// ---------------------------------------------------------------------------
// Plan 44: BGS Mission Influence Ledger (local SQLite only, no network).
// ---------------------------------------------------------------------------

/// Mission ledger: per-faction / per-system influence and reputation step tallies for the
/// chosen window, active missions with cargo depot progress, recent completions, and the
/// filtered mission list.
#[tauri::command]
pub fn get_mission_ledger(
    state: State<'_, AppState>,
    filter: Option<db::MissionLedgerFilter>,
) -> Result<db::MissionLedger, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::mission_ledger(&conn, &filter.unwrap_or_default())
}

/// Manual rebuild of the mission ledger from every journal on disk. Returns the mission count.
/// Touches mission tables only; journal_cursor and the finance ledger are left unchanged.
#[tauri::command]
pub async fn backfill_bgs_missions(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_bgs_missions", |conn, dir| journal::bgs_missions::backfill_history(conn, dir)).await
}

/// Plan 76 M76.7: Sets local-only squadron visibility on one mission row (hidden by default).
#[tauri::command]
pub fn set_mission_squadron_visibility(
    state: State<'_, AppState>,
    mission_id: String,
    visible: bool,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_mission_squadron_visible(&conn, &mission_id, visible)
}

/// Plan 76 M76.7: Sets local-only master squadron visibility for the pilot's missions (hidden by default).
#[tauri::command]
pub fn set_missions_master_visibility(
    state: State<'_, AppState>,
    visible: bool,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::set_missions_master_visible(&conn, visible)
}

// ---------------------------------------------------------------------------
// Plan 78: Unified Corporation Contribution, Rewards & Promotions (local-first)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_corporation_overview(
    state: State<'_, AppState>,
    window: Option<String>,
) -> Result<db::CorporationOverview, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_corporation_overview(&conn, window.as_deref())
}

#[tauri::command]
pub fn set_corporation_sharing_settings(
    state: State<'_, AppState>,
    patch: db::CorporationSharingPatch,
) -> Result<db::CorporationSharingSettings, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::update_corporation_sharing_settings(&conn, &patch)
}

#[tauri::command]
pub fn record_corp_promotion(
    state: State<'_, AppState>,
    input: db::NewCorpPromotionInput,
) -> Result<db::CorpPromotionRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::record_corp_promotion(&conn, &input)
}

#[tauri::command]
pub fn record_corp_recognition(
    state: State<'_, AppState>,
    input: db::NewCorpRecognitionInput,
) -> Result<db::CorpRecognitionRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::record_corp_recognition(&conn, &input)
}

#[tauri::command]
pub fn create_corp_objective(
    state: State<'_, AppState>,
    input: db::NewCorpObjectiveInput,
) -> Result<db::CorpObjectiveRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::create_corp_objective(&conn, &input)
}

#[tauri::command]
pub fn toggle_corp_objective_opt_in(
    state: State<'_, AppState>,
    id: String,
    opted_in: bool,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::toggle_corp_objective_opt_in(&conn, &id, opted_in)
}

#[tauri::command]
pub fn delete_corp_objective(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::delete_corp_objective(&conn, &id)
}

// Plan 87 + Plan 88 M88.3 — YKE Technologies Corporate Initiatives, Commander Flight Logs & Squadron Events (local-first + opt-in YTEC Supabase sync).

async fn active_online_session_if_allowed(state: &State<'_, AppState>) -> Option<discord_ytec::YtecSession> {
    let online = state
        .db
        .lock()
        .ok()
        .map(|c| db::require_online_mode(&c).is_ok())
        .unwrap_or(false);
    if !online {
        return None;
    }
    discord_ytec::ensure_fresh_session()
        .await
        .filter(|s| s.approved)
}

#[tauri::command]
pub async fn list_ytec_members_admin(
    state: State<'_, AppState>,
) -> Result<Vec<ytec_client::YtecMemberAdminRow>, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to YKE Technologies Cloud first.".to_string())?;
    ytec_client::list_ytec_members_admin(&session).await
}

#[tauri::command]
pub async fn set_ytec_member_approval(
    state: State<'_, AppState>,
    user_id: String,
    approved: bool,
    role: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to YKE Technologies Cloud first.".to_string())?;
    ytec_client::set_ytec_member_approval(&session, &user_id, approved, &role).await
}

#[tauri::command]
pub fn get_squadron_roleplay_bundle(
    state: State<'_, AppState>,
) -> Result<db::SquadronRoleplayBundle, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_squadron_roleplay_bundle(&conn)
}

#[tauri::command]
pub async fn upsert_squadron_initiative(
    state: State<'_, AppState>,
    input: db::UpsertSquadronInitiativeInput,
) -> Result<db::SquadronInitiative, String> {
    let mut item = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_squadron_initiative(&conn, &input)?
    };
    if let Some(session) = active_online_session_if_allowed(&state).await {
        if ytec_client::push_squadron_initiative_remote(&session, &item)
            .await
            .is_ok()
        {
            if let Ok(conn) = state.db.lock() {
                db::mark_initiative_synced(&conn, &item.id, true);
            }
            item.synced = true;
        }
    }
    Ok(item)
}

#[tauri::command]
pub async fn delete_squadron_initiative(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_initiative(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_squadron_initiative_remote(&session, &id).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn create_flight_log_entry(
    state: State<'_, AppState>,
    input: db::CreateFlightLogInput,
) -> Result<db::FlightLogEntry, String> {
    let mut entry = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::create_flight_log_entry(&conn, &input)?
    };
    if entry.squadron_shared {
        if let Some(session) = active_online_session_if_allowed(&state).await {
            if ytec_client::push_flight_log_remote(&session, &entry)
                .await
                .is_ok()
            {
                if let Ok(conn) = state.db.lock() {
                    db::mark_flight_log_synced(&conn, &entry.id, true);
                }
                entry.synced = true;
            }
        }
    }
    Ok(entry)
}

#[tauri::command]
pub async fn update_flight_log_entry(
    state: State<'_, AppState>,
    patch: db::UpdateFlightLogPatch,
) -> Result<(), String> {
    let updated_entry = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::update_flight_log_entry(&conn, &patch)?;
        db::list_flight_log_entries(&conn, Some(200))?
            .into_iter()
            .find(|e| e.id == patch.id)
    };
    if let Some(entry) = updated_entry {
        if let Some(session) = active_online_session_if_allowed(&state).await {
            if entry.squadron_shared {
                if ytec_client::push_flight_log_remote(&session, &entry)
                    .await
                    .is_ok()
                {
                    if let Ok(conn) = state.db.lock() {
                        db::mark_flight_log_synced(&conn, &entry.id, true);
                    }
                }
            } else {
                let _ = ytec_client::delete_flight_log_remote(&session, &entry.id).await;
                if let Ok(conn) = state.db.lock() {
                    db::mark_flight_log_synced(&conn, &entry.id, false);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_flight_log_entry(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_flight_log_entry(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_flight_log_remote(&session, &id).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn upsert_squadron_event(
    state: State<'_, AppState>,
    input: db::UpsertSquadronEventInput,
) -> Result<db::SquadronEventRecord, String> {
    let mut evt = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_squadron_event(&conn, &input)?
    };
    if let Some(session) = active_online_session_if_allowed(&state).await {
        if ytec_client::push_squadron_event_remote(&session, &evt)
            .await
            .is_ok()
        {
            let cmdr = session
                .cmdr_name
                .clone()
                .unwrap_or_else(|| evt.host_cmdr.clone());
            let _ = ytec_client::push_event_rsvp_remote(&session, &evt.id, &cmdr, &evt.rsvp_status).await;
            if let Ok(conn) = state.db.lock() {
                db::mark_event_synced(&conn, &evt.id, true);
            }
            evt.synced = true;
        }
    }
    Ok(evt)
}

#[tauri::command]
pub async fn set_squadron_event_rsvp(
    state: State<'_, AppState>,
    id: String,
    rsvp_status: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_squadron_event_rsvp(&conn, &id, &rsvp_status)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let cmdr = session
            .cmdr_name
            .clone()
            .unwrap_or_else(|| "Commander".to_string());
        let _ = ytec_client::push_event_rsvp_remote(&session, &id, &cmdr, &rsvp_status).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_squadron_event(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_event(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_squadron_event_remote(&session, &id).await;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Plan 69: App-Based Journal Query (read-only local SQLite + bounded log scan)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn lookup_journal_entity(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<db::EntityLookupResult, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::lookup_journal_entity(&conn, &query, limit)
}

#[tauri::command]
pub fn query_journal_events(
    state: State<'_, AppState>,
    filter: Option<journal::query::JournalEventQueryFilter>,
) -> Result<journal::query::JournalEventQueryResult, String> {
    let dir = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        journal::resolve_journal_dir(&conn)
    };
    journal::query::query_journal_events(&dir, &filter.unwrap_or_default())
}

// ---------------------------------------------------------------------------
// Plan 50: Galactic Map Colony Reach (real Spansh / local data only)
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn query_colony_reach_candidates(
    state: State<'_, AppState>,
    anchor_name: String,
    anchor_pos_ly: [f64; 3],
    radius_ly: Option<f64>,
    uncolonized_only: Option<bool>,
) -> Result<crate::sourcing::colony_reach::ColonyReachResult, String> {
    let uncol = uncolonized_only.unwrap_or(false);
    let local_only = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    if local_only {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        return crate::sourcing::colony_reach::local_reach_fallback(
            &conn,
            &anchor_name,
            anchor_pos_ly,
            radius_ly.unwrap_or(15.0).clamp(5.0, 30.0),
            uncol,
        );
    }
    crate::sourcing::colony_reach::fetch_spansh_colony_reach(
        &anchor_name,
        anchor_pos_ly,
        radius_ly,
        uncol,
    )
    .await
}

// ---------------------------------------------------------------------------
// Plan 79: Universal Galactic Map Journal Cartography (local SQLite only)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_galaxy_journal_context(
    state: State<'_, AppState>,
) -> Result<db::GalaxyJournalContext, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_galaxy_journal_context(&conn)
}

#[tauri::command]
pub fn get_trade_market_book(
    state: State<'_, AppState>,
) -> Result<db::TradeMarketBook, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_trade_market_book(&conn)
}

#[tauri::command]
pub fn get_commodity_treasury(
    state: State<'_, AppState>,
) -> Result<db::CommodityTreasurySnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_commodity_treasury(&conn)
}

// ---------------------------------------------------------------------------
// Plan 45: Colonization Timeline (local SQLite only, no network).
// ---------------------------------------------------------------------------

/// Per-colony timeline: claim, beacon, depot first-seen / complete / failed milestones,
/// depots nested under their system, daily and per-commodity contribution history read
/// from depot_contributions, squadron-bank snapshots, and the claimed-system list
/// (Plan 39 hook). `system` optionally filters by system name or SystemAddress.
#[tauri::command]
pub fn get_colonization_timeline(
    state: State<'_, AppState>,
    system: Option<String>,
) -> Result<db::ColonizationTimeline, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::colonization_timeline(&conn, system.as_deref())
}

/// Manual rebuild of the colonization timeline from every journal on disk. Returns the
/// milestone count. Touches timeline tables only; journal_cursor, pilot_state, depots,
/// contributions and finance tables are left unchanged.
#[tauri::command]
pub async fn backfill_colonization_timeline(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_colonization_timeline", |conn, dir| journal::colonization_timeline::backfill_history(conn, dir)).await
}

// ---------------------------------------------------------------------------
// Plan 46: Commander Career Dashboard (local SQLite only, no network).
// ---------------------------------------------------------------------------

/// Latest lifetime statistics by category, eight ranks with progress, superpower
/// reputation, squadron standing, and deltas against the previous session start
/// (D2) or against the state in effect at 'since' (RFC3339 or YYYY-MM-DD).
#[tauri::command]
pub fn get_career_summary(
    state: State<'_, AppState>,
    since: Option<String>,
) -> Result<db::CareerSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::career_summary(&conn, since.as_deref())
}

/// Manual rebuild of career snapshots from every journal on disk. Returns the snapshot
/// count. Touches career tables only; journal_cursor, pilot_state, finance, depot and
/// squadron bank snapshot tables are left unchanged.
#[tauri::command]
pub async fn backfill_career(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_career", |conn, dir| journal::career::backfill_history(conn, dir)).await
}

// ---------------------------------------------------------------------------
// Plan 47: Engineering Bench (local SQLite only, no network).
// ---------------------------------------------------------------------------

/// Latest known state of every engineer (status, rank, rank progress).
#[tauri::command]
pub fn get_engineer_progress(state: State<'_, AppState>) -> Result<Vec<db::EngineerProgressRow>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_engineer_progress(&conn)
}

/// Engineering roll history (newest first) with ingredients and before/after modifiers,
/// plus the synthesis log.
#[tauri::command]
pub fn get_engineering_history(state: State<'_, AppState>) -> Result<db::EngineeringHistory, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::engineering_history(&conn)
}

/// Engineered modules fitted on owned ships or held in module storage, with location,
/// read from Plan 43 hangar tables (read only).
#[tauri::command]
pub fn get_engineered_modules(state: State<'_, AppState>) -> Result<db::EngineeredModules, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::engineered_modules(&conn)
}

/// Manual rebuild of the engineering tables from every journal on disk. Returns the number
/// of craft rolls plus synthesis rows. Touches engineering tables only; journal_cursor,
/// pilot_state, materials, finance and hangar tables are left unchanged.
#[tauri::command]
pub async fn backfill_engineering(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_engineering", |conn, dir| journal::engineering::backfill_history(conn, dir)).await
}


// ---------------------------------------------------------------------------
// Plan 48: Station Outfitting & Shipyard Catalogue (local files + app_settings only).
// ---------------------------------------------------------------------------

/// Searches cached station outfitting snapshots (visited stations only).
/// `query` matches module label / symbol; `station` and `system` narrow by name.
#[tauri::command]
pub fn search_station_modules(
    state: State<'_, AppState>,
    query: Option<String>,
    station: Option<String>,
    system: Option<String>,
) -> Result<journal::station_catalog::StationModuleSearch, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let dir = journal::resolve_journal_dir(&conn);
    let _ = journal::station_catalog::cache_station_catalog_files(&conn, &dir);
    Ok(journal::station_catalog::search_modules(
        &conn,
        query.as_deref(),
        station.as_deref(),
        system.as_deref(),
    ))
}

/// Searches cached station shipyard snapshots (visited stations only).
#[tauri::command]
pub fn search_station_ships(
    state: State<'_, AppState>,
    query: Option<String>,
    station: Option<String>,
    system: Option<String>,
) -> Result<journal::station_catalog::StationShipSearch, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let dir = journal::resolve_journal_dir(&conn);
    let _ = journal::station_catalog::cache_station_catalog_files(&conn, &dir);
    Ok(journal::station_catalog::search_ships(
        &conn,
        query.as_deref(),
        station.as_deref(),
        system.as_deref(),
    ))
}

/// Re-reads the current Outfitting.json / Shipyard.json and returns the number of cached
/// station snapshots (outfitting + shipyard). Only touches Plan 48 app_settings keys.
#[tauri::command]
pub async fn refresh_station_catalog(app: AppHandle) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let dir = journal::resolve_journal_dir(&conn);
        journal::station_catalog::refresh_from_disk(&conn, &dir)
    })
    .await
    .map_err(|e| format!("refresh_station_catalog task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Plan 49: Live Cockpit & Incident Log (local SQLite only, no network).
// ---------------------------------------------------------------------------

/// Cockpit incident feed, newest first. 'since' is an inclusive RFC3339 lower bound,
/// 'kind' filters to one incident kind, and 'includeLowPriority' (default false) shows
/// Distance docking denials and shields-restored rows.
#[tauri::command]
pub fn get_cockpit_incidents(
    state: State<'_, AppState>,
    since: Option<String>,
    kind: Option<String>,
    include_low_priority: Option<bool>,
    limit: Option<i64>,
) -> Result<db::CockpitIncidentFeed, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_incidents(
        &conn,
        since.as_deref(),
        kind.as_deref(),
        include_low_priority.unwrap_or(false),
        limit,
    )
}

/// Manual rebuild of the incident log from every journal on disk. Returns the number of
/// incident rows. Touches incident tables only; journal_cursor, pilot_state and finance
/// are left unchanged.
#[tauri::command]
pub async fn backfill_cockpit_incidents(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_cockpit_incidents", |conn, dir| journal::incidents::backfill_history(conn, dir)).await
}

// ---------------------------------------------------------------------------
// Plan 52: Unified Local-Only Diagnostics & Rotating Log Commands (no network).
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_diagnostics_summary(
    state: State<'_, AppState>,
) -> Result<crate::diagnostics::DiagnosticsSummary, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(crate::diagnostics::build_diagnostics_summary(&conn))
}

#[tauri::command]
pub fn log_frontend_diagnostic(
    level: String,
    scope: String,
    message: String,
    elapsed_ms: Option<u64>,
) -> Result<(), String> {
    let lvl = match level.to_ascii_uppercase().as_str() {
        "ERROR" | "WARN" | "INFO" | "DEBUG" => level.to_ascii_uppercase(),
        _ => "INFO".to_string(),
    };
    if let Some(ms) = elapsed_ms {
        crate::diagnostics::warn_if_slow_ipc(&scope, ms as u128);
    }
    crate::diagnostics::log_line(&lvl, &format!("ui.{scope}"), &message);
    Ok(())
}

#[tauri::command]
pub fn open_logs_folder() -> Result<String, String> {
    let dir = crate::diagnostics::logs_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("create logs dir: {e}"))?;
    open::that(&dir).map_err(|e| format!("open logs folder: {e}"))?;
    Ok(crate::diagnostics::sanitize_text(&dir.to_string_lossy()))
}

/// Plan 59: Returns the latest scheduled/completed carrier jump row per carrier.
#[tauri::command]
pub fn get_carrier_jump_schedule(
    state: State<'_, AppState>,
) -> Result<Vec<crate::journal::carrier_jumps::CarrierJumpScheduleEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    crate::journal::carrier_jumps::load_latest_carrier_jump_schedule(&conn)
}

/// Plan 60: Returns the local-only On-Foot Kit & Hired Crew Wages Ledger.
#[tauri::command]
pub fn get_on_foot_crew_ledger(
    state: State<'_, AppState>,
) -> Result<db::OnFootCrewLedger, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_on_foot_crew_ledger(&conn)
}

/// Plan 61: Returns the local-only Crime, Fines & Cost of Mistakes breakdown.
#[tauri::command]
pub fn get_cost_of_mistakes(
    state: State<'_, AppState>,
) -> Result<db::CostOfMistakesSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_cost_of_mistakes(&conn)
}

/// Plan 63 M63.2: Returns allowlisted `app_settings` preference values for the active account.
#[tauri::command]
pub fn get_config_values(
    state: State<'_, AppState>,
    ids: Option<Vec<String>>,
) -> Result<std::collections::HashMap<String, serde_json::Value>, String> {
    let user_id = resolve_active_account_id(&state)?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    crate::config_registry::read_config_values(&conn, &user_id, ids.as_deref())
}

/// Plan 63 M63.2: Updates an allowlisted `app_settings` preference, delegating to existing
/// side-effect commands where runtime state or events must stay in sync.
#[tauri::command]
pub async fn set_config_value(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    value: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if !crate::config_registry::is_allowed_config_id(&id) {
        return Err(format!("Unknown config id: {id}"));
    }
    match id.as_str() {
        "telemetry_privacy_mode" => {
            let mode = value
                .as_str()
                .ok_or_else(|| "telemetry_privacy_mode must be a string".to_string())?
                .to_string();
            let snap = set_telemetry_privacy(app, state, mode).await?;
            Ok(serde_json::json!(snap.privacy_mode))
        }
        "control_bridge_enabled" => {
            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            {
                let enabled = value
                    .as_bool()
                    .ok_or_else(|| "control_bridge_enabled must be a boolean".to_string())?;
                let status = set_control_bridge_enabled(app, state, enabled, None).await?;
                Ok(serde_json::json!(status.enabled))
            }
            #[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
            {
                let _ = (app, state, value);
                Err("Local Control Bridge is excluded from this release build.".to_string())
            }
        }
        "control_bridge_port" => {
            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            {
                let port_u64 = value
                    .as_u64()
                    .ok_or_else(|| "control_bridge_port must be an integer".to_string())?;
                let port = u16::try_from(port_u64)
                    .map_err(|_| "control_bridge_port out of u16 range".to_string())?
                    .max(1024);
                let current_enabled = {
                    let user_id = resolve_active_account_id(&state)?;
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    db::load_account_control_bridge_prefs(&conn, &user_id).enabled
                };
                let status =
                    set_control_bridge_enabled(app, state, current_enabled, Some(port)).await?;
                Ok(serde_json::json!(status.port))
            }
            #[cfg(not(any(debug_assertions, feature = "dev-bridge")))]
            {
                let _ = (app, state, value);
                Err("Local Control Bridge is excluded from this release build.".to_string())
            }
        }
        "ai_core_enabled" => {
            #[cfg(feature = "ai-core")]
            {
                let enabled = value
                    .as_bool()
                    .ok_or_else(|| "ai_core_enabled must be a boolean".to_string())?;
                let status = set_ai_core_enabled(app, state, enabled, None)?;
                Ok(serde_json::json!(status.enabled))
            }
            #[cfg(not(feature = "ai-core"))]
            {
                let _ = (app, state, value);
                Err("AI Core (Nadir) is excluded from this release build.".to_string())
            }
        }
        "ai_core_compute_mode" => {
            #[cfg(feature = "ai-core")]
            {
                let mode = value
                    .as_str()
                    .filter(|m| *m == "cpu" || *m == "vulkan")
                    .ok_or_else(|| "ai_core_compute_mode must be 'cpu' or 'vulkan'".to_string())?
                    .to_string();
                let current_enabled = {
                    let user_id = resolve_active_account_id(&state)?;
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    db::load_account_ai_core_prefs(&conn, &user_id).enabled
                };
                let status = set_ai_core_enabled(app, state, current_enabled, Some(mode))?;
                Ok(serde_json::json!(status.compute_mode))
            }
            #[cfg(not(feature = "ai-core"))]
            {
                let _ = (app, state, value);
                Err("AI Core (Nadir) is excluded from this release build.".to_string())
            }
        }
        _ => {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            crate::config_registry::write_direct_config_value(&conn, &id, &value)
        }
    }
}


#[cfg(test)]
mod plan54_e2ee_sync_tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn plan54_b3_failed_key_fetch_returns_unavailable_and_does_not_mint() {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();

        let err = merge_fetched_channel_keys_before_mint(
            &conn,
            Err("fetch channel key envelopes failed (HTTP 503)".to_string()),
            None,
        )
        .expect_err("failed remote fetch must return error before minting");

        assert!(
            err.to_ascii_lowercase()
                .contains("channel keys unavailable, retry when online"),
            "unexpected error message: {err}"
        );
        assert_eq!(
            db::get_latest_channel_key_epoch(&conn),
            0,
            "failed key fetch must not mint any local channel key epoch"
        );
    }
}
