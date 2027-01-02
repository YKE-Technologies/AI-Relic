---
id: "84"
title: "Galactic Map Rebuild: Lifetime Flight History, Binary RTE Engine & Career Cartography"
status: planned
target_version: "v1.9"
priority: p1
ai_connectivity: low
depends_on:
  - "[[39-galactic-map-and-multi-scale-navigation]]"
  - "[[46-commander-career-dashboard]]"
  - "[[57-geotagged-f10-gallery-planetary-pins]]"
  - "[[79-galactic-map-navigation-routes-and-journal-layers]]"
  - "[[domain-lexicon-and-thesaurus]]"
shipped_modules: []
tags: [plan, galaxy-map, webgl, astrometry, flight-history, performance, ux]
updated: 2026-12-29
---

> **Antigravity Prompt (Quick Start):**
> Implement Plan 84 (`plans/backlog/84-galactic-map-rebuild-lifetime-flight-history-and-rte-engine.md`). Rebuild AI-Relic's Galactic Map into a 60 FPS, `f64` Relative-to-Eye (`RTE`) **YTEC Living Astrometric Atlas** driven by a strict 5-tier Star Ontology (Astrometric Anchors, YTEC Sovereign Territory, Local Personal Chart, Opt-In Shared YTEC Atlas with `Transit / FSS / DSS / Sovereign` Survey Depth + `First Charted By` attribution, and Ephemeral Overlays). Use raw binary Tauri IPC buffers, dual-tier WebGL2 shaders, sub-millisecond KD-tree picking, multi-source inbound flight history importers, 42 canonical Galactic Regions, an Epoch Scrubber, a Personal System Dossier, and a clean **icon-first viewport layout** (36 px left vertical icon rail + bottom-right icon camera cluster, zero floating text-button clutter). Keep personal chronological jump trails strictly local, leave a clean layer hook for a future Squadron Events / pre-plotted Expedition Tracks system (out of scope here), preserve HIP 88323 (`560182888811`) as Primary Home, zero outbound public telemetry, zero hallucinated stars, and `<GalaxyMapCard />` compatibility. Follow `plans/research/real-world/domain-lexicon-and-thesaurus.md` for copy. Confirm Open Decisions D1–D3 before writing importers or Supabase migrations.

# Plan 84: Galactic Map Rebuild — Lifetime Flight History, Binary RTE Engine & Career Cartography

> **Status:** Planned (`v1.9`)
> **Depends on:** [[39-galactic-map-and-multi-scale-navigation]], [[46-commander-career-dashboard]], [[57-geotagged-f10-gallery-planetary-pins]], [[79-galactic-map-navigation-routes-and-journal-layers]], [[domain-lexicon-and-thesaurus]]
> **Goal:** Rebuild the Galactic Map from a ~140-system Bubble viewer into a 60 FPS lifetime Milky Way cartography engine that ingests multi-year flight history from local and archived/external sources (15,000+ stars, 65,000 LY span) while staying lightweight alongside Elite Dangerous on 16 GB RAM.

---

## 1. Current Codebase Gap & Non-Goals

### Current Gap
- **Storage ceiling (`src-tauri/src/db/galaxy_journal.rs`):** `recent_jumps` hard-prunes at `LIMIT 250` rows. `visited_systems` only reads `Journal.*.log` on the current Windows install (~150 systems locally vs. 15,031+ lifetime systems in the Commander Career Dashboard) and has no provenance tracking, multi-source deduplication, coordinate hydration queue, or expedition segmentation.
- **IPC & Memory ceiling:** Transferring 15,000+ systems and 30,000+ jumps as JSON pushes 15 to 25 MB of text through `JSON.parse()` on every mount/refresh, freezing the WebView2 UI thread and thrashing GC.
- **Renderer & Precision ceiling (`src/lib/galaxy/galaxyScene.ts`):** Uses a single fixed centroid (`f32` jitter when zooming into a 5 LY HIP 88323 cluster while stars exist 25,000+ LY away at Colonia/Sagittarius A*/Beagle Point), builds per-star `InstancedMesh` spheres + vertical drop-stems + mesh raycasting over all nodes, and lacks multi-scale Galactic Region framing, timeline scrubbing, or per-star personal history dossiers.

