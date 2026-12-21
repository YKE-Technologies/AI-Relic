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
use tauri::{AppHandle, Emitter, State};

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
    let session = discord_ytec::load_session();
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
pub fn import_local_journals(
    app: AppHandle,
    state: State<'_, AppState>,
    full_reset: Option<bool>,
) -> Result<JournalStatus, String> {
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
        journal::emit_ingest_events(&app, &report);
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
) -> Result<ConstructionPlanItem, String> {
    item.updated_at = Utc::now().to_rfc3339();
    let session = discord_ytec::load_session();
    let profile = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        db::resolve_active_profile(&conn, session.as_ref(), &pilot)?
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
    Ok(item)
}

#[tauri::command]
pub async fn delete_plan_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let layer: Option<String> = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        conn.query_row(
            "SELECT layer FROM construction_plans WHERE id = ?1",
            rusqlite::params![id],
            |r| r.get(0),
        )
        .ok()
    };
    if layer.as_deref() == Some("global") {
        if let Some(session) = discord_ytec::load_session() {
            ytec_client::delete_architect_plan_item(&session, &id).await?;
        }
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_construction_plan(&conn, &id)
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

    let _ = app.emit("journal:updated", &synced_at);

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
    let session = discord_ytec::load_session();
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
    if let Some(session) = discord_ytec::load_session() {
        let _ = ytec_client::delete_hauler_claim_remote(&session, &claim_id).await;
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
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    market_query::query_spansh_commodity_sources(
        &commodity,
        min_supply,
        &pad_size,
        max_ly,
        local_only,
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
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in with Discord (YTEC) before syncing Global HIP 88323 state.".to_string())?;

    let (depots, carriers) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        (db::load_active_depots(&conn)?, db::load_fleet_carriers(&conn)?)
    };

    let (plans, g_depots, g_carriers, g_claims) =
        ytec_client::sync_global_ytec(&session, &depots, &carriers).await?;
    let g_profiles = ytec_client::fetch_ytec_roster_profiles(&session).await;
    let g_comms = ytec_client::fetch_comms_messages(&session).await;

    let summary = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let s = ytec_client::apply_global_sync_to_sqlite(
            &conn, &plans, &g_depots, &g_carriers, &g_claims,
        )?;
        let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &g_profiles);
        let _ = ytec_client::merge_comms_messages_into_sqlite(&conn, &g_comms);
        s
    };

    let _ = app.emit("sync://status", &summary);
    Ok(summary)
}

// --- Phase 7: Opt-In Local AI Relic Core (Strictly OFF by default, per-account persistent) ---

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
    let Ok((user_id, prefs)) = resolve_active_account_and_prefs(state) else {
        return;
    };
    let (status, should_autostart) = {
        let Ok(mut ai) = state.ai_core.lock() else {
            return;
        };
        ai.apply_account_prefs(&user_id, &prefs);
        let need_start = ai.should_autostart();
        (ai.status(), need_start)
    };
    let _ = app.emit("ai-core://status", &status);
    if should_autostart {
        crate::spawn_ai_core_autostart(app.clone());
    }
}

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
        }
        let need_start = ai.should_autostart();
        (ai.status(), need_start)
    };
    if should_autostart {
        crate::spawn_ai_core_autostart(app);
    }
    Ok(status)
}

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

#[tauri::command]
pub fn start_ai_core_verified(
    app: AppHandle,
    state: State<'_, AppState>,
    binary_sha256: String,
    model_sha256: String,
) -> Result<AiCoreStatus, String> {
    let status = {
        let mut ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        ai.manually_stopped = false;
        ai.start_verified_sidecar(&binary_sha256, &model_sha256)?
    };
    if let Ok((user_id, _)) = resolve_active_account_and_prefs(&state) {
        if let Ok(conn) = state.db.lock() {
            let _ = db::save_account_ai_core_shas(&conn, &user_id, &binary_sha256, &model_sha256);
        }
    }
    let _ = app.emit("ai-core://status", &status);
    Ok(status)
}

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
        ai.status()
    };
    let _ = app.emit("ai-core://status", &status);
    Ok(status)
}

#[tauri::command]
pub fn execute_relic_tool_check(tool_name: String) -> Result<bool, String> {
    ai_core::validate_relic_tool_call(&tool_name)?;
    Ok(true)
}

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

#[tauri::command]
pub async fn query_ai_core(
    state: State<'_, AppState>,
    prompt: String,
    system_context: String,
) -> Result<RelicQueryReply, String> {
    let (port, token) = {
        let ai = state
            .ai_core
            .lock()
            .map_err(|_| "AI core lock poisoned".to_string())?;
        if !ai.enabled {
            return Err("AI Relic Core is OFF by default.".to_string());
        }
        let port = ai
            .port
            .ok_or_else(|| "Local llama-server sidecar is not running.".to_string())?;
        let token = ai
            .bearer_token
            .clone()
            .ok_or_else(|| "Missing local sidecar session token.".to_string())?;
        (port, token)
    };
    ai_core::query_running_sidecar(port, &token, &prompt, &system_context).await
}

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

