---
id: 86
title: "Release AI Isolation, Bridge v2 Telemetry & Actions, and Cockpit / Dev-Agent Cursors"
status: completed
target_version: v1.8.2
priority: P1
ai_connectivity: Core
depends_on: [35, 53, 65, 85]
shipped_modules:
  - src-tauri/Cargo.toml
  - src-tauri/src/lib.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/control_bridge.rs
  - src/lib/buildFlags.ts
  - src/lib/ai/zeroAiMode.ts
  - src/lib/bridge/viewTelemetry.ts
  - src/lib/bridge/uiActions.ts
  - src/lib/bridge/agentCursorStore.ts
  - src/components/bridge/AgentCursorOverlay.tsx
  - src/lib/cursors/cockpitCursors.ts
  - src/components/shell/CockpitCursorLayer.tsx
  - src/components/settings/UiCustomizationPanel.tsx
  - scripts/relic-ctl.ps1
tags: [plan, security, release-isolation, control-bridge, cursors, ux]
updated: 2026-12-30
---

> **Antigravity Prompt:** Implement Plan 86 (`plans/backlog/86-release-ai-isolation-bridge-v2-and-cockpit-cursors.md`): (M86.1) Gate `ai_core` behind Cargo feature `ai-core` (OFF by default) and `control_bridge` behind `cfg(any(debug_assertions, feature = "dev-bridge"))` (OFF in default release builds, ON in `tauri dev` / `--features lab`), paired with `src/lib/buildFlags.ts` Vite tree-shaking and updated `rebuild-ai-relic.bat` / `start-ai-relic-dev.bat` `--lab` switches so the main release `.exe` ships 100% free of Nadir and loopback control bridge code; (M86.2) Add Bridge v2 tools (`get_view_telemetry`, `set_view_filter`, `dispatch_ui_action`) across `control_bridge.rs`, `ControlBridgeListener.tsx`, `scripts/relic-ctl.ps1`, and `<AgentCursorOverlay />` (dev-only multi-agent cursors with Antigravity emblem riding automatically on bridge actions); (M86.3) Ship main-build Zero-AI user cockpit cursors (`cockpitCursors.ts` + `<CockpitCursorLayer />` + Appearance Settings picker) with zero-lag hardware SVG tips and GPU-composited hover rings respecting Reduced Motion. Run `npx.cmd tsc --noEmit` and unit tests (`vitest` / `cargo check` when safe).

# Plan 86: Release AI Isolation, Bridge v2 Telemetry & Actions, and Cockpit / Dev-Agent Cursors

## Objective & Motivation

1. **Main-Release Security & Isolation (M86.1):** Nadir (`ai_core`) and the loopback Control Bridge (`control_bridge`) are not ready to ship in the public squadron `.exe`. Even though both default to OFF at runtime, compiling them out of the default release target eliminates the attack surface, strips Nadir UI/chunks completely from the release bundle, and lets `tauri dev` or explicit `--lab` builds keep full agent/AI workflows intact.
2. **Bridge v2 Interactive Inspection + Dev-Only Multi-Agent Cursors (M86.2):** Upgrade the dev/lab Control Bridge from passive screenshot capture to interactive inspection (`get_view_telemetry`, `set_view_filter`, `dispatch_ui_action`) so AI agents can query live 3D/Galaxy Map state, apply filters, and interact with controls directly. Automatically drive a dev-only `<AgentCursorOverlay />` from bridge actions (supporting multiple concurrent agents, each with its own label/accent and the Antigravity emblem inside the reticle) with zero manual choreography boilerplate.
3. **Main-Build User Custom & Animated Cockpit Cursors (M86.3):** Bring tactile life into the main build with zero AI dependency via 5 curated cockpit cursor presets in Settings -> Appearance (`System Default`, `Astrometric Crosshair`, `YTEC Containment Chevron`, `Live Fusion Reticle`, `Orbital Tracking Ring`). Hardware SVG tips guarantee zero pointer lag, while optional GPU-composited `translate3d` halos honor Reduced Motion and active theme tokens.

## Milestones

