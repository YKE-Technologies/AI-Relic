---
id: "79"
title: "Universal Galactic Map: Click-to-Center, Formalized Route System, Journal Cartography Layers & Embeddable Map Cards"
status: completed
target_version: "v1.7"
priority: p1
ai_connectivity: none
identity: Antigravity
depends_on:
  - "[[39-galactic-map-and-multi-scale-navigation]]"
  - "[[42-plotted-route-and-jump-progress]]"
  - "[[43-ship-hangar-and-stored-modules]]"
  - "[[50-galactic-map-expansion-colony-reach-and-factions]]"
  - "[[59-carrier-jump-countdown]]"
  - "[[76-dedicated-missions-tab]]"
shipped_modules: []
tags: [plan, galaxy-map, routes, journals, webgl, embeddable-card, cartography, sqlite]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/backlog/79-galactic-map-navigation-routes-and-journal-layers.md in full and implement Plan 79 (M79.1-M79.6): local-only journal cartography backend (visited_systems + recent_jumps + live ship StarPos + parked assets + active mission target coordinates), formalized Route System (completed/active/remaining legs, KGBFOAM scoopable vs non-scoopable vs neutron/white-dwarf hop badges, fuel warnings, exact f64 distances, scheduled Fleet Carrier jump arcs, Fit Route), smooth click-to-center camera glide with a persisted Center-on-Click toggle registered in src/lib/config/registry.ts, shared <GalaxyMapCanvas /> and declarative embeddable <GalaxyMapCard /> (mounted on Factions, Missions, and Dashboard with Open in Galactic Map preset handoff), and full GalacticMapView UI cleanup (compact camera bar, collapsible Layers & Display popover, 3-tab inspector: Selected / Directory / Route). Keep zero hallucinated stars, Plan 74 semantic Tailwind tokens, Zero-AI Mode, and Local-Only Mode intact; write no Supabase migration; do not commit or push; run cargo check --all-targets --jobs 2, cargo test --jobs 2, npx.cmd tsc --noEmit, and npx.cmd vitest run --maxWorkers=2 once Elite Dangerous is closed.
```

---

# Plan 79: Universal Galactic Map — Navigation, Formalized Route System, Journal Cartography & Embeddable Cards

> **Status:** Approved by Dylan (2026-12-29) and in active implementation.
> **Hard Rules:** Zero hallucinated stars (every plotted node comes strictly from local journals, SQLite `managed_systems`, `NavRoute.json`, or explicit online Spansh lookups disabled in Local-Only Mode). Zero Supabase migrations. Local-only journal tables.

## 1. Goals & Architecture

1. **Journal Cartography Backend (`src-tauri/src/db/galaxy_journal.rs`, `src-tauri/src/journal/galaxy_journal.rs`)**
   - Local-only `visited_systems` and `recent_jumps` SQLite tables fed live by `FSDJump` and `Location` plus a one-shot idempotent backfill (`galaxy_journal_backfill_v1`) wired into `run_pending_backfills` (never touching `journal_cursor`, `pilot_state`, or finance tables).
   - `get_galaxy_journal_context` Tauri command returning: live ship `StarPos` & active jump range, all journal-visited systems (with economy, security, allegiance, population, controlling faction, and Powerplay state), recent chronological jump trail, parked carriers/hangar ships + active scheduled carrier jump (`carrier_jump_schedule`), and active mission target systems (`pilot_missions`) resolved against known coordinates.

2. **Formalized Route System (`src/lib/galaxy/routeSystem.ts`)**
   - Splits `NavRoute.json` + live `FSDTarget` / `StartJump` / `FSDJump` progress into `completed`, `active`, and `remaining` legs.
   - Classifies every hop star class (`scoopable` O/B/A/F/G/K/M, `neutron` N, `white_dwarf` D, `non_scoopable`) and flags 2+ consecutive non-scoopable stretches ahead.
   - Computes exact `f64` per-hop distance, total plotted LY, remaining LY, and fuel estimate, plus scheduled Fleet Carrier jump arcs when origin and destination coordinates are known.

3. **Shared Scene Engine & Embeddable Card (`galaxyScene.ts`, `GalaxyMapCanvas.tsx`, `GalaxyMapCard.tsx`)**
   - Upgrade `galaxyScene.ts` with smooth camera glide (respecting `prefers-reduced-motion`), `focusCoords`, `fitRoute`, multi-segment route rendering, colored hop markers, live ship chevron, recent jump trail, and carrier jump arcs.
   - Extract `<GalaxyMapCanvas />` so both `GalacticMapView` and `<GalaxyMapCard />` share one zero-idle-CPU WebGL engine with zero duplicated projection code.
   - `<GalaxyMapCard />` accepts declarative presets (`lockTopDown`, `cameraPreset`, `colorMode`, `soloFaction`, `layers`, `height`, `collapsible`) plus an **Open in Galactic Map** handoff into `appStore.openGalaxyWithPreset(...)`.
   - Embed initial cards on **Factions** (top-down faction territories), **Missions** (top-down active mission destinations + ship/route), and **Dashboard** (compact live ship + plotted route).

4. **Click-to-Center Toggle & Full-Page UI Cleanup (`GalacticMapView.tsx`, `GalaxyRoutePanel.tsx`)**
   - Persisted `Center on Click` setting (`airelic.galaxy.centerOnClick.v1`, default `true`), toggled directly in the camera bar and registered in `src/lib/config/registry.ts`.
   - Replace the crowded inline toggle bar with a compact Camera bar + collapsible **Layers & Display** popover (visibility layers + color-by modes: Status, Regions, Factions, Economy, Security, Powerplay).
   - Split `<aside>` into 3 clean tabs (`Selected` | `Directory` | `Route`) so the system list is never starved and routes get a dedicated hop-by-hop operational panel.

## 2. Milestones

- **M79.1:** Rust `db/galaxy_journal.rs` + `journal/galaxy_journal.rs` + `get_galaxy_journal_context` IPC + unified backfill hook + Rust unit tests.
- **M79.2:** Pure frontend `src/lib/galaxy/routeSystem.ts` + `src/lib/galaxy/journalLayers.ts` + registry integration.
- **M79.3:** Upgraded `src/lib/galaxy/galaxyScene.ts` (smooth glide, `fitRoute`, `focusCoords`, multi-segment routes, hop class colors, carrier jump arc, jump trail, live ship glyph).
- **M79.4:** Shared `<GalaxyMapCanvas />`, `<GalaxyRoutePanel />`, and embeddable `<GalaxyMapCard />` + `appStore` preset handoff.
- **M79.5:** Refactored `GalacticMapView.tsx` (Center-on-Click toggle + Layers popover + 3-tab inspector) + embedded cards on Factions, Missions, and Dashboard + config registry entry.
- **M79.6:** Vitest + Rust tests, static token hygiene audit, and full verification once Elite Dangerous closes.
