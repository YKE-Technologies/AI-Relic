---
id: "52"
title: "Deep Codebase Audit: Startup Hang Fix, Concurrency & Privacy Hardening, WebGL Cleanup & Unified Diagnostics"
status: done
target_version: "v1.6.1"
priority: p0
ai_connectivity: low
identity: Grok
depends_on:
  - "[[39-galactic-map-view-and-visual-polish]]"
  - "[[41-npc-encounter-log-and-squadron-sync]]"
  - "[[42-plotted-route-viewer-and-next-hop]]"
  - "[[43-hangar-ships-loadouts-and-stored-modules]]"
  - "[[44-bgs-mission-influence-ledger]]"
  - "[[45-colonization-timeline-and-squadron-bank-history]]"
  - "[[46-commander-career-dashboard]]"
  - "[[47-engineering-bench-and-rolled-modules]]"
  - "[[48-station-outfitting-and-shipyard-catalogue]]"
  - "[[49-live-cockpit-and-incident-log]]"
  - "[[51-hybrid-navrail-map-zoom-ladder]]"
shipped_modules: []
tags: [plan, grok, audit, startup-hang, sqlite, concurrency, privacy, webgl, diagnostics, logging]
updated: 2026-12-28
---

# Plan 52: Deep Codebase Audit — Startup Hang Fix, Hardening & Unified Diagnostics

> **Identity: Grok**
> **Status:** Done (2026-12-28). All four milestones (M52.1–M52.4) implemented and verified (`cargo test --jobs 4` 144 passed, `cargo check --all-targets --jobs 4` 0 errors / 0 warnings, `tsc --noEmit` 0 errors, `vitest run` 33 files / 264 tests passed).
> **Scope:** Full-codebase audit of all **54 Rust files** (`src-tauri/src/**`) and all **177 TypeScript/TSX files** (`src/**`, 145 prod + 32 test), plus live startup-hang forensics from `%APPDATA%\YTEC\AI-Relic\boot.log` and `relic.db` on WS01.
> **Goal:** Eliminate the post-build startup hang immediately, close verified Local-Only Mode privacy bypasses and SQLite/WebGL leaks, and ship a unified, 100%-local rotating error-logging and diagnostics system.

---

## 1. Live Startup Hang Forensics (Confirmed Root Cause)

Observed on WS01 immediately after rebuilding v1.2.1 with Plans `39`–`49` and `51`:

1. **`%APPDATA%\YTEC\AI-Relic\boot.log` (316 bytes, last write `2026-12-28 06:53:19 EST`):**
   ```text
   === AI-Relic Boot Log (2026-12-28T11:53:07.629148500+00:00) ===
   [+    0 ms] setup: start
   [+   56 ms] setup: sqlite opened & pruned
   [+   58 ms] setup: ai_core autostart spawned (non-blocking)
   [+    0 ms] ai_core: hashing 2.6GB GGUF & spawning sidecar (unlocked)
   [+11740 ms] ai_core: sidecar online on 127.0.0.1:49555
   ```
   - **Line 296 of `src-tauri/src/lib.rs` (`setup: journal & screenshot watchers spawned (ready)`) was NEVER reached.**
   - Meanwhile, `relic.db` (19.6 MB, last write `06:54:06 EST`) and `relic.db-wal` (4.14 MB, last write `06:54:07 EST`) were still actively writing **60 seconds after launch** when the hung process was force-closed.

2. **Live read-only inspection of `relic.db`:**
   - `PRAGMA journal_mode = wal`, **`PRAGMA synchronous = 2 (FULL)`**, `cache_size = -2000`.
   - `app_settings` showed `nav_route_backfill_v1 = true`, `hangar_context_v1 = {...}` (actively mutating), and **zero** completion flags for `hangar`, `bgs_missions`, `colonization_timeline`, `career`, `engineering`, or `incidents`.
   - Table counts: `hangar_ships: 19`, `hangar_stations: 30`, `hangar_stored_modules: 160`, while `pilot_missions`, `mission_faction_effects`, `colonization_events`, `squadron_bank_snapshots`, `career_snapshots`, `engineer_progress`, `engineering_crafts`, `synthesis_log`, `cockpit_incidents`, and `npc_encounters` were all **`0`**.
   - **Conclusion:** After 60 full seconds on the main UI thread (before the Tauri window even appeared), the app was still only on **backfill #2 of 7 (`hangar`)** across 37 Elite Dangerous journal logs (33.92 MB).

