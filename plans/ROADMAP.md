---
id: "roadmap"
title: "AI-Relic Execution Plan-Map (Visual Decision Roadmap)"
status: active
target_version: "v1.0-v2.0"
priority: p0
ai_connectivity: core
depends_on:
  - "[[README]]"
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src-tauri/src/db/mod.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/bgs.rs
  - src-tauri/src/db/social.rs
  - src-tauri/src/crypto/e2ee.rs
  - src-tauri/src/sourcing/system_assets.rs
  - src-tauri/src/sourcing/regions.rs
  - src-tauri/src/journal/parser.rs
  - src-tauri/src/math/kepler.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands.rs
  - src/lib/trailblazers/planner.ts
  - src/lib/trailblazers/masterPlan.ts
  - src/lib/orbital/projection.ts
  - src/lib/orbital/orreryLayout.ts
  - src/components/map3d/Cartographic3DView.tsx
  - src/components/orrery2d/Orrery2DView.tsx
  - src/components/shell/TitleBar.tsx
  - src/components/construction/PlanningTab.tsx
  - src/components/social/SquadronPage.tsx
  - src/components/social/CommsPage.tsx
  - src/components/status/GalacticRegionsPanel.tsx
  - src/components/status/YtecTerritoryPanel.tsx
  - src/components/status/DynamicSystemProbeDrawer.tsx
  - supabase/migrations/0008_squadron_factions.sql
  - supabase/migrations/0009_multi_system_colony.sql
  - supabase/migrations/0010_channel_e2ee_keys.sql
  - supabase/migrations/0011_colony_regions.sql
  - supabase/migrations/0012_audit_hardening.sql
  - src/lib/comms/realtime.ts
  - src/lib/comms/voiceWing.ts
tags: [roadmap, moc, execution, hip88323, multi-system]
updated: 2027-01-02
---

# YKE Network Execution Plan-Map

> **How This Map Works:** Closed-loop engineering roadmap for **YKE Network** (`YKE Technologies`). Every stage locks scope, verifies Rust (`cargo test`), TypeScript (`vitest` + `tsc && vite build`), and live behavioral invariants before promoting plans from `plans/backlog/` to `plans/completed/`.

---

## Path Topology

