---
id: "31"
title: "In-Game Glanceable Flight & Hauling Status Strip: Shell-Wide Live Pilot, Dock, Destination & Hold-Match HUD"
status: planned
target_version: "v1.5.3"
priority: p1
ai_connectivity: low
identity: Grok
depends_on:
  - "[[30-per-display-viewport-and-compact-profiles]]"
shipped_modules: []
tags: [plan, grok, shell, ui, hud, in-game, hauling]
updated: 2026-12-27
---

# Plan 31: In-Game Glanceable Flight & Hauling Status Strip — Shell-Wide Live Pilot, Dock, Destination & Hold-Match HUD

> **Status:** Planned (`v1.5.3`)
> **Identity:** Grok
> **Depends on:** [[30-per-display-viewport-and-compact-profiles]] (soft dependency: the strip should follow the per-display density/compact profile; it can be built independently)
> **Goal:** Give Dylan one glanceable, always-visible status strip in the app shell that shows where he is, where he is headed, what is docked, what is in the hold, and how much of that hold the active construction depots still need, on every workspace, so he never has to switch to the 3D Map or Construction > Hauling just to check while flying in Elite Dangerous on the small secondary drawing tablet.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Follow-up to Dylan's 2026-12-27 voice-call request to get the app shell together before Nadir. He uses AI-Relic on the small secondary drawing tablet (`DISPLAY2`) under the primary monitor while flying in Elite Dangerous (Odyssey). Plan 30 makes the layout fit that display; this plan makes the live in-game state readable at a glance on it.
- **Current Gap:** Live flight and hauling state is scattered and only visible on a few screens.
  1. **The shell footer is the only cross-screen status, and it is minimal.** The `<footer>` in `src/App.tsx` (`h-7`, `text-[10px]`, `text-[#5A6275]`) prints `CMDR <name> · <shipType> · SYS: <currentSystem> · CARGO: <cargoCount>t`. It omits `pilot.currentBodyName`, `pilot.docked` / `pilot.dockedStation`, flight mode, destination, hold capacity, and any depot match. Its muted color and 10 px size make it hard to read on the physically small tablet.
  2. **The live flight HUD pill lives only inside the 3D Map.** `src/components/map3d/Cartographic3DView.tsx` renders the "Bottom-Right Live Commander Flight Telemetry Pill" only when `!embedded && liveTelemetry?.selfAnchor?.inHip88323`, showing confidence (`EXACT` / `EST` / `SECTOR`), `SCO`, and mode/destination text (`SC → <destName>`, `GLIDE`/`ORBITAL` · body, `DOCKED · <originStationName>`, or `mode`). On Dashboard, Construction, Carriers, Mining, or any other workspace this information is not shown at all, and it disappears even on the 3D Map when the pilot is outside HIP 88323.
  3. **Hold vs depot match is confined to two pages.** `ActiveShipCargoBar` (`src/components/construction/ActiveShipCargoBar.tsx`) computes hold fill (`cargoCount / profile.shipCargoCapacity`) and `DEPOT MATCH` tons (`summary.matchesDepot`, the hold tonnage active depots still need), and `DockedStationBanner` shows the docked station market. Both are rendered only in `ConstructionPage.tsx` (and only when `subTab === "hauling"`) and in `CommoditiesPage.tsx`.
  4. **The Dashboard landing view is not flight-aware.** `src/components/dashboard/DashboardPage.tsx` hero shows `Active Vessel`, `System`, and `Hold: <cargoCount> t`, but not dock state, body, destination, hold capacity, or depot match. `activeView` starts at `"dashboard"` on every launch (`src/store/appStore.ts`), so this is the first screen seen.
  5. **Data already exists in the store.** `snapshot.pilot` (`PilotState`: `shipType`, `currentSystem`, `currentBodyName`, `docked`, `dockedStation`, `cargoCount`, `cargo`) and `liveTelemetry.selfAnchor` (`PilotKinematicAnchor`: `mode`, `confidence`, `destName`, `originStationName`, `latLonAlt`, `scoActive`, `inHip88323`) are already pushed into `useAppStore` by `subscribeTelemetryPushEvents` in `App.tsx`. No new backend data is needed.