### M86.1: Hard Compile-Time Build Separation (`ai-core` & `dev-bridge`)
- Add Cargo features `[features]` to `src-tauri/Cargo.toml`: `default = []`, `ai-core = []`, `dev-bridge = []`, `lab = ["ai-core", "dev-bridge"]`.
- Gate `pub mod ai_core;` behind `#[cfg(feature = "ai-core")]` and `pub mod control_bridge;` behind `#[cfg(any(debug_assertions, feature = "dev-bridge"))]`. Gate `dev_mcp` behind `#[cfg(all(debug_assertions, feature = "ai-core"))]`.
- Provide minimal `#[cfg(not(...))]` command stubs in `src-tauri/src/commands.rs` (same pattern as `get_dev_mcp_status`) plus a `get_build_capabilities` read-only command so `generate_handler!` stays clean while zero `ai_core` or `control_bridge` code compiles into default release builds.
- Add `src/lib/buildFlags.ts` (`IS_AI_CORE_BUILD`, `IS_DEV_BRIDGE_BUILD`, `resolveBuildFlags`) and wire `zeroAiMode.ts`, `App.tsx`, `appStore.ts`, and `SettingsPage.tsx` so default release builds omit the AI Core Settings tab, lazy AI chunks, `<ControlBridgeListener />`, `<ControlBridgePanel />`, and `<AgentCursorOverlay />`.
- Update `rebuild-ai-relic.bat` and `start-ai-relic-dev.bat` with an optional `--lab` flag (`VITE_ENABLE_AI_CORE=true`, `VITE_ENABLE_DEV_BRIDGE=true`, `--features lab`).

### M86.2: Bridge v2 Interactive Inspection & Dev-Only Multi-Agent Cursors
- Add `src/lib/bridge/viewTelemetry.ts` (live telemetry + view filter handler registry with automatic DOM summary fallback) and register live providers in `GalacticMapView.tsx` and `Cartographic3DView.tsx`.
- Add `src/lib/bridge/uiActions.ts` (`click`, `hover`, `move`, `type`, `wheel`, `key` targeting selector, `data-bridge-id`, text label, or coordinates) and `src/lib/bridge/agentCursorStore.ts` (multi-agent cursor state with 6 s auto-fade and click ripple).
- Add `src/components/bridge/AgentCursorOverlay.tsx` (dev/lab-only pointer-events-none overlay displaying each active agent's reticle with Antigravity emblem and callsign pill, hidden during clean captures unless `showAgentCursors: true`).
- Register `get_view_telemetry`, `set_view_filter`, and `dispatch_ui_action` in `src-tauri/src/control_bridge.rs`, `ControlBridgeListener.tsx`, and `scripts/relic-ctl.ps1` (`telemetry`, `filter`, `act`).

### M86.3: Main-Build User Custom & Animated Cockpit Cursors
- Add `src/lib/cursors/cockpitCursors.ts` with 5 presets (`os`, `reticle-static`, `chevron-static`, `reticle-animated`, `telemetry-orbital`), data-URI SVG hardware cursors, and Reduced Motion fallback helpers.
- Persist `cursorStyle` inside `AccountUiPrefs` (`src/lib/uiPrefs.ts`), apply `data-cursor` / CSS custom cursor variables in `applyAccountUiPrefsToDocument`, and mount `<CockpitCursorLayer />` in `App.tsx` (only subscribes to pointer events when an animated preset is active and motion is not reduced).
- Add the **Cockpit Cursor** selector + live hover preview pad to `src/components/settings/UiCustomizationPanel.tsx`.

## Verification Plan
- `npx.cmd tsc --noEmit` exits `0`.
- Unit tests (`src/lib/__tests__/plan86IsolationAndCursors.test.ts`, updated `aiGate.test.ts`, `controlBridge.test.ts`) verify:
  - Main release build flags force `IS_AI_CORE_BUILD = false`, `IS_DEV_BRIDGE_BUILD = false`, `shouldListAiCoreSettingsTab(false) = false`, `resolveAiEnabled(..., false) = false`.
  - Lab build flags enable both; dev build enables `dev-bridge` without leaking `ai-core`.
  - `agentCursorStore` tracks multiple simultaneous agents cleanly and expires stale cursors.
  - `cockpitCursors` degrades animated presets to static hardware cursors under `motion === "reduced"`.
  - `cargo check --manifest-path src-tauri\Cargo.toml --release --jobs 4` (zero `ai_core` / `control_bridge`) and `--features lab` both compile cleanly when verified post-Elite.

---

> **Follow-Up Prompt:** Verify Plan 86 by running `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, `cargo check --manifest-path src-tauri\Cargo.toml --release --jobs 4`, `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and `cargo test --manifest-path src-tauri\Cargo.toml --features lab --jobs 4`. Confirm that `rebuild-ai-relic.bat` produces a clean Zero-AI main binary with no AI Core tab or Control Bridge panel, and that `start-ai-relic-dev.bat` exposes Bridge v2 (`telemetry`, `filter`, `act`) with multi-agent virtual cursors. Write `plans/review/86-review.md` and promote Plan 86 to `plans/completed/`.