### Non-Goals
- Never synthesize, procedurally hallucinate, or invent stars outside verified journal/imported/Spansh/EDSM astrometry.
- Never transmit any local journals, builds, carrier cargo, flight tracks, or notes outbound to EDSM, Inara, EDDN, or Raven Colonial (all historical imports are strictly one-way inbound / read-only).
- Never build a full Squadron Events / Distant Worlds-style pre-plotted group expedition scheduler inside Plan 84 — that is a dedicated future plan. Plan 84 only exposes a clean read-only `GalacticLayer` hook so pre-plotted group expedition waypoints can mount later with zero engine churn.
- Keep exact personal chronological jump trails, timestamps, and private Field Notes 100% local on-device; only opt-in **charted star footprints + Survey Depth + First Charted By attribution** sync to the private YTEC Atlas (`0013` stays on hold; any new YTEC Atlas Supabase migration is held until explicitly approved).

---

## 1.5 Intentional Star Ontology & YTEC Living Astrometric Atlas

Instead of dumping a generic public galaxy catalog onto the screen, the Milky Way begins as an **uncharted sky** and illuminates organically as YKE Technologies explores, surveys, and colonizes. Every rendered star belongs to one of five strict real-data tiers:

| Tier | Scope | Visibility & Sync | Visual Encoding |
|---|---|---|---|
| **Tier 0: Astrometric Reference Anchors** | Sol `(0,0,0)`, Sagittarius A* `(25.2, -20.9, 25899.9)`, optional landmark waypoints (HIP 88323, California Nebula, Colonia, Beagle Point) + faint 42 Galactic Region wireframes | Static local reference (toggleable) | Subtle calibration crosshairs & region borders; zero fake stars |
| **Tier 1: YTEC Sovereign & Overseen Territory** | `managed_systems` + `ytec_territory` (~140–430 systems controlled/overseen by YTEC & XPA) | Existing YTEC workspace sync | Tactical foreground `InstancedMesh` beacons + 15 LY colony bridges |
| **Tier 2: Personal Charted Frontier** | Every star personally visited (`local_journal` + imported pre-reinstall history) | **100% local SQLite** (private by default) | GPU star cloud + chronological Flight Track + Epoch Scrubber |
| **Tier 3: Shared YTEC Living Atlas (Survey Frontier)** | Union of opted-in YTEC commanders' explored systems (`system_address`, `name`, `x/y/z`, `star_class`, `region_id`, `survey_depth`, `first_charted_by`, `charted_by_count`) | **Opt-in** private YTEC Supabase sync (paused in Local-Only Mode; exact personal jump trails never uploaded) | Encodes **Survey Depth**: `Transit` (faint pinpoint) → `FSS Surveyed` (crisp core) → `DSS Mapped / Footfall` (bright halo) → `Sovereign` (full beacon); per-region **Charted Frontier** progress counters |
| **Tier 4: Ephemeral Operational Overlays** | Plotted `NavRoute.json` hops, scheduled carrier jump arcs, 15 LY Colony Reach candidates, mission destinations, parked assets, live squadron beacons, plus future `expedition-waypoints` layer hook | Toggleable per-session overlays | Never pollutes the permanent YTEC Atlas |

