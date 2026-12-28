---
id: "22"
title: "Bulk YTEC Controlled-Systems Import, 15 LY Spatial Regions & Galactic Region Map"
status: done
target_version: "v1.5"
priority: p0
ai_connectivity: core
depends_on:
  - "[[21-dynamic-system-3d-barycentre-and-astrometry-hardening]]"
shipped_modules:
  - supabase/migrations/0011_colony_regions.sql
  - src-tauri/src/sourcing/regions.rs
  - src-tauri/src/sourcing/mod.rs
  - src-tauri/src/sourcing/system_assets.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/journal/parser.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/lib.rs
  - src/lib/types.ts
  - src/lib/ipc.ts
  - src/components/status/GalacticRegionsPanel.tsx
  - src/components/shell/TitleBar.tsx
  - src/components/social/SquadronPage.tsx
tags: [plan, multi-system, regions, galaxy-map, territory, squadron]
updated: 2026-12-27
---

# Plan 22: Bulk YTEC Controlled-Systems Import, 15 LY Spatial Regions & Galactic Region Map

> **Status:** Done (`v1.5`, verified 2026-12-27: `44/44` Rust tests, `59/59` Vitest tests, `tsc && vite build` green)
> **Depends on:** [[21-dynamic-system-3d-barycentre-and-astrometry-hardening]]
> **Goal:** Import ALL star systems controlled by YKE Technologies and its overseen minor factions (~139+ systems), automatically organize them into meaningful **15 LY Trailblazers/BGS Spatial Regions** (with Architect-editable Region names, colors, and notes), render an interactive **Galactic Region Map**, and upgrade the TitleBar & Squadron navigation from a flat list into a true regional command structure.

---

## 1. Current Codebase Gap & Real Geography

- **Problem Solved:** Systems previously had to be probed and adopted one by one, and the TitleBar dropdown listed adopted systems as a single flat list. Live Spansh data shows YKE Technologies (137) + Xenological Protection Agency (2) already control **139 star systems** spanning ~300 LY across distinct clusters.
- **Natural 15 LY Region Structure:** Connected-component spatial clustering at `<= 15.0 LY` (matching Elite Dangerous' exact Trailblazers colonisation bridge range) cleanly separates YTEC's empire into organic operational theatres:
  - **HIP 88323 Frontier** (~49 systems, anchored by `HIP 88323`, `HIP 88536`, `Col 285 Sector QM-W b17-1` 3.22B, `WL-K c9-11` 107M)
  - **YTEC Heartland** (~55 systems, centered ~199 LY away around `Col 285 Sector YC-E b14-2` 1.66B, `JD-Q c6-9` 641M, `74 Ursae Majoris` 276M)
  - **Sub-Clusters & Bridges** (`HIP 62072` 281M, `HIP 61274 / 61044`, `Col 359 Sector Bridge`, `RZ-N / Mech`, `HIP 59937`, plus distant enclaves like `EC-R b6-0` at 298 LY grouped cleanly into Outlying Enclaves).

---

## 2. Guardrails Verification

- [x] `HIP 88323` (`560182888811`) remains pinned as Primary Home and default boot anchor.
- [x] Two-tier hydration prevents Spansh HTTP 429 bans: bulk import registers all 139+ controlled systems in ~2 seconds via paginated `/api/systems/search`, while full Keplerian body dumps hydrate automatically on first system switch (or on-demand per Region with polite 350ms rate-limited pacing).
- [x] Zero outbound public telemetry; Supabase `0011_colony_regions.sql` enforces `is_approved_ytec_member()` / `is_ytec_architect()` RLS.

---

## 3. Delivered Architecture, Schema & UI Surface

- **Local SQLite (`src-tauri/src/db/mod.rs`, `types.rs`) & Supabase (`supabase/migrations/0011_colony_regions.sql`):**
  - Added `colony_regions` table (`id`, `name`, `color_hex`, `anchor_system_name`, `description`, `is_custom`, `sort_order`, `updated_at`) with idempotent SQLite migrations and Supabase RLS.
  - Extended `managed_systems` with `region_id`, `control_status`, `population`, `primary_economy`, and `hydrated`.
- **15 LY Spatial Region Clustering & Bulk Import (`src-tauri/src/sourcing/regions.rs`, `commands.rs`):**
  - Deterministic `assign_spatial_regions(systems, link_radius_ly = 15.0)` computing 3D connected components, anchoring names on home/highest-population systems, preserving custom Architect names/colors (`is_custom = true`), and grouping isolated 1–2 system outposts under `outlying-enclaves`.
  - `import_all_controlled_systems`: paginated read-only Spansh import across all active overseen `squadron_factions` (`controlling_minor_faction`), upserting into `managed_systems` and assigning 15 LY spatial regions.
  - `set_active_system` upgraded to `async` with automatic lazy on-demand Spansh+Ardent hydration when `!hydrated && !local_only`.
  - Added `refresh_active_system_astrometry`, `hydrate_region_systems`, and `update_colony_region`.
- **Galactic Region Map & Region-Grouped Navigation (`GalacticRegionsPanel.tsx`, `TitleBar.tsx`, `SquadronPage.tsx`):**
  - **Interactive Galactic Region Map:** pan/zoom SVG canvas (`Top-Down X-Z` / `Elevation X-Y`) with 15 LY Trailblazers bridge lines, shaded region halos, distance rings from `HIP 88323`, hover telemetry, and click-to-open-in-3D.
  - **Region Command Cards & Roster:** embedded in `Squadron` with per-region KPIs, inline Architect rename/color/notes editing, per-region **"Cache (N)"** pre-hydrator, and filterable system roster.
  - **Region-Grouped TitleBar System Switcher:** collapsible colored Region sections, active region badge, instant search across system/region/faction/economy, `3D` hydrated indicator, and 1-click **"Refresh"** astrometry button.

---

## 4. Verification Gate Record

| Milestone | Scope | Verification Result |
|---|---|---|
| **M22.1** | `colony_regions` schema + 15 LY spatial clustering (`regions.rs`) | Passed (`clusters_systems_into_15ly_regions_and_preserves_custom_names` + `44/44` `cargo test`). |
| **M22.2** | `import_all_controlled_systems` + lazy auto-hydration on switch | Passed (`44/44` Rust tests, `0011_colony_regions.sql` RLS verified). |
| **M22.3** | Interactive Galactic Region Map + Region-Grouped TitleBar Switcher | Passed (`59/59` Vitest tests, `tsc && vite build` clean in 3.48s). |
