---
id: "10"
title: "Live Ship & Multi-Commander System Map Tracking (f64 Kinematic Telemetry)"
status: done
target_version: "v1.0"
priority: p1
ai_connectivity: high
depends_on:
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src-tauri/src/journal/status.rs
  - src/lib/orbital/kinematics.ts
  - src/components/map3d/Cartographic3DView.tsx
  - supabase/migrations/0006_pilot_presence.sql
tags: [plan, telemetry, kinematics, map3d, presence]
updated: 2026-12-27
---

# Phase 10A: Live Ship & Multi-Commander System Map Tracking (f64 Kinematic Telemetry)

- **Status:** `Verified`
- **Target Area:** Rust Backend (`journal/status.rs`, `journal/mod.rs`, `db`, `sync`, `commands`) + Supabase (`0006_pilot_presence.sql`) + Frontend (`lib/orbital/kinematics.ts`, `Cartographic3DView`, `Orrery2DView`, `ProfileRosterPage`)
- **Depends On:** Phase 1 `f64` Kepler Engine, Phase 2 System Map, Phase 3 Journal Watcher, Phase 6/8 YTEC Supabase Auth

## 1. Goal
Visualize live ship position and movement on the HIP 88323 System Map (both `4D Compressed` and `1:1 Floating Origin`) and 2D Orrery for the local commander immediately, and dynamically for every opted-in logged-in YTEC colleague. Use a three-tier honest kinematic model grounded strictly in legal Elite Dangerous `Status.json` and `Journal.*.log` telemetry (zero memory reading, zero fake GPS drift).

## 2. Three-Tier Kinematic Model
1. **Tier 1 (`exact`):** Docked (`Docked`), Normal Space (`SupercruiseExit` / `SupercruiseDestinationDrop` / `FSDJump`), or Surface / Orbital Cruise / Glide (`Status.json` `HasLatLong` bit 21 -> exact body-local `(lat, lon, alt, heading)` converted to `f64` XYZ around live Keplerian body position).
2. **Tier 2 (`estimated` — Supercruise Corridor Physics):** Active when `Supercruise` (`Flags` bit 4) is set, `HasLatLong` is off, and `Status.json` provides a live HIP 88323 `Destination: { System, Body, Name }`. Integrates 1D progress along the live 4D corridor using HIP 88323's real 38-body gravity-well ceiling:
   $$v_{\text{well}}(\vec{x}) = \min\!\left(2001c,\ \min_i \left(0.18c \cdot \frac{r_{i,\text{LS}}^{0.82}}{\max(0.15, (M_i / M_\odot)^{0.22})}\right)\right)$$
   combined with the 7-second approach braking curve ($v_{\text{brake}} = d / 7\text{s}$), live SCO detection via `d(FuelMain + FuelReservoir)/dt`, and a self-calibrating per-pilot `pace_factor`.
3. **Tier 3 (`sector_only`):** Deep-space supercruise with no locked HIP 88323 target. Renders an honest pulsing sector ring near the last known anchor instead of guessing heading/throttle.

## 3. Multi-Commander Scaling (Dynamic for All Logged-In Users)
- Clients never stream 60 FPS XYZ over Supabase. Instead, opted-in commanders publish a compact ~200-byte `PilotKinematicAnchor` on state transitions (undock, SC entry, destination change, SCO burst, arrival) or every ~10s to `public.hip88323_pilot_presence` (strict `approved = true` RLS).
- Every client runs the exact same deterministic `f64` kinematic solver locally at 60 FPS for all active pilots in HIP 88323.
- Per-user privacy switch: `off` | `docked_only` | `live_telemetry`.

## 4. Verification Gate
1. `cargo test` passes `Status.json` bitmask parsing, SCO fuel-burn detection, and `PilotKinematicAnchor` state-transition tests.
2. `npm.cmd run test` passes `f64` gravity-well transit timing (`Star A -> A 1` ~35–55s, `Star A -> B 3` ~2.5–4 min standard / ~25–55s SCO), spherical `(lat, lon, alt)` conversion, and Tier 3 sector fallback tests.
3. `npm.cmd run build` passes cleanly and live visual check confirms crisp ship chevrons, corridor line, live flight HUD pill, and 0 console errors.
