#[cfg(feature = "ai-core")]
pub mod ai_core;
pub mod appearance_config;
pub mod auth;
pub mod capture;
pub mod commands;
pub mod config_registry;
#[cfg(any(debug_assertions, feature = "dev-bridge"))]
pub mod control_bridge;
pub mod crypto;
pub mod db;
pub mod diagnostics;
pub mod display;
pub mod journal;
pub mod math;
pub mod net_etiquette;
pub mod sourcing;
pub mod sync;

#[cfg(feature = "ai-core")]
use crate::ai_core::AiCoreRuntime;
use crate::auth::discord_ytec;
use crate::journal::{status::LiveTelemetryRuntime, JournalRuntime};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub db_path: std::path::PathBuf,
    pub journal: Mutex<JournalRuntime>,
    #[cfg(feature = "ai-core")]
    pub ai_core: Mutex<AiCoreRuntime>,
    pub live_telemetry: Mutex<LiveTelemetryRuntime>,
    #[cfg(any(debug_assertions, feature = "dev-bridge"))]
    pub control_bridge: control_bridge::ControlBridgeMutex,
    #[cfg(all(debug_assertions, feature = "ai-core"))]
    pub dev_mcp: ai_core::dev_mcp::DevMcpMutex,
}

/// Plan 52 F-09: shared pooled HTTP client to avoid per-request TLS/DNS allocations.
/// Keeps idle keep-alive sockets shorter than Cloudflare/Windows NAT idle teardown (15s)
/// with TCP keepalive probes so half-open sockets are evicted instead of hanging until timeout.
pub fn shared_http_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(net_etiquette::APP_USER_AGENT)
            .connect_timeout(std::time::Duration::from_secs(8))
            .timeout(std::time::Duration::from_secs(20))
            .pool_idle_timeout(std::time::Duration::from_secs(15))
            .pool_max_idle_per_host(8)
            .tcp_keepalive(Some(std::time::Duration::from_secs(15)))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

fn reset_boot_log() {
    diagnostics::reset_boot_log();
}

pub fn log_boot_stage(t0: std::time::Instant, stage: &str) {
    diagnostics::record_boot_stage(t0, stage);
}

/// Spawns a non-blocking worker thread to SHA-256 verify and start the local `llama-server`
/// sidecar ONLY when the active account has explicitly opted in and artifacts exist on disk.
/// Releases `AppState::ai_core` before hashing the 2.6 GB GGUF so the UI never freezes on boot.
#[cfg(feature = "ai-core")]
pub fn spawn_ai_core_autostart(app: tauri::AppHandle) {
    let (compute_mode, bin_sha, mod_sha) = {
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
        (
            ai.compute_mode.clone(),
            ai.pinned_binary_sha256.clone(),
            ai.pinned_model_sha256.clone(),
        )
    };
    let t_ai = std::time::Instant::now();
    std::thread::spawn(move || {
        log_boot_stage(t_ai, "ai_core: hashing 2.6GB GGUF & spawning sidecar (unlocked)");
        let spawned = ai_core::verify_and_spawn_sidecar_unlocked(&compute_mode, &bin_sha, &mod_sha);
        let state = app.state::<AppState>();
        let status = match state.ai_core.lock() {
            Ok(mut ai) => {
                match spawned {
                    Ok((child, port, token, effective_mode, decision_reason)) => {
                        // Plan 35 M35.1 Zero-AI guard: hashing the 2.6 GB GGUF happens without the
                        // lock, so the account may have turned Nadir off (or pressed Stop) meanwhile.
                        // Never attach a sidecar that finished starting after that; kill it instead.
                        if !ai.enabled || ai.manually_stopped {
                            let mut discarded = child;
                            let _ = discarded.kill();
                            let _ = discarded.wait();
                            ai.stop_sidecar();
                            ai.starting = false;
                            log_boot_stage(
                                t_ai,
                                "ai_core: autostart discarded (Zero-AI Mode active or sidecar stopped meanwhile)",
                            );
                            let status = ai.status();
                            drop(ai);
                            let _ = app.emit("ai-core://status", &status);
                            return;
                        }
                        ai.stop_sidecar();
                        ai.set_sidecar_child(child);
                        ai.port = Some(port);
                        ai.bearer_token = Some(token);
                        ai.binary_verified = true;
                        ai.model_verified = true;
                        ai.running_compute_mode = Some(compute_mode);
                        ai.effective_compute_mode = Some(effective_mode);
                        ai.compute_decision_reason = Some(decision_reason);
                        ai.idle_unloaded = false;
                        ai.touch_activity();
                        ai.manually_stopped = false;
                        ai.last_error = None;
                        log_boot_stage(t_ai, &format!("ai_core: sidecar online on 127.0.0.1:{port}"));
                    }
                    Err(err) => {
                        log_boot_stage(t_ai, &format!("ai_core: autostart failed ({err})"));
                        ai.last_error = Some(err);
                    }
                }
                ai.starting = false;
                ai.status()
            }
            Err(_) => return,
        };
        let _ = app.emit("ai-core://status", &status);
    });
}