**Chart Scope Switcher (3 Modes):**
- **Territory Only:** Clean operational Bubble/empire view.
- **My Chart:** Personal lifetime footprint + chronological flight track.
- **YTEC Atlas:** Living collaborative frontier illuminated by all opted-in YTEC commanders.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home and default tactical anchor
- [ ] Zero outbound public telemetry (strictly one-way inbound file import and opt-in read-only coordinate/log pulls; paused in Local-Only Mode)
- [ ] Preserves `f64` coordinates end-to-end with GPU Relative-to-Eye (`RTE`) Double-Single Floating Origin (zero `f32` jitter across 100,000 LY)
- [ ] No secrets, EDSM API keys, or personal paths committed (API keys stored in Windows Credential Manager only)
- [ ] Local Nadir AI Core remains opt-in and OFF by default
- [ ] 16 GB RAM / Elite-concurrent discipline: `< 2 ms` binary load, 0% idle GPU/CPU when static, background coordinate hydration throttled while `EliteDangerous64.exe` is running
- [ ] Uses grounded astronomy, systems, and FinTech vocabulary from [[domain-lexicon-and-thesaurus]]

---

## 3. Back-End & Rendering Performance Architecture

### 3.1 Binary IPC Buffers Instead of JSON (`< 2 ms` Load for 15,000+ Stars)
Use Tauri 2 raw binary responses (`tauri::ipc::Response::new(Vec<u8>)` -> `ArrayBuffer`) for the Galactic Map dataset:
- **Packed Star Cloud (`32 bytes/star`):** `x, y, z` (`f64` or `posHi/posLo` pairs), `visitCount` (`u16`), `firstEpoch` (`u32`), `lastEpoch` (`u32`), `flags` (`u16` bitmask: `local_journal`, `archived_journal`, `edsm`, `inara`, `visited_cache`, `first_discovered`, `squadron`, `carrier_present`, `mission_target`, `has_screenshot`, `has_note`), `regionId` (`u8`), `starClass` (`u8`). 15,031 stars = **~480 KB**, bound directly into typed arrays and WebGL `BufferAttribute`s with zero `JSON.parse()`.
- **Packed Flight Track (`20 bytes/jump`):** `fromIdx` (`u32`), `toIdx` (`u32`), `epoch` (`u32`), `jumpDist` (`f32`), `shipId` (`u16`), `flags` (`u16`: standard FSD, neutron/WD supercharge, Fleet Carrier 500 LY hop). 30,000 jumps = **~600 KB**.
- **Lazy Dossier & Compact Search Index:** Full system metadata (names, factions, visits, ships, F10 screenshots, missions, mining yields, incidents, field notes) loads on demand via O(1) SQLite primary-key lookup (`get_galaxy_system_dossier(systemAddress)`), while omnibox search uses a compact packed string table or Rust FTS/prefix query.

### 3.2 Shader-Level Double-Single (`RTE`) Floating Origin Across 65,000 LY
Keep canonical coordinates in `Float64Array` in TypeScript. Upload each star's position once as two `Float32Array` attributes (`aPosHi = Math.fround(p)`, `aPosLo = p - aPosHi`) and pass camera/origin coordinates as `uCameraHi` and `uCameraLo` uniforms every frame:
```glsl
vec3 difHi = aPosHi - uCameraHi;
vec3 difLo = aPosLo - uCameraLo;
vec3 relPos = difHi + difLo;
```
Delivers ~48-bit effective precision across the entire 100,000 LY Milky Way with **zero buffer re-uploads** as the user flies seamlessly from Sagittarius A* down to a 2 LY cluster around HIP 88323.

### 3.3 Dual-Tier GPU Pipeline (2 Draw Calls for Full Career)
- **Background Career Tier (`THREE.Points` + `THREE.LineSegments`):**
  - Custom GLSL star shader draws razor-sharp analytic blackbody disks with distance-attenuated size (no blurry sprites), GPU time-window filtering (`uMinEpoch`, `uMaxEpoch`), and semantic lens coloring (`Thermal Density`, `Chronology`, `Provenance`).
  - Custom GLSL flight-track shader renders 50,000+ historical jump segments in one draw call with epoch-based timeline clipping, a glowing playback cursor pulse, and visual differentiation between standard FSD hops, neutron supercharges, and 500 LY carrier arcs.
