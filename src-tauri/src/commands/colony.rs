use super::*;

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