/// Plan 34 M34.2 — Sleep-Time Compute daemon.
/// Ticks every 60 s. Does nothing (no process polling, no DB access, no sidecar calls) while
/// Nadir is disabled or sleep-time compute is off. Otherwise it runs a pass only when Plan 29's
/// background-compute rule allows it (game closed or docked, no memory pressure), the sidecar is
/// already running, and no commander request is active or recent. It never starts the sidecar.
#[cfg(feature = "ai-core")]
pub fn spawn_nadir_sleep_daemon(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(60));
        let state = app.state::<AppState>();
        let (enabled, sidecar, in_flight) = match state.ai_core.lock() {
            Ok(ai) => (
                ai.enabled,
                match (ai.child.is_some(), ai.port, ai.bearer_token.clone()) {
                    (true, Some(port), Some(token)) => Some((port, token)),
                    _ => None,
                },
                ai.in_flight_queries,
            ),
            Err(_) => continue,
        };
        if !enabled {
            continue;
        }
        use crate::ai_core::moonshot as ms;
        let prefs = ms::load_prefs();
        if !prefs.sleep_enabled {
            continue;
        }
        let elite = ai_core::resource_budget::elite_dangerous_running();
        let dir = match state.db.lock() {
            Ok(conn) => journal::resolve_journal_dir(&conn),
            Err(_) => continue,
        };
        let flags = journal::status::read_status_json_file(&dir)
            .and_then(|raw| raw.get("Flags").and_then(|f| f.as_u64()));
        let mode = state
            .live_telemetry
            .lock()
            .ok()
            .and_then(|rt| rt.self_anchor.as_ref().map(|a| a.mode.clone()));
        let activity = ai_core::resource_budget::classify_game_activity(elite, flags, mode.as_deref());
        let background_allowed = ai_core::resource_budget::background_compute_allowed(
            enabled,
            activity,
            ai_core::resource_budget::memory_pressure_detected(),
        );
        let gate = ms::SleepGateInput {
            nadir_enabled: enabled,
            sleep_enabled: prefs.sleep_enabled,
            background_allowed,
            sidecar_running: sidecar.is_some(),
            commander_queries_in_flight: in_flight + if ms::sleep_generation_in_flight() { 1 } else { 0 },
            seconds_since_commander_query: ms::seconds_since_commander_query(),
            sleep_already_running: false,
        };
        let (port, token) = match sidecar {
            Some((p, t)) => (Some(p), Some(t)),
            None => (None, None),
        };
        tauri::async_runtime::block_on(ms::run_sleep_tick(gate, port, token));
    });
}