3. **Compounding failures:**
   - **Infinite retry on kill:** Because `*_backfill_v1` is only written at the very end of each backfill, force-closing the hung app guarantees the next launch restarts the exact same hang from scratch.
   - **Orphaned 4.9 GB `llama-server.exe`:** Because `spawn_ai_core_autostart` ran at `lib.rs:283` before `journal::start_watcher` hung at `lib.rs:294`, force-killing `ai-relic.exe` left `llama-server.exe` (**PID 27396, 4.90 GB working set**) running permanently on a 16 GB PC.

---

## 2. History-Aware Audit Context

To avoid churning intentional architecture or misattributing legacy patterns:
- **Legacy v1.0–v1.2.1 debt:**
  - `journal::start_watcher` has called `parser::ingest_directory` synchronously inside `.setup()` since v1.0; it stayed fast when `journal_cursor` skipped already-read bytes, hiding the main-thread block until Plans 42–49 added full-history backfills to `ingest_directory`.
  - `sync_global_state`, `sync_live_presence`, and `ytec_client.rs` predate Local-Only Mode; newer sourcing commands (`import_pipeline.rs`, `market_query.rs`, `system_assets.rs`, `sync_live_galnet`, `sync_ytec_territory`, `sync_npc_encounters`) added `local_only` guards, leaving older Supabase commands unguarded.
  - Per-call `reqwest::Client::builder()` allocations (49 sites) and Three.js disposal gaps accumulated organically across v1.0–v1.2.1.
- **Recent regressions (Plans 41–49 batch):**
  - 7 sequential full-history backfills injected into `parser::ingest_directory` (`parser.rs:39-51`) with zero SQLite transactions, 5 without string pre-filtering, and 10 synchronous `backfill_*` / heavy commands in `commands.rs`.
  - `db/bgs_missions.rs:331,377` introduced hand-rolled `sql_quote()` string interpolation instead of parameterized rusqlite queries (whereas `db/npc_encounters.rs:515` properly used `?1, ?2`).
  - `parser.rs:179` sets `npc_encounters::set_current_journal_file(Some(file_name))` without resetting it to `None` afterward.
- **Clean areas verified (no action needed):**
  - Only 2 production `.unwrap()/.expect()` calls across all 54 Rust files (`lib.rs:607`, `sourcing/import_pipeline.rs:124`); zero `panic!`/`todo!`.
  - 100% of 159 frontend `invoke()` calls map to registered commands in `lib.rs` (0 broken IPC command names).
  - All 49 `reqwest::Client::builder()` calls configure an explicit `.timeout()`.
  - Zero `eval()`, `new Function()`, or `dangerouslySetInnerHTML` in `src/**`.

---

## 3. Unified Findings Matrix

### P0 — Startup Hang & Process Lifecycle (Fix First)

