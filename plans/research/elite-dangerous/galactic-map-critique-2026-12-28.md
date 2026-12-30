---
title: "Galactic Map Critique & Code-Quality Assessment (2026-12-28)"
identity: Grok
status: research
created: 2026-12-28
tags: [research, galactic-map, webgl, ui, performance, code-quality, critique]
---

# Galactic Map Critique & Code-Quality Assessment (2026-12-28)

## Scope & Method

- **Code inspected:** `src/components/galaxy/GalacticMapView.tsx` (1,883 lines), `src/components/galaxy/MapScaleBreadcrumb.tsx` (256 lines), `src/lib/galaxy/{types,model,registry,routeLayer,mapNav}.ts` (528 lines), `src/store/appStore.ts`, `src-tauri/src/sourcing/regions.rs`, `src/styles/tokens.css`, and galaxy unit tests.
- **History & plans checked:** `git log` (`85b01aa`), completed Plans 30, 39, 51, 65, 73, 74, backlog Plan 50, Reviews 39, 73, 74, and `plans/research/elite-dangerous/galaxy-map-mechanics-and-webgl-architecture.md`.
- **Tests run:** `npx.cmd vitest run src/lib/galaxy/__tests__/galaxy.test.ts src/lib/galaxy/__tests__/mapNav.test.ts src/components/galaxy/__tests__/webglContextRecoveryPlan73.test.ts --maxWorkers=2` — **3 files / 16 tests passed (1.43s)**.
- **Runtime inspection:** Live dev app (`ai-relic.exe` PID 38024 via `relic-ctl` bridge on `127.0.0.1:47321`) at 1920×1080 physical / 1280×720 CSS viewport (`uiScale: 1.5`, `devicePixelRatio: 1.5`). Captured live screenshots (`%TEMP%\galaxy-critique\galaxy-default.png`, `galaxy-xray.png`), sampled idle CPU across `msedgewebview2` + `ai-relic`, and restored the original `construction` (`hauling`) view.

---

## Proven Defects

1. **[HIGH] Invalid CSS `var(--relic-panel relic-hud-frame)` removes backgrounds on 13 Galactic Map surfaces (15 repo-wide)**
   - **Evidence:** `GalacticMapView.tsx:805, 1173, 1240, 1328, 1356, 1423, 1450, 1464, 1521, 1538, 1578, 1679` and `MapScaleBreadcrumb.tsx:52` (plus `Cartographic3DView.tsx:2586` and `SystemSwitchOverlay.tsx:199`). In `src/styles/tokens.css:946`, `.relic-hud-frame` is a CSS class for corner brackets, not part of a CSS custom property name. A Plan 74 batch search-and-replace injected ` relic-hud-frame` inside `var(--relic-panel)`.
   - **Runtime proof:** In `galaxy-default.png`, all floating HUD toolbars, the `SOL · ORIGIN (0, 0, 0)` projected label, `MapScaleBreadcrumb`, the right `<aside>` panel, and the `DIST FROM SOL` / `DIST FROM HIP 88323` / `MEASURE` surfaces render completely transparent; a star node visibly shines through `CLICK SELECT` in the bottom-left hint bar.
   - **Fix direction:** Replace `var(--relic-panel relic-hud-frame)` with `var(--relic-panel)` in all 15 inline styles, and move `relic-hud-frame` to `className` only on containers that should display corner brackets.

2. **[MEDIUM] Global `Enter` keydown handler hijacks focused buttons**
   - **Evidence:** `GalacticMapView.tsx:1061-1093`. `window.addEventListener("keydown", onKeyDown)` skips `INPUT`, `TEXTAREA`, `SELECT`, and `contentEditable`, but does not skip `BUTTON` or `A`.
   - **Impact:** Tabbing to a toolbar or breadcrumb button (`Top-Down`, `Fit All`, `Ruler`, `Focus`, `Measure`) and pressing `Enter` intercepts the event (`ev.preventDefault()`) and calls `handleEnterSystem(cur)` instead of activating the focused button.
   - **Fix direction:** Guard `Enter` when `ev.target` is a `BUTTON` or `A` (or restrict `Enter` to when focus is on `document.body` or the canvas container).