/// Plan 29 M29.2 / M29.5 — idle-unload timer plus voice teardown on memory pressure.
/// Sleeps 30 s between ticks and does no work while Nadir is disabled (Zero-AI Mode), so it never
/// starts the sidecar, voice processes, or any sampling loop while AI is off.
#[cfg(feature = "ai-core")]
pub fn spawn_ai_core_idle_watchdog(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(30));
        let state = app.state::<AppState>();
        let enabled = match state.ai_core.lock() {
            Ok(ai) => ai.enabled,
            Err(_) => continue,
        };
        if !enabled {
            continue;
        }
        let pressure = ai_core::resource_budget::memory_pressure_detected();
        let status = match state.ai_core.lock() {
            Ok(mut ai) => {
                if !ai.enabled {
                    continue;
                }
                if pressure {
                    ai_core::resource_budget::request_voice_teardown();
                }
                if ai.idle_unload_tick(std::time::Instant::now()) {
                    log_boot_stage(
                        std::time::Instant::now(),
                        "ai_core: sidecar unloaded after idle period (Nadir stays enabled)",
                    );
                    Some(ai.status())
                } else {
                    None
                }
            }
            Err(_) => None,
        };
        if let Some(status) = status {
            let _ = app.emit("ai-core://status", &status);
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Plan 52 F-13: capture release panics into %APPDATA%/YTEC/AI-Relic/logs/crash.log.
    diagnostics::install_panic_hook();
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let t0 = std::time::Instant::now();
            reset_boot_log();
            log_boot_stage(t0, "setup: start");
            let fallback_dir = app.path().app_data_dir().ok();
            let db_path = db::resolve_db_path(fallback_dir.clone());
            let conn = db::open_and_initialize(fallback_dir)
                .map_err(|e| format!("Failed to initialize SQLite database: {e}"))?;
            log_boot_stage(t0, "setup: sqlite opened & pruned");

            // Resolve active account for optional feature runtimes (AI Core & Control Bridge)
            let pilot = db::load_pilot_state(&conn).unwrap_or_default();
            let session = discord_ytec::load_session();
            let active_user_id = db::resolve_active_profile(&conn, session.as_ref(), &pilot)
                .map(|p| p.user_id)
                .unwrap_or_else(|_| "local:default".to_string());

            #[cfg(feature = "ai-core")]
            let (ai_rt, should_autostart) = {
                let ai_prefs = db::load_account_ai_core_prefs(&conn, &active_user_id);
                let mut rt = AiCoreRuntime::default();
                rt.apply_account_prefs(&active_user_id, &ai_prefs);
                rt.apply_budget_prefs(db::load_account_ai_budget_prefs(&conn, &active_user_id));
                let autostart = rt.enabled;
                (rt, autostart)
            };

            let (privacy_mode, pace_factor) = journal::status::load_telemetry_prefs(&conn);
            let live_rt = LiveTelemetryRuntime::new(privacy_mode, pace_factor);

            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            let cb_rt = {
                let cb_prefs = db::load_account_control_bridge_prefs(&conn, &active_user_id);
                let mut rt = control_bridge::ControlBridgeRuntime::default();
                rt.account_user_id = active_user_id.clone();
                rt.port = cb_prefs.port;
                rt
            };
            let _ = &active_user_id;

            app.manage(AppState {
                db: Mutex::new(conn),
                db_path,
                journal: Mutex::new(JournalRuntime::default()),
                #[cfg(feature = "ai-core")]
                ai_core: Mutex::new(ai_rt),
                live_telemetry: Mutex::new(live_rt),
                #[cfg(any(debug_assertions, feature = "dev-bridge"))]
                control_bridge: Mutex::new(cb_rt),
                #[cfg(all(debug_assertions, feature = "ai-core"))]
                dev_mcp: Mutex::new(ai_core::dev_mcp::DevMcpRuntime::default()),
            });

            // Plan 53 M53.1 / Plan 86 M86.1: sync Local Control Bridge only when compiled in
            #[cfg(any(debug_assertions, feature = "dev-bridge"))]
            control_bridge::spawn_sync_control_bridge_to_active_account(app.handle().clone());

            #[cfg(feature = "ai-core")]
            {
                if should_autostart {
                    spawn_ai_core_autostart(app.handle().clone());
                    log_boot_stage(t0, "setup: ai_core autostart spawned (non-blocking)");
                }
                // Plan 29 M29.2: lightweight idle-unload timer (30 s tick, no VRAM/process polling).
                spawn_ai_core_idle_watchdog(app.handle().clone());
                // Plan 34 M34.2: sleep-time compute daemon (60 s tick; idle unless enabled).
                spawn_nadir_sleep_daemon(app.handle().clone());
            }

            // Start read-only local ED journal & F10 screenshot watchers on background threads
            journal::start_watcher(app.handle().clone());
            journal::screenshots::start_screenshot_watcher(app.handle().clone());
            log_boot_stage(t0, "setup: journal & screenshot watchers spawned (ready)");

            // Monitor / multi-display tracking (Plan 30): emit `display://changed` only when the
            // active display fingerprint actually changes across launch, move, scale, or resize.
            if let Some(main_win) = app.get_webview_window("main") {
                let tracker = std::sync::Arc::new(Mutex::new(display::DisplayTracker::default()));
                if let Some(initial) = display::resolve_current_display(&main_win) {
                    if let Ok(mut tr) = tracker.lock() {
                        tr.seed(&initial, std::time::Instant::now());
                    }
                    let _ = app.handle().emit("display://changed", &initial);
                }
                let win_for_evt = main_win.clone();
                let handle_for_evt = app.handle().clone();
                let tracker_for_evt = tracker.clone();
                main_win.on_window_event(move |evt| {
                    if matches!(
                        evt,
                        tauri::WindowEvent::Moved(_)
                            | tauri::WindowEvent::ScaleFactorChanged { .. }
                            | tauri::WindowEvent::Resized(_)
                    ) {
                        if let Some(info) = display::resolve_current_display(&win_for_evt) {
                            let decision = tracker_for_evt
                                .lock()
                                .map(|mut tr| tr.observe(&info, std::time::Instant::now()))
                                .unwrap_or(display::DisplayDecision::None);
                            match decision {
                                display::DisplayDecision::Emit => {
                                    let _ = handle_for_evt.emit("display://changed", &info);
                                }
                                display::DisplayDecision::Schedule { generation } => {
                                    // Trailing-edge re-check (Plan 30 F2): a change inside the
                                    // debounce window is re-read after the window instead of dropped.
                                    let win = win_for_evt.clone();
                                    let handle = handle_for_evt.clone();
                                    let tracker = tracker_for_evt.clone();
                                    std::thread::spawn(move || {
                                        std::thread::sleep(display::DisplayTracker::recheck_delay());
                                        let Some(current) = display::resolve_current_display(&win)
                                        else {
                                            return;
                                        };
                                        let emit = tracker
                                            .lock()
                                            .map(|mut tr| {
                                                tr.take_recheck_emit(
                                                    generation,
                                                    &current,
                                                    std::time::Instant::now(),
                                                )
                                            })
                                            .unwrap_or(false);
                                        if emit {
                                            let _ = handle.emit("display://changed", &current);
                                        }
                                    });
                                }
                                display::DisplayDecision::None => {}
                            }
                        }
                    }
                });
            }

            // Dev-only window/taskbar icon (`src-tauri/icons/dev-icon.png`) so the dev server
            // instance is visually unmistakable from the installed production YKE Network app.
            #[cfg(debug_assertions)]
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_title("YKE Network [DEV]");
                let mut decoder = png::Decoder::new(std::io::Cursor::new(include_bytes!(
                    "../icons/dev-icon.png"
                )));
                decoder.set_transformations(
                    png::Transformations::EXPAND | png::Transformations::STRIP_16,
                );
                if let Ok(mut reader) = decoder.read_info() {
                    if let Some(buf_len) = reader.output_buffer_size() {
                        let mut buf = vec![0u8; buf_len];
                        if let Ok(info) = reader.next_frame(&mut buf) {
                            let bytes = &buf[..info.buffer_size()];
                            let rgba = match info.color_type {
                                png::ColorType::Rgba => bytes.to_vec(),
                                png::ColorType::Rgb => {
                                    let mut out = Vec::with_capacity((bytes.len() / 3) * 4);
                                    for px in bytes.chunks_exact(3) {
                                        out.extend_from_slice(&[px[0], px[1], px[2], 255]);
                                    }
                                    out
                                }
                                _ => Vec::new(),
                            };
                            if !rgba.is_empty() {
                                let icon = tauri::image::Image::new_owned(
                                    rgba,
                                    info.width,
                                    info.height,
                                );
                                let _ = main_win.set_icon(icon);
                            }
                        }
                    }
                }
            }

            // Suppress native Edge WebView2 browser popups (Allow 127.0.0.1 mic/clipboard prompts,
            // default context menus, and bottom-left URL hover status bar); consent is handled by
            // AI-Relic's own diegetic UI modals.
            #[cfg(target_os = "windows")]
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.with_webview(|webview| {
                    use webview2_com::Microsoft::Web::WebView2::Win32::{
                        ICoreWebView2, ICoreWebView2PermissionRequestedEventArgs,
                        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
                        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                    };
                    use webview2_com::PermissionRequestedEventHandler;

                    unsafe {
                        if let Ok(core) = webview.controller().CoreWebView2() {
                            if let Ok(settings) = core.Settings() {
                                let _ = settings.SetIsStatusBarEnabled(false);
                                #[cfg(not(debug_assertions))]
                                {
                                    let _ = settings.SetAreDefaultContextMenusEnabled(false);
                                    let _ = settings.SetAreDevToolsEnabled(false);
                                }
                            }
                            let mut token = 0i64;
                            let handler = PermissionRequestedEventHandler::create(Box::new(
                                move |_sender: Option<ICoreWebView2>,
                                      args: Option<ICoreWebView2PermissionRequestedEventArgs>| {
                                    if let Some(args) = args {
                                        let mut kind = Default::default();
                                        if args.PermissionKind(&mut kind).is_ok()
                                            && (kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                                                || kind
                                                    == COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ)
                                        {
                                            let _ = args
                                                .SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                                        }
                                    }
                                    Ok(())
                                },
                            ));
                            let _ = core.add_PermissionRequested(&handler, &mut token);
                        }
                    }
                });
            }

            // Clean Ctrl+C terminal shutdown handler (works in both dev and release CLI launches)
            let ctrlc_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if tokio::signal::ctrl_c().await.is_ok() {
                    if let Some(state) = ctrlc_handle.try_state::<AppState>() {
                        #[cfg(feature = "ai-core")]
                        if let Ok(mut ai) = state.ai_core.lock() {
                            ai.stop_sidecar();
                        }
                        #[cfg(any(debug_assertions, feature = "dev-bridge"))]
                        if let Ok(mut cb) = state.control_bridge.lock() {
                            cb.stop();
                        }
                        let _ = &state;
                    }
                    ctrlc_handle.exit(0);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_build_capabilities,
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
            commands::set_depot_plan_link,
            commands::bind_station_to_body,
            commands::bind_signal_to_body,
            commands::sync_hip_88323_public_assets,
            commands::claim_hauling_task,
            commands::release_hauling_task,
            commands::query_commodity_sources,
            commands::query_multi_commodity_sources,
            commands::get_auth_status,
            commands::set_frontier_client_id,
            commands::link_frontier_capi,
            commands::unlink_frontier_capi,
            commands::refresh_frontier_carrier,
            commands::set_ytec_supabase_config,
            commands::sign_in_discord_ytec,
            commands::sign_in_email_ytec,
            commands::sign_up_email_ytec,
            commands::verify_email_signup_ytec,
            commands::reset_password_ytec,
            commands::complete_password_reset_ytec,
            commands::update_ytec_password,
            commands::sign_out_ytec,
            commands::sync_global_state,
            commands::get_ai_core_status,
            commands::set_ai_core_enabled,
            commands::start_ai_core_verified,
            commands::stop_ai_core,
            commands::execute_relic_tool_check,
            commands::search_lore_vault,
            commands::download_ai_core_asset,
            commands::query_ai_core,
            commands::query_ai_core_with_tool_result,
            commands::cancel_ai_core_query,
            commands::set_ai_resource_budget,
            commands::get_ai_background_compute_allowed,
            commands::get_layer2_voice_gate,
            commands::rate_relic_turn,
            commands::get_relic_transcripts_path,
            // Plan 33 — episodic memory, compute tier, staged-model approval/rollback.
            commands::list_nadir_memory,
            commands::update_nadir_memory_episode,
            commands::delete_nadir_memory_episode,
            commands::clear_nadir_memory,
            commands::get_nadir_compute_tier,
            commands::set_nadir_compute_tier,
            commands::get_nadir_staged_model,
            commands::approve_nadir_staged_model,
            commands::activate_nadir_staged_model,
            commands::rollback_nadir_model,
            // Plan 34 — sleep-time briefs, associative graph memory, micro-LoRA gate, cockpit speed.
            commands::get_nadir_moonshot_status,
            commands::set_nadir_moonshot_prefs,
            commands::clear_nadir_sleep_briefs,
            commands::rebuild_nadir_memory_graph,
            commands::preview_nadir_associative_recall,
            commands::preview_nadir_router,
            commands::approve_nadir_adapter,
            commands::rollback_nadir_adapters,
            commands::get_e2ee_identity,
            commands::rotate_e2ee_identity,
            commands::rotate_squadron_channel_key,
            commands::get_e2ee_key_backup_status,
            commands::backup_e2ee_identity,
            commands::restore_e2ee_identity,
            commands::list_comms_messages,
            commands::send_channel_message,
            commands::send_encrypted_dm,
            commands::delete_comms_message,
            commands::list_comms_reactions,
            commands::toggle_comms_reaction,
            commands::retry_comms_outbox,
            commands::distribute_missing_channel_keys,
            commands::sync_comms_delta,
            commands::set_voice_wing_url,
            commands::get_voice_ice_servers,
            commands::set_voice_ice_servers,
            commands::get_live_telemetry,
            commands::set_telemetry_privacy,
            commands::update_sc_pace_factor,
            commands::sync_live_presence,
            commands::list_recent_ed_screenshots,
            commands::read_ed_screenshot_data_url,
            commands::get_ed_graphics_fov,
            commands::list_planet_captures,
            commands::list_gallery_photo_pins,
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
            commands::list_tourist_beacons,
            commands::list_codex_entries,
            commands::search_lore_crossref,
            commands::list_timeline_events,
            commands::get_lore_source_record,
            commands::list_field_logs,
            commands::list_wiki_articles,
            commands::get_wiki_article,
            commands::list_lore_media,
            commands::sync_lore_media,
            commands::upload_lore_media,
            commands::delete_lore_media,
            commands::list_ytec_territory,
            commands::sync_ytec_territory,
            commands::get_squadron_overview,
            commands::update_squadron_profile,
            commands::upsert_squadron_faction,
            commands::delete_squadron_faction,
            commands::probe_dynamic_system,
            commands::list_managed_systems,
            commands::set_active_system,
            commands::refresh_active_system_astrometry,
            commands::import_all_controlled_systems,
            commands::hydrate_region_systems,
            commands::update_colony_region,
            commands::adopt_managed_system,
            commands::remove_managed_system,
            commands::get_current_display,
            commands::list_displays,
            commands::set_ui_zoom,
            commands::adapt_window_to_display,
            commands::get_realtime_auth_ticket,
            commands::get_dev_mcp_status,
            commands::set_dev_mcp_enabled,
            commands::get_control_bridge_status,
            commands::set_control_bridge_enabled,
            commands::regenerate_control_bridge_token,
            commands::control_bridge_reply,
            commands::list_dev_forum_messages,
            commands::post_dev_forum_message,
            commands::clear_dev_forum_messages,
            commands::append_dev_note,
            commands::read_dev_notes,
            commands::clear_dev_notes,
            commands::list_asset_planned_names,
            commands::upsert_asset_planned_name,
            commands::delete_asset_planned_name,
            commands::get_arx_rename_settings,
            commands::set_arx_rename_rate,
            commands::mark_arx_rename_legacy_migrated,
            commands::get_arx_rename_calc_state,
            commands::save_arx_rename_calc_state,
            commands::list_colony_rename_assets,
            // Plan 41 — global NPC ship encounter registry.
            commands::list_npc_encounters,
            commands::get_npc_dossier,
            commands::list_recent_npc_encounters,
            commands::get_npc_registry_prefs,
            commands::set_npc_registry_prefs,
            commands::sync_npc_encounters,
            commands::backfill_npc_encounters,
            // Plan 43 — ship hangar & stored modules registry.
            commands::get_hangar_summary,
            commands::get_hangar_ships,
            commands::get_stored_modules,
            commands::backfill_hangar,
            // Plan 44 & 76 — BGS mission influence ledger & dedicated Missions tab.
            commands::get_mission_ledger,
            commands::backfill_bgs_missions,
            commands::set_mission_squadron_visibility,
            commands::set_missions_master_visibility,
            // Plan 78 — Unified Corporation Contribution, Rewards & Promotions (local-first).
            commands::get_corporation_overview,
            commands::set_corporation_sharing_settings,
            commands::record_corp_promotion,
            commands::record_corp_recognition,
            commands::create_corp_objective,
            commands::toggle_corp_objective_opt_in,
            commands::delete_corp_objective,
            // Plan 87 + Plan 88 — YKE Technologies Squadron Initiatives, Flight Logs, Events & Architect Approvals.
            commands::list_ytec_members_admin,
            commands::set_ytec_member_approval,
            commands::remove_ytec_member_admin,
            commands::get_squadron_roleplay_bundle,
            commands::upsert_squadron_initiative,
            commands::delete_squadron_initiative,
            commands::create_flight_log_entry,
            commands::update_flight_log_entry,
            commands::delete_flight_log_entry,
            commands::upsert_squadron_event,
            commands::set_squadron_event_rsvp,
            commands::delete_squadron_event,
            // Plan 69 — App-based journal entity lookup & bounded structured event query.
            commands::lookup_journal_entity,
            commands::query_journal_events,
            // Plan 50 — Galactic Map real-data Colony Reach (15-30 LY expansion bubble).
            commands::query_colony_reach_candidates,
            // Plan 79 — Universal Galactic Map journal cartography (visited systems, live ship, trail, assets, missions).
            commands::get_galaxy_journal_context,
            // Plan 82 — FinTech Trade Desk (two-sided local order book + double-entry commodity treasury).
            commands::get_trade_market_book,
            commands::get_commodity_treasury,
            // Plan 45 — colonization timeline.
            commands::get_colonization_timeline,
            commands::backfill_colonization_timeline,
            // Plan 46 — commander career dashboard.
            commands::get_career_summary,
            commands::backfill_career,
            // Plan 47 — engineering bench.
            commands::get_engineer_progress,
            commands::get_engineering_history,
            commands::get_engineered_modules,
            commands::backfill_engineering,
            // Plan 48 — station outfitting & shipyard catalogue.
            commands::search_station_modules,
            commands::search_station_ships,
            commands::refresh_station_catalog,
            // Plan 49 - live cockpit & incident log.
            commands::get_cockpit_incidents,
            commands::backfill_cockpit_incidents,
            // Plan 52: Unified Local-Only Diagnostics
            commands::get_diagnostics_summary,
            commands::log_frontend_diagnostic,
            commands::open_logs_folder,
            // Plan 59: Squadron/Fleet Carrier jump schedule.
            commands::get_carrier_jump_schedule,
            // Plan 60: On-Foot Kit & Hired Crew Wages Ledger.
            commands::get_on_foot_crew_ledger,
            // Plan 61: Crime, Fines & Cost of Mistakes Ledger.
            commands::get_cost_of_mistakes,
            // Plan 63: Unified Config & Settings Registry bridge.
            commands::get_config_values,
            commands::set_config_value,
            // Plan 91 M91.4: Universal human-friendly appearance.json & shareable themes.
            commands::load_appearance_config,
            commands::save_appearance_config,
            commands::list_custom_themes,
            commands::open_appearance_folder,
            // Plan 105: Signed in-app auto-updater & release channels.
            commands::get_update_channel_state,
            commands::set_update_channel,
            commands::check_for_app_update,
            commands::install_app_update,
            // Plan 92: Cockpit QoL (Always-on-Top pin & Local Directories status).
            commands::set_window_always_on_top,
            commands::get_window_always_on_top,
            commands::get_local_directories_status,
            commands::open_local_directory,
            // Plan 103: Universal Multi-Tab Text Highlights.
            commands::list_text_highlights,
            commands::upsert_text_highlight,
            commands::delete_text_highlight,
            // Plan 89: YTEC Server-Side Discord Relay.
            commands::list_discord_routes,
            commands::upsert_discord_route,
            commands::trigger_discord_relay,
            // Plan 90: Dynamic Cross-Domain Squadron Event Engine.
            commands::list_squadron_events_full,
            commands::upsert_squadron_event_full,
            commands::set_squadron_event_status,
            commands::set_squadron_event_signup,
            commands::record_expedition_checkin,
            // Plan 113: Minecraft-Style Language Packs & E2EE Comms Translation Cache.
            commands::list_language_packs,
            commands::load_language_pack,
            commands::open_language_packs_folder,
            commands::get_cached_comms_translation,
            commands::put_cached_comms_translation,
            // Plan 97: Faction Support & Donation Mission Ledger.
            commands::get_faction_donation_ledger,
            // Plan 100 & Plan 96: Astrometric Ingest, Galactic Anchors & Multi-Scale Bookmarks.
            commands::run_astrometric_ingest,
            commands::get_astrometric_catalog_summary,
            commands::list_galactic_anchors_catalog,
            commands::list_bookmarks,
            commands::upsert_bookmark,
            commands::delete_bookmark,
            // Plan 115: Thargoid Barnacle Xenobiology & Meta-Alloy Depletion Ledger.
            commands::list_barnacle_sites,
            commands::log_barnacle_harvest_report,
            // Plan 84: Binary RTE Galactic Map, Flight History, Expeditions & System Dossier.
            commands::get_galaxy_binary_cloud,
            commands::get_galaxy_binary_jumps,
            commands::get_galaxy_epoch_summary,
            commands::get_galaxy_system_dossier,
            commands::save_system_field_note,
            commands::rename_flight_expedition,
            commands::search_galaxy_catalog,
            commands::import_flight_history_source,
        ])
        .build(tauri::generate_context!())
        .expect("error while building YKE Network Tauri application")
        .run(|app_handle, event| {
            if matches!(
                event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    #[cfg(feature = "ai-core")]
                    if let Ok(mut ai) = state.ai_core.lock() {
                        ai.stop_sidecar();
                    }
                    #[cfg(any(debug_assertions, feature = "dev-bridge"))]
                    if let Ok(mut cb) = state.control_bridge.lock() {
                        cb.stop();
                    }
                    let _ = &state;
                }
            }
        });
}