| ID | Severity | Location | Root Cause & Runtime Impact | Fix |
|---|---|---|---|---|
| **F-01** | **P0** | `src-tauri/src/lib.rs:294`, `src-tauri/src/journal/mod.rs:135-201` | `journal::start_watcher()` runs `parser::ingest_directory(&conn, &dir)` and `refresh_live_telemetry_from_dir()` **synchronously on Tauri's main thread inside `.setup()`** before the window opens or the event loop starts, despite the comment claiming background threads. | Move the initial journal scan, backfill runner, live telemetry seed, and `notify` watcher setup entirely onto a background thread spawned inside `start_watcher()`. `.setup()` must return in <100 ms. Emit `journal://backfill-progress` / `journal://updated` as stages finish. |
| **F-02** | **P0** | `src-tauri/src/journal/parser.rs:39-51,117-205`, `src-tauri/src/db/mod.rs:48-57`, all 8 `src-tauri/src/journal/{nav_route,hangar,bgs_missions,colonization_timeline,career,engineering,incidents,npc_encounters}.rs` | `ingest_directory` runs 7 full-history backfills sequentially (7 × 37 files × 33.92 MB ≈ **237 MB** re-read + parsed). **Zero** of the 8 backfill modules — nor `ingest_single_journal_file` — wrap writes in a SQLite transaction. Combined with `PRAGMA synchronous = FULL` (2), every autocommit `INSERT`/`UPDATE` triggers an NTFS `FlushFileBuffers()` fsync (5–15 ms each), turning a ~300 ms pass into a **60–180+ second hang**. 5 of 8 backfills also call `serde_json::from_str::<Value>` on every single journal line without pre-filtering by event substring. | 1. Set `PRAGMA synchronous = NORMAL;`, `PRAGMA busy_timeout = 5000;`, `PRAGMA temp_store = MEMORY;`, `PRAGMA cache_size = -16000;` in `db::open_and_initialize`.<br>2. Replace the 7 separate directory passes with a **single unified single-pass backfill coordinator** that reads each `Journal.*.log` file **once** (via `BufReader`), pre-filters lines by event name before JSON parsing, and routes matching events to every pending backfill module inside **one `BEGIN IMMEDIATE ... COMMIT` transaction per journal file** (or single transaction for the batch).<br>3. Wrap `ingest_single_journal_file` in `BEGIN IMMEDIATE ... COMMIT`.<br>4. Avoid writing `hangar_context_v1` to `app_settings` on every historical event during backfill — keep context in memory during the pass and persist once at the end. |
| **F-03** | **P0** | `src-tauri/src/ai_core/mod.rs:411-455` | `llama-server.exe` is spawned as a detached child without a Windows Job Object. When `ai-relic.exe` crashes or is force-killed (as during the startup hang), `llama-server.exe` stays alive indefinitely holding **~4.9 GB RAM** on a 16 GB PC. | On Windows (`#[cfg(target_os = "windows")]`), create a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and assign the `llama-server.exe` child handle to it immediately on spawn, storing the Job handle inside `AiCoreRuntime`. Even on `TerminateProcess` / crash / hang-kill, the OS kernel immediately terminates `llama-server.exe`. |
| **F-04** | **P0** | `src-tauri/src/commands.rs:114,4970,5051,5108,5234,5264,5276,5297,5309,5333,5345,5368,5380,5418,5471,5482,5513` | 10 heavy I/O / backfill commands (`import_local_journals`, `rebuild_nadir_memory_graph`, `backfill_npc_encounters`, `backfill_hangar`, `backfill_bgs_missions`, `backfill_colonization_timeline`, `backfill_career`, `backfill_engineering`, `refresh_station_catalog`, `backfill_cockpit_incidents`) are **synchronous `pub fn`** Tauri commands, blocking the main thread while holding `state.db.lock()`. Furthermore, 7 `get_*` read commands call `backfill_history_once` synchronously on tab open — notably `get_npc_encounters` (`:5051`), which is NOT in `parser.rs` and freezes the UI on first visit to NPC Encounters. | Convert all heavy/backfill/file-I/O commands to `pub async fn` using `tauri::async_runtime::spawn_blocking`. Remove synchronous `backfill_history_once` calls from `get_*` read commands once the unified background backfill coordinator (F-02) covers all 8 modules (including `npc_encounters`). |

### P1 — Privacy / Local-Only Mode Bypasses, Correctness & SQL Safety

