//! Plans 100 & 96 — Astrometric Ingest Pipeline, Galactic Anchors & Multi-Scale Bookmarks IPC.

use super::*;
use crate::sourcing::astrometric_ingest::{
    self, AstrometricCatalogSummary, AstrometricIngestReport, GalacticSystemRow,
};

#[tauri::command]
pub async fn run_astrometric_ingest(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AstrometricIngestReport, String> {
    let dir = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        journal::resolve_journal_dir(&conn)
    };

    let report = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let anchors_seeded = astrometric_ingest::seed_canonical_anchors(&conn)?;
        let managed_reconciled = astrometric_ingest::reconcile_managed_systems_into_catalog(&conn)?;
        let (journal_files_scanned, systems_ingested, jumps_ingested) =
            astrometric_ingest::sweep_journals_into_astrometric_catalog(&conn, &dir)?;
        let _ = db::set_setting_str(&conn, "astrometric_last_ingest_at", &Utc::now().to_rfc3339());
        let summary = astrometric_ingest::get_astrometric_catalog_summary(&conn)?;
        AstrometricIngestReport {
            anchors_seeded,
            managed_reconciled,
            journal_files_scanned,
            systems_ingested,
            jumps_ingested,
            summary,
        }
    };

    let _ = app.emit("astrometric://ingest-progress", &report);
    Ok(report)
}

#[tauri::command]
pub fn get_astrometric_catalog_summary(
    state: State<'_, AppState>,
) -> Result<AstrometricCatalogSummary, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    astrometric_ingest::get_astrometric_catalog_summary(&conn)
}

#[tauri::command]
pub fn list_galactic_anchors_catalog(
    state: State<'_, AppState>,
    anchors_only: Option<bool>,
    limit: Option<usize>,
) -> Result<Vec<GalacticSystemRow>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    astrometric_ingest::list_galactic_anchors_catalog(
        &conn,
        anchors_only.unwrap_or(false),
        limit.unwrap_or(500),
    )
}

#[tauri::command]
pub fn list_bookmarks(
    state: State<'_, AppState>,
    layer: Option<String>,
    system_address: Option<i64>,
) -> Result<Vec<db::PilotBookmark>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_bookmarks(&conn, layer.as_deref(), system_address)
}

#[tauri::command]
pub fn upsert_bookmark(
    app: AppHandle,
    state: State<'_, AppState>,
    input: db::UpsertBookmarkInput,
) -> Result<db::PilotBookmark, String> {
    let saved = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        let sess = discord_ytec::load_session();
        let (uid, cmdr) = db::resolve_active_profile(&conn, sess.as_ref(), &pilot)
            .map(|p| (p.user_id, p.cmdr_name))
            .unwrap_or_else(|_| ("local:default".to_string(), "Commander".to_string()));
        db::upsert_bookmark(&conn, &input, &uid, &cmdr)?
    };
    let _ = app.emit("bookmarks://updated", ());
    Ok(saved)
}

#[tauri::command]
pub fn delete_bookmark(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::delete_bookmark(&conn, &id)?;
    }
    let _ = app.emit("bookmarks://updated", ());
    Ok(())
}

// =============================================================================
// Plan 84: Binary RTE Star Cloud & Jump Track IPC + Dossier, Epochs & Importers
// =============================================================================

#[tauri::command]
pub fn get_galaxy_binary_cloud(
    state: State<'_, AppState>,
) -> Result<tauri::ipc::Response, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let bytes = db::pack_galaxy_star_cloud_binary(&conn)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn get_galaxy_binary_jumps(
    state: State<'_, AppState>,
) -> Result<tauri::ipc::Response, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let bytes = db::pack_galaxy_jumps_binary(&conn)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn get_galaxy_epoch_summary(
    state: State<'_, AppState>,
) -> Result<db::GalaxyEpochSummary, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::load_galaxy_epoch_summary(&conn)
}

#[tauri::command]
pub fn get_galaxy_system_dossier(
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<Option<db::GalaxySystemDossier>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::load_galaxy_system_dossier(&conn, system_address)
}

#[tauri::command]
pub fn save_system_field_note(
    state: State<'_, AppState>,
    system_address: i64,
    system_name: String,
    note_md: String,
    tags: Vec<String>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::save_system_field_note(&conn, system_address, &system_name, &note_md, &tags)
}

#[tauri::command]
pub fn rename_flight_expedition(
    state: State<'_, AppState>,
    id: String,
    title: String,
    notes: String,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::rename_flight_expedition(&conn, &id, &title, &notes)
}

#[tauri::command]
pub fn search_galaxy_catalog(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<db::GalaxySearchHit>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::search_galaxy_catalog(&conn, &query, limit.unwrap_or(25))
}

#[tauri::command]
pub async fn import_flight_history_source(
    app: AppHandle,
    state: State<'_, AppState>,
    source_kind: String,
    path: String,
) -> Result<db::FlightHistoryImportReport, String> {
    let report = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::import_flight_history_source(&conn, &source_kind, &path)?
    };
    let _ = app.emit("astrometric://ingest-progress", &report.summary);
    Ok(report)
}
