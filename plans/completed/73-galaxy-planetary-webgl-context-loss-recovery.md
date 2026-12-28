---
id: "73"
title: "WebGL Context-Loss Recovery for the Galaxy and Planetary Maps"
status: completed
approval: approved
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[38-3d-map-system-switch-transition]]"
  - "[[39-galactic-map-and-multi-scale-navigation]]"
shipped_modules: []
tags: [plan, grok, webgl, galaxy-map, planetary-map, rendering, audit]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 73 (approval: pending-dylan). Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\73-galaxy-planetary-webgl-context-loss-recovery.md in full and implement Plan 73 (M73.1-M73.3) following the locked decisions D1-D5 in Section 3: add the Cartographic3DView webglcontextlost / webglcontextrestored handlers to GalacticMapView and PlanetaryMapView, rebuild each map's scene on restore through a rendererEpoch state added to the scene effect dependencies, remove the listeners before each effect's cleanup calls forceContextLoss, and leave Cartographic3DView unchanged. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/73-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 73: WebGL Context-Loss Recovery for the Galaxy and Planetary Maps

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source changed.
> **Source:** 2026-12-28 code audit hotspot (WebGL context loss), re-verified against the working tree on 2026-12-28 at about 5:00 PM ET. Files read: `src/components/galaxy/GalacticMapView.tsx`, `src/components/planetary/PlanetaryMapView.tsx`, `src/components/map3d/Cartographic3DView.tsx`, `plans/completed/38-3d-map-system-switch-transition.md`, `vite.config.ts`, `package.json`.

---

## 1. Problem (Verified Evidence)

### 1.1 The 3D map recovers from context loss
`src/components/map3d/Cartographic3DView.tsx:573-579`:
```ts
    created.domElement.addEventListener("webglcontextlost", (ev) => {
      // Allow the browser to restore the context instead of leaving a dead canvas.
      ev.preventDefault();
    });
    created.domElement.addEventListener("webglcontextrestored", () => {
      setRendererEpoch((n) => n + 1);
    });
```
- `rendererEpoch` is declared at `:103` (`const [rendererEpoch, setRendererEpoch] = useState(0);`).
- The main scene effect lists `rendererEpoch` in its dependencies at `:2507`: `}, [bodiesTopologyKey, compressedLayout, projectionMode, rendererEpoch]);`. A restore therefore re-runs the scene build.
- Plan 38 required this: "Context loss: handle `webglcontextlost` / `webglcontextrestored` by rebuilding the scene on restore rather than leaving a dead canvas." (`plans/completed/38-3d-map-system-switch-transition.md:148`).
- The 3D renderer is persistent across rebuilds (`ensureRenderer`, `:556-583`) and is disposed only on unmount (`:586-594`).

### 1.2 The Galaxy Map has no handlers
- `src/components/galaxy/GalacticMapView.tsx:293`: `const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });` inside the scene effect that starts at `:275`.
- No `webglcontextlost` or `webglcontextrestored` listener exists anywhere in the file (repo-wide search finds listeners only in `Cartographic3DView.tsx:573, 577`).
- The effect cleanup (`:1007-1026`) disposes the renderer and calls `renderer.forceContextLoss()` (`:1022`). The effect depends on `[sceneSignature, routeSignature, setLastGalaxyCamera]` (`:1028`).
- Without `preventDefault()` on `webglcontextlost`, the browser does not fire `webglcontextrestored`, so after a GPU reset or driver restart the Galaxy Map canvas stays blank until the component remounts or its signature changes.

### 1.3 The Planetary Map has no handlers
- `src/components/planetary/PlanetaryMapView.tsx:213`: `const renderer = new THREE.WebGLRenderer({ antialias: true });` inside the mount effect at `:201`, whose dependencies are `[]` (`:459`).
- No context listeners in the file. Cleanup calls `renderer.forceContextLoss()` at `:452`.
- The mount effect builds the base globe once; planet color/texture, sunlight, stations, pins, POIs and the ship marker are applied by a second effect (`:462-666`) that reads `sceneRef.current`.

### 1.4 Change since the audit
- The audit cited `GalacticMapView.tsx` ~293 and `PlanetaryMapView.tsx` ~202. The Galaxy renderer is still at `:293`; the Planetary renderer is now at `:213`. `GalacticMapView.tsx` was last modified 2026-12-28 8:52 AM ET and `PlanetaryMapView.tsx` 2:15 PM ET. **The defect is still present in both.**

### 1.5 Test environment
- `vite.config.ts` sets no Vitest `environment`, so tests run in Node. `jsdom`, `happy-dom`, and `@testing-library/react` are not installed. Existing component tests use `renderToStaticMarkup` (which does not run effects) or `readFileSync` source checks. Dispatching context events on a mounted canvas is therefore not feasible without adding a DOM test dependency.

---

## 2. Goal

When the WebGL context is lost and restored, the Galaxy Map and the Planetary Map rebuild and redraw the same way the 3D map does, instead of staying blank.

---

## 3. Locked Decisions