| ID | Severity | Location | Root Cause & Runtime Impact | Fix |
|---|---|---|---|---|
| **F-05** | **P1** | `src-tauri/src/commands.rs:201,253,369,409,579,707,1735,1855,2059,3131`, `src/App.tsx:365-370`, `src/lib/comms/realtime.ts`, `src/lib/comms/voiceWing.ts` | **Verified Local-Only Mode bypass:** `sync_live_presence` (`commands.rs:2059`) and `App.tsx:365-370`'s 15-second heartbeat do NOT check `local_only_mode` — if a commander has a saved YTEC session and enables Local-Only Mode, AI-Relic **still publishes their live star system & coordinates to Supabase every 15 seconds**. `sync_global_state` (`:707`), plan/claim mutations (`:201,:253,:369,:409`), comms sends (`:1735,:1855`), `refresh_frontier_carrier` (`:579`), and `get_realtime_auth_ticket` (`:3131`) also lack backend `is_local_only_mode(&conn)` guards. | Enforce a single helper `db::require_online_mode(&conn)?` at the top of every outbound network command in `commands.rs` (returning a clean offline no-op for background polls like `sync_live_presence` and a clear error for explicit online actions). Also guard `App.tsx:365` heartbeat and disconnect `realtime.ts` / `voiceWing.ts` WebSockets when `localOnlyMode` toggles ON. |
| **F-06** | **P1** | `src-tauri/src/db/bgs_missions.rs:331,377,531` | `load_missions` builds SQL via `format!("SELECT {MISSION_COLS} FROM pilot_missions {where_sql} ...")` using a hand-rolled `sql_quote()` helper (which already caused a compile-time escape bug). | Replace `sql_quote()` and interpolated `where_sql` with parameterized `?1, ?2, ...` bindings via `rusqlite::types::Value` + `rusqlite::params_from_iter`, matching `db/npc_encounters.rs:515`. |
| **F-07** | **P1** | `src-tauri/src/journal/parser.rs:179`, `src-tauri/src/journal/npc_encounters.rs:81-82` | `set_current_journal_file(Some(file_name))` sets a `thread_local!` `CURRENT_FILE` inside the loop of `ingest_single_journal_file` and never resets it to `None` on exit or error, risking stale journal filename attribution if another call runs on the same thread. | Use a tiny RAII drop guard (`struct CurrentFileGuard`) that restores `CURRENT_FILE` to `None` on scope exit/early return. |
| **F-08** | **P1** | `src-tauri/src/db/mod.rs:48-57` & `src-tauri/src/db/*.rs` | `PRAGMA foreign_keys = ON;` is never set. 29 of 51 SQLite tables have no secondary indexes, including high-read / time-ordered tables (`system_bgs_snapshots`, `system_bodies`, `galnet_articles`, `cockpit_incident_events`, `squadron_bank_snapshots`, `ytec_systems`). | Add targeted `CREATE INDEX IF NOT EXISTS` indexes for hot query patterns (`system_bgs_snapshots(system_address, recorded_at DESC)`, `system_bodies(system_address, body_id)`, `galnet_articles(published_at DESC)`, `cockpit_incident_events(incident_id)`, `squadron_bank_snapshots(recorded_at DESC)`, `ytec_systems(system_address)`). Audit FK constraints before enabling `foreign_keys = ON`. |

### P2 — Performance, Memory / WebGL Leaks & Lock Contention

| ID | Severity | Location | Root Cause & Runtime Impact | Fix |
|---|---|---|---|---|
| **F-09** | **P2** | 49 sites across `sync/ytec_client.rs`, `auth/`, `sourcing/`, `ai_core/`, `commands.rs` | Every outbound HTTP request builds a brand-new `reqwest::Client::builder()` (new TLS context, root cert store load, DNS resolver, and TCP pool), adding latency and memory churn on every poll/sync. | Hold a shared `pub http: reqwest::Client` (with sensible default connect/request timeout and per-request `.timeout()` overrides) in `AppState` (or a `OnceLock<reqwest::Client>` helper) and reuse it across all modules. |
| **F-10** | **P2** | `src-tauri/src/journal/mod.rs:103-117,210-231` | The `Status.json` fast telemetry watcher (up to 2.5 Hz while flying) calls `refresh_live_telemetry_from_dir`, which locks `state.db`, queries SQLite, calls `discord_ytec::load_session()` (**hitting Windows Credential Manager keyring on every 400 ms tick!**), and acquires `state.live_telemetry` **while still holding `state.db`**. | Cache the active profile & session summary in memory (invalidated on auth/profile change) and drop `state.db` before locking `state.live_telemetry`. Zero keyring I/O on the 400 ms `Status.json` hot path. |
| **F-11** | **P2** | `src/components/galaxy/GalacticMapView.tsx` (28 allocs / 2 disposes), `src/components/planetary/PlanetaryMapView.tsx` (27 allocs / 4 disposes), `src/components/map3d/Cartographic3DView.tsx` (54 allocs / 14 disposes) | Three.js scenes allocate geometries, materials, and `CanvasTexture` sprites/labels without traversing and disposing scene children on unmount or data rebuilds. `PlanetaryMapView` also omits `renderer.forceContextLoss()`. Repeated tab switching or system switches leak GPU memory and can hit WebView2's WebGL context limit on a 16 GB PC. | Add a shared `disposeThreeObject(root: THREE.Object3D)` utility (disposing `geometry`, `material` / material arrays, and all texture maps) called on every scene rebuild and unmount in all 3 views, plus `renderer.forceContextLoss()` in `PlanetaryMapView`. |
| **F-12** | **P2** | `src/lib/comms/realtime.ts:130-136` | Fixed 6-second infinite WebSocket reconnect loop with no exponential backoff, jitter, max-retry/offline pause, or Local-Only Mode check. Spams failed socket connections when offline. | Add capped exponential backoff (2s → 4s → 8s → 16s → 30s + jitter), pause while `!navigator.onLine` or `localOnlyMode`, and resume on `online` event. |

