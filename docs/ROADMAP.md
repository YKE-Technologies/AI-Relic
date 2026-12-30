# AI-Relic Living Roadmap (Archived v1.0–v1.2 Log)

> **Archived Historical Snapshot:** This file preserves early v1.0–v1.2 release notes. For the current roadmap and active backlog (Plans `00`–`90`), use **[../plans/ROADMAP.md](../plans/ROADMAP.md)**, **[../plans/README.md](../plans/README.md)**, and **[../PLANS.md](../PLANS.md)**.

- **Active Plans Vault (Single Source of Truth):** [../PLANS.md](../PLANS.md) · [../plans/README.md](../plans/README.md) · [../plans/ROADMAP.md](../plans/ROADMAP.md)
- Frozen v1 architecture & math spec: [PLAN.md](PLAN.md)
- Wiki Map of Content (Obsidian home): [HOME.md](HOME.md)
- Decoupled Nadir AI Core R&D track: [nadir/README.md](nadir/README.md)
- Raw brainstorm inbox: `docs/issues/` (ideas only enter a release once promoted into `plans/backlog/`)

---

## Shipped Baseline — `v1.0.0` (Tagged `e96ea74`)

All core phases are built, tested (`36` Rust + `50` Vitest), and tagged locally:

| Area | Scope Delivered | Status |
| :--- | :--- | :--- |
| **Shell & Persistence** | Tauri 2 desktop `.exe`, Fusion Core HUD, 42-node HIP 88323 baseline, SQLite `relic.db`, Galactic Standard UTC (`3312`), UI display scaling (`75%–125%`), local telemetry sidecar (`Ctrl+Shift+S` dev-only) | **Shipped** |
| **4D Orbital & Maps** | `f64` Keplerian 4D engine + Floating Origin, 3D System Map, 2D Orrery, Planetary Surface Map (3D globe + 2D chart + live solar terminator), NASA-style warped spacetime gravity fabric + `L1–L5` Lagrange points | **Shipped** |
| **Colony & Logistics** | Trailblazers v2 planner (`3->3->5->7` / `6->6->12->18`), retroactive 6-stat colony ledger, 412-commodity codex, Carrier Category Roles & 25k/60k Par-Level Backfill Reserve, ARX rename calculator, read-only Spansh/Ardent sourcing | **Shipped** |
| **Live Telemetry & BGS** | Local ED journal watcher, `Status.json` 1 Hz ship tracking, SCO detection, 18-state BGS catalog, Conflict Zone victory tracker, focus-aware Typed Event Toast system + Notification Bell + Alt-Tab Windows toasts | **Shipped** |
| **Cloud, Comms & AI** | Private YTEC Supabase sync & Discord OAuth (`0001`–`0006`), `X25519` + `AES-256-GCM` E2EE DMs, Frontier cAPI PKCE client, opt-in local Nadir v1.1 (`OFF` by default, account-scoped) | **Code Complete** *(pending live Supabase `0001`–`0006` + Frontier cAPI smoke test)* |

---

## Shipped Cut — `v1.0.1` (Quality of Life, Audio, Navigation & Dev Polish)