3. **[MEDIUM] Toggling `Route` tears down the WebGL renderer; cockpit theme changes don't recolor the 3D scene**
   - **Evidence:** `GalacticMapView.tsx:1040` includes `routeSignature` in the WebGL setup `useEffect` deps (`[sceneSignature, routeSignature, setLastGalaxyCamera, rendererEpoch]`). Toggling `Route` destroys `THREE.WebGLRenderer`, calls `renderer.forceContextLoss()` (`:1034`), disposes every mesh/geometry, and rebuilds the scene — unlike `showBridges` (`:635-637`), which simply toggles `.visible`. Separately, `:281-284` reads `--relic-void`, `--relic-accent`, `--relic-accent-hi`, and `--relic-border` once on scene build, so switching cockpit themes (Plan 65/74) leaves the 3D scene in the previous theme until remount.
   - **Fix direction:** Manage plotted-route meshes in a dedicated `THREE.Group` updated in place (remove `routeSignature` from the renderer-creation effect), and react to theme changes by updating `scene.background` and material colors in place.

4. **[LOW] `OrbitControls` damping ignores `prefers-reduced-motion`**
   - **Evidence:** `GalacticMapView.tsx:310-311` unconditionally sets `controls.enableDamping = true; controls.dampingFactor = 0.09;` without checking `matchMedia("(prefers-reduced-motion: reduce)")` (unlike `SystemSwitchOverlay.tsx:41-53` and `tokens.css:567`).
   - **Fix direction:** Set `controls.enableDamping = !prefersReducedMotion`.

---

## Measured Performance & Scalability

- **Idle CPU (PASS — true render-on-demand):** `GalacticMapView.tsx:821-842` stops `requestAnimationFrame` once `controls.update()` settles and `dampingTicksLeft === 0` (unlike `Cartographic3DView.tsx:1727,2443`).
  - Baseline idle on `construction` (`hauling`, 8.02s, 14 `msedgewebview2` + `ai-relic` procs): `2.75s` CPU delta (`34.31%` of 1 core).
  - Idle on `galaxy` (10.01s, 14 procs): `2.203s` CPU delta (`22.0%` of 1 core).
  - **Result:** `galaxy` adds **0% extra idle CPU** over a plain DOM view. (Background CPU across the 14 processes comes from other WebView2 instances and periodic `sync_live_presence` IPC calls logged every ~15s at 535–679 ms.)
- **Draw calls & per-frame overhead (current 141 nodes = 140 squadron systems + Sol):**
  - `GalacticMapView.tsx:365-371, 520-557` allocates individual `THREE.Mesh` objects and per-node `MeshBasicMaterial` instances: ~435 scene objects / ~294 visible draw calls.
  - `labelsLayerRef` (`:600-626`) creates 141 persistent DOM `<button>` elements and runs an **O(N²) overlap pass** (`:780-795`) on every interaction frame.
  - `compute15LyBridgeLinks` (`src/lib/galaxy/model.ts`) runs an **O(N²) pairwise loop** on every `nodes` change even when `showBridges` is `false` (default).
- **Plan 50 scaling concern:** Fine at 141 nodes on an RTX 3070, but scaling to 500–2,000+ systems (Colony Reach / bubble neighbors) with individual meshes, per-node materials, and 2,000 DOM buttons will stall interaction frames. Migrating to `InstancedMesh`, a pooled visible-label cap (e.g., top 24–32 candidates), and gating bridge calculation on `showBridges` is required before Plan 50 expands node counts.

---

## Layout & Interaction Issues (1280×720 Effective Viewport & DISPLAY2)

