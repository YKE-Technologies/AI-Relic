---
id: "24"
title: "Code Audit Track B: Multi-System Isolation, Hydration/Region Cloud Sync & 3D/Map Hardening"
status: done
target_version: "v1.5.2"
priority: p1
ai_connectivity: high
depends_on:
  - "[[23-audit-p0-e2ee-sync-and-runtime-crashes]]"
shipped_modules:
  - src-tauri/src/db/mod.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/sourcing/system_assets.rs
  - src-tauri/src/sourcing/regions.rs
  - src-tauri/src/sourcing/market_query.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/journal/status.rs
  - src-tauri/src/journal/screenshots.rs
  - src/lib/types.ts
  - src/lib/orbital/kinematics.ts
  - src/lib/orbital/planetTextureStore.ts
  - src/lib/notifications/events.ts
  - src/lib/notifications/__tests__/events.test.ts
  - src/components/planetary/PlanetaryMapView.tsx
  - src/components/dashboard/DashboardPage.tsx
  - src/components/carriers/CarrierStagingPage.tsx
  - src/components/construction/PlanningTab.tsx
  - src/components/relic/RelicChatPage.tsx
  - src/components/map3d/Cartographic3DView.tsx
  - src/store/appStore.ts
  - src/components/status/GalacticRegionsPanel.tsx
tags: [plan, audit, multi-system, regions, map3d, planetary, territory, bugfix]
updated: 2026-12-27
---

# Plan 24: Code Audit Track B — Multi-System Isolation, Hydration/Region Cloud Sync & 3D/Map Hardening

> **Status:** Done (`v1.5.2`, verified 2026-12-27: `cargo clippy --all-targets -- -D warnings` 0 warnings, `49/49` Rust tests, `63/63` Vitest tests, `tsc && vite build` green)
> **Depends on:** [[23-audit-p0-e2ee-sync-and-runtime-crashes]]
> **Goal:** Close every remaining multi-system isolation leak, hydration/region cloud-sync gap, 15 LY clustering edge case, and 3D/Planetary/Region Map lifecycle bug uncovered across Plans 19–22 in the 2026-12-27 code audit.

---

## 1. Delivered Fixes

- **M24.1 (Hydration Integrity & Full Region/System Cloud Sync):**
  - Stopped `merge_managed_systems_into_sqlite` from copying remote `hydrated: true` into colleagues' local SQLite caches (+ Rust unit test) and restricted startup backfill in `db/mod.rs` to `source IN ('baseline', 'spansh_dynamic')`; verified local `has_hydrated_system_bodies` before skipping lazy Spansh fetch.
  - Added `pull_colony_regions`, `merge_colony_regions_into_sqlite`, `push_colony_regions_batch`, `push_managed_systems_batch` (50-row PostgREST chunks), and `delete_remote_managed_system`; wired `colony_regions` & `pull_squadron_registry` into `sync_global_state`, pushed depots across all managed systems with each depot's true `system_address`, batch-pushed bulk imports for Architects, and made `remove_managed_system` async with remote Supabase delete.
  - Derived honest `control_status` (`controlled` / `presence` / `watched`) inside `ingest_spansh_system_dump_opts` instead of overwriting `"presence"` with `"controlled"`.
- **M24.2 (15 LY Clustering Preservation, Bulk Import & Market Sourcing):**
  - Updated `assign_spatial_regions` (`regions.rs` + anchor-shift unit test) to preserve majority Architect `is_custom = true` region IDs even when a higher-population anchor joins; deferred batch re-clustering to run once after `hydrate_region_systems`.
  - Added deterministic Spansh `sort`, `seen_addrs` deduplication, and full `count`-aware pagination in `import_all_controlled_systems`.
  - Passed active system `star_pos_ly` into single and multi-commodity Spansh searches in `market_query.rs`; replaced `.replace(' ', "%20")` with `url::Url::path_segments_mut` in `ardent_stations_url` (+ unit test for `+`, `#`, `'`, spaces).
- **M24.3 (Multi-System Telemetry, Planetary & App-Wide Isolation):**
  - Extended `PilotKinematicAnchor` and `PlanetCaptureRecord` with `system_address`, enabled live telemetry & F10 capture metadata across any registered managed colony in `status.rs` / `screenshots.rs` / `ytec_client.rs`, filtered all `status.rs` SQL queries by `system_address`, and fixed `load_system_snapshot` body-count fallback.
  - Guarded `diffSnapshotsForEvents` on `prev.systemAddress !== next.systemAddress` (+ Vitest test) and replaced hardcoded `"HIP 88323"` toast strings with `next.systemName`.
  - Scoped `PlanetaryMapView` pins, IndexedDB terrain textures (`textures_v2` with HIP 88323 legacy fallback), slot caps, live ship markers, and screenshot listeners by `systemAddress`; scoped `PlanningTab` T2/T3 bank offsets per `systemAddress`; updated `DashboardPage`, `CarrierStagingPage`, and `RelicChatPage` to use active `systemName`, reset `CarrierStagingPage` transit selectors on system switch, and fixed the `loadout_plan` collapse toggle.
- **M24.4 (3D WebGL Lifecycle, Async Switch Race Guards & Region Map UX):**
  - Keyed `Cartographic3DView` `bodiesTopologyKey` on `systemAddress`, moved `velocityNormMap` to a ref (eliminating WebGL teardown on snapshot refreshes), cleared canvas/labels on 0-body systems and cleanup, read `bodiesRef.current` in `animate()`, and gated HIP 88323 Body #2 mass/styling & pilot chevrons by active system.
  - Added monotonic request sequence guards in both `appStore.ts` (`switchManagedSystem` returning `Promise<boolean>`, resetting `followingOwnShip: false`) and Rust (`ACTIVE_SYSTEM_SWITCH_SEQ` in `set_active_system`).
  - Added a `> 5px` drag-suppression threshold and native `{ passive: false }` `wheel` listener to `GalacticRegionsPanel.tsx`.

---

## 2. Verification Gate Record

| Gate | Command | Result |
|---|---|---|
| Rust Clippy | `cargo clippy --manifest-path src-tauri\Cargo.toml --all-targets -- -D warnings` | Passed (0 warnings) |
| Rust Tests | `cargo test --manifest-path src-tauri\Cargo.toml --quiet` | Passed (`49/49`) |
| Frontend Tests | `npm.cmd run test` | Passed (`63/63`, 15 files) |
| Production Build | `npm.cmd run build` (`tsc && vite build`) | Passed (0 errors) |