- **Tactical Foreground Tier (`InstancedMesh`):**
  - Renders Squadron controlled systems, 15 LY Trailblazers bridges, formal plotted routes, carrier jump arcs, active mission targets, and live squadron pilot beacons.
  - Smoothly fades vertical drop-stems out past regional zoom (`> 2,500 LY`) so Milky Way views stay clean and legible.

### 3.4 Sub-Millisecond Spatial Picking & SQLite Spatial Indexing
- **Client Picking (`< 0.1 ms`):** Replace Three.js mesh raycasting over thousands of spheres with a flat typed-array 3D spatial grid / KD-tree over the `Float64Array` positions for instant hover picking and radius queries (`"visited stars within 25 LY"`).
- **SQLite Spatial Index:** Add bounding-box / Morton index on `(x, y, z)` (or SQLite `rtree`) in Rust for `< 1 ms` viewport and neighborhood queries.

### 3.5 Multi-Source Historical Ingest, Provenance & Hydration Queue
- **Unbounded SQLite Ledger (`src-tauri/src/db/flight_history.rs`):**
  - `flight_history_jumps`: `(id, timestamp_utc, system_address, system_name, x, y, z, jump_dist_ly, fuel_used, ship_type, boost_used, is_carrier_jump, first_discovered, source, source_priority)` with idempotent deduplication (`UNIQUE` / fuzzy timestamp+system merge).
  - `flight_expeditions`: Auto-segmented trips via spatiotemporal clustering (time gaps `> 14 days` or radial excursions `> 1,000 LY` from Bubble/HIP 88323) with user-editable local titles and notes.
  - `system_field_notes`: Private local markdown notes + custom tags per `system_address`.
  - `coord_hydration_queue`: Resumable, rate-limited background lookup queue for imports missing `x/y/z` (e.g., Inara exports or `VisitedStarsCache.dat`): resolves local DB first, then polite read-only Spansh/EDSM batch lookups (paused in Local-Only Mode and throttled while Elite is running).
- **Provenance Priority Rank:** `local_journal > archived_journal > eddiscovery > edsm > inara > visited_stars_cache` — richer records are never overwritten by sparser exports.
- **Supported Inbound Importers (Zero Outbound Uploads):**
  1. **Archived `Journal.*.log` Folder Import** (old OS drive / backup folder / USB) — richest metadata (ships, jumps, scans, first discoveries, touchdowns, carrier jumps).
  2. **EDSM Flight Log Import** (offline JSON/CSV export file, plus optional read-only `api-logs-v1/get-logs` pull with API key stored in Windows Credential Manager).
  3. **EDDiscovery / EDMC Export Import** (`EDDUser.sqlite` read-only copy or CSV flight log).
  4. **Inara Travel Log Export Import** (downloaded CSV/JSON account export).
  5. **Frontier `VisitedStarsCache.dat` / `ImportStars.txt`** (visited system hash set + background coordinate hydration).

---

## 4. Front-End UX, Cartography & Intimate Flight History

### 4.1 True Multi-Scale Milky Way Framing (Zero Fake Stars)
- **Galactic Reference Layer:** Subtle polar grid anchored on Sagittarius A* `(25.2, -20.9, 25899.9)` and Sol `(0, 0, 0)`, vector outlines and monospace labels for Elite's **42 canonical Galactic Regions** (*Inner Orion Spur*, *Formidine Rift*, *Odin's Hold*, *The Abyss*, etc.), and navigation landmark pins (Sol, HIP 88323, California Nebula, Colonia, Sagittarius A*, Beagle Point).
- **Four-Regime Adaptive LOD:**
  - **Galactic (`> 2,500 LY`):** Full career footprint, flight tracks, 42 regions, zero drop-stems.
  - **Regional (`200–2,500 LY`):** Empire clusters, 15 LY colony corridors, major expedition trunks.
  - **Bubble Tactical (`40–200 LY`):** Drop-stems, active route, mission targets, parked assets, live squadron beacons.
  - **Local Sector (`< 40 LY`):** Screen-space de-collided micro-labels, station/economy badges, 1-click drill-down into 3D System Map.