#[tauri::command]
pub fn get_relic_transcripts_path() -> String {
    ai_core::default_transcripts_dir()
        .to_string_lossy()
        .to_string()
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
    let session = discord_ytec::load_session();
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
    let session = discord_ytec::load_session();
    let (_sec, info) = e2ee::rotate_identity()?;
    let profile = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let mut p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        db::set_user_encryption_pubkey(&conn, &p.user_id, &info.public_key_b64)?;
        p.encryption_pubkey = Some(info.public_key_b64.clone());
        p
    };
    if let Some(sess) = session.as_ref() {
        let _ = discord_ytec::push_user_profile_to_supabase(sess, &profile).await;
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

    let session = discord_ytec::load_session();
    let now = Utc::now().to_rfc3339();
    let id = format!(
        "msg-{}-{}",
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
        let pilot = db::load_pilot_state(&conn)?;
        let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        let r = CommsMessageRecord {
            id: id.clone(),
            room_id: room_id.clone(),
            room_kind: room_kind.clone(),
            sender_id: profile.user_id,
            sender_cmdr: profile.cmdr_name,
            sender_handle: profile.handle,
            recipient_id: None,
            body_text: Some(clean.to_string()),
            ciphertext_b64: None,
            nonce_b64: None,
            sender_pubkey_b64: None,
            recipient_pubkey_b64: None,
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
        recipient_id: None,
        text: clean.to_string(),
        encrypted: false,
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
pub fn delete_comms_message(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::delete_comms_message(&conn, &id)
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
pub fn list_recent_ed_screenshots(limit: Option<usize>) -> Result<Vec<EdScreenshotEntry>, String> {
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
    entries.sort_by(|a, b| b.modified_epoch_s.cmp(&a.modified_epoch_s));
    entries.truncate(limit.unwrap_or(16).min(48));
    Ok(entries)
}

#[tauri::command]
pub fn read_ed_screenshot_data_url(path: String) -> Result<String, String> {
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
    // Walk up from cwd or executable path to locate the project root (containing package.json)
    let candidates = [
        std::env::current_dir().ok(),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf())),
    ];
    for start in candidates.into_iter().flatten() {
        let mut cur = Some(start.as_path());
        while let Some(dir) = cur {
            if dir.join("package.json").is_file() && dir.join("src-tauri").is_dir() {
                return dir.join("ui-captures");
            }
            cur = dir.parent();
        }
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return std::path::PathBuf::from(appdata)
            .join("YTEC")
            .join("AI-Relic")
            .join("ui-captures");
    }
    std::path::PathBuf::from("ui-captures")
}

#[tauri::command]
pub fn capture_ui_review_snapshot(
    app: AppHandle,
    view_name: String,
    telemetry_json: Option<String>,
) -> Result<String, String> {
    use tauri::Manager as _;
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let pos = win
        .outer_position()
        .map_err(|e| format!("Failed to read window position: {e}"))?;
    let size = win
        .outer_size()
        .map_err(|e| format!("Failed to read window size: {e}"))?;

    let dir = resolve_ui_captures_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create ui-captures folder: {e}"))?;

    let clean_view: String = view_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect();
    let stamp = chrono::Utc::now().format("%Y%m%d_%H%M%S");
    let file_path = dir.join(format!("{clean_view}_{stamp}.png"));
    let out_str = file_path.to_string_lossy().to_string();

    if let Some(raw_json) = telemetry_json {
        let meta_path = dir.join(format!("{clean_view}_{stamp}.json"));
        let enriched = match serde_json::from_str::<serde_json::Value>(&raw_json) {
            Ok(mut val) => {
                if let Some(obj) = val.as_object_mut() {
                    obj.insert(
                        "nativeWindow".to_string(),
                        serde_json::json!({
                            "outerX": pos.x,
                            "outerY": pos.y,
                            "outerWidthPx": size.width,
                            "outerHeightPx": size.height,
                            "screenshotFile": file_path.file_name().and_then(|n| n.to_str()).unwrap_or("")
                        }),
                    );
                }
                serde_json::to_string_pretty(&val).unwrap_or(raw_json)
            }
            Err(_) => raw_json,
        };
        let _ = std::fs::write(&meta_path, enriched);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let escaped = out_str.replace('\'', "''");
        let ps_script = format!(
            "Add-Type -AssemblyName System.Drawing; \
             $bmp = New-Object System.Drawing.Bitmap({w}, {h}); \
             $g = [System.Drawing.Graphics]::FromImage($bmp); \
             $g.CopyFromScreen({x}, {y}, 0, 0, $bmp.Size); \
             $bmp.Save('{path}', [System.Drawing.Imaging.ImageFormat]::Png); \
             $g.Dispose(); $bmp.Dispose()",
            w = size.width.max(1),
            h = size.height.max(1),
            x = pos.x,
            y = pos.y,
            path = escaped
        );
        let status = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Failed to capture window snapshot: {e}"))?;
        if !status.success() {
            return Err("PowerShell screen capture exited with non-zero status".to_string());
        }
    }

    Ok(out_str)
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

    packs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(packs)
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
        || cue_name.contains('/')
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
pub fn list_ui_review_snapshots() -> Result<Vec<UiReviewSnapshotInfo>, String> {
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

    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    Ok(out)
}

#[tauri::command]
pub fn read_ui_review_snapshot(stem: String) -> Result<UiReviewSnapshotDetail, String> {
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

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("AI-Relic-Local-Archive/1.1 (Read-Only GalNet Sync)")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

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
pub async fn get_realtime_auth_ticket() -> Result<Option<RealtimeAuthTicket>, String> {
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

/// Strictly one-way read-only Spansh lookup for all star systems where YKE Technologies is present.
#[tauri::command]
pub async fn sync_ytec_territory(
    state: State<'_, AppState>,
) -> Result<Vec<db::YtecTerritorySystem>, String> {
    let local_only = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    if local_only {
        return Err("Skipped Spansh territory lookup (Hard Local-Only Mode enabled).".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("AI-Relic/1.1 (YKE Technologies Read-Only Territory Sync)")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let mut all_systems: Vec<db::YtecTerritorySystem> = Vec::new();
    let now = chrono::Utc::now().to_rfc3339();

    for page in 0..8usize {
        let body = serde_json::json!({
            "filters": {
                "minor_faction_presences": [
                    { "name": { "value": ["YKE Technologies"] } }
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
            .map_err(|e| format!("Spansh request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh returned HTTP {}", resp.status()));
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
            let x = item.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let y = item.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let z = item.get("z").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let population = item.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
            let ctrl = item
                .get("controlling_minor_faction")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let ytec_ctrl = ctrl.eq_ignore_ascii_case("YKE Technologies");

            let mut ytec_inf = 0.0f64;
            let mut active_state = "None".to_string();
            let mut conflict_state = String::new();
            if let Some(factions) = item.get("minor_faction_presences").and_then(|v| v.as_array()) {
                for f in factions {
                    if f.get("name")
                        .and_then(|v| v.as_str())
                        .map(|n| n.eq_ignore_ascii_case("YKE Technologies"))
                        .unwrap_or(false)
                    {
                        ytec_inf = f.get("influence").and_then(|v| v.as_f64()).unwrap_or(0.0);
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

            all_systems.push(db::YtecTerritorySystem {
                system_address: sys_addr,
                name,
                x,
                y,
                z,
                population,
                controlling_faction: ctrl,
                ytec_controlling: ytec_ctrl,
                ytec_influence: ytec_inf,
                active_state,
                conflict_state,
                updated_at: now.clone(),
            });
        }
        if results.len() < 100 {
            break;
        }
    }

    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::replace_ytec_territory(&conn, &all_systems)?;
    db::load_ytec_territory(&conn)
}

// ---------------------------------------------------------------------------
// Dev-Only Localhost MCP Server & 3-Way Relic Forum (stripped in release)
// ---------------------------------------------------------------------------

#[cfg(debug_assertions)]
#[tauri::command]
pub fn get_dev_mcp_status(
    state: State<'_, AppState>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    let mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    Ok(mcp.status())
}

#[cfg(not(debug_assertions))]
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

#[cfg(debug_assertions)]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<crate::ai_core::dev_mcp::DevMcpStatus, String> {
    if !enabled {
        let mut mcp = state
            .dev_mcp
            .lock()
            .map_err(|_| "dev_mcp lock poisoned".to_string())?;
        mcp.stop();
        return Ok(mcp.status());
    }
    let target_port = port.unwrap_or(crate::ai_core::dev_mcp::DEFAULT_DEV_MCP_PORT);
    crate::ai_core::dev_mcp::start_dev_mcp_server(app, target_port).await
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub async fn set_dev_mcp_enabled(
    _enabled: bool,
    _port: Option<u16>,
) -> Result<serde_json::Value, String> {
    Err("Dev MCP Server is disabled in release builds.".to_string())
}

#[cfg(debug_assertions)]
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

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn list_dev_forum_messages() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[cfg(debug_assertions)]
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

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn post_dev_forum_message(
    _role: String,
    _sender: String,
    _text: String,
    _thinking: Option<String>,
) -> Result<serde_json::Value, String> {
    Err("Dev Forum is disabled in release builds.".to_string())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn clear_dev_forum_messages(state: State<'_, AppState>) -> Result<(), String> {
    let mut mcp = state
        .dev_mcp
        .lock()
        .map_err(|_| "dev_mcp lock poisoned".to_string())?;
    mcp.forum_messages.clear();
    Ok(())
}

#[cfg(not(debug_assertions))]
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