### P3 — Expanded Error Logging & Diagnostics Architecture

| ID | Severity | Location | Current Gap | Proposed Design |
|---|---|---|---|---|
| **F-13** | **P3** | `src-tauri/src/lib.rs:26-60`, `src-tauri/src/main.rs:2`, `src/lib/diagnostics/errorReporter.ts`, `src/lib/ipc.ts`, `src/components/shell/ErrorBoundary.tsx` | 1. `boot.log` is wiped on every launch (`fs::write`) and only logs 5 boot stages.<br>2. **Zero Rust panic hook** (`std::panic::set_hook` absent); because `main.rs:2` sets `#![windows_subsystem = "windows"]`, release panics and `eprintln!` vanish silently.<br>3. `errorReporter.ts` stores only 25 errors in RAM (lost on crash/reload), hardcodes `APP_VERSION = "1.2.1"`, and has no UI viewer.<br>4. `ipc.ts` has 159 direct `invoke()` calls with zero centralized error/latency tracking.<br>5. Only one root `ErrorBoundary` in `main.tsx:12` — a crash in one tab blanks the entire app instead of isolating the tab. | **Unified Local-Only Diagnostics Layer (`src-tauri/src/diagnostics.rs` + `src/lib/diagnostics/`):**<br>1. **Rotating File Logger:** Write structured timestamped lines to `%APPDATA%\YTEC\AI-Relic\logs\app.log` (rotate at 5 MB, keep last 5 files) and preserve previous boot log as `boot.prev.log` before resetting `boot.log`.<br>2. **Rust Panic Hook:** Install `std::panic::set_hook` at the very start of `lib::run()` to log panic payload, file:line, thread name, and backtrace to `logs/crash.log` + `logs/app.log` before exit.<br>3. **Boot, Backfill & Watchdog Timings:** Log every boot stage, every backfill module's elapsed ms + rows written, and automatically warn on any `state.db` lock hold >200 ms or any IPC command >500 ms.<br>4. **Frontend IPC & Error Bridge:** Wrap `invoke()` in `ipc.ts` with `invokeTracked<T>(cmd, args)` that measures latency, records failures via `errorReporter.ts`, and forwards structured errors (`window.error`, `unhandledrejection`, React `ErrorBoundary`, failed IPC) to a new `log_frontend_diagnostic` Rust command (sanitized of tokens/paths, strictly local).<br>5. **Per-Page `ErrorBoundary`:** Wrap the active page slot in `App.tsx` so a single broken view shows a recoverable card without killing `TitleBar`, `NavRail`, or `FlightStatusStrip`.<br>6. **In-App Diagnostics Panel (Settings → Diagnostics):** Live tail of `app.log` & `boot.log`, boot timing breakdown, DB size / WAL size / table counts, "Open Logs Folder" button, and "Copy Sanitized Diagnostic Bundle" button. 100% local, zero telemetry. |

### P4 — Silent Failure Swallowing & Frontend Listener Hardening