### 4.2 Career Flight Recorder (`Epoch Scrubber` & `Expedition Playback`)
- Collapsible bottom **Epoch Scrubber** with a monthly jump-cadence sparkline histogram spanning the commander's entire career.
- Dual range handles to isolate any era (e.g., *2021 Deep-Space Expedition* vs. *3312 HIP 88323 Colonization*).
- **Expedition Playback (`Play / Pause / 1x–20x`):** Animates the career flight track jump-by-jump across the Milky Way with live UTC date, active ship, jump count, and cumulative LY counter.
- **Career Milestones & Expeditions Panel:** One-click camera glides to *Apogalacticon / Farthest Star from Sol*, *Perigalacticon / Closest to Sag A**, *Most Visited Hubs*, *California Nebula Provenance*, and every auto-segmented expedition.

### 4.3 Personal System Dossier ("Intimate History" Per Star)
Clicking any star in the 15,000+ catalogue opens a rich **System Dossier** compiled strictly from local SQLite:
- **Visit Provenance:** First visit, last visit, total visits, source badges, and every ship flown into that system.
- **Geotagged F10 Screenshots:** Inline thumbnails from `planet_captures` and Squadron Gallery captured in that system.
- **Cross-Linked Local Events:** Completed missions, mining yields, cockpit incidents (hull damage, interdictions, deaths), first discoveries, and private local **Field Notes** + custom bookmark tags.

### 4.4 Icon-First Viewport Ergonomics, Navigation & Semantic Lenses
Replace the current double row of wide floating text buttons (`[TOP-DOWN] [COLONY] [ALL] [MY SHIP] [CENTER ON CLICK] [LAYERS] [RULER]`) with a clean, edge-docked **iconized spatial instrument layout** that leaves almost the entire viewport unobstructed for the 3D starfield:
- **Left Vertical Icon Rail (`36 px` wide, docked inside left canvas edge, `16 px` stroke icons with dark monospace hover tooltips + shortcut badges):**
  - *Chart Scope (3 icons):* `Shield` (Territory Only) · `Compass` (My Chart) · `Globe` (YTEC Atlas).
  - *Hairline divider*
  - *Tools (5 icons):* `Search` (Omnibox `/`) · `Layers` (Lenses & Overlays popover with active-count dot) · `Ruler` (Astrometric Baseline `R`) · `History` (Epoch Scrubber `T`) · `Upload` (Flight History Importer & Atlas Sync).
- **Bottom-Right Compact Camera Cluster (icon-only horizontal strip):**
  - `Crosshair` (Center on Click toggle, glowing Fusion Blue when armed) · `LayoutGrid` (Top-Down orthographic lock) · `Navigation` (My Ship) · `Home` (HIP 88323) · `Maximize2` (Fit Charted Extent) · `Plus` / `Minus` (Zoom step).
- **Minimal Top Bar:** Only the compact `MapScaleBreadcrumb` on the left and a single `PanelRight` icon toggle on the far right to expand/collapse the **System Dossier / Directory / Route / Frontier** rail.
- **In-Map Omnibox (`Ctrl+F` or `/`):** Instant fuzzy search across all 15,000+ visited/YTEC-charted systems, 140 squadron systems, 42 galactic regions, carriers, ships, and bookmarks with keyboard arrow preview glide.
- **Scale-Adaptive `WASD` + `Q/E` Free-Flight:** Smooth camera pan/fly speed proportional to camera distance, paired with 2D screen-space grid label de-collision so dense hubs never overlap text.
- **Unified Lens Bar (inside `Layers` popover):** `Tactical`, `Survey Depth` (`Transit / FSS / DSS / Sovereign`), `Thermal Density` (blackbody Crimson-to-Fusion-Blue visit heatmap), `Chronology` (colored by career era), `Economy`, `Factions`, and `Powerplay`.
- **`<GalaxyMapCard />` Reuse:** Embeddable cards (Dashboard, Missions, Factions, Trade Macro, plus a new **Career Footprint** card on Profile) reuse the lightweight binary RTE renderer without regressions.

