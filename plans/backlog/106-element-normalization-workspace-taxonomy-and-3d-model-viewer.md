---
id: "106"
title: "Element Normalization, Local/Global Workspace Taxonomy & Transparent 3D Model Viewer"
status: planned
target_version: "v2.2"
priority: P1
ai_connectivity: none
depends_on:
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
  - "[[94-canonical-terminology-name-normalization-and-faction-hierarchy]]"
shipped_modules: []
tags: [plan, design-system, taxonomy, navigation, 3d-viewer, threejs, ux]
updated: "2027-01-01"
---

# Plan 106: Element Normalization, Workspace Taxonomy & Transparent 3D Model Viewer

> **Antigravity Prompt (Standalone):**
> Implement Plan 106 ([`plans/backlog/106-element-normalization-workspace-taxonomy-and-3d-model-viewer.md`](plans/backlog/106-element-normalization-workspace-taxonomy-and-3d-model-viewer.md)):
> 1. **Formal App Shell & Workspace Taxonomy:** Standardize the 4-level hierarchy (`NavRail -> Category -> Workspace [Local vs Global scope badge] -> Sub-tabs`), consolidate NavRail categories cleanly (`Maps`, `Trailblazers`, `Assets` [Ships, Modules, Carriers], `Economy` [Trade, Commodities, System Economy], `Operations` [Missions, Passengers, Mining, Engineering], `Squadron`, `Lore Archive`), and audit every workspace's element mix against Plan 91's 14-archetype Element Standard to eliminate card overuse.
> 2. **Reusable `<ModelViewer3D />` Element:** Build a transparent, windowless Three.js model viewer component (`alpha: true`, camera orbit/auto-rotate, PBR studio lighting matched to active cockpit theme, WebGL context-loss recovery, zero background canvas box) supporting `.glb`/`.gltf` ship, station, and artifact models across Hangar, Shipyards, Codex, and Dashboard.
> 3. **Verification:** Audit element density across every workspace, verify zero WebGL context leaks on tab switching, and run `npx.cmd tsc --noEmit` + `npx.cmd vitest run`.

> **Status:** Planned (v2.2)
> **Depends on:** [[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]], [[94-canonical-terminology-name-normalization-and-faction-hierarchy]]
> **Goal:** Establish a shared, disciplined vocabulary for every shell and content element (including Local vs. Global workspace ownership and category boundaries) before introducing a reusable transparent 3D Model Viewer element.

---

## 1. Taxonomy & Category Consolidation

### 1.1 Structural Hierarchy
- **Shell Frame:** `TitleBar (Header)` + `NavRail` + `Main Stage` + `Telemetry Footer`.
- **Category:** Top-level collapsible domain group in `NavRail`:
  - `Maps` (Galactic Map, 3D Map, 2D Orrery, Planetary)
  - `Trailblazers` (Planning, Hauling, Field Manual)
  - `Assets` (Hangar / Ships & Modules, Fleet Carriers — all player-ownable physical assets)
  - `Economy` (Trade Desk, Commodities, System Economy & Finance — all financial & market systems)
  - `Operations` (Missions, Passengers, Mining, Engineering — active flight activities)
  - `Squadron` (Comms, Gallery, Squadron, Roster, Profile)
  - `Lore Archive` (Timeline, Galactic Wiki, GalNet, Corporations, Codex, Beacons, Field Logs, NPC Registry)
- **Workspace Scope (`Local` vs. `Global`):** Explicitly classify every workspace's data ownership (`Local Journal`, `Shared Squadron`, or `Hybrid Local/Global`) so pilots immediately understand what syncs to Supabase vs. what stays private on disk.
- **Element Audit Matrix:** Retroactively catalog every workspace's sub-tabs and primary archetypes (Ledger Table, Split Reader, Portrait Gallery, Timeline Spine, Spatial Canvas, KPI Ribbon, Drawer, Inspector) and flag any view over-relying on generic bordered cards.

### 1.2 Transparent 3D Model Viewer (`src/components/ui/ModelViewer3D.tsx`)
Built strictly **after** Element Normalization so it behaves as a first-class reusable primitive:
- `WebGLRenderer({ alpha: true, antialias: true })` with `setClearColor(0x000000, 0)` so 3D ships/assets float seamlessly over any monochrome + additive cockpit surface with zero opaque box behind them.
- Theme-reactive rim light reading `--relic-accent-rgb`, interactive orbit/zoom with gentle idle rotation (disabled under `prefers-reduced-motion`), lazy `GLTFLoader` chunking, and strict `dispose()` on unmount so GPU memory stays bounded.

---

## 2. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M106.1 — Workspace Element Audit & Category Re-Org** | Produce full workspace-by-workspace element inventory, consolidate `Assets` / `Economy` / `Operations` categories, and add Local/Global workspace scope metadata. | `controlBridge.test.ts` + `NavRail` tests updated; zero broken routes. |
| **M106.2 — Transparent `<ModelViewer3D />` Primitive** | Implement `ModelViewer3D.tsx` + asset loader manifest + fallback wireframe/silhouette when a model asset is absent, mounted in Hangar & Codex. | WebGL context recovery & unmount disposal unit tests; `tsc` + `vitest` green. |

---

## 3. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md), Plan 91, and [`plans/backlog/106-element-normalization-workspace-taxonomy-and-3d-model-viewer.md`](plans/backlog/106-element-normalization-workspace-taxonomy-and-3d-model-viewer.md). Complete the retroactive workspace element audit and category consolidation (M106.1) before building the transparent `<ModelViewer3D />` element (M106.2).