- **D1 (mirror the 3D pattern):** In both maps, right after the renderer is created and sized, add exactly the two listeners from `Cartographic3DView.tsx:573-579`: `webglcontextlost` calls `ev.preventDefault()`; `webglcontextrestored` calls `setRendererEpoch((n) => n + 1)`. Each component gets its own `const [rendererEpoch, setRendererEpoch] = useState(0);`.
- **D2 (rebuild on restore):** Add `rendererEpoch` to the scene effect dependencies: Galaxy `GalacticMapView.tsx:1028`, Planetary mount effect `PlanetaryMapView.tsx:459`. In the Planetary Map also add `rendererEpoch` to the dependencies of the content effect at `:462-666`, because that effect is the only other one that reads `sceneRef.current` and would otherwise not reapply texture, stations, pins, POIs and ship marker to the rebuilt scene.
- **D3 (no restore loop on teardown):** Unlike the 3D map, both maps call `renderer.forceContextLoss()` in their scene-effect cleanup (Galaxy `:1022`, Planetary `:452`), which itself fires `webglcontextlost`. Each cleanup must remove both context listeners from `renderer.domElement` **before** `forceContextLoss()`, so an intentional teardown or rebuild does not request a restore and bump `rendererEpoch` again.
- **D4 (no other changes):** Do not make the Galaxy or Planetary renderer persistent, do not change camera, controls, render-on-demand, or cleanup behavior beyond D3, and do not modify `Cartographic3DView.tsx`.
- **D5 (tests):** Use source-level Vitest checks (the existing `readFileSync` pattern). Do not add `jsdom` or other test dependencies. Provide a manual check for runtime behavior.

---

## 4. Implementation Steps

### M73.1 - Galaxy Map
**File:** `src/components/galaxy/GalacticMapView.tsx`
- Add `rendererEpoch` state in the component.
- After `renderer.setSize(initW, initH);` (`:295`), add the two listeners (D1).
- In the cleanup, before `renderer.forceContextLoss();` (`:1022`), remove both listeners (D3). Keep named handler functions so they can be removed.
- Add `rendererEpoch` to the dependency array at `:1028`. The cleanup already saves the camera (`:1009`) and the setup restores `lastGalaxyCamera` (`:899-900`), so the view is kept across the rebuild.

### M73.2 - Planetary Map
**File:** `src/components/planetary/PlanetaryMapView.tsx`
- Add `rendererEpoch` state in the component.
- After `renderer.setSize(w, h);` (`:215`), add the two listeners (D1).
- In the cleanup, before `renderer.forceContextLoss();` (`:452`), remove both listeners (D3).
- Add `rendererEpoch` to the mount effect dependencies (`:459`) and to the content effect dependencies (`:666`) (D2).

### M73.3 - Tests and manual check
See Section 5.

---

## 5. Tests

New Vitest file `src/components/galaxy/__tests__/webglContextRecoveryPlan73.test.ts`, source-level with `readFileSync`:
1. `GalacticMapView.tsx` contains `addEventListener("webglcontextlost"` with `preventDefault()` and `addEventListener("webglcontextrestored"` with `setRendererEpoch((n) => n + 1)`.
2. `PlanetaryMapView.tsx` contains the same.
3. Each file removes both listeners (`removeEventListener("webglcontextlost"`, `removeEventListener("webglcontextrestored"`) and the removal appears before `forceContextLoss()` in the cleanup.
4. The Galaxy scene effect dependency array includes `rendererEpoch`; the Planetary mount and content effect dependency arrays include `rendererEpoch`.
5. `Cartographic3DView.tsx` still contains its original handlers at the same form (unchanged).

**Manual check (runtime, because no DOM test environment is installed):**
1. Run the app, open the Galaxy Map.
2. In the WebView devtools console, get the canvas and its context extension: `const c = document.querySelector("canvas"); const gl = c.getContext("webgl2") || c.getContext("webgl"); const ext = gl.getExtension("WEBGL_lose_context"); ext.loseContext(); setTimeout(() => ext.restoreContext(), 500);`
3. Expect the Galaxy Map to redraw with its stars, regions and camera as before.
4. Repeat on the Planetary Map and expect the globe, texture, stations, pins and ship marker to return.
5. Leave and re-enter each map once and confirm no repeated rebuild loop (D3).

Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

---

## 6. Acceptance Criteria
1. Both maps register the same `webglcontextlost` (`preventDefault`) and `webglcontextrestored` (`rendererEpoch` bump) handlers as the 3D map.
2. A restored context rebuilds the Galaxy scene and the Planetary scene, including the Planetary content effect.
3. Effect cleanup removes the listeners before `forceContextLoss()`, so teardown does not trigger another restore.
4. `Cartographic3DView.tsx` is unchanged.
5. The manual check shows both maps redrawing after a forced context loss and restore.
6. `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 7. Out of Scope
- Making the Galaxy or Planetary renderer persistent across rebuilds like the 3D map.
- Adding `jsdom` or component-mount testing libraries.
- Handling context loss in any other canvas or view.
- Any release build; builds follow the current batch rule.

---

## 8. Risks
- **Planetary camera:** the rebuilt Planetary scene starts at its initial camera position (`:211`); the 3D pattern likewise rebuilds the scene. Acceptable for a rare recovery event.
- **Source-level tests** prove the handlers and dependencies exist, not runtime behavior; the manual check covers runtime.
- **Lost event without restore:** if the browser never restores the context, the map stays blank until remount, the same as the 3D map today.
