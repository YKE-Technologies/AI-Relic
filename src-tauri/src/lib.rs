pub mod ai_core;
pub mod auth;
pub mod commands;
pub mod crypto;
pub mod db;
pub mod journal;
pub mod math;
pub mod sourcing;
pub mod sync;

use crate::ai_core::AiCoreRuntime;
use crate::auth::discord_ytec;
use crate::journal::{status::LiveTelemetryRuntime, JournalRuntime};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub journal: Mutex<JournalRuntime>,
    pub ai_core: Mutex<AiCoreRuntime>,
    pub live_telemetry: Mutex<LiveTelemetryRuntime>,
    #[cfg(debug_assertions)]
    pub dev_mcp: ai_core::dev_mcp::DevMcpMutex,
}

/// Spawns a non-blocking worker thread to SHA-256 verify and start the local `llama-server`
/// sidecar ONLY when the active account has explicitly opted in and artifacts exist on disk.
pub fn spawn_ai_core_autostart(app: tauri::AppHandle) {
    {
        let state = app.state::<AppState>();
        let Ok(mut ai) = state.ai_core.lock() else {
            return;
        };
        if !ai.should_autostart() {
            return;
        }
        ai.starting = true;
        let st = ai.status();
        let _ = app.emit("ai-core://status", &st);
    }
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let status = match state.ai_core.lock() {
            Ok(mut ai) => ai.try_autostart_if_ready(),
            Err(_) => return,
        };
        let _ = app.emit("ai-core://status", &status);
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let fallback_dir = app.path().app_data_dir().ok();
            let conn = db::open_and_initialize(fallback_dir)
                .map_err(|e| format!("Failed to initialize SQLite database: {e}"))?;

            // AI Core respects per-account persisted opt-in flag; strictly OFF by default for new accounts
            let pilot = db::load_pilot_state(&conn).unwrap_or_default();
            let session = discord_ytec::load_session();
            let active_user_id = db::resolve_active_profile(&conn, session.as_ref(), &pilot)
                .map(|p| p.user_id)
                .unwrap_or_else(|_| "local:default".to_string());
            let ai_prefs = db::load_account_ai_core_prefs(&conn, &active_user_id);

            let mut ai_rt = AiCoreRuntime::default();
            ai_rt.apply_account_prefs(&active_user_id, &ai_prefs);
            let should_autostart = ai_rt.enabled;

            let (privacy_mode, pace_factor) = journal::status::load_telemetry_prefs(&conn);
            let live_rt = LiveTelemetryRuntime::new(privacy_mode, pace_factor);

            app.manage(AppState {
                db: Mutex::new(conn),
                journal: Mutex::new(JournalRuntime::default()),
                ai_core: Mutex::new(ai_rt),
                live_telemetry: Mutex::new(live_rt),
                #[cfg(debug_assertions)]
                dev_mcp: Mutex::new(ai_core::dev_mcp::DevMcpRuntime::default()),
            });

            if should_autostart {
                spawn_ai_core_autostart(app.handle().clone());
            }

            // Start read-only local ED journal & F10 screenshot watchers on background threads
            journal::start_watcher(app.handle().clone());
            journal::screenshots::start_screenshot_watcher(app.handle().clone());

            // Clean Ctrl+C terminal shutdown handler (works in both dev and release CLI launches)
            let ctrlc_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    if let Some(state) = ctrlc_handle.try_state::<AppState>() {
                        if let Ok(mut ai) = state.ai_core.lock() {
                            ai.stop_sidecar();
                        }
                    }
                    ctrlc_handle.exit(0);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_system_snapshot,
            commands::get_active_profile,
            commands::update_user_profile,
            commands::set_active_layer,
            commands::set_local_only_mode,
            commands::get_journal_status,
            commands::import_local_journals,
            commands::set_journal_path,
            commands::get_trailblazers_catalog,
            commands::get_docked_station_market,
            commands::upsert_plan_item,
            commands::delete_plan_item,
            commands::update_body_slots,
            commands::set_depot_build_type,
            commands::bind_station_to_body,
            commands::bind_signal_to_body,
            commands::sync_hip_88323_public_assets,
            commands::claim_hauling_task,
            commands::release_hauling_task,
            commands::query_commodity_sources,
            commands::get_auth_status,
            commands::set_frontier_client_id,
            commands::link_frontier_capi,
            commands::unlink_frontier_capi,
            commands::refresh_frontier_carrier,
            commands::set_ytec_supabase_config,
            commands::sign_in_discord_ytec,
            commands::sign_out_ytec,
            commands::sync_global_state,
            commands::get_ai_core_status,
            commands::set_ai_core_enabled,
            commands::start_ai_core_verified,
            commands::stop_ai_core,
            commands::execute_relic_tool_check,
            commands::download_ai_core_asset,
            commands::query_ai_core,
            commands::rate_relic_turn,
            commands::get_relic_transcripts_path,
            commands::get_e2ee_identity,
            commands::rotate_e2ee_identity,
            commands::list_comms_messages,
            commands::send_channel_message,
            commands::send_encrypted_dm,
            commands::delete_comms_message,
            commands::set_voice_wing_url,
            commands::get_live_telemetry,
            commands::set_telemetry_privacy,
            commands::update_sc_pace_factor,
            commands::sync_live_presence,
            commands::list_recent_ed_screenshots,
            commands::read_ed_screenshot_data_url,
            commands::get_ed_graphics_fov,
            commands::list_planet_captures,
            commands::delete_planet_capture,
            commands::delete_ed_screenshot_file,
            commands::capture_ui_review_snapshot,
            commands::list_ui_review_snapshots,
            commands::read_ui_review_snapshot,
            commands::save_ui_review_annotation,
            commands::delete_ui_review_snapshot,
            commands::send_windows_toast,
            commands::list_sound_packs,
            commands::read_sound_pack_cue,
            commands::open_sound_packs_folder,
            commands::get_mining_snapshot,
            commands::reset_mining_session,
            commands::get_hauler_stats,
            commands::list_galnet_articles,
            commands::sync_live_galnet,
            commands::get_finance_snapshot,
            commands::save_squadron_bank_state,
            commands::get_multi_discipline_stats,
            commands::get_dev_mcp_status,
            commands::set_dev_mcp_enabled,
            commands::list_dev_forum_messages,
            commands::post_dev_forum_message,
            commands::clear_dev_forum_messages,
        ])
        .build(tauri::generate_context!())
        .expect("error while building AI-Relic Tauri application")
        .run(|app_handle, event| {
            if matches!(
                event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    if let Ok(mut ai) = state.ai_core.lock() {
                        ai.stop_sidecar();
                    }
                    #[cfg(debug_assertions)]
                    if let Ok(mut mcp) = state.dev_mcp.lock() {
                        mcp.stop();
                    }
                }
            }
        });
}