---

## 5. Phased Milestones & Acceptance Tests

### Stage 1: Binary RTE Engine, Multi-Source Ingest & Milky Way Framing
| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M84.1** | Unbounded `flight_history_jumps` + `system_field_notes` + `coord_hydration_queue` schema, provenance-ranked deduplication, and binary Tauri IPC packers (`get_galaxy_binary_cloud`, `get_galaxy_binary_jumps`). | Rust unit tests verify idempotent merge across overlapping sources (`local_journal` beats `edsm`), exact binary byte layout, and `< 5 ms` pack time for 20,000 synthetic stars + 40,000 jumps. |
| **M84.2** | Multi-source inbound importers (Archived `Journal.*.log` directory, EDSM export/read-only API, EDDiscovery/Inara CSV/JSON, `VisitedStarsCache.dat`) + resumable rate-limited coordinate hydration queue (Local-Only + Elite-aware). | Rust unit tests verify each parser fixture, Local-Only hard block, zero outbound writes, and clean resumability across restarts. |
| **M84.3** | Dual-tier WebGL2 engine rebuild (`galaxyRteScene.ts`): Double-Single `RTE` vertex shaders (`THREE.Points` star cloud + `THREE.LineSegments` flight tracks), Tactical `InstancedMesh` foreground, 42 Galactic Regions vector overlay, adaptive LOD drop-stem fade, flat spatial KD-tree picking, screen-space label de-collision, and `WASD/QE` free-flight. | Vitest unit tests verify `RTE` hi+lo precision at `(25, -20, 25900)` LY, KD-tree picking `< 1 ms` on 20,000 stars, WebGL context-loss recovery (Plan 73), and `<GalaxyMapCard />` compatibility. Live Control Bridge sweep confirms 0 overflow and clean renders at Galactic, Regional, and Bubble zoom. |

### Stage 2: Career Flight Recorder, Auto-Expeditions & Personal System Dossier
| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M84.4** | Collapsible **Epoch Scrubber** with monthly jump-cadence sparkline, GPU `uMinEpoch`/`uMaxEpoch` timeline filtering, **Expedition Playback**, and auto-segmented `flight_expeditions` in Rust with local renaming. | Rust clustering tests verify expedition segmentation on multi-year synthetic tracks; Vitest verifies playback state machine and zero-rebuild uniform updates. |
| **M84.5** | **Personal System Dossier** (`get_galaxy_system_dossier`) joining visits, ships flown, geotagged F10 screenshots, missions, mining, cockpit incidents, and editable local **Field Notes** + tags; **In-Map Omnibox** (`Ctrl+F` / `/`) across 15,000+ stars and 42 regions. | Rust dossier join tests + Vitest omnibox fuzzy ranking tests; live Control Bridge verification on HIP 88323 and deep-space historical systems. |
| **M84.6** | **Shared YTEC Living Atlas** opt-in sync (local-only safe, held Supabase migration for `squadron_charted_systems` with `survey_depth` + `first_charted_by` + per-region Charted Frontier progress), **Career Footprint** `<GalaxyMapCard />` preset on Profile Career Dashboard, semantic Lens switcher, clean `expedition-waypoints` future layer hook, full visual audit, and review doc `plans/review/84-review.md`. | Rust opt-in sync + Local-Only block tests, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, Plan 74 token audit, and live Control Bridge visual pass across Galactic, Regional, and Bubble zoom. |

---

## 6. Open Decisions (Confirm Before Implementing Importers / Shared Sync)

