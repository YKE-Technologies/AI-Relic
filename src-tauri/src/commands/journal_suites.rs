use super::*;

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

/// Plan 97: Faction Support & Donation Mission Ledger (credit + commodity donations by faction).
#[tauri::command]
pub fn get_faction_donation_ledger(
    state: State<'_, AppState>,
    window: Option<String>,
    include_global: Option<bool>,
) -> Result<db::FactionDonationLedger, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_faction_donation_ledger(&conn, window.as_deref(), include_global.unwrap_or(false))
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

