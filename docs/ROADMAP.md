# AI-Relic Living Roadmap & Post-v1 Plan

Living chronological tracker for **AI-Relic** (`HIP 88323`, `SystemAddress: 560182888811`).

[PLAN.md](PLAN.md) remains the frozen v1 architecture and math reference. Use this file to track live phase status and sequence new features cleanly, and put detailed specs for upcoming work in `docs/plans/` using [plans/TEMPLATE.md](plans/TEMPLATE.md) before writing code.

---

## Current Baseline (v1 Core Status)

| Phase | Scope | Status | Remaining Gate |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Tauri 2 shell, Fusion Core HUD, 42-node HIP 88323 baseline, SQLite `relic.db` | **Done** | Verified |
| **Phase 1** | `f64` Keplerian 4D engine (Rust + TS), blackbody RGB, Floating Origin | **Done** | 19 Rust + 15 Vitest passing |
| **Phase 2** | 2D Orrery + System Map (4D & 1:1, Isometric & Perspective, depot beacons, 4D clock) | **Done** | Verified across 1280x760 & 1100x720 |
| **Phase 3** | Live ED Journal watcher (`Scan`, depots, renames, contributions, carriers, cargo) | **Done** | Verified on live HIP 88323 journals |
| **Phase 4** | Trailblazers v2 planner (`3->3->5->7` / `6->6->12->18`, economy links), 412-commodity codex, Field Manual, read-only Spansh/Ardent sourcing | **Done** | Verified |
| **Phase 5** | Fleet Carrier Staging + Frontier cAPI PKCE client + `Market.json` fallback | **Code Complete** | Live Frontier cAPI OAuth test |
| **Phase 6** | Private YTEC Supabase sync, Discord OAuth, Profile & Roster Stage 1 (`0001`-`0004`) | **Code Complete** | Apply migrations & live Discord OAuth test ([YTEC_CLOUD_SETUP.md](YTEC_CLOUD_SETUP.md)) |
| **Phase 7** | Opt-in local `llama.cpp` AI Relic Core (off by default), SHA-256 downloader, Relic Console Drawer (`Ctrl+K`) & deterministic tool bridge | **Done (Off by Default)** | Optional local GGUF smoke test |
| **Phase 8** | Social Hub: `Comms` (`#colony-ops`, `#hauling-dispatch`, `#carrier-traffic`, depot threads), native Rust `X25519` + `AES-256-GCM` E2EE DMs, Safety Numbers, Telemetry Attachment Cards, Voice Wing links, Timezone Shift Clocks (`0005`) | **Code Complete** | Apply `0005` & live 2-user DM test |
| **Phase 9** | 4D Supercruise Transit Window Predictor (`f64` SVG curve), 25k/60k Economy-Grouped Carrier Loadout Manifest, System-Wide Economy Link Matrix | **Done** | Verified |
| **Phase 10A** | Live Ship & Multi-Commander System Map Tracking (`Status.json` 1 Hz fast path, `f64` gravity-well Supercruise solver, SCO fuel-burn detection, 3-tier confidence chevrons, `0006_pilot_presence.sql`, privacy switch) | **Done** | Apply `0006` for multi-user presence |
| **Phase 10B** | Factions & Economy (`Location`/`FSDJump`/`Docked` BGS history, Minor Factions, Conflicts, `StationEconomies`, Trailblazers 6-stat profile) + Camera Orientation Cube Controls | **Done** | Verified (26 Rust + 25 Vitest passing) |
| **Phase 11B** | Custom AI Relic Core R&D (**Nadir / NDR-11** v1.3: 505-record SQLite Narrative Graph, Qwen2.5-1.5B native `bf16` LoRA SFT+DPO, `940 MB` Q4_K_M GGUF, `115/120` live 5-gate pass, Rust `lore_vault.rs` bridge) | **Done (Off by Default)** | Verified (`100%` on all 5 core capability gates; `3B` config preserved for future v2) |

---

## Chronological Next Phases

Build strictly in order. Each phase builds on the verified foundation of the previous one and stays hard-scoped to **HIP 88323** with zero outbound public telemetry.

