# Phase 7: Opt-In Local AI Relic Core (Colony Operations Console)

- **Status:** `Verified`
- **Target Area:** Rust Backend (`ai_core`, `commands`) + Frontend (`RelicConsoleDrawer`, `TitleBar`)
- **Depends On:** Phase 0-6 Core

## 1. Goal
Deliver the diegetic California Nebula AI Relic console on top of the existing SHA-256 sidecar harness. Stay strictly OFF by default with zero processes or downloads until opted in, while allowing immediate local deterministic diagnostic commands (zero LLM/network) and proxying opted-in LLM prompts through Rust so the per-session bearer token never enters WebView JS.

## 2. Guardrails Check
- [x] Hard-scoped to HIP 88323 (`560182888811`)
- [x] Zero outbound public telemetry
- [x] Local AI Core strictly OFF by default (`ai_core_enabled = false`)
- [x] Pinned SHA-256 verification before persisting downloaded binary/GGUF or spawning `llama-server.exe`
- [x] Loopback `127.0.0.1:<ephemeral>` with per-launch random bearer token kept strictly in Rust
- [x] Whitelisted reversible tools only (`focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging`)

## 3. Data, Schema & IPC Changes
- **Rust (`src-tauri/src/ai_core/mod.rs`):**
  - `download_verified_asset(url, expected_sha256, kind)` (downloads to `.part`, checks exact SHA-256 before atomic rename, deletes on mismatch).
  - `query_local_llm(prompt, system_context)` (sends `POST http://127.0.0.1:<port>/v1/chat/completions` with Rust-only bearer header, validates returned tool call against `ALLOWED_RELIC_TOOLS`).
- **Tauri IPC (`commands.rs` / `ipc.ts`):** `download_ai_core_asset`, `query_ai_core`.

## 4. UI Surfaces
- **TitleBar:** Compact `Relic Core` toggle button (or `Ctrl+K`) opening a slide-over right-side **Relic Console Drawer**.
- **RelicConsoleDrawer:** Shows clear `STANDBY (LOCAL DIAGNOSTICS)` vs `LOCAL LLM LIVE` badge, 1-click quick-ops chips for all 5 whitelisted tools, live deterministic execution even with LLM OFF, and link to Containment opt-in settings.

## 5. Verification Gate
1. `cargo test` verifies SHA-256 mismatch rejection, whitelist rejection, and OFF-by-default invariants.
2. `npm.cmd run test` and `npm.cmd run build` pass.
3. Visual verification confirms zero processes spawned when OFF and all 5 tool actions drive the live map/construction state cleanly.