- [x] **Clean `Ctrl+C` Terminal Shutdown** (stops AI sidecar cleanly in dev & CLI-launched release builds).
- [x] **Anti-Bloat Collapsible NavRail & Iconized Settings** (individually collapsible `Maps` / `Colony` / `System` / `Social` rail groups, Settings cogwheel moved to `TitleBar`, zero AI UI when opted out).
- [x] **Minecraft-Style Sound Pack Engine** (`%APPDATA%\YTEC\AI-Relic\soundpacks\<pack>\` `.ogg`/`.wav`/`.mp3` cues wired to `subscribeAppEvents()` with pack selector, volume/mute, and preview).
- [x] **Configurable Workspace Tab Keybinds** (`F1`–`F10`, Numpad, or custom per-user bindings in Settings -> General).
- [x] **Widescreen Layout Void Cleanup & Comms E2EE Polish** (`Construction -> Planning` 310px body roster + `1680px` balanced width, `2D Orrery` side-by-side `Star B` + `Cluster BC`, quiet `Encrypted` Safety Number popover + `Personal Log` in Comms).
- [x] **Hover-to-Scroll Selector QoL** + **Carrier 4D window collapsed with explainer** + **HIP 88323 System Identity dossier** + **Planetary terrain authoring role-gate**.
- [x] **Dev-Only UI Capture Gallery & Canvas Annotator** (right-click TitleBar camera icon in dev mode; stripped from release builds) + **[UI_GLOSSARY.md](UI_GLOSSARY.md)**.

---

## Shipped Cut — `v1.1.0` (Local-First Bundle: Mining, UI Customization & Hauler Stats)

- [x] **Mining & Materials Tab (Rhino / Planetary + Ring Mining)** — see [14-mining-materials-rhino.md](plans/14-mining-materials-rhino.md) (surface & ring extraction tracker backed by `LaunchSRV` `mev_rhino`, `MiningRefined`, `MaterialCollected`, `ProspectedAsteroid`, `AsteroidCracked`, `Materials`, `ShipLocker`, and `SAASignalsFound`, cross-matched against active depot deficits).
- [x] **Per-Account UI Customization** — saved accent palette presets (`Fusion Blue`, `Cockpit Amber`, `Thermal Crimson`, `Survey Emerald`) and workspace show/hide preferences per profile.
- [x] **Passive Colony Hauler Stats & Ranking** — polite per-CMDR hauled tonnage, delivery runs, built slots, and top commodities ledger in `Roster & Profile`.

## Shipped Cut — `v1.1.1` (Live GalNet, Credits & Squadron Bank, Multi-Discipline Stats & Storage Hygiene)

- [x] **Live-Ingesting GalNet Tab (`System -> GalNet`)** — automatic startup check against Frontier's read-only GalNet feed (skipped in Hard Local-Only Mode), local SQLite cache, and searchable reader independent of Nadir.
- [x] **Personal Credits, Carrier Finance & Manual Vanguards Squadron Bank (`Economy -> Credits & Bank`)** — live journal credits/cashflow (`LoadGame`, trades, missions, bounties, `CarrierBankTransfer`), Carrier balance/upkeep runway, and manual Squadron Bank / Active Perks / Shared Ship Stash ledger ([15-squadron-bank-credits-and-ranks.md](plans/15-squadron-bank-credits-and-ranks.md)).
- [x] **Role Posture Clarity & Multi-Discipline Career Stats (`Social -> Roster`)** — clear Local vs Global role indicator plus polite Colony Hauling, Mining/Rhino, Trade, and Exploration/Exobiology counters + Per-User Commodity Wishlist chips.
- [x] **Automatic SQLite WAL Checkpointing & Table Pruning** — caps `mining_prospector_log` and runs `PRAGMA wal_checkpoint(TRUNCATE)` on startup so `relic.db` stays compact over months.

## Queued Follow-Up — `v1.2.x` (Integration Seams, Lore Seed & Cloud Gate)

- **Full Integration & Hardening Blueprint:** See [17-integration-seams-and-v1-2-plan.md](plans/17-integration-seams-and-v1-2-plan.md) (Milestones A–E: `v1.2.0` commit/tag, `Share to Comms` + `Dist LY` + Dashboard Territory Pulse, bundled offline `lore_seed.sqlite` for fresh installs, 2D Orrery & visual harmonization sweep, and 2-user Supabase/E2EE + Frontier cAPI live gate).
- [x] **Reusable 3D / Bird's-Eye System Map in Planning** — `Cartographic3DView` supports `embedded` mode with direct body-click selection inside `Construction -> Planning`.
- [x] **Squadron Gallery & Unified `F10` Screenshot Sharing** — dedicated `Gallery` tab under Squadron/Social for shared squadron screenshots, attaching live HIP 88323 telemetry to recent `F10` captures for 1-click WebP publishing to Gallery or `#colony-ops`.
- [ ] **Live YTEC Cloud Gate (Phase 6B — Connected, Pending Multi-User Test)** — verify 2-user `architect`/`hauler` RLS + E2EE DM + live Frontier cAPI carrier pull.

---

## Future Cuts — `v1.2+` / `v2.0.0` (Design Docs First)

- [ ] **Unified YTEC Squadron Lore (Timeline, Field Logs & Cross-Reference)** — let approved YTEC members draft and publish in-universe squadron dispatches and roleplay logs directly into the shared Lore Archive streams, distinguished by a dual-tone YTEC tag pill (e.g. Fusion Blue `#3B9EFF` + Thermal Crimson `#D93848` / Amber `#D99B38`) and an `All | Frontier | YTEC` filter toggle.

- [ ] **In-App `Archive` Workspace** — unified read/search hub for GalNet (`905+` full-text dispatches), Codex & Tourist Beacons, Community Goals, and the Temporal Entity-Relationship Graph (strictly independent of Nadir opt-in).
- [ ] **Mission Tracker & Dynamic POI Telemetry** — track mission history over time and Persistent vs Dynamic `FSSSignalDiscovered` POIs.
- [ ] **Nadir v2 Thinking Core, Voice, Vision, MCP & Rack Hosting** — tracked separately in [nadir/README.md](nadir/README.md) ([NADIR_V2_PLAN.md](nadir/NADIR_V2_PLAN.md), [VOICE_AND_VISION_PIPELINE.md](nadir/VOICE_AND_VISION_PIPELINE.md), [persona/README.md](nadir/persona/README.md), [MCP_SERVER_BLUEPRINT.md](nadir/MCP_SERVER_BLUEPRINT.md), [HARDWARE_TIERS.md](nadir/HARDWARE_TIERS.md)).
- [ ] **Astronomical Skybox Around HIP 88323** — plot real nearby star coordinates and apparent magnitudes to compare against Elite's in-game skybox.
- [ ] **Multi-Colony Architecture Brainstorm** — written spec in `docs/plans/` exploring dynamic multi-system support without breaking HIP 88323 focus.
- [ ] **Universal E2EE Social, Live Realtime Push & Native VOIP** — see [13-social-e2ee-realtime-voip.md](plans/13-social-e2ee-realtime-voip.md) (wrapped Squadron Channel Key, Supabase Realtime push + unread badges, `F10` screenshot sharing, P2P WebRTC voice wing -> future rack LiveKit/Mumble).
- [ ] **Startup Landing Dashboard** — lightweight HIP 88323 Operations Overview / Status screen on app launch instead of booting directly into the WebGL 3D System Map, eliminating startup GPU hitching and giving immediate colony/fleet situational awareness.
- [ ] **Cross-Platform Builds (Windows, Linux, Raspberry Pi / ARM64)** — future packaging track leveraging Tauri 2's cross-platform stack (abstracting Windows Credential Manager -> Linux `secret-service` keyring, Steam/Proton ED journal path discovery on Linux, and WebKitGTK WebGL tuning for Raspberry Pi).
- [ ] **Colleague Onboarding & Private Auto-Updater** — 60-second first-run wizard (`.ytec-invite` import) and private Tauri updater manifest.

---

## How to Plan Any New Major Feature

1. Promote the idea from `docs/issues/` or `plans/_scratch/scratch.md` into `plans/backlog/<num>-<slug>.md` using [../plans/_templates/plan-template.md](../plans/_templates/plan-template.md) with standardized YAML frontmatter.
2. Register the plan in [../plans/README.md](../plans/README.md) and slot it onto [../plans/ROADMAP.md](../plans/ROADMAP.md) before editing code.
3. Pass the standing Inter-Stage Audit Routine (`cargo test`, `npm.cmd run test`, `npm.cmd run build`), then move the spec from `plans/backlog/` to `plans/completed/` and set `status: done`.
