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
    if let Ok(conn) = state.db.lock() {
        let _ = db::clear_remote_social_cache_on_sign_out(&conn);
    }
    if let Ok(mut rt) = state.live_telemetry.lock() {
        rt.remote_anchors.clear();
    }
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

    // Architects also propagate any locally imported managed_systems & colony_regions to the YTEC cloud
    if session.role == "architect" {
        if !colony_regions_local.is_empty() {
            let _ = ytec_client::push_colony_regions_batch(
                &session,
                &colony_regions_local,
                session.cmdr_name.as_deref(),
            )
            .await;
        }
        if !managed_systems_local.is_empty() {
            let _ = ytec_client::push_managed_systems_batch(
                &session,
                &managed_systems_local,
                session.cmdr_name.as_deref(),
            )
            .await;
        }
    }

    // Stage 2 Collective Database push (BGS, atomic markets, observed stations, owner-partitioned totals)
    ytec_client::push_ytec_collective_tables(
        &session,
        &local_bgs_push,
        &local_markets_push,
        &local_stations_push,
        &local_activity_push,
    )
    .await;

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
    ) = tokio::join!(
        ytec_client::pull_colony_regions(&session),
        ytec_client::pull_managed_systems(&session),
        ytec_client::pull_squadron_registry(&session),
        ytec_client::fetch_ytec_roster_profiles(&session),
        ytec_client::fetch_channel_key_envelopes(&session),
        ytec_client::fetch_comms_messages(&session),
        ytec_client::pull_squadron_roleplay_tables(&session),
        ytec_client::pull_ytec_collective_tables(&session),
    );
    let (summary, local_initiatives_for_push, cmdr_for_push) = {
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

    // Zero-click E2EE mesh: ensure own pubkey is published and wrap active channel key for any newcomers.
    publish_identity_if_approved(&state, &session).await;
    let _ = auto_distribute_channel_keys_for_missing_members(&state, &session, None).await;

    let _ = app.emit("sync://status", &summary);
    Ok(summary)
}

