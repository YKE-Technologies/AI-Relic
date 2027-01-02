use super::*;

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

pub(super) fn load_ytec_supabase_config(state: &State<'_, AppState>) -> Result<(String, String), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    Ok((
        db::get_setting_str(&conn, "ytec_supabase_url").unwrap_or_default(),
        db::get_setting_str(&conn, "ytec_supabase_anon_key").unwrap_or_default(),
    ))
}

fn isolate_social_cache_if_account_changed(
    state: &State<'_, AppState>,
    previous_user_id: Option<&str>,
    next_user_id: &str,
) {
    if previous_user_id.is_some_and(|prev| prev != next_user_id) {
        if let Ok(conn) = state.db.lock() {
            let _ = db::clear_remote_social_cache_on_sign_out(&conn);
        }
        if let Ok(mut rt) = state.live_telemetry.lock() {
            rt.remote_anchors.clear();
        }
    }
}

#[tauri::command]
pub async fn sign_in_discord_ytec(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<YtecAuthStatus, String> {
    let prev_uid = discord_ytec::load_session().map(|s| s.user_id);
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let session = discord_ytec::run_discord_oauth_login(&url, &anon).await?;
    isolate_social_cache_if_account_changed(&state, prev_uid.as_deref(), &session.user_id);
    publish_identity_if_approved(&state, &session).await;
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
    let prev_uid = discord_ytec::load_session().map(|s| s.user_id);
    let (url, anon) = load_ytec_supabase_config(&state)?;
    let session =
        discord_ytec::sign_in_with_email_password(&url, &anon, &email, &password).await?;
    isolate_social_cache_if_account_changed(&state, prev_uid.as_deref(), &session.user_id);
    publish_identity_if_approved(&state, &session).await;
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
    let prev_uid = discord_ytec::load_session().map(|s| s.user_id);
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
        if let Some(ref uid) = result.user_id {
            isolate_social_cache_if_account_changed(&state, prev_uid.as_deref(), uid);
        }
        if let Some(sess) = discord_ytec::load_session() {
            publish_identity_if_approved(&state, &sess).await;
        }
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
        if let Some(sess) = discord_ytec::load_session() {
            publish_identity_if_approved(&state, &sess).await;
        }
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
    ytec_client::reset_presence_push_cache();
    if let Ok(conn) = state.db.lock() {
        let _ = db::clear_remote_social_cache_on_sign_out(&conn);
    }
    if let Ok(mut rt) = state.live_telemetry.lock() {
        rt.remote_anchors.clear();
    }
    sync_ai_core_to_active_account(&app, &state);
    Ok(())
}

static GLOBAL_SYNC_IN_FLIGHT: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

struct GlobalSyncGuard;
impl Drop for GlobalSyncGuard {
    fn drop(&mut self) {
        GLOBAL_SYNC_IN_FLIGHT.store(false, std::sync::atomic::Ordering::Release);
    }
}

#[tauri::command]
pub async fn sync_global_state(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncSummary, String> {
    if GLOBAL_SYNC_IN_FLIGHT
        .compare_exchange(
            false,
            true,
            std::sync::atomic::Ordering::AcqRel,
            std::sync::atomic::Ordering::Acquire,
        )
        .is_err()
    {
        return Ok(SyncSummary {
            plans_pulled: 0,
            depots_pulled: 0,
            carriers_pulled: 0,
            claims_pulled: 0,
            synced_at: Utc::now().to_rfc3339(),
        });
    }
    let _sync_guard = GlobalSyncGuard;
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

    let (
        managed_systems_local,
        colony_regions_local,
        managed_names,
        depots,
        depot_link_meta,
        carriers,
        local_bgs_push,
        local_markets_push,
        local_stations_push,
        local_activity_push,
    ) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let managed_list = db::list_managed_systems(&conn).unwrap_or_default();
        let regions_list = db::list_colony_regions(&conn).unwrap_or_default();
        let managed_names: Vec<String> = managed_list.iter().map(|m| m.name.clone()).collect();
        let fallback_cmdr = session
            .cmdr_name
            .as_deref()
            .unwrap_or("YTEC Pilot");
        (
            managed_list,
            regions_list,
            managed_names,
            db::load_all_active_depots_with_system(&conn)?,
            db::load_depot_link_sync_meta(&conn)?,
            db::load_fleet_carriers(&conn)?,
            ytec_client::collect_local_bgs_snapshots_for_push(&conn, 60),
            ytec_client::collect_local_station_markets_for_push(&conn, 40),
            ytec_client::collect_local_system_stations_for_push(&conn, 150),
            ytec_client::build_local_pilot_activity_totals_for_push(
                &conn,
                &session.user_id,
                fallback_cmdr,
            ),
        )
    };

    // Plan 99 M99.1 & M99.2: Load per-table push digests and pull watermarks so unchanged
    // local batches emit zero HTTP POSTs and remote pulls transfer only rows changed since last sync.
    let uid = session.user_id.clone();
    let dkey = |tbl: &str| format!("sync_push_digest:{uid}:{tbl}");
    let wkey = |tbl: &str| format!("sync_pull_watermark:{uid}:{tbl}");

    let (
        prev_regions_dig,
        prev_managed_dig,
        prev_bgs_dig,
        prev_markets_dig,
        prev_stations_dig,
        prev_activity_dig,
        wm_bgs,
        wm_markets,
        wm_stations,
        wm_activity,
        wm_profiles,
        wm_comms,
    ) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        (
            db::get_sync_cursor(&conn, &dkey("colony_regions")),
            db::get_sync_cursor(&conn, &dkey("managed_systems")),
            db::get_sync_cursor(&conn, &dkey("ytec_system_bgs_snapshots")),
            db::get_sync_cursor(&conn, &dkey("ytec_station_markets")),
            db::get_sync_cursor(&conn, &dkey("ytec_system_stations")),
            db::get_sync_cursor(&conn, &dkey("ytec_pilot_activity_totals")),
            db::get_sync_cursor(&conn, &wkey("ytec_system_bgs_snapshots")),
            db::get_sync_cursor(&conn, &wkey("ytec_station_markets")),
            db::get_sync_cursor(&conn, &wkey("ytec_system_stations")),
            db::get_sync_cursor(&conn, &wkey("ytec_pilot_activity_totals")),
            db::get_sync_cursor(&conn, &wkey("ytec_user_profiles")),
            db::get_sync_cursor(&conn, &wkey("hip88323_comms_messages")),
        )
    };

    let regions_dig = ytec_client::compute_sync_digest(
        &serde_json::to_value(&colony_regions_local).unwrap_or_default(),
    );
    let managed_dig = ytec_client::compute_sync_digest(
        &serde_json::to_value(&managed_systems_local).unwrap_or_default(),
    );
    let bgs_dig = ytec_client::compute_sync_digest(&serde_json::Value::Array(
        local_bgs_push.clone(),
    ));
    let markets_dig = ytec_client::compute_sync_digest(&serde_json::Value::Array(
        local_markets_push.clone(),
    ));
    let stations_dig = ytec_client::compute_sync_digest(&serde_json::Value::Array(
        local_stations_push.clone(),
    ));
    let activity_dig = ytec_client::compute_sync_digest(&serde_json::Value::Array(
        local_activity_push.clone(),
    ));

    let mut pushed_regions_ok = false;
    let mut pushed_managed_ok = false;

    // Architects & Admins propagate locally imported managed_systems & colony_regions only when changed
    if session.is_architect_or_above() {
        if !colony_regions_local.is_empty()
            && prev_regions_dig.as_deref() != Some(regions_dig.as_str())
        {
            pushed_regions_ok = ytec_client::push_colony_regions_batch(
                &session,
                &colony_regions_local,
                session.cmdr_name.as_deref(),
            )
            .await
            .is_ok();
        }
        if !managed_systems_local.is_empty()
            && prev_managed_dig.as_deref() != Some(managed_dig.as_str())
        {
            pushed_managed_ok = ytec_client::push_managed_systems_batch(
                &session,
                &managed_systems_local,
                session.cmdr_name.as_deref(),
            )
            .await
            .is_ok();
        }
    }

    // Stage 2 Collective Database push (strictly skip unchanged tables via SHA-256 digest)
    let bgs_dirty = !local_bgs_push.is_empty() && prev_bgs_dig.as_deref() != Some(bgs_dig.as_str());
    let markets_dirty =
        !local_markets_push.is_empty() && prev_markets_dig.as_deref() != Some(markets_dig.as_str());
    let stations_dirty = !local_stations_push.is_empty()
        && prev_stations_dig.as_deref() != Some(stations_dig.as_str());
    let activity_dirty = !local_activity_push.is_empty()
        && prev_activity_dig.as_deref() != Some(activity_dig.as_str());

    for (has_rows, dirty) in [
        (!local_bgs_push.is_empty(), bgs_dirty),
        (!local_markets_push.is_empty(), markets_dirty),
        (!local_stations_push.is_empty(), stations_dirty),
        (!local_activity_push.is_empty(), activity_dirty),
    ] {
        if has_rows && !dirty {
            crate::net_etiquette::record_cache_hit("supabase");
        }
    }

    let (bgs_push_ok, markets_push_ok, stations_push_ok, activity_push_ok) =
        ytec_client::push_ytec_collective_tables(
            &session,
            if bgs_dirty { &local_bgs_push } else { &[] },
            if markets_dirty { &local_markets_push } else { &[] },
            if stations_dirty { &local_stations_push } else { &[] },
            if activity_dirty { &local_activity_push } else { &[] },
        )
        .await;
    crate::net_etiquette::record_outcome("supabase", Some(200), None, std::time::Instant::now());

    let (plans, g_depots, g_carriers, g_claims) = ytec_client::sync_global_ytec(
        &session,
        &managed_names,
        &depots,
        &depot_link_meta,
        &carriers,
    )
    .await?;
    // Plan 54 (D1 & D2) + Social Outbox: flush queued outbound messages, retry pending remote
    // comms deletes, and push pending E2EE channel-key re-wraps BEFORE fetching remote state.
    let _ = flush_comms_outbox(&state, &session).await;
    retry_pending_comms_deletes(&state, &session).await;
    retry_pending_channel_key_rewrap(&state, &session).await;

    let (
        g_regions,
        g_managed,
        g_squadron,
        g_profiles,
        g_channel_keys,
        g_comms,
        g_roleplay,
        g_collective,
        g_lore_media,
    ) = tokio::join!(
        ytec_client::pull_colony_regions(&session),
        ytec_client::pull_managed_systems(&session),
        ytec_client::pull_squadron_registry(&session),
        ytec_client::fetch_ytec_roster_profiles_since(&session, wm_profiles.as_deref()),
        ytec_client::fetch_channel_key_envelopes(&session),
        ytec_client::fetch_comms_messages_since(&session, wm_comms.as_deref()),
        ytec_client::pull_squadron_roleplay_tables(&session),
        ytec_client::pull_ytec_collective_tables_since(
            &session,
            wm_bgs.as_deref(),
            wm_markets.as_deref(),
            wm_stations.as_deref(),
            wm_activity.as_deref(),
        ),
        ytec_client::fetch_lore_media_remote(&session),
    );
    let (summary, local_initiatives_for_push, cmdr_for_push, local_donations_for_push) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let current_pubkey = ensure_profile_pubkey(&conn, Some(&session))
            .ok()
            .map(|(_, _, info)| info.public_key_b64);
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
        let _ = ytec_client::merge_ytec_collective_into_sqlite(
            &conn,
            &g_collective.0,
            &g_collective.1,
            &g_collective.2,
            &g_collective.3,
        );
        if let Ok(ref media_items) = g_lore_media {
            let _ = db::replace_lore_media_cache(&conn, media_items);
        }
        // Plan 97: prepare owner-partitioned faction donations (respecting corp_share_payouts)
        let local_donations_push = db::build_local_faction_donations_for_push(
            &conn,
            &session.user_id,
            session.cmdr_name.as_deref().unwrap_or("YTEC Pilot"),
        );
        // Plan 99 M99.1 & M99.2: Persist push digests (only on confirmed success) and advance pull watermarks.
        if pushed_regions_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("colony_regions"), &regions_dig);
        }
        if pushed_managed_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("managed_systems"), &managed_dig);
        }
        if bgs_dirty && bgs_push_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("ytec_system_bgs_snapshots"), &bgs_dig);
        }
        if markets_dirty && markets_push_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("ytec_station_markets"), &markets_dig);
        }
        if stations_dirty && stations_push_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("ytec_system_stations"), &stations_dig);
        }
        if activity_dirty && activity_push_ok {
            let _ = db::set_sync_cursor(&conn, &dkey("ytec_pilot_activity_totals"), &activity_dig);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_collective.0, "updated_at", wm_bgs.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("ytec_system_bgs_snapshots"), &next_wm);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_collective.1, "updated_at", wm_markets.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("ytec_station_markets"), &next_wm);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_collective.2, "updated_at", wm_stations.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("ytec_system_stations"), &next_wm);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_collective.3, "updated_at", wm_activity.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("ytec_pilot_activity_totals"), &next_wm);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_profiles, "updated_at", wm_profiles.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("ytec_user_profiles"), &next_wm);
        }
        if let Some(next_wm) =
            ytec_client::max_iso_watermark(&g_comms, "created_at", wm_comms.as_deref())
        {
            let _ = db::set_sync_cursor(&conn, &wkey("hip88323_comms_messages"), &next_wm);
        }
        let inits = db::list_squadron_initiatives(&conn).unwrap_or_default();
        let cmdr = session
            .cmdr_name
            .clone()
            .unwrap_or_else(|| "Commander".to_string());
        (s, inits, cmdr, local_donations_push)
    };

    // Plan 97: push own faction donations + pull collective squadron totals
    {
        let base = session.supabase_url.trim_end_matches('/');
        let client = crate::shared_http_client();
        if !local_donations_for_push.is_empty() {
            let push_url = format!(
                "{base}/rest/v1/ytec_pilot_faction_donations?on_conflict=user_id,window_key,faction"
            );
            let _ = client
                .post(&push_url)
                .header("apikey", &session.anon_key)
                .bearer_auth(&session.access_token)
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .json(&local_donations_for_push)
                .send()
                .await;
        }
        let pull_url = format!("{base}/rest/v1/ytec_pilot_faction_donations?select=*");
        if let Ok(resp) = client
            .get(&pull_url)
            .header("apikey", &session.anon_key)
            .bearer_auth(&session.access_token)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(rows) = resp.json::<Vec<serde_json::Value>>().await {
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::merge_remote_faction_donations_into_sqlite(&conn, &rows);
                    }
                }
            }
        }
    }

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

    // Zero-click E2EE mesh: ensure own pubkey is published and wrap active channel key for any newcomers.
    publish_identity_if_approved(&state, &session).await;
    let _ = auto_distribute_channel_keys_for_missing_members(&state, &session, None).await;

    let _ = app.emit("sync://status", &summary);
    Ok(summary)
}