1. **Selected-system card starves the 141-system directory:** At 1280×720 CSS (`uiScale: 1.5`) with TitleBar + Getting Started banner + `MapScaleBreadcrumb` + bottom telemetry strip, the Selected Node Card (`HIP 88323`) occupies ~70% of `<aside>` (`lg:w-84` = 336px), leaving only **~2.5 visible rows** of the 141-system list.
2. **Sidebar is not collapsible on narrow/tablet viewports (DISPLAY2):** Below Tailwind's `lg` breakpoint (1024px CSS width — easily hit on DISPLAY2 under per-display zoom), `<aside>` stacks underneath the canvas taking `max-h-[42vh]` with no collapse/drawer toggle, squeezing the 3D viewport into a narrow strip.
3. **Top HUD bar can wrap onto the hardcoded `top-14` Ruler Readout Pill:** At 1280px CSS width (`GalacticMapView.tsx:1168, 1354`), the controls + telemetry pill already span ~95% of the canvas width. Showing the `Route` button or narrowing slightly wraps the top bar onto 2 rows, directly overlapping the `top-14` (56px) Ruler Readout Pill.
4. **Default `Fit All` compresses the colony cluster:** Because Sol `(0, 0, 0)` is 292.5 LY from HIP 88323 and two outlier systems widen the bounding sphere, `fitAll()` squeezes the ~138-system YTEC cluster into a tight, mostly undifferentiated cloud of white dots and gray drop-stems with only 2 labels visible (`HIP 88323 · HOME`, `SOL · ORIGIN`).
5. **Near-empty `MapScaleBreadcrumb` bar on Galaxy scale:** At `scale === "galaxy"` (`MapScaleBreadcrumb.tsx:80-127`), the full-width 42px bar renders only `[GALAXY]`, wasting vertical space on compact displays. Moving the `140 SQUADRON + SOL · 12 CACHED` telemetry pill into the right side of the breadcrumb bar reclaims canvas HUD width and prevents top-bar wrapping.

---

## Data Honesty

- **Hard rule ("no hallucinated stars"):** **100% compliant.** `src/lib/galaxy/registry.ts` registers only `origin-anchor` (Sol) and `squadron-systems` (`snapshot.managedSystems` from SQLite `managed_systems`, excluding non-Sol `(0, 0, 0)` rows and reporting them in `excludedUnknownCoords`). Zero procedural stars or fake spiral arms.
- Hardcoded `HIP_88323_ADDRESS` / `HIP_88323_POS_LY` references (`GalacticMapView.tsx:104, 1135, 1546, 1818`) remain intentional home-system logic today and are tracked under Plan 68.

---

## What's Good / Keep

- True render-on-demand WebGL scheduler (`GalacticMapView.tsx:821-842`) with verified 0% idle CPU overhead.
- Strict real-data discipline, exact `f64` 3D Distance Ruler, and transparent excluded-coordinates disclosure.
- Clean `GalacticLayerRegistry` (`src/lib/galaxy/registry.ts`) and multi-scale zoom ladder with `lastGalaxyCamera` persistence across Galaxy ↔ System transitions.
- Plan 73 WebGL context-loss recovery (`webglcontextlost`/`webglcontextrestored` + `rendererEpoch` + `disposeObjectTree`) and Plan 53 `ai-relic:redraw-webgl` bridge hook.
- Snapshot-refresh resilience via `sceneSignature` (`GalacticMapView.tsx:140-157`, Plan 39 F7).

---

## Code-Quality Verdict

**Overall: B- (not duct tape — A- data layer, C+ view monolith).** Built intentionally up front in Plan 39; degradation is concentrated in `GalacticMapView.tsx` (1,883 lines), which accumulated inline patches across Plans 42, 53, 73, and 74.