| ID | Severity | Location | Root Cause & Runtime Impact | Fix |
|---|---|---|---|---|
| **F-14** | **P4** | 40 empty `.catch(() => {})` sites across `App.tsx`, `DashboardPage.tsx`, `ProfileRosterPage.tsx`, `LoreArchivePage.tsx`, `StationCatalogPanel.tsx`, `CareerDashboardPanel.tsx`, `CommsPage.tsx`, etc. | Failures in background syncs, IPC loads, and window commands are silently discarded with no trace in logs or diagnostics. | Keep intentional no-op catches only for audio autoplay / window chrome; route all data-fetch & IPC catches to a lightweight `logSilentError(scope, err)` helper that writes to the diagnostics ring/log without spamming user toasts. |
| **F-15** | **P4** | `src/components/dev/DevFloatingWidget.tsx:94,107`, `src/components/social/GalleryPage.tsx:155` | `DevFloatingWidget` registers two Tauri `listen()` subscriptions with zero cleanup (leaks on HMR/remount). `GalleryPage.tsx:155` lacks an `active/cancelled` guard if unmount fires before `listen()` resolves. | Add proper `cancelled`-guarded unlisten cleanup in both components (matching the pattern used in `HangarPanel.tsx`). |
| **F-16** | **P4** | `src-tauri/src/lib.rs` (12 unused registered commands) | 12 commands registered in `generate_handler!` have zero TS callers: `delete_asset_planned_name`, `get_active_profile`, `get_ai_background_compute_allowed`, `get_arx_rename_calc_state`, `get_arx_rename_settings`, `list_asset_planned_names`, `list_colony_rename_assets`, `mark_arx_rename_legacy_migrated`, `preview_nadir_associative_recall`, `save_arx_rename_calc_state`, `set_arx_rename_rate`, `upsert_asset_planned_name`. | Audit each of the 12 commands: wire any accidentally left out of `ipc.ts` (e.g. ARX planned-name persistence), document intentional dev/MCP hooks, and remove genuinely dead commands. |

---

## 4. Phased Implementation Milestones

### Milestone M52.1 — Unblock Startup Hang & Orphan Sidecar (P0)
- **Targets:** `src-tauri/src/lib.rs`, `src-tauri/src/db/mod.rs`, `src-tauri/src/journal/mod.rs`, `src-tauri/src/journal/parser.rs`, all 8 `src-tauri/src/journal/*` backfill modules, `src-tauri/src/ai_core/mod.rs`, `src-tauri/src/commands.rs`.
- **Work:**
  1. Add `PRAGMA synchronous = NORMAL; busy_timeout = 5000; temp_store = MEMORY; cache_size = -16000;` in `db::open_and_initialize`.
  2. Move `start_watcher`'s initial `ingest_directory`, live telemetry seed, and watcher init off the main thread in `.setup()`.
  3. Build a **single-pass unified backfill runner** in `src-tauri/src/journal/parser.rs` (reading each `Journal.*.log` once via `BufReader`, pre-filtering event names, wrapping writes in `BEGIN IMMEDIATE ... COMMIT`, covering all 8 modules including `npc_encounters`). Wrap `ingest_single_journal_file` in a transaction as well.
  4. Attach `llama-server.exe` to a Windows Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) on spawn in `ai_core/mod.rs`.
  5. Convert all 10 synchronous heavy/backfill commands in `commands.rs` to `async` + `spawn_blocking` and remove synchronous backfill calls from `get_*` read commands.
- **Exit gate:** Cold start reaches window-ready in **<500 ms**; full 8-module backfill across 37 journals (33.92 MB) completes in background in **<3 seconds**; force-killing `ai-relic.exe` terminates `llama-server.exe` within 1 second.

### Milestone M52.2 — Unified Error Logging & Diagnostics System (P3)
- **Targets:** New `src-tauri/src/diagnostics.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/commands.rs`, `src/lib/diagnostics/errorReporter.ts`, `src/lib/ipc.ts`, `src/App.tsx`, `src/components/settings/SettingsPage.tsx` (Diagnostics section).
- **Work:**
  1. Implement rotating `logs/app.log` (5 MB × 5) + `boot.prev.log` preservation + `std::panic::set_hook` writing `logs/crash.log`.
  2. Add slow-lock (>200 ms) and slow-IPC (>500 ms) warnings and per-backfill timing logs.
  3. Add `log_frontend_diagnostic`, `get_diagnostics_summary`, and `open_logs_folder` commands.
  4. Add `invokeTracked` in `src/lib/ipc.ts`, wire `errorReporter.ts` to persist to Rust, replace hardcoded `APP_VERSION`, and add a per-page `ErrorBoundary` in `App.tsx`.
  5. Add Settings → Diagnostics panel (live log tail, boot stage waterfall, DB/WAL stats, Copy Sanitized Bundle, Open Logs Folder).

