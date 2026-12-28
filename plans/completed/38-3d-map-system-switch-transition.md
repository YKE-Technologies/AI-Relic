---
id: "38"
title: "3D Map Star-System Switch Transition: Fluid Cockpit-Grade Loading Overlay, Persistent WebGL Canvas & Smooth Camera Framing"
status: planned
target_version: "v1.5.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
shipped_modules: []
tags: [plan, grok, map3d, cartography, transition, loading-overlay, webgl, ux]
updated: 2026-12-27
---

# Plan 38: 3D Map Star-System Switch Transition — Fluid Cockpit-Grade Loading Overlay, Persistent WebGL Canvas & Smooth Camera Framing

> **Status:** Planned (`v1.5.4`; Stage 11 companion — 3D Map UX; independent of Plans 30, 31, 36 and 37 and of the Nadir track)
> **Identity:** Grok
> **Depends on:** [[24-audit-multi-system-isolation-and-region-sync]] (monotonic `activeSwitchSeq` system-switch race guards that the transition state machine reuses)
> **Goal:** When the Commander switches star systems in the 3D map view (`Cartographic3DView`), show a clean, deliberate, cockpit-styled loading overlay that fades in over the outgoing system, covers the scene rebuild, and fades out only once the new system's bodies, orbits and camera framing have settled — instead of the scene snapping, freezing, blanking or popping in abruptly. Zero-latency loading is not expected; the transition should feel intentional and smooth.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call request: "when switching between star systems in the 3D map view, like some sort of loading screen, making it more fluid, clean… I don't expect it to load perfectly or instantly."
- **What exists today (read-only inspection, 2026-12-27, while Elite Dangerous was running; no builds or tests run):**
  - `src/store/appStore.ts`: `switchManagedSystem(systemAddress)` (line 331) bumps module-level `activeSwitchSeq`, sets the global `loading: true` / `error: null`, awaits `setActiveSystem`, drops stale results (`if (seq !== activeSwitchSeq) return false`), then calls `applyAdoptedSnapshot(snap)` and sets `loading: false`. `applyAdoptedSnapshot` (line 350) swaps `snapshot`, resets `selectedBodyId` / `compareBodyId`, clears `followingOwnShip`, and bumps `focusRequest` to `whole_system`. `loadSnapshot` (line 282) also toggles the same global `loading`. Callers: `TitleBar.tsx:405`, `DynamicSystemProbeDrawer.tsx:54`, `GalacticRegionsPanel.tsx:261`.
  - `loading` is a generic app-wide flag (also used by `SettingsPage.tsx:57`), so it is **not** a reliable "system switch in progress" signal and carries no target system name.
  - `src/components/map3d/Cartographic3DView.tsx`: `activeSystemAddress = snapshot?.systemAddress ?? 560182888811` (line 139), `activeSystemName` (line 140). The main Three.js lifecycle effect (line 546) is keyed on `[bodiesTopologyKey, compressedLayout, projectionMode]` (line 2341), where `bodiesTopologyKey = `${activeSystemAddress}:${bodies.map(b => b.bodyId).join(",")}`` (line 146). A system switch therefore changes the key and **tears down the whole renderer**: cleanup calls `renderer.dispose()` and `container.innerHTML = ""` (lines 2320–2337), and the next run creates a new `THREE.WebGLRenderer` (line 594) and re-appends its canvas (lines 601–602). That is a WebGL context rebuild on every system switch — the likely source of the hitch/flash.
  - If the new snapshot has `bodies.length === 0`, the effect clears `container.innerHTML` and `labelsLayer.innerHTML` (lines 550–555), leaving a blank viewport with no message.
  - Initial camera framing happens synchronously inside the build (lines 1276–1320) and honors a pending `focusRequest`; `runtimeRef` (line 273) exposes `frameCameraAt` for later focus jumps.
  - Textures in the 3D view are procedural (`createStarGlowTexture` in `sceneHelpers.tsx`, used at line 959); `src/lib/orbital/planetTextureStore.ts` is not used by `Cartographic3DView`. "Textures settling" therefore means the first rendered frame after materials/glow textures are created, not async image loads.
  - `sceneHelpers.tsx` exports `disposeObjectTree` (line 166), already used for scene and carrier/depot group cleanup.
  - `src/styles/tokens.css` defines `--relic-void`, `--relic-panel`, `--relic-elevated`, `--relic-inset`, `--relic-border`, `--relic-border-strong`, `--relic-text`, `--relic-text-dim`, `--relic-text-muted`, `--relic-accent`, `--relic-accent-hi`, `--relic-accent-rgb`. No `prefers-reduced-motion` handling exists anywhere in `src` (also noted by Plan 36).