- **Non-Goals:** Any Nadir / AI Core change (Plan 26's `[FLIGHT]` block is Nadir prompt context, not shell UI, and reads this plan's shared helper); monitor detection, zoom, and density profiles (Plan 30); multi-system data isolation fixes (Plan 24); changing the 3D Map pill, `f64` orbital math, or the Floating Origin; pop-out or overlay windows on top of the game.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] Status strip is read-only local UI over existing journal/telemetry state; respects the existing telemetry privacy mode and adds no network calls

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** No schema change. Strip visibility/collapse preference lives in `localStorage` next to the existing UI prefs.
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`):** None required. Reuse `snapshot` and `liveTelemetry` already in `useAppStore`.
- **Shared derivation (`src/lib/telemetry/flightStatus.ts`, new) — canonical shared utility:** `deriveFlightStatus` plus the hold-to-depot match helper are the single source of truth for flight status and hold-versus-depot overlap. Later consumers (Plan 26 `[FLIGHT]` block, Plan 28 `get_flight_status` / `match_hold_to_depots`, and Plan 35 `ShellContext` / brief pills) call this module instead of re-deriving the same values.
  - `deriveFlightStatus(pilot, selfAnchor, profile, depots)` returns a plain view model: `{ shipLabel, system, body, docked, dockedStation, modeLabel, destination, confidence, scoActive, cargoTons, cargoCapacity, fillPct, depotMatchTons }`.
  - Move the mode/destination text logic from the 3D Map pill (`SC → destName`, `GLIDE`/`ORBITAL` · body, `DOCKED · station`, `mode.toUpperCase()`) into this helper so the strip and the pill format identically. Do not change the pill's behavior in this plan beyond optionally calling the shared helper.
  - Compute `depotMatchTons` with the same rule as `ActiveShipCargoBar` (`sum(min(holdCount, depotRemaining))` over active, non-complete, non-failed depots), ideally by extracting that summary into a shared function so the numbers cannot drift.
  - Do not gate on `inHip88323`; show the pilot's actual `currentSystem` so the strip stays correct when flying elsewhere.
- **UI Surface — `src/components/shell/FlightStatusStrip.tsx` (new), mounted in `src/App.tsx`:**
  - Replace or upgrade the existing `<footer>` status bar so it is present on every workspace. Keep the watcher status on the right (`WATCHER: LIVE ...`) or fold it into a compact indicator.
  - Segments, left to right: ship · system / body · state chip (`DOCKED <station>`, `SC → <destination>`, `GLIDE`, `ORBITAL`, `NORMAL SPACE`, `OFFLINE`) · hold `<tons>/<capacity> t` with a thin fill bar · `DEPOT MATCH <n> t` chip when `> 0`.
  - Glanceable styling: larger than the current 10 px muted text (e.g. 11–12 px, `text-[#EDF2FA]` for values), high-contrast state colors (docked green, supercruise cyan, depot match green), and truncation with `title` tooltips for long station/body names.
  - Click targets: the state/location segment opens the 3D Map; the hold / depot-match segment opens Construction (Hauling). Use `setActiveView`.
  - Respect Plan 30 density: in `compact` / `tablet-hud` density keep a single row and drop secondary labels first; allow a persisted collapse to the minimal current footer (`relic.ui.statusStrip`).
  - When `pilot.cmdrName` is missing, keep the existing fallback text.
- **Optional Dashboard tie-in (`DashboardPage.tsx`):** Show the same derived dock/destination/hold-capacity/depot-match values in the hero line so the landing screen matches the strip. Keep this small.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M31.1** | `deriveFlightStatus` helper and shared depot-match calculation | Vitest: docked pilot shows `DOCKED <station>`; supercruise with `destName` shows `SC → <dest>`; glide/orbital shows body; missing telemetry falls back to journal `pilot` fields; `depotMatchTons` equals `ActiveShipCargoBar`'s `summary.matchesDepot` for the same inputs; pilot outside HIP 88323 still reports its system. |
| **M31.2** | `FlightStatusStrip` mounted in `App.tsx` in place of / upgrading the footer | Manual dev check: strip visible on Dashboard, 3D Map, Construction, Carriers, Mining, and Comms; values update live on journal/telemetry push without reload. |
| **M31.3** | Click-through navigation, compact density behavior, persisted collapse | Manual dev check: clicking location opens 3D Map, clicking hold opens Construction Hauling; compact/tablet density keeps one row; collapsed state survives restart. |
| **M31.4** | Optional Dashboard hero tie-in; verification | Dashboard hero matches strip values. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run when Elite Dangerous is not running). |
| **M31.5** | In-game end-to-end check on the secondary drawing tablet | With AI-Relic on `DISPLAY2`, undock, enter supercruise toward a depot, dock, and deliver cargo: the strip reflects each state and the depot match drops after delivery, readable at a glance without leaving the current workspace. |

---

## 5. Risks & Edge Cases

- **Vertical space on the tablet:** The strip must not steal meaningful height from content on the small display; keep it one row and honor compact density and collapse.
- **Stale or estimated telemetry:** `confidence` can be `estimated` or `sector_only`, and `selfAnchor` can be null when telemetry privacy is `off` or the game is closed. Fall back to journal `pilot` state and show a subtle estimated marker rather than wrong precision.
- **Privacy mode:** Respect `liveTelemetry.privacyMode`; the strip is local-only, but should not surface data the user chose to disable.
- **Duplicate indicators:** The 3D Map pill and the strip may show the same text; acceptable, but formatting must match via the shared helper.
- **Depot scope:** Depot match is across active depots in the loaded snapshot; multi-system scoping issues belong to Plan 24 and must not be re-solved here.
- **Performance while gaming:** Derive with `useMemo` from existing store updates; no polling or timers, since Elite Dangerous runs on the 16 GB machine.
- **Pen/touch input:** Click targets must be large enough for drawing-tablet pen taps.