### Phase 6B: Live YTEC Cloud Verification & Raptor 3 Cleanup
Prove the real multi-user backbone first, then simplify the wiring.
- Apply `supabase/migrations/0001` through `0004` to the private YTEC Supabase project and seed initial `architect` allowlist rows.
- Verify Discord OAuth loopback login, `approved = true` RLS enforcement, `hauler` read-only protection on `hip88323_plans`, and Global sync from a clean install with zero local journals.
- Run a live Frontier cAPI PKCE carrier pull and verify carrier stock subtraction against live HIP 88323 depots.
- Normalize Phase 5/6 naming inconsistencies (`*View` vs `*Page`, optional consolidated bootstrap SQL for fresh YTEC instances) once live endpoints are proven.
- **Gate 6B:** Two separate accounts (`architect` and `hauler`) sync HIP 88323 live without leaking data to unapproved logins, and Frontier cAPI refreshes a carrier manifest cleanly.

### Phase 7: Opt-In Local AI Relic Core (Colony Operations Console)
Complete the diegetic California Nebula AI Relic on top of `src-tauri/src/ai_core/mod.rs`.
- **Strictly off by default**; zero downloads or sidecar processes until opted in inside Containment.
- Add a manifest-verified opt-in downloader for `llama-server.exe` and a single quantized 3B-4B instruct GGUF into `%APPDATA%/YTEC/AI-Relic/relic_core/`, enforcing pinned SHA-256 checksums before launch.
- Build a collapsible **Relic Console Drawer** (hotkey + Fusion Core button) with deterministic quick-action chips and streaming replies grounded exclusively in local SQLite/live tool results.
- Wire the strictly whitelisted, reversible tool bridge (`focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging`) with zero shell or filesystem write capability.
- **Gate 7:** Fresh boot with setting off spawns zero sidecar processes and zero model network calls; checksum tampering aborts launch; opted-in prompts drive the 3D map and compute accurate deficit math from live SQLite data.

### Phase 8: YTEC Encrypted Comms & Live Squadron Presence (Social Stage 2)
Expand the docked `SOCIAL` block in `NavRail` into an internal YTEC coordination hub.
- **Squadron Channels & Depot Threads:** `#colony-ops`, `#hauling-dispatch`, `#carrier-traffic`, plus per-depot inline threads backed by Supabase Realtime and strict `approved = true` RLS.
- **End-to-End Encrypted DMs:** Generate per-device `X25519` keypairs in Rust (private key locked in Windows Credential Manager, public key published to `ytec_profiles.encryption_pubkey`). Encrypt direct messages client-side with `AES-256-GCM` so Supabase only ever stores ciphertext.
- **Opt-In Presence & Timezone Strip:** Show online colleagues grouped by timezone (`EST`, `CST`, `UTC`), current ship/system (opt-in toggle), and active claimed depot run.
- **Gate 8:** Two approved colleagues exchange live channel posts and E2EE DMs where the Supabase table row contains only ciphertext + nonce; unapproved users cannot subscribe to Realtime channels.

### Phase 9: 4D Logistics Optimizer & System-Wide Economy Simulator
Combine HIP 88323's `f64` 4D orbital physics with Trailblazers hauling and economy mechanics.
- **4D Supercruise Window Predictor:** Plot minimum and maximum LS transit distances over the next 7 to 30 days between any parked Fleet Carrier body, active depots, and Star A arrival (surfacing tight alignment windows for fast-orbit moons like `BC 2 d` and `A 1`).
- **Carrier Loadout & Jump Planner:** Auto-generate a 25,000 t carrier shopping manifest from selected active depots minus staged holds, grouped into minimal large-pad Spansh/Ardent supply stops, with live loading progress tracked via `CargoTransfer` and `Market.json`.
- **System-Wide Economy Link Graph & Draft Diff:** Visualize Strong (`0.4+`) and cross-body Weak (`0.05`) economy flows across all 38 HIP 88323 bodies, plus a side-by-side Local Sandbox vs. Global YTEC diff with 1-click Architect publish.
- **Gate 9:** Predicted LS distance curves match the `f64` Kepler solver within `0.1 LS`; carrier shopping manifest sums exactly to net depot deficits; Architect draft diff publishes atomically to Global.

