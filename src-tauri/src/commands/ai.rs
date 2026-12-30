use super::*;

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

pub(super) fn sync_ai_core_to_active_account(app: &AppHandle, state: &State<'_, AppState>) {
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

