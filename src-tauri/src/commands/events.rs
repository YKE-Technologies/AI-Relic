//! Plan 90 — Dynamic Cross-Domain Squadron Event Engine Tauri IPC commands.

use super::*;

fn resolve_local_actor(state: &State<'_, AppState>) -> Result<(String, String), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let pilot = db::load_pilot_state(&conn).unwrap_or_default();
    let sess = discord_ytec::load_session();
    let profile = db::resolve_active_profile(&conn, sess.as_ref(), &pilot);
    match profile {
        Ok(p) => Ok((p.user_id, p.cmdr_name)),
        Err(_) => Ok(("local:default".to_string(), "Commander".to_string())),
    }
}

#[tauri::command]
pub fn list_squadron_events_full(
    state: State<'_, AppState>,
    status_filter: Option<String>,
) -> Result<Vec<db::SquadronEventFull>, String> {
    let (user_id, _) = resolve_local_actor(&state)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_squadron_events_full(&conn, &user_id, status_filter.as_deref())
}

#[tauri::command]
pub fn upsert_squadron_event_full(
    app: AppHandle,
    state: State<'_, AppState>,
    input: db::UpsertSquadronEventFullInput,
) -> Result<db::SquadronEventFull, String> {
    let (user_id, _) = resolve_local_actor(&state)?;
    let saved = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::upsert_squadron_event_full(&conn, &input, &user_id)?
    };
    let _ = app.emit("squadron-events://updated", ());
    Ok(saved)
}

#[tauri::command]
pub fn set_squadron_event_status(
    app: AppHandle,
    state: State<'_, AppState>,
    event_id: String,
    status: String,
    draft_aar: Option<bool>,
) -> Result<Option<String>, String> {
    let (user_id, cmdr_name) = resolve_local_actor(&state)?;
    let aar_id = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_squadron_event_status(
            &conn,
            &event_id,
            &status,
            draft_aar.unwrap_or(true),
            &user_id,
            &cmdr_name,
        )?
    };
    let _ = app.emit("squadron-events://updated", ());
    Ok(aar_id)
}

#[tauri::command]
pub fn set_squadron_event_signup(
    app: AppHandle,
    state: State<'_, AppState>,
    event_id: String,
    rsvp_status: String,
    role_slot: Option<String>,
    ship_name: Option<String>,
) -> Result<(), String> {
    let (user_id, cmdr_name) = resolve_local_actor(&state)?;
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_squadron_event_signup(
            &conn,
            &event_id,
            &user_id,
            &cmdr_name,
            &rsvp_status,
            role_slot.as_deref(),
            ship_name.as_deref(),
        )?;
    }
    let _ = app.emit("squadron-events://updated", ());
    Ok(())
}

#[tauri::command]
pub fn record_expedition_checkin(
    app: AppHandle,
    state: State<'_, AppState>,
    event_id: String,
    waypoint_seq: i64,
    source: Option<String>,
) -> Result<(), String> {
    let (user_id, cmdr_name) = resolve_local_actor(&state)?;
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::record_expedition_checkin(
            &conn,
            &event_id,
            &user_id,
            &cmdr_name,
            waypoint_seq,
            source.as_deref().unwrap_or("manual"),
        )?;
    }
    let _ = app.emit("squadron-events://updated", ());
    Ok(())
}
