---
plan_id: "39"
plan_file: "plans/backlog/39-galactic-map-and-multi-scale-navigation.md"
reviewer: Grok
implementer: Antigravity
identity: Grok
verdict: needs-followup
reviewed: 2026-12-28
---

# Review 39: Galactic Map & Multi-Scale Navigation (Squadron-Imported Systems + Sol Origin Anchor, Galaxy › System › Body Drill-Down and Step-Up)

> **Plan:** [[39-galactic-map-and-multi-scale-navigation]] (still in `plans/backlog/`, `status: review`; not promoted to `plans/completed/`)
> **Reviewer:** Grok · **Implementer:** Antigravity
> **Method:** Read-only code inspection on WS01 of every file in the plan's `shipped_modules` list: `src-tauri/src/sourcing/import_pipeline.rs`, `sourcing/mod.rs`, `commands.rs` (import callers), `lib.rs` (handler registration), `src/lib/galaxy/{types,model,registry,mapNav}.ts`, `src/lib/galaxy/__tests__/{galaxy,mapNav}.test.ts`, `src/components/galaxy/{GalacticMapView,MapScaleBreadcrumb}.tsx`, `src/store/appStore.ts`, `src/App.tsx`, `src/lib/ipc.ts`, `src/lib/types.ts`, `src/lib/keybinds.ts`, `src/lib/map3d/systemTransition.ts`, `src/components/map3d/{SystemSwitchOverlay,Cartographic3DView,BodyInspector}.tsx`, `src/components/orrery2d/Orrery2DView.tsx`, `src/components/planetary/PlanetaryMapView.tsx`, `src/components/status/GalacticRegionsPanel.tsx`, `src/components/shell/NavRail.tsx`. Plan 39 files were identified by modification time (2:36–2:48 AM ET, 2026-12-28), because the working tree also holds uncommitted Plans 25–38 and `git diff` against `HEAD` (`802f799`, 2026-12-21) cannot separate them. One read-only SQLite query (`mode=ro`) against `%APPDATA%/YTEC/AI-Relic/relic.db` checked `body_count` on unhydrated systems.
> **Not run:** `cargo build`, `cargo check`, `cargo test`, `cargo clippy`, `npm run build`, `npx tsc`, `vitest`. Elite Dangerous is running on WS01. Antigravity's claimed results (97 Rust tests, 258 Vitest, build green) are **not verified by execution**. No live display check on `DISPLAY1` / `DISPLAY2` was performed.
> **History context:** `git log` shows the last commit on 2026-12-21, so the map/shell evolution lives in the uncommitted tree and in `plans/completed/`. Reviewed against Plan 22 (bulk squadron import, SVG region map, 15 LY regions), Plan 24 (`activeSwitchSeq` stale-switch guards), Plan 30 (per-display viewport, 150% tablet zoom), Plan 36 (semantic `--relic-*` tokens, 11 px micro-text floor) and Plan 38 (persistent 3D canvas, `SystemSwitchOverlay`, seq-guarded transition phases, ~8 s safety timeout, reduced motion). `plans/review/38-review.md` does not exist; only `23-review.md` and `30-review.md` are in `plans/review/`.

## Summary

The Phase 1 shape is in place. A new **Galactic Map** sits above 3D Map in the NavRail `Maps` group (`NavRail.tsx:58`), `NavSection` gained `"galaxy"`, and the view plots the layer registry's two Phase 1 layers: Sol as an `origin_anchor` at `(0, 0, 0)` and `snapshot.managedSystems`. Non-Sol `(0, 0, 0)` rows are excluded and listed in a notice. There is no procedural star field (`Math.random` is not used anywhere in `GalacticMapView.tsx`). Coordinates use the `(x, y, -z)` mapping relative to the centroid (`model.ts:40-49`). The scene has a horizontal grid, vertical height stems, grid footprints, a Sol reticle, a home ring, a dashed Sol→HIP 88323 axis, optional Regions / 15 LY toggles, and a 3D Distance Ruler computed from `f64` source coordinates. The shared breadcrumb is mounted on all four map views. Escape steps up and yields to dialogs, menus and typing targets (`App.tsx:339-353`).