```mermaid
flowchart TD
  S0["Stage 0 (v1.0.0): HIP 88323 Core Foundation<br/>Plans 00, 08, 09, 10, 12 (Done)"] --> S1
  S1["Stage 1 (v1.1.0-v1.1.1): Mining, Finance & Lore Timeline<br/>Plans 14, 15, 16 (Done)"] --> S2
  S2["Stage 2 (v1.2.0-v1.2.1): Seams, Gallery & Two-Light Accord<br/>Plan 17 + Master Blueprint + Zero-Cannibalization (Done)"] --> S3
  S3["Stage 3 (v1.2.1): Squadron Registry & Multi-Faction Probe<br/>Plan 18 Stage 1 (YTEC + XPA + HIP 88536 Probe, Done)"] --> S4
  S4["Stage 4 (v1.3): Dynamic Multi-System Intake & Switcher<br/>Plan 19 (HIP 88536 Live Switching & Parser, Done)"] --> S5
  S5["Stage 5 (v1.4): Recursive 2D Orrery & Multi-System Cloud<br/>Plan 20 (Arbitrary Topologies + Supabase 0009, Done)"] --> S6
  S6["Stage 6 (v1.4+): Universal E2EE Social & Voice Wing<br/>Plan 13 (Channel E2EE 0010, Unread Badges, PTT, Done)"] --> S7
  S7["Stage 7 (v1.4.1): Dynamic 3D Barycentre & Astrometry Hardening<br/>Plan 21 (HIP 88536 Triples, Ring Hotspots, Dynamic Focus, Done)"] --> S8
  S8["Stage 8 (v1.5): YTEC Empire Import & 15 LY Spatial Regions<br/>Plan 22 (139+ Controlled Systems, Galactic Region Map, 0011, Done)"] --> S9
  S9["Stage 9 (v1.5.1): Audit Track A — P0 Crashes, E2EE & Sync Safety<br/>Plan 23 (Hooks/NaN, E2EE Keys, Voice/JWT, 0012, Done)"] --> S10
  S10["Stage 10 (v1.5.2): Audit Track B — Multi-System & Region Hardening<br/>Plan 24 (Hydration Sync, Telemetry/3D Leaks, Switch Races, Done)"] --> S11
  S11["Stage 11 (v1.5.3-v1.5.4): App Shell & Multi-Display UX (Done)<br/>Plans 30, 31, 36, 37, 38"] --> SG
  SG["Gate & Guardrails (v1.6): Zero-AI Gate & Resource Budget (Done)<br/>Plans 35 [M35.1], 29"] --> S12
  S12["Stage 12 (v1.6-v1.8): Nadir AI Toolset & Moonshot (Done)<br/>Plans 25-28, 32-35"] --> S13
  S13["Stage 13 (v1.6-v1.7): Galactic Map, Journal Suites & Hardening (Done)<br/>Plans 39-77"] --> S14
  S14["Stage 14 (v1.7-v1.8.1): Operational Overhaul, FinTech Trade & Theme v2 (Done)<br/>Plans 79-83, 85"] --> S15
  S15["Stage 15 (v1.8.2-v1.9): Release AI Isolation, Bridge v2 & YTEC Roleplay (Done)<br/>Plans 86, 87"] --> S16
  S16["Stage 16 (Done / QA Gate): Identity Rebrand, Auto-Updater & Launch Readiness<br/>Plans 104, 105 (Done) · Plan 88 (M88.6-8 QA Gate)"] --> S17
  S17["Stage 17 (Done): Ergonomics, Terminology, Taxonomy, QoL & Annotated UI<br/>Plans 91, 92, 93, 94, 95, 98, 102, 106, 110, 111, 112 (Done) · Plan 99 (Phase 1 Done)"] --> S18
  S18["Stage 18 (Next): Lore Annotations, Wikilinks, Onboarding & Typography<br/>Plan 103 (Highlighter) · Plan 108 (Wikilinks & Handbook) · Plan 109 (M109.2-3 Fonts)"] --> S19
  S19["Stage 19: Squadron Ops, Discord Relay & Global Cooperation<br/>Plan 89 (Discord Relay) · Plan 90 (Event Engine) · Plan 113 (i18n & E2EE Translation)"] --> S20
  S20["Stage 20: Legacy Recovery, Donation Ledger & Corporate Economy<br/>Plan 101 (YKE-Network Audit) · Plan 97 (Donation Ledger) · Plan 107 (Zaonce Economy) · Plan 78 (Cloud Held)"] --> S21
  S21["Stage 21: Astrometry Ingest, Bookmarks, Galactic Map Atlas & Rack Sovereignty<br/>Plan 100 (Astrometric Ingest) · Plan 96 (Bookmarks) · Plan 84 (Living Atlas) · Plan 99 (Phase 2 Rack)"]
```

---

## Standing Inter-Stage Build & Code Audit Routine

