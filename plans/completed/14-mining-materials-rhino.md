---
id: "14"
title: "Mining & Materials Tab (Rhino SRV + Ring Extraction)"
status: done
target_version: "v1.1"
priority: p1
ai_connectivity: medium
depends_on:
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src/components/mining/MiningPage.tsx
  - src-tauri/src/journal/parser.rs
tags: [plan, mining, rhino, materials]
updated: 2026-12-27
---

# Phase 14: Rhino Planetary Mining, Ring Extraction & Materials Workspace

- **Status:** `Planned (v1.1.0)`
- **Target Area:** Rust Backend (`journal/parser.rs`, `db/mod.rs`, `commands.rs`) + Frontend (`src/components/mining/MiningPage.tsx`, `NavRail.tsx`, `keybinds.ts`)
- **Depends On:** `v1.0.1` Shipped Baseline (HIP 88323 42-node body/ring catalog, Construction Depots, Carrier Reserves, Live Journal Watcher)

## 1. Goal
Add a dedicated **Mining** workspace under the `Colony` group in `NavRail` tailored to **HIP 88323** operations:
- **Planetary Surface Mining (Rhino / SRV):** Track surface raw-material harvests, high-yield volcanic/landable HIP 88323 worlds (`27` landable bodies), and live session yields alongside your current ship/SRV cargo.
- **Ring Extraction (Laser & Deep-Core):** Map HIP 88323's `3` ringed bodies and DSS-scanned hotspots (`SAASignalsFound`), track prospected/cracked asteroids (`ProspectedAsteroid`, `AsteroidCracked`), and measure live tons-per-hour (`t/hr`).
- **Colony Supply-Chain Integration:** Cross-reference every refined commodity (`MiningRefined`) directly against **active HIP 88323 Construction Depot shortages** and **Fleet Carrier category backfill targets** so mining runs feed colony builds instead of sitting disconnected.

## 2. Guardrails Check
- [ ] Hard-scoped to HIP 88323 (`560182888811`) for hotspot mapping, depot matching, and carrier staging (personal material/locker inventory remains pilot-scoped locally).
- [ ] Zero outbound public telemetry (no EDDN/Inara/Spansh pushes).
- [ ] Local SQLite (`relic.db`) first; optional future YTEC Supabase sharing only for HIP 88323 ring hotspot discoveries (never raw personal journal dumps).
- [ ] Zero bloat: clean 3-sub-tab structure (`Active Run`, `HIP 88323 Sites`, `Materials & Locker`), matching the shared UI glossary ([UI_GLOSSARY.md](../UI_GLOSSARY.md)).

## 3. Journal Events & SQLite Schema Delta

### Journal Events to Ingest (`src-tauri/src/journal/parser.rs`)
- `LaunchSRV` / `DockSRV` — auto-detects Rhino planetary mining mode via `"SRVType": "mev_rhino"` (`SRVType_Localised: "SRV Rhino"`), paired with the active `Touchdown` body (e.g., `HIP 88323 A 2 a`).
- `MiningRefined` — `Type` / `Type_Localised` (e.g., `"$thortveitite_name;"` -> `Thortveitite`; increments active session refined tons + timestamp for `t/hr` rate; fires during both Rhino planetary mining and ring mining).
- `MaterialCollected` — `Category` (`Raw` / `Manufactured` / `Encoded`), `Name`, `Count` (tracks live raw elements collected per Rhino planetary run, e.g., `vanadium`, `niobium`, `sulphur`).
- `ProspectedAsteroid` — `Materials[]` (percentages), `MotherlodeMaterial`, `Content` (`Low`/`Medium`/`High`), `Remaining`.
- `AsteroidCracked` — `Body` (tracks core-cracking count per ring/session).
- `SAASignalsFound` (already partially ingested) — persist ring hotspot signals (`BodyName`, `BodyID`, `Signals: [{ Type, Count }]`, e.g. `HIP 88323 BC 1 A Ring` -> `Serendibite`, `Musgravite`) into a dedicated `hip88323_ring_hotspots` table.
- `Materials` — snapshot of Raw, Manufactured, and Encoded engineering materials (`Name`, `Count`, grade cap).
- `ShipLocker` — Odyssey on-foot goods, assets, and data inventory.

