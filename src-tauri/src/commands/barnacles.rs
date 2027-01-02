//! Plan 115 — Thargoid Barnacle Xenobiology & Meta-Alloy Depletion IPC commands.

use super::*;

#[tauri::command]
pub fn list_barnacle_sites(
    state: State<'_, AppState>,
) -> Result<Vec<db::BarnacleSiteRecord>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_barnacle_sites(&conn)
}

#[tauri::command]
pub fn log_barnacle_harvest_report(
    app: AppHandle,
    state: State<'_, AppState>,
    input: db::LogBarnacleReportInput,
) -> Result<db::BarnacleHarvestReport, String> {
    let saved = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        let sess = discord_ytec::load_session();
        let cmdr = db::resolve_active_profile(&conn, sess.as_ref(), &pilot)
            .map(|p| p.cmdr_name)
            .unwrap_or_else(|_| "Commander".to_string());
        db::log_barnacle_harvest_report(&conn, &input, &cmdr)?
    };
    let _ = app.emit("barnacles://updated", ());
    Ok(saved)
}