Before advancing from any roadmap stage to the next (or moving a plan from `plans/backlog/` to `plans/completed/`), run and record this gate:
1. **Manifest & Rebuild Hygiene:** Confirm `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `rebuild-ai-relic.bat` stay version-aligned (never run `.bat` automatically unless asked).
2. **Rust & Frontend Verification:** Run `cargo test --manifest-path src-tauri\Cargo.toml`, `npm.cmd run test`, and `npm.cmd run build` with zero failures and zero TypeScript errors.
3. **Database & Migration Safety:** Confirm SQLite `ensure_column` upgrades remain idempotent against existing `%APPDATA%\YTEC\AI-Relic\relic.db` files, and any new `supabase/migrations/000N_*.sql` enforces `is_approved_ytec_member()` / `is_ytec_architect()` RLS.
4. **Guardrail Integrity:** Confirm zero outbound public telemetry, zero committed secrets or personal paths, `f64` orbital precision preserved, and Nadir AI Core remains opt-in (`OFF` by default).

---

## Stage 0 — HIP 88323 Core Foundation (`v1.0.0`–`v1.0.1`)
**Status:** `done`
**Linked Plans:** [[00-ai-relic-v1-foundation-roadmap]], [[08-social-encrypted-comms]], [[09-4d-logistics-economy]], [[10-live-ship-telemetry-tracking]], [[12-planetary-terrain-capture]]
**Outcome:** Delivered the standalone Tauri 2 desktop app, `f64` Keplerian 4D engine, 3D Map / 2D Orrery / Planetary Globe, Trailblazers v2 planner, 4D carrier logistics, live 1 Hz `Status.json` tracking, Supabase auth + E2EE Comms (`0001`–`0006`), sound packs, and opt-in Nadir v1.1.

## Stage 1 — Local-First Operations Depth (`v1.1.0`–`v1.1.1`)
**Status:** `done`
**Linked Plans:** [[14-mining-materials-rhino]], [[15-squadron-bank-credits-and-ranks]], [[16-galactic-lore-timeline]]
**Outcome:** Added Rhino/ring mining telemetry, Personal/Carrier/Squadron Bank finance tracking, multi-discipline career stats, live read-only GalNet reader, `2026–3312` Galactic Lore Timeline, and automatic SQLite WAL checkpointing.

## Stage 2 — Integration Seams, Gallery & Two-Light Accord (`v1.2.0`–`v1.2.1`)
**Status:** `done`
**Linked Plans:** [[17-integration-seams-and-v1-2-plan]]
**Outcome:** Closed cross-workspace seams (`Share to Comms`, `Dist LY`, Dashboard Territory Pulse), bundled offline `lore_seed.sqlite`, added Squadron F10 Gallery (`0007`), embedded 3D Planning picker, and shipped the verified 77-slot zero-cannibalization **Two-Light Accord** master blueprint directly inside `Construction -> Planning` (`masterPlan.ts` + `MasterBlueprintPanel.tsx`).

## Stage 3 — Squadron Registry, Multi-Faction BGS & Dynamic Probe (`v1.2.1`)
**Status:** `done` (Verified 2026-12-27)
**Linked Plans:** [[18-squadron-factions-and-dynamic-systems]]
**Outcome:** Replaced hardcoded single-faction territory assumptions with account-linked `squadrons` + `squadron_factions` (`0008`), seeded `[YTEC] YKE Technologies` overseeing `YKE Technologies` (`primary`) and `Xenological Protection Agency` (`secondary`), upgraded `sync_ytec_territory` across all active overseen factions, added `SquadronPage.tsx`, and shipped live read-only `probe_dynamic_system` (`DynamicSystemProbeDrawer.tsx`).

## Stage 4 — Dynamic Multi-System Switching & Live Journal Intake (`v1.3`)
**Status:** `done` (Verified 2026-12-27: `40/40` Rust tests, `54/54` Vitest, `tsc && vite build` green)
**Linked Plans:** [[19-hip-88536-multi-system-switching-and-journal-intake]]
**Outcome:** Migrated SQLite tables cleanly to composite `system_address` keys with `managed_systems`, shipped dynamic SI `f64` Spansh Keplerian + barycentre ingestion (`ingest_spansh_system_dump`), generalized `parser.rs` across adopted colonies, added the searchable TitleBar **Managed System Switcher**, and added 1-click **"Adopt into Workspace"** in `DynamicSystemProbeDrawer.tsx`.

## Stage 5 — Recursive 2D Orrery & Multi-System Cloud Sync (`v1.4`)
**Status:** `done` (Verified 2026-12-27: `41/41` Rust tests, `57/57` Vitest, `tsc && vite build` green)
**Linked Plans:** [[20-recursive-2d-orrery-and-multi-system-cloud-sync]]
**Outcome:** Replaced hardcoded HIP 88323 lanes in `Orrery2DView.tsx` with the recursive topology engine (`orreryLayout.ts` + Vitest tests) and shipped multi-system Supabase sync (`0009_multi_system_colony.sql` + `ytec_client.rs`).

## Stage 6 — Universal E2EE Social & Voice Wing (`v1.4+`)
**Status:** `done` (Verified 2026-12-27: `42/42` Rust tests, `57/57` Vitest, `tsc && vite build` green)
**Linked Plans:** [[13-social-e2ee-realtime-voip]]
**Outcome:** Shipped wrapped Squadron Channel E2EE keys (`0010_channel_e2ee_keys.sql`, `e2ee.rs` epoch wrap/unwrap/rotation + forward-secrecy unit test), per-room Realtime unread badges, quiet channel/DM `Encrypted` lock inspection, live system presence dots, and Push-to-Talk (`PTT`) on the built-in P2P WebRTC Voice Wing.

## Stage 7 — Dynamic System 3D Fidelity & Barycentre Hardening (`v1.4.1`)
**Status:** `done` (Verified 2026-12-27: `43/43` Rust tests, `59/59` Vitest, `tsc && vite build` green)
**Linked Plans:** [[21-dynamic-system-3d-barycentre-and-astrometry-hardening]]
**Outcome:** Fixed extreme mass-ratio & nested triple barycentre layouts exposed by `HIP 88536` (`projection.ts` + real 11-body 10-epoch zero-collision test), added Spansh ring hotspot & surface genus ingestion (`system_assets.rs`, `db/mod.rs`), added dynamic 3D camera presets and active-system prefix stripping, and removed remaining HIP 88323 hardcoded label/visibility leaks.

## Stage 8 — Bulk YTEC Controlled-Systems Import & 15 LY Spatial Regions (`v1.5`)
**Status:** `done` (Verified 2026-12-27: `44/44` Rust tests, `59/59` Vitest, `tsc && vite build` green)
**Linked Plans:** [[22-ytec-empire-import-and-spatial-regions]]
**Outcome:** Added `colony_regions` (`0011_colony_regions.sql` + SQLite), 15 LY Trailblazers connected-component spatial clustering (`regions.rs`), 1-click bulk import of all ~139+ YTEC/XPA controlled systems with lazy on-demand Spansh hydration on switch, polite per-region pre-caching, an interactive pan/zoom Galactic Region Map (`GalacticRegionsPanel.tsx`), and a Region-Grouped TitleBar System Switcher with instant search and 1-click astrometry refresh.

## Stage 9 — Code Audit Track A: P0 Crashes, E2EE Key Sync & Cloud Integrity (`v1.5.1`)
**Status:** `done` (Verified 2026-12-27: `cargo clippy --all-targets -- -D warnings` 0 warnings, `47/47` Rust tests, `62/62` Vitest, `tsc && vite build` green)
**Linked Plans:** [[23-audit-p0-e2ee-sync-and-runtime-crashes]]
**Outcome:** Fixed `PlanetaryMapView` hooks-after-return crash, `projection.ts` zero-SMA `NaN`, omitted `encryption_pubkey` upload, Squadron Channel E2EE split-brain & identity-rotation lockout, `0012_audit_hardening.sql` composite PK on `hip88323_bodies`, 8× `"journal://updated"` push emitters, Serde `Option<Option<T>>` profile null-clearing, Comms newest-200 query & remote delete, Voice Wing mic/peer teardown & ICE queue, Realtime/cloud-write JWT refresh, carrier `owner_user_id` sync hijack, `prune_bounded_tables` SQLite query, hauler stats double-counting, and all 4 `cargo clippy` warnings.

## Stage 10 — Code Audit Track B: Multi-System Isolation, Region Sync & 3D/Map Hardening (`v1.5.2`)
**Status:** `done` (Verified 2026-12-27: `cargo clippy --all-targets -- -D warnings` 0 warnings, `49/49` Rust tests, `63/63` Vitest, `tsc && vite build` green)
**Linked Plans:** [[24-audit-multi-system-isolation-and-region-sync]]
**Outcome:** Fixed remote `hydrated` flag poisoning, added `colony_regions` & bulk-import Supabase sync plus remote system removal, preserved Architect custom regions across anchor population shifts, fixed `control_status` overwrite and active-system `market_query` coordinates + Ardent URL percent-encoding, extended live telemetry & F10 capture metadata across all managed colonies, eliminated cross-system toast alerts and Planetary/Dashboard/Carrier/Planning/Relic leaks, eliminated `Cartographic3DView` WebGL teardowns on snapshot refreshes, and added monotonic system-switch race guards and Galactic Region Map drag/wheel fixes.

## Stage 11 — App Shell & Multi-Display UX (`v1.5.3`–`v1.5.4`)
**Status:** `done` (`plans/completed/`)
**Linked Plans:** [[30-per-display-viewport-and-compact-profiles]], [[31-ingame-glanceable-flight-hauling-status-strip]], [[36-app-shell-visual-styling-and-cockpit-polish]]
**Colony UX Companion:** [[37-colony-planned-names-and-arx-rename-calculator]] (`v1.5.4`, P2; independent of Plans 30, 31 and 36 and of the Nadir track)
**3D Map UX Companion:** [[38-3d-map-system-switch-transition]] (`v1.5.4`, P2; independent of Plans 30, 31, 36 and 37 and of the Nadir track)
**Why Next:** Sequenced right after the audit foundation (`v1.5.1`–`v1.5.2`) and ahead of Nadir per Dylan's priority. Adds Tauri monitor detection and saved per-display profiles led by true proportional zoom via Tauri v2 `webview.set_zoom` (`0.75`–`2.00`), proportional table column sizing and "Hide completed (0 t)" toggle for full-width manifest tables on the small secondary drawing tablet (`DISPLAY2`) — recommended first Antigravity pass: **Pass 1 (Tablet First-Aid)**, `M30.2` true zoom + `M30.4` proportional table chasm & hide-completed, before full multi-monitor persistence — and a shell-wide glanceable Flight & Hauling Status Strip (Plan 31) across every workspace. Plan 36 (`v1.5.4`) follows Plans 30 and 31 with the dedicated App Shell visual styling pass: semantic design tokens in `src/styles/tokens.css` reconciled to the `docs/LORE_IDENTITY.md` monochrome chassis and Wien blackbody spectrum, an 11 px typography and ≥ 4.5:1 contrast floor for tablet readability, consistent panel, tab, hover and keyboard-focus treatment across TitleBar, NavRail, Hauling, Dashboard and Settings, and curated cockpit presets (Containment Monochrome, Elite Amber HUD, Deep-Space High Contrast) in `UiCustomizationPanel.tsx`, all pure CSS and independent of Nadir.

**Colony UX Companion — Plan 37:** Adds advance planned / desired names for colony assets, stored durably in a local-only SQLite `asset_planned_names` table scoped by `system_address`. The real in-game name always stays the primary label, with the planned name rendered as a secondary `Planned: …` subtag. Applied renames are auto-detected when the journal/Spansh/Ardent name matches the planned name (case-insensitive, trimmed) and are excluded from the pending cost. The existing `RenameArxCalculatorPanel.tsx` in Construction → Planning gains Pending Planned Renames, All System Assets and All Tracked Colony Systems scopes at a configurable 5,000 ARX per rename, plus inline edit/clear and a reference-only ARX budget helper.

**3D Map UX Companion — Plan 38:** Adds a fluid, cockpit-grade loading transition when switching star systems in the 3D map view (`Cartographic3DView`). A dedicated `systemTransition` state machine (`idle → switching → building-scene → settling → idle`, with `error` recovery) fades in an overlay showing the target system name and phase text, keeps the WebGL canvas mounted across the rebuild, disposes the old system's meshes and labels behind it, frames the new system, and fades out only once the scene has settled, with anti-flicker timing and `prefers-reduced-motion` support.

## Gate & Guardrails — Zero-AI Gate & In-Game Resource Budget (`v1.6`)
**Status:** `done` (`plans/completed/`)
**Linked Plans:** [[35-shell-nadir-ambient-weave-and-zero-ai-mode]] (`M35.1` only), [[29-relic-core-resource-budget-while-in-game]]
**Sequence:** Stage 11 (`30 → 31 → 36`) → Gate & Guardrails (`35 [M35.1] → 29`) → Stage 12 Nadir core (`25 → 26 → 27 → 28 → 32 → 35 [M35.2–M35.3] → 33 → 34`).
**Why Here:** Plan 35 `M35.1` lands the single `<AiGate>` wrapper and the release-visible master switch for **Zero-AI Mode** immediately after Stage 11 (Plans 30, 31 and 36), so every later Nadir feature is built inside the gate from day one (Plan 35 no longer depends on Plan 32). Plan 29 (now **P1**, `v1.6`) follows directly, before Plans 25–28 add inference load, and budgets CPU, RAM, and RTX 3070 8 GB VRAM, tears down Layer 2 voice processes (Kokoro TTS / Whisper STT) when Nadir is disabled or under memory pressure, defers Plan 34 sleep-time compute while Elite Dangerous is active or in combat, and guarantees idle-unload auto-restart never fires while Zero-AI Mode is OFF.

## Stage 12 — Nadir AI Toolset Improvements (`v1.6`–`v1.8`)
**Status:** `done` (`plans/completed/`)
**Linked Plans (execution order):** [[25-nadir-tool-call-loop-feedback-and-arguments]], [[26-nadir-live-flight-context]], [[27-nadir-conversation-memory-and-chat-reliability]], [[28-nadir-ingame-read-tools-flight-target-cargo-match]], [[32-nadir-autonomy-charter-and-non-reductive-persona]], [[35-shell-nadir-ambient-weave-and-zero-ai-mode]] (`M35.2`–`M35.3`), [[33-nadir-frontier-grade-domain-intelligence]], [[34-nadir-moonshot-research-synthesis]]
**Sequence:** `25 → 26 → 27 → 28 → 32 → 35 [M35.2–M35.3] → 33 → 34`, after the Gate & Guardrails step (`35 [M35.1] → 29`). `NADIR_SYSTEM_PROMPT` edits land in the order `25 → 26 → 28 → 32`. Flight status and hold-versus-depot overlap come from Plan 31's `src/lib/telemetry/flightStatus.ts`. Every new AI UI element renders inside `<AiGate>`; with Nadir OFF there are zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads.
**Why Twelfth:** Turns Nadir's 5 whitelisted tools into a grounded loop (tool results fed back, args honored, raw JSON hidden), gives Nadir live flight awareness (pilot location, destination, hold) for in-game play, adds bounded conversation memory and chat reliability fixes, adds read-only in-game tools, with sidecar CPU/RAM/VRAM budgeting handled earlier by Plan 29 in the Gate & Guardrails step. Nadir remains opt-in and OFF by default. Plan 32 adds Nadir's autonomy charter: a co-pilot, non-reductive persona in the system prompt, an in-app Operating Charter / Autonomy & Safeguards panel, and a canonical `docs/nadir/persona/AI_CHARTER.md`, with every safeguard kept structural. Plan 33 (`v1.7`) extends Nadir toward frontier-level domain intelligence without datacenter cost: verifiable-reward distillation in `relic-lab/`, calculator-grounded verify-before-answering with hybrid lore retrieval, a private user-initiated gameplay flywheel, and episodic commander memory with a two-tier Reflex/Strategic compute split. Plan 34 (`v1.8`, research moonshot; dossier [[34-nadir-moonshot-research-dossier]]) combines sleep-time compute, verifier-checked self-play, journal-driven micro-LoRA routing, HippoRAG-style graph memory, and n-gram speculative decoding with prefix caching on the same local 4B core. Plan 35 (`v1.6`) is the bridge between Stage 11 App Shell and Stage 12 Nadir: it pins the Shell ↔ Nadir contract with a hard master off switch and **Zero-AI Mode** (total UI and runtime erasure, structurally enforced by one `<AiGate>` wrapper), and `<AiGate>` + Zero-AI Mode (`M35.1`) land immediately after Plans 30 and 31, before Plan 29 and any Stage 12 Nadir feature plan; its weave and voice milestones (`M35.2`, `M35.3b`) resume after Plan 32, while `M35.3a` Layer 1 deterministic ship voice can ship independently. When Nadir is enabled, it weaves in as an ambient co-pilot through a typed read-only Shell-Wide Context Bridge, a collapsible co-pilot drawer / quick-invoke, quiet verified brief pills in the Plan 31 status strip, and inline "Discuss with Nadir" handoffs. It also adds a COVAS-style Two-Layer Ship Voice: a Layer 1 shell deterministic callout player driven by `Status.json` flags and journal events that works in Zero-AI Mode, and a Layer 2 opt-in Nadir interactive voice sharing the same voice identity through one priority audio arbiter.

## Stage 13 — Galactic Map, Journal Suites, Bridge & Universal UI (`v1.6`–`v1.7.0`)
**Status:** `done` (`plans/completed/`)
**Linked Plans:** [[39-galactic-map-and-multi-scale-navigation]] through [[77-dedicated-engineering-tab]] (excluding Plan 78 cloud sharing)
**Outcome:** Delivered the Galactic Map + Colony Reach (`39`, `50`), 8-batch local journal telemetry suites (`41`–`49`, `57`–`61`), hybrid NavRail (`51`), startup/E2EE/sync/WebGL hardening (`52`, `54`, `71`–`73`), Local Control Bridge + `relic-ctl` CLI (`53`, `56`, `69`), unified settings/onboarding/themes/universal UI system (`55`, `62`–`65`, `74`), and dedicated Missions, Engineering, and Depot-Plan linking (`66`–`70`, `75`–`77`).

## Stage 14 — Operational Overhaul, FinTech Trade Desk & Theme Architecture v2 (`v1.7`–`v1.8.1`)
**Status:** `done` (`plans/completed/`)
**Linked Plans:** [[79-galactic-map-navigation-routes-and-journal-layers]], [[80-squadron-cohesion-presence-identity-and-contextual-comms]], [[81-missions-tab-overhaul-and-navrail-placement]], [[82-fintech-trade-desk-treasury-and-macro-planner]], [[83-split-construction-into-planning-and-hauling-pipeline]], [[85-theme-architecture-v2-chromatic-contract-and-visual-craft-system]]
**Outcome:** Upgraded Galactic Map navigation/routes/cards (`79`), woven squadron presence and global `<CommsDrawer />` (`80`), dedicated Passengers lounge and Mission Board overhaul (`81`), FinTech Trade Desk + Carrier Treasury + Regional Macro Planner (`82`), split Planning & Hauling pipeline (`83`), and Theme Architecture v2 with Chromatic Separation Contract + 3 new signature themes + visual craft primitives (`85`).

## Stage 15 — Release AI Isolation, Bridge v2 & YTEC Corporate Roleplay (`v1.8.2`–`v1.9`)
**Status:** `done` (`plans/completed/`)
**Linked Plans:** [[86-release-ai-isolation-bridge-v2-and-cockpit-cursors]], [[87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul]]
**Outcome:** Separated `ai_core` and `control_bridge` out of default release binaries via Cargo/Vite compile-time feature gates, added Bridge v2 interactive telemetry/actions with dev-only multi-agent virtual cursors, shipped main-build hardware SVG/animated user cockpit cursors (`86`), and built local-first YKE Technologies Squadron Initiatives, Commander Flight Logs & Chronicle, Scheduled Events, and the overhauled Commander Dossier & Squadron Roster Board with dev-only wing preview (`87`).

## Stage 16 — Identity Rebrand, Auto-Updater & Launch Gate (`v2.0.0`)
**Status:** `in-progress` (`Plans 104, 105 Done`; `Plan 88` M88.6–M88.8 2-account live QA pending)
**Linked Plans:** [[104-yke-network-full-rebrand-and-data-migration]] (Done), [[105-in-app-auto-updater-and-release-channels]] (Done), [[88-squadron-v1-launch-readiness-and-multi-user-polish]] (QA Gate)

## Stage 17 — Ergonomics, Terminology, Taxonomy, QoL & Annotated UI (`v2.0.1`–`v2.2`)
**Status:** `done` (91 total plans completed; `Plan 99` Phase 1 live)
**Linked Plans:** [[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]], [[92-cockpit-qol-and-navigation-ergonomics-pack]], [[93-expanded-archive-galnet-entity-graph-and-corporations-map]], [[94-canonical-terminology-name-normalization-and-faction-hierarchy]], [[95-social-and-voice-wing-fidelity-v2]], [[98-annotated-ui-layout-audit-fixes-and-page-redesign]], [[102-rbac-codex-portraits-and-context-native-lore-archive]], [[106-element-normalization-workspace-taxonomy-and-3d-model-viewer]], [[110-horizontal-animated-lore-timeline]], [[111-mission-board-visual-hierarchy-and-ledger-de-noising]], [[112-system-asset-ledger-body-grouped-architectural-manifest]]

## Stage 18 — Lore Annotations, Wikilinks, Onboarding & Typography (`Next — 3 Backlog Plans`)
**Status:** `next` (`plans/backlog/`)
**Execution Order:** `103 -> 108 -> 109 (M109.2-M109.3 once shortlist pasted)`
- [[103-universal-text-highlighter-local-and-global-annotations]] (`P1`): Universal `doc_key`-addressed text highlighter with private per-user Local highlights and Admin/Moderator Global highlights (`0027_text_highlights.sql`, W3C `TextQuoteSelector`, `<HighlightableDocument />`, `<HighlightsDrawer />`).
- [[108-lore-wikilinks-pilots-handbook-and-onboarding-walkthrough]] (`P2`): Obsidian-style inline `[[Entity]]` wikilinks in Lore Archive, Codex Pilot's Handbook ingestion, First-Time Pilot Walkthrough, and dev Planning Studio.
- [[109-context-based-document-fonts-and-roleplay-typography-studio]] (`P2`, **M109.1 Done**): Package Dylan's shortlisted `.woff2` picks from `.temp/FontPack01..03` (`< 600 KB`) and wire per-document `doc_style` roleplay typography.

## Stage 19 — Squadron Operations, Discord Relay & Global Cooperation (`3 Backlog Plans`)
**Status:** `planned` (`plans/backlog/`)
**Execution Order:** `89 -> 90 -> 113`
- [[89-ytec-discord-relay-galnet-and-ops-dispatch]] (`P1`): Server-side Supabase Edge Function + `pg_cron` GalNet replacement and low-noise edit-in-place Discord ops boards.
- [[90-dynamic-cross-domain-squadron-event-engine]] (`P1`): Composable multi-domain squadron events (Hauling, Mining, Engineering, Trade, Expeditions, BGS, Roleplay) with automatic journal attribution and Chronicle AARs.
- [[113-minecraft-style-i18n-and-e2ee-social-cross-translation]] (`P1`): Minecraft-style flat JSON UI packs (`en_us.json` + `%APPDATA%\YTEC\YKE-Network\lang\`), multi-language live GalNet, and privacy-first client-side E2EE Comms cross-translation with Elite Glossary Shield.

## Stage 20 — Legacy Recovery, Donation Ledger & Corporate Economy (`4 Backlog Plans`)
**Status:** `planned` (`plans/backlog/`)
**Execution Order:** `101 -> 97 -> 107 -> 78 (cloud sign-off)`
- [[101-yke-network-legacy-data-audit-and-recovery]] (`P2`): Read-only forensic audit and selective dataset recovery from `C:\Users\YTEC\Projects\.Dev\YKE-Network-main`.
- [[97-faction-donation-mission-ledger]] (`P2`): Credit and commodity donation mission ledger grouped by Minor Faction (`0024_faction_donations.sql`).
- [[107-zaonce-scale-corporate-economy-and-deep-schema]] (`P1`): Formal SQLite-client vs Postgres-server boundary and double-entry corporate treasury / NAV / exchange mechanics.
- [[78-unified-corporation-contribution-rewards-promotions]] (`P2`, **Local Complete / Cloud Held**): Optional Supabase sharing migration when signed off.

## Stage 21 — Astrometry Ingest, Bookmarks, Living Atlas & Rack Sovereignty (`4 Backlog Plans`)
**Status:** `planned` (`plans/backlog/`)
**Execution Order:** `100 -> 96 -> 84 -> 99 (Phase 2)`
- [[100-routine-astrometric-ingest-and-galactic-anchor-catalog]] (`P1`): Resumable Milky Way catalog (`galactic_systems` + `flight_history_jumps`) with Superpower HQs and Galactic Anchors.
- [[96-per-user-and-squadron-astrometric-bookmarks]] (`P2`): Multi-scale per-user and shared squadron bookmarks (`system`, `body`, `station`, `surface lat/lon`) across all 4 maps.
- [[84-galactic-map-rebuild-lifetime-flight-history-and-rte-engine]] (`P1`): 60 FPS WebGL2 Galactic Map rebuild & YTEC Living Atlas (dedicated session).
- [[99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty]] (`P0`, **Phase 1 Done / Phase 2 Held**): Future self-hosted Docker / native Rust `ytec-relay` migration when rack hardware or traffic warrants it.