### New SQLite Tables (`src-tauri/src/db/mod.rs`)
1. `mining_sessions` — `id`, `started_at`, `ended_at`, `body_name`, `ring_name`, `mode` (`planetary_rhino` | `ring_laser` | `ring_core`), `srv_type` (`mev_rhino` | null), `tons_refined`, `raw_materials_collected`, `cores_cracked`, `notes`.
2. `mining_yield_events` — `id`, `session_id`, `timestamp`, `yield_kind` (`refined` | `raw_material`), `symbol`, `display_name`, `qty`, `body_name`.
3. `hip88323_ring_hotspots` — `body_id`, `ring_name`, `ring_class`, `commodity_symbol`, `hotspot_count`, `scanned_at` (already seeded by live `SAASignalsFound` scans such as `HIP 88323 BC 1 A Ring` `BodyID: 47` -> `Serendibite`, `Musgravite`).
4. `pilot_materials_cache` — `category` (`raw` | `manufactured` | `encoded` | `locker_item` | `locker_component` | `locker_data`), `symbol`, `display_name`, `count`, `updated_at`.

### IPC Commands (`src-tauri/src/commands.rs`, `src/lib/ipc.ts`)
- `get_mining_snapshot()` — returns active/recent sessions, live `t/hr` yield breakdown, HIP 88323 landable + ringed site index, DSS hotspots, and pilot material/locker counts.
- `reset_active_mining_session()` — starts a fresh session timer without deleting historical totals.

## 4. UI Surfaces (`src/components/mining/MiningPage.tsx`)

### Sub-Tab 1: `Active Run`
- **Auto-Detected Mode Strip:** Automatically switches to `RHINO SURFACE MODE` (showing current `Touchdown` body, e.g. `HIP 88323 A 2 a`) on `LaunchSRV` (`SRVType: "mev_rhino"`), or `RING EXTRACTION` when prospecting/refining in a ring.
- **4-Card KPI Strip:** `Session Refined (t)`, `Extraction Rate (t/hr)`, `Raw Elements / Depot Match`, and `Ship / SRV Hold Fill` (live progress bar).
- **Live Yield Manifest (Two-Pane):**
  - Left: Refined commodities this run (including planetary minerals like `Thortveitite`), each tagged with a green `DEPOT NEED` or blue `CARRIER BACKFILL` pill when it matches an active HIP 88323 shortage.
  - Right: Context-aware live feed — shows **Raw Materials Collected** (`vanadium`, `niobium`, `sulphur`, etc.) during Rhino surface runs, or recent `ProspectedAsteroid` limpets + `Cores Cracked` counter during ring extraction.

### Sub-Tab 2: `HIP 88323 Sites`
- **Ringed Bodies Panel (`3` ringed worlds):** Ring class (`Metallic` / `Metal-Rich` / `Rocky` / `Icy`), reserve level, DSS-scanned hotspots, and 1-click `Focus 3D` button.
- **Planetary Rhino Sites Panel (`27` landable bodies):** Filterable by gravity (`<= 1.0G` friendly), volcanism (geological crystal sites), surface composition (top raw elements), and distance from Star A, with 1-click `Open Planetary Map` jump.

### Sub-Tab 3: `Materials & Locker`
- Clean searchable/filterable grid of **Raw**, **Manufactured**, **Encoded**, and **Odyssey ShipLocker** stock with fill-cap bars (no wall of ungrouped text).

## 5. Verification Gate
1. `cargo test` covers `MiningRefined`, `ProspectedAsteroid`, `AsteroidCracked`, `SAASignalsFound` ring hotspots, `Materials`, and `ShipLocker` journal fixtures.
2. `npm.cmd run test` verifies `t/hr` rate math and depot/carrier shortage cross-matching.
3. `npm.cmd run build` passes with zero warnings; visual check on `1920x1080` and `1280x760` using Dev Layout X-Ray confirms zero dead-space voids.