- **Non-goals:** No change to orbital math, Floating Origin, projection modes, or the Plan 24 race-guard semantics. No fake progress percentages. No new backend/IPC commands. No directory reshuffling.

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin
- [ ] No secrets, tokens, or personal paths committed
- [ ] Local Nadir AI Core stays opt-in and OFF by default; the overlay is pure shell UI and identical in Zero-AI Mode
- [ ] Plan 24 monotonic `activeSwitchSeq` race guards preserved: a stale switch never clears or rewrites a newer transition
- [ ] Live journal snapshot refreshes still never rebuild the scene or reset the camera (existing `bodiesTopologyKey` contract)
- [ ] Overlay adds no continuous timers or animation loops while `idle`

## 3. Architecture & State

### 3a. Transition state in `appStore.ts`

Add a dedicated, map-facing transition record (do not overload global `loading`):

```ts
type SystemTransitionPhase = "idle" | "switching" | "building-scene" | "settling" | "error";
systemTransition: {
  phase: SystemTransitionPhase;
  seq: number;                 // mirrors activeSwitchSeq of the owning switch
  fromAddress: number | null;
  toAddress: number | null;
  toName: string | null;       // resolved from snapshot.managedSystems when known
  startedAtMs: number;
  error: string | null;
};
beginSystemTransition(toAddress: number, toName?: string | null): number; // returns seq
markSystemTransitionPhase(seq: number, phase: SystemTransitionPhase, error?: string | null): void; // ignores seq !== current
endSystemTransition(seq: number): void; // -> idle, ignores stale seq
```

- `switchManagedSystem`: call `beginSystemTransition` right after `const seq = ++activeSwitchSeq` (resolve `toName` from `snapshot?.managedSystems` by address). On success, after `applyAdoptedSnapshot`, set phase `building-scene`. On failure, set phase `error` with the message. Stale `seq` returns leave the newer transition untouched.
- `applyAdoptedSnapshot` called from other paths (e.g. adoption/import) that changes `systemAddress`: if no transition is active, the view starts one itself (see 3b) so every address change is covered.
- `loadSnapshot` (initial load / layer change) does **not** start a transition unless `systemAddress` actually changed.

### 3b. State machine (driven by store + view)

```
idle ──switchManagedSystem() / systemAddress change──▶ switching
switching ──snapshot adopted (applyAdoptedSnapshot)──▶ building-scene
switching ──switch fails / stale-free error──────────▶ error
building-scene ──scene built for toAddress + first frame rendered──▶ settling
building-scene ──new bodies empty / build throws─────▶ error
settling ──camera framing applied + min visible time elapsed──▶ idle (fade out)
error ──auto after ~2.5 s, or Retry / Dismiss────────▶ idle
any ──newer switch (higher seq)─────────────────────▶ switching (restart, keep overlay visible)
```

- The view watches `snapshot?.systemAddress`. If it changes while `phase === "idle"` (journal-driven or adoption path), it begins a transition locally with the new name.
- If `Cartographic3DView` mounts while a transition is active (switch started from the probe drawer, which then calls `setActiveView("map3d")`), it picks up the current phase instead of restarting.
- Safety timeout: if `settling` is never reached within ~8 s, fade out and return to `idle` so the overlay can never get stuck.

### 3c. Persistent WebGL canvas (`Cartographic3DView.tsx`)

- Create the `THREE.WebGLRenderer`, its canvas, `ResizeObserver`, and DOM event listeners **once** in a mount-only effect (or lazily on first build and reuse). Store them in a `rendererRef`.
- The topology effect rebuilds only the `THREE.Scene`, cameras, controls and system groups; cleanup disposes scene objects via `disposeObjectTree` and controls, but **does not** call `renderer.dispose()` or `container.innerHTML = ""` on rebuild. Full `renderer.dispose()` + `forceContextLoss()` happens only on component unmount.
- Empty-bodies branch (lines 550–555): clear scene contents and labels but keep the canvas mounted; the overlay (or an inline "No orbital bodies recorded for <system>" message) covers the empty state.
- Keep the existing dependency contract: rebuild only on `bodiesTopologyKey` / `compressedLayout` / `projectionMode` changes.

### 3d. Overlay UI (new `src/components/map3d/SystemSwitchOverlay.tsx`)

Placed as a sibling of `containerRef` / `labelsLayerRef` inside the existing `relative … bg-[#090A0D]` viewport wrapper (around line 2401), above the label layer (`z-index` > 26).

- **Content:** small uppercase eyebrow `TRANSIT · SYSTEM SWITCH`, target system name (`toName ?? "System <address>"`) in the display face, body count once known (`N bodies`), and a phase line:
  - `switching` → "Loading orbital bodies…"
  - `building-scene` → "Building orbits…"
  - `settling` → "Framing system…"
  - `error` → "Couldn't load <system>" + the store `error` text, with **Retry** (re-calls `switchManagedSystem(toAddress)`) and **Dismiss**.