- **D1 (Historical Data Sources):** Which pre-reinstall sources does Dylan have on hand to prioritize first in M84.2? (Old `Journal.*.log` backups, EDSM export or read-only API key, EDDiscovery SQLite/CSV, Inara export, `VisitedStarsCache.dat`).
- **D2 (Stage Split):** Ship Stage 1 (Binary RTE Engine + Icon-First Viewport + Importers + 42 Regions + Survey Depth/Thermal Lenses) first and verify live with real 15,000-star history before layering Stage 2 (Epoch Scrubber + Personal System Dossier + Opt-In Shared YTEC Atlas sync), or implement both back-to-back?
- **D3 (Shared YTEC Atlas Rollout):** Confirmed: keep personal jump trails strictly local and defer pre-plotted group Expedition Tracks to a future **Squadron Events** plan. Confirm when ready to apply the opt-in `squadron_charted_systems` Supabase migration (`0014`, keeping `0013` on hold) vs. shipping Stage 1 local-first first.

---

## 7. Risks & Edge Cases

- **WebGL2 / Angle Vertex Attribute Precision on Windows WebView2:** Always test `RTE` `hi + lo` math with `highp float` explicitly declared and guard against GLSL compiler algebraic simplification (`(aPosHi - uCameraHi) + (aPosLo - uCameraLo)`).
- **16 GB RAM Budget:** Keep binary buffers typed and pooled (`~1.1 MB` total for 15k stars + 30k jumps); never duplicate 15,000 JS objects in Zustand state (`appStore.ts` holds only lightweight handles/metadata, never the raw star array).
- **Legacy `recent_jumps` / `visited_systems` Compatibility:** Keep existing `get_galaxy_journal_context` consumers (such as `lookup_system_coords_by_name` in Trade/Sourcing) reading cleanly from the upgraded tables so zero downstream tabs regress.
- **Coordinate Mismatches Across Sources:** External exports occasionally hold slightly rounded coordinates or renamed procedural systems; always prefer `local_journal` / `archived_journal` `StarPos` and `SystemAddress` over external CSVs.

---

> **Detailed Follow-Up Antigravity Prompt (Execution Spec):**
> Read `plans/backlog/84-galactic-map-rebuild-lifetime-flight-history-and-rte-engine.md`, `plans/research/real-world/domain-lexicon-and-thesaurus.md`, `src-tauri/src/db/galaxy_journal.rs`, `src/lib/galaxy/galaxyScene.ts`, and `src/components/galaxy/GalacticMapView.tsx`. Confirm Open Decisions D1–D3 with the user first. Then implement Stage 1 (`M84.1`–`M84.3`):
> 1. Add unbounded `flight_history_jumps`, `flight_expeditions`, `system_field_notes`, and `coord_hydration_queue` tables in `src-tauri/src/db/flight_history.rs` with provenance-ranked deduplication and binary Tauri IPC packers (`tauri::ipc::Response`) for the star cloud and jump track.
> 2. Implement the prioritized strictly-inbound historical importers (zero outbound telemetry; EDSM API key in Windows Credential Manager only; Local-Only and Elite-running guards on background hydration).
> 3. Rebuild the Galactic Map Three.js engine with Double-Single `RTE` floating-origin GLSL shaders (`THREE.Points` + `THREE.LineSegments`), Tactical `InstancedMesh` foreground with zoom-adaptive drop-stem fade, 42 canonical Galactic Regions vector overlay, flat typed-array KD-tree picking (`< 1 ms`), screen-space label de-collision, and scale-adaptive `WASD/QE` free-flight while preserving `<GalaxyMapCard />` and Plan 73 WebGL context-loss recovery.
> 4. Follow with Stage 2 (`M84.4`–`M84.6`): Epoch Scrubber + Expedition Playback, auto-segmented expeditions, Personal System Dossier (visits, ships, F10 screenshots, missions, mining, incidents, private field notes), In-Map Omnibox (`Ctrl+F` / `/`), and Profile Career Footprint card.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, `cargo check --all-targets --jobs 4`, `cargo test --jobs 4` (respecting the Elite-running RAM rule), Plan 74 token compliance, and live `scripts/relic-ctl.ps1` visual verification before writing `plans/review/84-review.md` and promoting to `plans/completed/`.