On the backend, `import_system_enriched` (`import_pipeline.rs`) is the single Spansh dump + Ardent fetch and ingest path. `set_active_system` (`commands.rs:3907`), `refresh_active_system_astrometry` (`:3969`), `hydrate_region_systems` (`:4199`, keeps `recluster: false` and 320 ms pacing) and `adopt_managed_system` (`:4365`, duplicate fetch removed, Supabase push kept) all route through it. Per-address `watch` dedupe is implemented, progress events use `camelCase` to match `src/lib/ipc.ts:1803-1807`, and no new Tauri command was needed, so handler registration is unchanged.

Four defects need fixing before promotion:

- **F1 (Local-Only Mode does not block unhydrated drill-down):** the frontend "cached" test treats `bodyCount > 0` as hydrated (`appStore.ts:671-674`, `GalacticMapView.tsx:1026-1029`). The live DB shows **all 135 unhydrated `managed_systems` rows have `body_count > 0`** (the Plan 22 bulk import stores Spansh's `body_count`, `commands.rs:4115`), while only 5 are hydrated. So in Local-Only Mode the Enter System button stays enabled, and drill-down proceeds. The backend then skips the import because of Local-Only (`commands.rs:3906`) and still switches, opening a system with no bodies. D10 (b) required staying on the Galactic Map with "Not cached · Local-Only Mode".
- **F2 (failed lazy import with cached bodies is still silent):** when `import_system_enriched` fails but the system already has local bodies, `set_active_system` only logs with `eprintln!` and returns success (`commands.rs:3922-3929`). The overlay shows no warning and no Retry. Section 4f asked for the failure to be visible with Retry.
- **F3 (Body → System step-up does not focus the drilled body):** `stepUpMapScale` only changes the view (`appStore.ts:733-742`). The 3D Map unmounts when leaving `map3d` and re-frames from `focusRequest` on mount (`Cartographic3DView.tsx:1368-1369`), which is still `whole_system` after a system switch. M39.6 / 4a asked for the body to stay selected **and camera-focused** on return.
- **F4 (3D Map label double-click does not drill into Planetary):** double-click on a body mesh drills into a landable planet (`Cartographic3DView.tsx:1611-1617`), but double-click on that body's HTML label still only focuses the camera (`Cartographic3DView.tsx:1221-1225`). Labels are a common click target, so the D8 gesture behaves differently depending on where the user double-clicks.

Smaller gaps: the breadcrumb body crumb can show a stale body after the Planetary body dropdown changes (F5), the grid footprints are not clickable (F6), the Galactic Map rebuilds its WebGL renderer whenever the snapshot's `managedSystems` array changes (F7), the Local-Only block is silent when it does trigger (F8), and the ruler / label double-click paths bypass the Local-Only disabled state (F9).

## Acceptance Checklist

| # | Milestone / Criterion | Status | Evidence |
|---|---|---|---|
| 1 | **M39.2** Squadron set + Sol only; Sol is `origin_anchor` at `(0,0,0)`; non-Sol `(0,0,0)` excluded and reported | ✅ Implemented | `registry.ts:66-93` registers only `origin-anchor` and `squadron-systems`; `model.ts:65-94` filters zero coords; `galaxy.test.ts:61-80`. `ytec_systems` is never read. |
| 2 | **4i** Zero hallucinated stars | ✅ Implemented | No random/procedural star generation in `GalacticMapView.tsx`; only real nodes, grid, stems, footprints. |
| 3 | **4h** `(x, y, -z)` mapping, grid, height stems, footprints | ⚠️ Partial | Mapping `model.ts:40-49`; grid `GalacticMapView.tsx:255-264` sits on the **centroid** plane, not galactic `Y = 0` (comment says "centroid plane"); stems `:267-313`; footprints `:294-297` are not in `pickables` (`:398`, `:447`, `:834`) (F6). |
| 4 | **4i** 3D Distance Ruler (`f64`) | ✅ Implemented | `distanceLy3d` uses `Math.hypot` on source `posLy` (`model.ts:28-33`); ruler UI `GalacticMapView.tsx:998-1015`, `:1217-1278`. Local Group layer not implemented; it is marked deferred in 4i, so acceptable for Phase 1. |
| 5 | **D1** NavRail entry + breadcrumb | ✅ Implemented | `NavRail.tsx:58`; `App.tsx:40-43`, `:422`; breadcrumb in `GalacticMapView.tsx:1036`, `Cartographic3DView.tsx:2554`, `Orrery2DView.tsx:652`, `PlanetaryMapView.tsx:1159`, `:1178`. |
| 6 | **D3** "Open in Galactic Map" from SVG region map | ✅ Implemented | `GalacticRegionsPanel.tsx:328-332`; existing region-map click behaviour otherwise untouched. |
| 7 | **D5** Sol reference only | ✅ Implemented | `handleEnterSystem` returns early for origin nodes (`GalacticMapView.tsx:205-211`); label/list double-click guarded (`:507-511`, `:1620`). |
| 8 | **D6** Click selects, double-click enters, 5 px drag threshold | ✅ Implemented | `GalacticMapView.tsx:855-871`. |
| 9 | **D7** Preferred system map remembered | ✅ Implemented | `mapNav.ts:29-47`; `setActiveView` records `map3d`/`orrery2d` (`appStore.ts:858-863`). |
| 10 | **D8** Double-click landable planet → Planetary | ⚠️ Partial | Mesh double-click `Cartographic3DView.tsx:1611-1617`; Orrery `Orrery2DView.tsx:358-366`; Body Inspector `BodyInspector.tsx:254`. Label double-click not wired (`Cartographic3DView.tsx:1221-1225`) (F4). |
| 11 | **D9** Breadcrumb, Back, Escape; zoom-out opt-in | ✅ Implemented | `MapScaleBreadcrumb.tsx:52-71`; `App.tsx:339-353`; wheel step-up gated by `zoomOutStepUpEnabled` (`Cartographic3DView.tsx:1626-1646`, `PlanetaryMapView.tsx:376-392`). Backspace step-up (section 6) not implemented; minor. |
| 12 | **M39.6** Return to galaxy restores camera | ✅ Implemented | Saved on controls end and unmount (`GalacticMapView.tsx:818-819`, `:907`); restored on build (`:803-813`). |
| 13 | **M39.6** Body → System keeps body selected and focused | ⚠️ Partial | `selectedBodyId` is preserved, but no `selected_body` focus is requested (`appStore.ts:733-742`) (F3). |
| 14 | **M39.4a** One shared enriched pipeline for all callers | ✅ Implemented | `commands.rs:3907`, `:3969`, `:4199`, `:4365`; `sourcing/mod.rs:1`. |
| 15 | **M39.4a** In-flight dedupe per address | ✅ Implemented (static read) | `import_pipeline.rs:51-111`; test `:341-393`. |
| 16 | **M39.4a** Lazy vs adopt parity test | ⚠️ Weak | `import_pipeline.rs:395-454` calls `persist_enriched_payload` twice with identical arguments, so it proves the helper is deterministic, not that the lazy and adopt callers pass equivalent options. |
| 17 | **M39.4a** Failed import returns error instead of logging | ⚠️ Partial | Returned as error only when there are 0 local bodies (`commands.rs:3922-3925`); otherwise silent (`:3926-3928`) (F2). |
| 18 | **M39.4a** Investigate HIP 88536 missing stations/BGS | ❌ Not recorded | No finding in plan section 10. HIP 88536 is `hydrated = 1`, so the lazy path will not re-import it (`commands.rs:3906`); the completeness upgrade floated in 4f was not decided or implemented. |
| 19 | **M39.4b** Import progress in overlay, 30 s timeout while importing | ✅ Implemented | `ipc.ts:1810-1821`; `App.tsx:295-305`; `appStore.ts:612-627`; `systemTransition.ts:93-107`; `TRANSITION_IMPORT_SAFETY_TIMEOUT_MS = 30000` (`:44`). |
| 20 | **D10 (b)** Local-Only blocks unhydrated drill-down, stays on galaxy | ❌ Broken | `bodyCount > 0` for all 135 unhydrated rows defeats the guard (`appStore.ts:671-678`) (F1). |
| 21 | **D10 (c)** No Supabase push on lazy drill-down | ✅ Implemented | Push remains only in `adopt_managed_system` (`commands.rs` after `:4365`). |
| 22 | **D12 / 4g** Home/Origin vs HQ distinct, no colony taxonomy | ✅ Implemented | Optional `isFactionOrigin` / `isDesignatedHq` on `GalacticNode` (`types.ts:20-22`); no HQ marker or colony classes rendered; `regionId` stays optional metadata. |
| 23 | **Plan 24 / 38 continuity** | ✅ Preserved | `switchManagedSystem` keeps `activeSwitchSeq` stale-drop (`appStore.ts:534-563`); backend keeps `ACTIVE_SYSTEM_SWITCH_SEQ` (`commands.rs:3931-3946`); overlay reused, not replaced. |
| 24 | **Zero-AI Mode** | ✅ Implemented | Galactic Map is pure shell UI; no AI dependency. |
| 25 | Automated tests added | ✅ Present, not run | `galaxy.test.ts` (4), `mapNav.test.ts` (3, including progress wiring), `import_pipeline.rs` tests (3). Not executed in this review. |

## Findings / Gaps

### F1 — Local-Only Mode guard treats Spansh `body_count` as "cached" (High)
`enterSystemFromGalaxy` (`src/store/appStore.ts:671-678`):
```ts
const isHydrated =
  isAlreadyActive ||
  Boolean(targetSys?.hydrated) ||
  (targetSys?.bodyCount ?? 0) > 0;
if (snap?.localOnlyMode && !isHydrated) return false;
```
`selectedBlockedOffline` (`src/components/galaxy/GalacticMapView.tsx:1026-1029`) uses the same `bodyCount` fallback. Read-only query: `hydrated = 0` → 135 rows, **135 with `body_count > 0`**; `hydrated = 1` → 5 rows. `body_count` comes from the Spansh search result during the Plan 22 bulk import (`commands.rs:4115-4123`), not from locally stored bodies. Result: in Local-Only Mode every unhydrated system looks cached, the button reads "Enter System", and the switch goes through. `set_active_system` skips the import under Local-Only (`commands.rs:3906`) and loads a snapshot with no bodies. Use `hydrated` (or a backend "has local bodies" flag) and drop the `bodyCount` fallback. Consider also having `set_active_system` refuse to switch to a system with no local bodies while Local-Only is on, so TitleBar and region-map switches behave the same.

### F2 — Import failure with cached bodies is still silent (Medium)
`src-tauri/src/commands.rs:3922-3929`: on error, if `has_local_bodies` is false the command returns `Err`; otherwise it only `eprintln!`s and continues. Section 4f: "on Spansh failure, keep any cached data, still allow the switch, and show the failure in the overlay with Retry". Emit an `"error"` progress event or return a warning the overlay can show, without blocking the switch.

### F3 — Step-up from Planetary does not focus the drilled body (Medium)
`src/store/appStore.ts:733-742` sets `activeView` only. Plan 4a: "from `planetary` → `preferredSystemMap` with the body still selected and camera focused". Because the 3D Map unmounts on view change (Plan 39 §2a / §9 "View unmounting"), the remount frames from the last `focusRequest`, which `applyAdoptedSnapshot` set to `whole_system`. When stepping up from `planetary` to `map3d`, call `requestCameraFocus("selected_body", drillBodyId ?? selectedBodyId)`.

### F4 — Double-clicking a body label in the 3D Map does not open Planetary (Medium)
`src/components/map3d/Cartographic3DView.tsx:1221-1225` keeps the Plan 38 label behaviour (`requestCameraFocus("selected_body", …)`), while the canvas double-click at `:1611-1617` was updated for D8. Apply the same landable-planet check in the label handler (and keep focus for non-landable bodies and embedded mode).

### F5 — Breadcrumb body crumb can go stale in Planetary (Low)
`src/components/galaxy/MapScaleBreadcrumb.tsx:30` prefers `mapNav.drillBodyId` over `selectedBodyId`. The Planetary dropdown and prev/next change `selectedBodyId` (`PlanetaryMapView.tsx:1190`, `:1203`) without updating `drillBodyId`, so the crumb can name the previously drilled body. Prefer `selectedBodyId` while `activeView === "planetary"`, or clear `drillBodyId` when the selection changes.

### F6 — Grid footprints are not clickable (Low)
`src/components/galaxy/GalacticMapView.tsx:294-297` tags footprints with `nodeId`, but `pickables` only contains the hit spheres (`:447`), and picking intersects `pickables` (`:834`). Section 4h lists "clickable grid footprints". Add footprints to `pickables`.

### F7 — Galactic renderer is rebuilt on every snapshot change (Low, continuity with Plan 38)
The scene effect depends on `[nodes, bounds, bridgeLinks, nodeById, …]` (`GalacticMapView.tsx:925`). `nodes` is derived from `snapshot.managedSystems` (`:91`, `:102-105`), and each snapshot refresh creates a new array, so journal-driven refreshes dispose and recreate the `WebGLRenderer` and reset label DOM. Plan 38 deliberately separated renderer lifetime from scene lifetime in the 3D Map to avoid exactly this hitch. Cleanup calls `renderer.dispose()` but not `forceContextLoss()` (`:917-919`), unlike `Cartographic3DView.tsx:591`. Key the rebuild on a content signature, or update node visuals in place, and release the context on unmount.

### F8 — Local-Only block gives no feedback (Low)
When the guard does trigger, `enterSystemFromGalaxy` returns `false` with no message (`appStore.ts:676-678`). Only the selected card's disabled button explains why. Double-click, list double-click and Enter should show the "Not cached · Local-Only Mode" note.

### F9 — Some enter paths ignore the disabled Enter button (Low)
Label double-click (`GalacticMapView.tsx:507-511`), canvas double-click (`:866-871`), list double-click (`:1619-1621`) and keyboard Enter (`:968-973`) call `handleEnterSystem` without checking `selectedBlockedOffline`. Harmless once F1 is fixed only if `enterSystemFromGalaxy` itself enforces the block, which it does, but see F8 for feedback.

### Notes (not defects)
- The reference grid is on the centroid plane (`GalacticMapView.tsx:255`), so height stems measure height relative to the squadron centroid, not galactic `Y = 0`. Acceptable if intended; worth confirming with Dylan.
- The dedupe coordinator returns the leader's outcome to waiters even when the leader used different options (for example region caching with `recluster: false`). Low impact today.
- Sol would appear twice if it were ever adopted into `managed_systems` (`model.ts:72-77` keeps a managed "Sol"). Sol is not registered today.

## Follow-Up Actions

1. Fix F1: base the Local-Only cached check on `hydrated` / local bodies, not `bodyCount`; add a store-level test or helper test covering an unhydrated system with `bodyCount > 0`.
2. Fix F2: surface lazy-import failures when cached bodies exist.
3. Fix F3: focus the drilled body when stepping up from Planetary to the 3D Map.
4. Fix F4: make 3D Map label double-click follow the same D8 rule as mesh double-click.
5. Fix F5–F9 as listed.
6. Record the HIP 88536 stations/BGS investigation result in Plan 39 section 10.
7. With Elite Dangerous closed: run `cargo clippy --all-targets -- -D warnings`, `cargo test`, `npm.cmd run test`, `npm.cmd run build`; then manually check hydrated and unhydrated drill-down, Local-Only Mode with an unhydrated system, rapid switching, Body → System → Galaxy step-up, and 150% / 200% UI zoom on `DISPLAY2`. Keep Plan 39 in `plans/backlog/` with `status: review` until then.

## Antigravity Copy-Paste Prompt

```text
Plan 39 review follow-up (plans/review/39-review.md). Do not move or promote plans/backlog/39-galactic-map-and-multi-scale-navigation.md. Do not run builds or tests while Elite Dangerous is running.

1. F1 (High) Local-Only Mode does not block unhydrated drill-down. src/store/appStore.ts:671-674 and src/components/galaxy/GalacticMapView.tsx:1026-1029 treat (bodyCount ?? 0) > 0 as cached. All 135 unhydrated managed_systems rows have body_count > 0 (Spansh search metadata from the Plan 22 bulk import, commands.rs:4115), so the guard never fires and Local-Only drill-down opens an empty system. Decide "cached" from hydrated (and/or actual local bodies), remove the bodyCount fallback, and make set_active_system refuse to switch to a system with no local bodies while Local-Only Mode is on, returning "Not cached · Local-Only Mode".

2. F2 (Medium) src-tauri/src/commands.rs:3922-3929: when import_system_enriched fails but the system has cached bodies, the failure is only eprintln!'d. Keep the switch, but surface the failure (progress event phase "error" or a warning on the snapshot) so SystemSwitchOverlay shows it with Retry.

3. F3 (Medium) src/store/appStore.ts:733-742: stepping up from planetary to map3d should keep the drilled body selected and focus the camera on it. Request focusRequest preset "selected_body" for drillBodyId ?? selectedBodyId when returning to map3d.

4. F4 (Medium) src/components/map3d/Cartographic3DView.tsx:1221-1225: label double-click still only focuses the camera. Apply the same D8 rule as the canvas double-click at :1611-1617: landable planet and not embedded -> enterBodyFromSystem; otherwise keep focus.

5. F5 (Low) src/components/galaxy/MapScaleBreadcrumb.tsx:30: drillBodyId takes precedence over selectedBodyId, so the Planetary dropdown/prev/next (PlanetaryMapView.tsx:1190, :1203) leaves a stale body name in the breadcrumb. Prefer selectedBodyId on the planetary view or keep drillBodyId in sync.

6. F6 (Low) src/components/galaxy/GalacticMapView.tsx:294-297: grid footprints carry nodeId but are not in pickables (:447). Add them so footprints are clickable (Plan 39 section 4h).

7. F7 (Low) GalacticMapView.tsx:925: the scene effect rebuilds the WebGLRenderer whenever snapshot.managedSystems changes identity. Key rebuilds on a content signature or update in place, following Plan 38's renderer/scene lifetime split, and call renderer.forceContextLoss() on unmount (:917-919).

8. F8/F9 (Low) When Local-Only blocks an unhydrated drill-down (double-click, list double-click, Enter), show the "Not cached · Local-Only Mode" note instead of failing silently (appStore.ts:676-678).

9. Record the HIP 88536 missing stations/BGS investigation (M39.4a) in Plan 39 section 10. Strengthen the parity test so it exercises the lazy-switch and adopt caller options, not just persist_enriched_payload twice.

10. When Elite Dangerous is closed, run cargo clippy --all-targets -- -D warnings, cargo test, npm.cmd run test and npm.cmd run build, then do the manual checks: hydrated and unhydrated drill-down, Local-Only with an unhydrated system, rapid switching, Body -> System -> Galaxy step-up, 150%/200% zoom on DISPLAY2. Report results in Plan 39 section 10.
```

## Follow-up Fixes Applied (Grok, 2026-12-28)

Code edits only. Not compiled or tested: Elite Dangerous was running, so cargo clippy, cargo test, npm.cmd run test and npm.cmd run build are still pending. Plan 39 remains in plans/backlog/. Nothing committed.

- **F1:** src/store/appStore.ts enterSystemFromGalaxy now treats cached as isAlreadyActive || Boolean(targetSys?.hydrated); the bodyCount fallback is removed. selectedBlockedOffline in GalacticMapView.tsx already used !selectedNode.hydrated (no bodyCount fallback present at fix time), so it was left unchanged. src-tauri/src/commands.rs set_active_system returns Err("Not cached · Local-Only Mode") when local_only && !has_local_bodies, before any import or active-address write.
- **F2:** commands.rs set_active_system records the import error when cached bodies exist and attaches it as SystemSnapshot.import_warning (db/types.rs, default None in db/mod.rs, skipped when None, camelCase importWarning). src/lib/types.ts adds importWarning?: string | null. switchManagedSystem in appStore.ts marks the transition "error" with that message, so SystemSwitchOverlay shows it with Retry / Dismiss. enterSystemFromGalaxy no longer ends an "error" transition when the preferred map is the 2D Orrery (existing guard), so the warning survives there.
- **F3:** appStore.ts stepUpMapScale, when leaving planetary for map3d, keeps selectedBodyId (falling back to drillBodyId) and sets focusRequest { preset: "selected_body", bodyId, nonce + 1 }.
- **F4:** Cartographic3DView.tsx label ondblclick applies the canvas D8 rule: landable Planet and not embedded -> select + enterBodyFromSystem; otherwise focus selected_body.
- **F5:** MapScaleBreadcrumb.tsx prefers selectedBodyId over drillBodyId while activeView === "planetary".
- **F6:** GalacticMapView.tsx declares pickables before the footprint loop and pushes each footprint into it.
- **F7:** GalacticMapView.tsx keys the scene effect on a JSON content signature of the plotted nodes (id, kind, name, address, position, hydrated, isHome, regionId) instead of nodes/bounds/bridgeLinks/nodeById identity, and calls renderer.forceContextLoss() on cleanup. The renderer is still recreated when plotted content actually changes.
- **F8/F9:** the Local-Only block in enterSystemFromGalaxy pushes a warning toast titled "Not cached · Local-Only Mode". All enter paths (label double-click, canvas double-click, list double-click, Enter, button) go through enterSystemFromGalaxy.
- **HIP 88536:** recorded in Plan 39 section 10. Spansh dump has 0 stations and no factions; Ardent returns []. The gap matches source data.
- **Parity test:** not changed.