### Milestone M52.3 — Local-Only Mode Privacy Guards, SQL Safety & Indexes (P1)
- **Targets:** `src-tauri/src/commands.rs`, `src-tauri/src/db/bgs_missions.rs`, `src-tauri/src/db/mod.rs`, `src-tauri/src/journal/parser.rs`, `src/App.tsx`, `src/lib/comms/realtime.ts`, `src/lib/comms/voiceWing.ts`.
- **Work:**
  1. Add `db::require_online_mode(&conn)` to all unguarded Supabase/cAPI/sync commands in `commands.rs`; gate `App.tsx:365` presence timer and WebSockets on `localOnlyMode`.
  2. Parameterize `db/bgs_missions.rs` queries (remove `sql_quote`).
  3. Add RAII `CurrentFileGuard` for `npc_encounters::set_current_journal_file`.
  4. Add missing secondary indexes across hot SQLite tables.

### Milestone M52.4 — Performance, WebGL Cleanup & Listener Hardening (P2 + P4)
- **Targets:** `src-tauri/src/lib.rs` (shared `reqwest::Client`), `src-tauri/src/journal/mod.rs`, `src/components/galaxy/GalacticMapView.tsx`, `src/components/map3d/Cartographic3DView.tsx`, `src/components/planetary/PlanetaryMapView.tsx`, `src/lib/comms/realtime.ts`, `src/components/dev/DevFloatingWidget.tsx`, `src/components/social/GalleryPage.tsx`, silent catches.
- **Work:**
  1. Share a pooled `reqwest::Client` instead of 49 per-call builders.
  2. Remove keyring I/O and nested `db`→`live_telemetry` lock hold from the 400 ms `Status.json` hot path.
  3. Add shared `disposeThreeObject` traversal + `forceContextLoss()` across all 3 Three.js views.
  4. Add capped exponential backoff + online/offline awareness to `realtime.ts`.
  5. Fix `DevFloatingWidget` / `GalleryPage` listener cleanup, route non-benign silent catches to diagnostics, and audit the 12 unused registered commands.

---

## 5. Verification & Acceptance Criteria

- `cargo test --jobs 4` passes including new tests for:
  - Unified single-pass transactional backfill producing identical rows to live ingestion across all 8 modules in <3 s on a 34 MB journal fixture.
  - `Local-Only Mode` blocking `sync_global_state`, `sync_live_presence`, `upsert_plan_item`, `send_channel_message`, and `get_realtime_auth_ticket`.
  - Parameterized `bgs_missions` queries handling quotes/special characters cleanly.
  - Rotating log writer capping file size and sanitizing bearer tokens / user home paths.
- `npx.cmd tsc --noEmit` and `npx.cmd vitest run` pass with 0 errors (including tests for `invokeTracked`, per-page `ErrorBoundary`, and `realtime.ts` backoff).
- Manual smoke check on WS01 after release build:
  - Window opens immediately (<1 s), `boot.log` shows every stage including `setup: ready` and background backfill timings.
  - Task Manager shows `llama-server.exe` exits automatically if `ai-relic.exe` is killed.
  - Settings → Diagnostics displays live log tail, boot stages, DB/WAL size, and copies a sanitized diagnostic bundle.

---

## 6. Open Decisions

- **D1 — Backfill progress UI:** Show a subtle non-blocking status-strip pill + toast on completion while first-run background backfill runs (default: **status-strip pill + toast**, no modal).
- **D2 — Log retention:** Default **5 MB × 5 rotating files** (25 MB max) in `%APPDATA%\YTEC\AI-Relic\logs`, 100% local, zero auto-upload.
- **D3 — `PRAGMA foreign_keys = ON`:** Enable only after running a read-only orphan audit test against existing schema/seeds (default: **add indexes in M52.3; enable `foreign_keys = ON` only if zero legacy orphan rows exist**).