- Indeterminate thin progress sweep (no fake percentages), `aria-live="polite"`, `role="status"`.
- **Visuals:** translucent backdrop `color-mix(in srgb, var(--relic-void) 82%, transparent)` with slight blur, centered panel using `--relic-panel` / `--relic-border`, text `--relic-text` / `--relic-text-dim`, accent sweep `--relic-accent` / `--relic-accent-hi`. Use `var(--relic-*)` directly (aligned with Plan 36 token work; falls back gracefully to current token values).
- **Pointer behavior:** overlay blocks canvas pointer/keyboard camera input while visible (`pointer-events: auto`) so drags during the swap don't fight the new framing; HUD bars remain usable.
- **Anti-flicker timing:**
  - Show delay ~120 ms: if the whole transition finishes before this, never show the overlay (cached instant switches don't flash).
  - Once shown, minimum visible time ~450 ms.
  - Fade in ~160 ms, fade out ~240 ms (opacity only).
  - Rapid successive switches (A→B→C) keep the overlay up and just update the target name; timers reset per `seq`.

### 3e. Disposal, framing & settle detection

- Old system meshes, orbit lines, glow sprites and HTML labels are disposed/cleared by the existing rebuild cleanup (`disposeObjectTree(scene)`, `labelsLayer.innerHTML = ""`), now hidden behind the overlay.
- After the new scene is built, mark `settling`. Apply the initial whole-system framing (existing lines 1276–1320 logic) and, unless `prefers-reduced-motion`, optionally ease the camera a short distance (~6–8% dolly-in) over ~300 ms using `runtimeRef.frameCameraAt` targets.
- Consider the scene settled after the framing is applied and **two** animation frames have rendered (`requestAnimationFrame` twice) — then start the fade-out once the minimum visible time has elapsed, and call `endSystemTransition(seq)` on `transitionend`.

### 3f. Reduced motion

- Under `@media (prefers-reduced-motion: reduce)`: no sweep animation, no camera dolly, crossfade only (≤ 120 ms) or instant swap; timing guards still apply so nothing flickers.

### 3g. Optional 2D Orrery parity

`src/components/orrery2d/Orrery2DView.tsx` is SVG-based and reads the same `snapshot?.systemAddress` (line 334). If trivial, render the same `SystemSwitchOverlay` there driven by `systemTransition`; otherwise leave it for a follow-up. Not required for acceptance.

## 4. Phased Milestones & Acceptance Tests

- **M38.1 — Transition state:** add `systemTransition` + begin/mark/end actions to `appStore.ts`; wire `switchManagedSystem` (start, `building-scene` on adopt, `error` on failure, stale-`seq` safe).
  - Accept: switching from TitleBar sets `phase: "switching"` with the target name before the snapshot returns; a superseded switch does not reset the newer transition; failures land in `error`.
- **M38.2 — Persistent canvas:** split renderer lifetime from scene lifetime in `Cartographic3DView.tsx`; no `renderer.dispose()` / canvas removal on system switch or empty bodies; journal refreshes still don't rebuild.
  - Accept: the same `<canvas>` element (and WebGL context) survives A→B→A switches; no blank flash; camera behavior on journal updates unchanged.
- **M38.3 — Overlay:** add `SystemSwitchOverlay.tsx`, phase text, tokens, anti-flicker timing, input blocking, error/retry, reduced motion, safety timeout.
  - Accept: overlay fades in with target name, advances "Loading orbital bodies…" → "Building orbits…" → "Framing system…", stays ≥ ~450 ms once shown, never appears for sub-120 ms switches, fades out only after framing; reduced-motion shows a plain crossfade.
- **M38.4 — Settle & polish (optional 2D parity):** two-frame settle detection, optional dolly-in, optional `Orrery2DView` reuse; manual check across TitleBar, probe drawer and Galactic Regions switches.
  - Accept: all three switch entry points produce the same transition; switching to a system with zero bodies shows a clear message instead of a blank viewport.

**Verification (run only when Elite Dangerous is closed):** `npx tsc --noEmit`; `npm run tauri dev` via `start-ai-relic-dev.bat`; manually switch between managed systems in the 3D map from each entry point, rapid back-to-back switches, a failing switch (if reproducible), and Windows "Animation effects" off for reduced motion.

## 5. Risks & Edge Cases

- **Splitting the renderer lifecycle** touches a ~2,800-line component; keep the change mechanical (move creation/disposal, keep scene build intact) and verify event listeners are attached once, not per rebuild.
- **Context loss:** handle `webglcontextlost` / `webglcontextrestored` by rebuilding the scene on restore rather than leaving a dead canvas.
- **Same-system reselect:** `switchManagedSystem` to the already-active address should not show a transition.
- **Layer switches** (`activeLayer` global/architect) reload snapshots; only transition if `systemAddress` changes.
- **Probe drawer flow** switches system then navigates to `map3d`; the overlay must resume mid-transition on mount.
- **Plan 30 zoom / display profiles** change canvas size; the persistent renderer must still honor `ResizeObserver` resizes.