| Dimension | Grade | Evidence |
|---|---|---|
| Pure domain libs (`src/lib/galaxy/*`) | **A-** | 5 focused files (528 lines total), 0 `any`, 0 `eslint-disable`, 0 `TODO`, clean layer registry, 10 real unit tests. |
| View architecture (`GalacticMapView.tsx`) | **C+** | 1,883 lines, 1 mega-`useEffect` (765 lines, `:276-1040`), 734-line JSX return (`:1148-1882`), 15 `useRef`s (10 shadow refs at `:235-273`), 56 inline `style={{}}` blocks, 20 `0x` + 7 `#` hardcoded hex colors. |
| Type safety & resource cleanup | **B+** | 0 `any`, 3 `as` casts, disciplined disposal (`disposeObjectTree`, removing listeners before `forceContextLoss`). |
| Patch hygiene | **C** | Clean Plan 39 base, scarred by Plan 42 `routeSignature` full teardown, duplicated `// eslint-disable-next-line react-hooks/exhaustive-deps` (`:1038-1039`), and Plan 74's broken CSS batch edit. |
| Test coverage | **C+** | Strong pure-lib unit tests (`galaxy.test.ts`, `mapNav.test.ts`); **zero** real React/DOM tests (`webglContextRecoveryPlan73.test.ts` is a 65-line `readFileSync` substring check whose line 51 hard-asserts the exact `routeSignature` dependency string). |

### Codebase Comparison

| Component | Lines | Effects | States | Refs | Notes |
|---|---:|---:|---:|---:|---|
| `Cartographic3DView.tsx` | 2,981 | 7 | 4 | 12 | Continuous idle RAF loop |
| `PlanetaryMapView.tsx` | 2,212 | 6 | 15 | 5 | Heavy 3D surface view |
| `CommsPage.tsx` | 2,152 | 7 | 30 | 5 | Heavy UI state |
| `PlanningTab.tsx` | 2,096 | 4 | 18 | 2 | 22 memos |
| **`GalacticMapView.tsx`** | **1,883** | **5** | **12** | **15** | **5th largest `.tsx`, highest ref count in repo** |
| `Orrery2DView.tsx` | 748 | 0 | 0 | 0 | Cleaner peer |
| `DashboardPage.tsx` | 567 | 1 | 5 | 0 | Cleaner peer |

---

## Top Recommendations

### Immediate Fixes
1. **Fix all 15 invalid `var(--relic-panel relic-hud-frame)` declarations** (12 in `GalacticMapView.tsx`, 1 in `MapScaleBreadcrumb.tsx`, 1 in `Cartographic3DView.tsx`, 1 in `SystemSwitchOverlay.tsx`).
2. **Stop tearing down `WebGLRenderer` on `Route` toggle & update scene colors on theme change** (dedicated `THREE.Group` for routes + in-place theme update).
3. **Fix the global `Enter` keydown handler** (`GalacticMapView.tsx:1088`) so focused buttons/links activate normally.
4. **Fix compact/DISPLAY2 layout** — add a collapsible `<aside>` toggle, move the telemetry pill into `MapScaleBreadcrumb`, and stack the Ruler Readout Pill via flex instead of hardcoded `top-14`.
5. **Add a `Fit Colony` framing preset & stronger cached-vs-unhydrated contrast**, and respect `prefers-reduced-motion` for `OrbitControls` damping.

### Highest-Leverage Structural Improvements (Before Plan 50)
1. **Extract the Three.js scene controller into `src/lib/galaxy/galaxyScene.ts`** (`setData`, `setRoute`, `setVisualState`, `setTheme`, `dispose`) — eliminates the 765-line `useEffect`, 10 shadow refs, duplicate `eslint-disable`, `routeSignature` teardown bug, and stale-theme bug, and gives Plan 50 a clean seam for `InstancedMesh` + pooled DOM labels.
2. **Extract `GalaxyInspectorSidebar.tsx`** (~420 lines) to give DISPLAY2 a clean collapsible drawer boundary.
3. **Replace the brittle `readFileSync` test** in `webglContextRecoveryPlan73.test.ts` with targeted behavioral tests so fixing `routeSignature` isn't blocked by an exact-string assertion.
