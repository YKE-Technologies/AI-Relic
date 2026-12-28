---
id: "19"
title: "Dynamic Multi-System Intake, TitleBar Switcher & HIP 88536 Journal Ingestion"
status: done
target_version: "v1.3"
priority: p0
ai_connectivity: core
depends_on:
  - "[[18-squadron-factions-and-dynamic-systems]]"
shipped_modules:
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/bgs.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/sourcing/system_assets.rs
  - src-tauri/src/journal/parser.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/lib.rs
  - src/lib/types.ts
  - src/lib/ipc.ts
  - src/store/appStore.ts
  - src/components/shell/TitleBar.tsx
  - src/components/status/DynamicSystemProbeDrawer.tsx
  - src/components/construction/PlanningTab.tsx
  - src/components/map3d/BodyInspector.tsx
tags: [plan, multi-system, dynamic-intake, hip88536, parser, sqlite]
updated: 2026-12-27
---

# Plan 19: Dynamic Multi-System Intake, TitleBar Switcher & HIP 88536 Journal Ingestion

> **Status:** Done (`v1.3` — Stage 2 of [[18-squadron-factions-and-dynamic-systems]], verified 2026-12-27: `40/40` Rust tests, `54/54` Vitest, `tsc && vite build` green)
> **Depends on:** [[18-squadron-factions-and-dynamic-systems]] (Stage 1 Done)
> **Goal:** Promote any probed star system (field-tested with **`HIP 88536`**, colonized by **Xenological Protection Agency**) from a read-only probe into a full, switchable managed colony with dynamically ingested Keplerian bodies, live journal tracking, and isolated per-system Trailblazers planning.

---

## 1. Delivered Scope

- **Local SQLite (`src-tauri/src/db/mod.rs`, `types.rs`, `bgs.rs`):**
  - Added `managed_systems` table seeded with Primary Home `HIP 88323` (`560182888811`, `is_home = 1`).
  - Added transactional idempotent `ensure_multi_system_schema(conn)` migrating `system_bodies`, `system_signals`, `surface_pois`, and `system_bgs_snapshots` to composite `PRIMARY KEY (system_address, ...)` and adding indexed `system_address` columns to `system_stations`, `active_depots`, and `construction_plans` (preserving 100% of existing HIP 88323 rows).
- **Dynamic Spansh Intake (`src-tauri/src/sourcing/system_assets.rs`, `commands.rs`):**
  - Shipped `ingest_spansh_system_dump` with full SI `f64` orbital normalization, Barycentre parent reconstruction (including synthesizing omitted barycentres so the scene-graph tree stays closed), Ardent station overlay, and initial BGS seeding with zero static baseline JSON.
  - Added `list_managed_systems`, `set_active_system`, `adopt_managed_system`, and `remove_managed_system` IPC commands.
- **Generalized Journal Watcher (`src-tauri/src/journal/parser.rs`):**
  - Replaced `is_hip_88323()` with `resolve_managed_system_address()` so `Scan`, `SAASignalsFound`, `FSSSignalDiscovered`, `Docked`, `Location`/`FSDJump`, `ApproachSettlement`, `ColonisationConstructionDepot`, and `ColonisationContribution` ingest cleanly into any adopted system's isolated slice.
- **Frontend Switcher & Guards (`TitleBar.tsx`, `DynamicSystemProbeDrawer.tsx`, `PlanningTab.tsx`, `BodyInspector.tsx`, `appStore.ts`):**
  - Upgraded the TitleBar system badge into a searchable **Managed System Switcher** dropdown (`HIP 88323 ★` <-> adopted colonies).
  - Added 1-click **"Adopt into Workspace"** / **"Switch to System"** flow inside `DynamicSystemProbeDrawer`.
  - Guarded HIP 88323-specific panels (`MasterBlueprintPanel`, `TrailblazerSlotsPanel`, `System Identity // HIP 88323` dossier) to `systemAddress === 560182888811` and generalized `PlanningTab` body grouping dynamically.

---

## 2. Verification Gate (Passed 2026-12-27)

- `cargo test --manifest-path src-tauri\Cargo.toml`: **40/40 passed** (including `dynamically_ingests_multi_star_barycentre_system_without_static_baseline` and `ingests_adopted_second_system_isolated_from_hip_88323`).
- `npm.cmd run test`: **54/54 passed**.
- `npm.cmd run build`: `tsc && vite build` clean with zero errors.