### Phase 10: Colony Operations Ledger, Voice Wing Links & Borderless Companion HUD (Social Stage 3)
Quality-of-life upgrades for active hauling nights without adding server cost.
- **Discord Voice Wing Deep-Links:** One-click `discord://` wing buttons attached to active depots and hauling ops (reuses YTEC's Discord server for voice instead of hosting VOIP).
- **HIP 88323 Colony Chronicle & Local Export:** Chronological Galactic Year (`3312+`) timeline of completed ports, installations, and per-commander tonnage milestones, with one-click local Markdown/JSON dossier export (zero public upload).
- **Optional Compact Companion HUD:** Always-on-top, low-opacity frameless mini-window (toggleable hotkey) for borderless Elite Dangerous sessions showing only your active depot deficits and live ship hold match so haulers never need to Alt-Tab mid-loop.
- **Gate 10:** Companion HUD updates live within 1 second of `MarketBuy` / `ColonisationContribution` without stealing game focus; local dossier exports cleanly with zero external network calls.

### Phase 11: Distribution Hardening & Colleague Onboarding
Make handing the `.exe` to a new YTEC pilot effortless.
- **60-Second Colleague Onboarding Wizard:** Guided first-run setup to paste the YTEC Supabase config (or import a `.ytec-invite` JSON), sign in with Discord, confirm the ED journal folder, and land directly on the live Global HIP 88323 map.
- **Private Auto-Updater & Local Snapshots:** Tauri 2 updater pointed at a private YTEC release manifest, plus one-click local SQLite backup/restore in Containment.
- **Gate 11:** A brand-new colleague installs the `.exe`, finishes onboarding in under 60 seconds, and sees full Global HIP 88323 maps, depots, carriers, and comms.

---

## Release Milestones (Completion & Version Boundaries)

Explicit stopping points so AI-Relic ships clean, tagged releases instead of drifting indefinitely.

### `v1.0.0` — HIP 88323 Colony Operations Release (Current Cut)
- [x] Core Phases 0–11B, 4D System Map, 2D Orrery, Planetary Surface Map, Trailblazers v2 Planner, Retroactive 6-Stat Ledger, Carrier Category Backfill Reserve, BGS/CZ Tracker, Galactic Standard UTC (`3312`), Local App Telemetry Sidecar (`Ctrl+Shift+S`).
- [x] **Typed Event Toast Notification System** (`depot_new`, `depot_complete`, `conflict_detected`, `bgs_state_change`, `carrier_moved`, `carrier_backfill_low`, `system_info`) with live snapshot diffing and click-to-navigate.
- [x] **3D Spacetime Gravity Well Rework** — warped gravitational-potential fabric (`Φ = -Σ GM/r`) with supercruise drag/speed contours replacing the translucent Hill spheres (keeping `L1–L5` Lagrange markers).
- **Release Gate:** Clean `npm.cmd run test`, `npm.cmd run build`, `cargo check`, and git tag `v1.0.0`. Pause feature additions and use daily with YTEC.

### `v1.1.0` — Quality of Life, Audio & Social Polish (Parked until after `v1.0.0`)
- [ ] **Reusable 3D / Bird's-Eye System Map in Planning** (extract `Cartographic3DView` into a shared prop-driven `SystemMapCanvas` with `full` and `planner` bird's-eye/tiltable modes so Planning lets you click orbiting bodies directly instead of scrolling a flat roster).
- [ ] **Audio Cue Engine** (`.mp3`/`.wav`/`.ogg` playback hooked into the `v1.0.0` Toast Event schema with per-user volume/mute).
- [ ] **Per-Account UI Customization** (saved color palette accents and panel layout preferences per user profile).
- [ ] **Passive Colony Hauler Stats & Ranking** (polite per-CMDR hauled tonnage and completed constructions in Social/Profile).

### `v2.0.0` / Research — Astronomical & Architectural Expansions (Design Docs First)
- [ ] **Astronomical Skybox around HIP 88323** — real nearby star catalog plotted from HIP 88323 galactic coordinates at true apparent magnitudes/colors to compare against Elite's in-game skybox.
- [ ] **Multi-Colony Architecture Brainstorm** — written spec in `docs/plans/` exploring dynamic multi-system support without breaking `v1.0.0` HIP 88323 focus.

---

## How to Plan Any New Feature

1. Pick the next phase above (or add a new item here first so scope stays visible).
2. Copy [docs/plans/TEMPLATE.md](plans/TEMPLATE.md) to `docs/plans/<phase>-<slug>.md` (for example `docs/plans/08-encrypted-comms.md`).
3. Lock down the 5 short sections (Goal, Guardrails Check, Schema/IPC Delta, UI Surfaces, Verification Gate) before editing source files.
4. Keep each phase small enough to verify end to end before moving to the next.
