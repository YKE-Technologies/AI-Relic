---
id: "21"
title: "Dynamic System 3D Fidelity, Barycentre Physics & Astrometry Hardening"
status: done
target_version: "v1.4.1"
priority: p0
ai_connectivity: high
depends_on:
  - "[[19-hip-88536-multi-system-switching-and-journal-intake]]"
  - "[[20-recursive-2d-orrery-and-multi-system-cloud-sync]]"
shipped_modules:
  - src/lib/orbital/projection.ts
  - src/lib/orbital/__tests__/orbital.test.ts
  - src/components/map3d/Cartographic3DView.tsx
  - src/components/map3d/BodyInspector.tsx
  - src-tauri/src/db/mod.rs
  - src-tauri/src/sourcing/system_assets.rs
tags: [plan, multi-system, map3d, barycentres, kepler, hip88536]
updated: 2026-12-27
---

# Plan 21: Dynamic System 3D Fidelity, Barycentre Physics & Astrometry Hardening

> **Status:** Done (`v1.4.1`, verified 2026-12-27: `43/43` Rust tests, `59/59` Vitest, `tsc && vite build` green)

## Delivered Scope

- **Asymmetric Binary & Nested Triple Physics (`projection.ts`, `orbital.test.ts`):** Added dedicated compact handling for extreme mass-ratio co-orbital pairs (`smaRatio > 6.0`, such as `HIP 88536 1/2` 76:1, `3/4` 121:1, and nested `Barycentre 25 / 5` 34:1) plus `ROOT_KEY = -1` and cycle guards for `bodyId = 0` single-star roots. Verified zero physical collisions across 10 epochs on the real 11-body `HIP 88536` dataset while preserving all `HIP 88323` golden vectors and zero-collision bounds.
- **Spansh Ring Hotspots & Genuses (`system_assets.rs`, `db/mod.rs`):** Parsed `rings[].signals.signals` into `ring_hotspots_json` and `signals.genuses` into `surface_genuses_json`, persisted in `upsert_system_body`, and verified deep barycentre parent reconstruction (`18->0`, `24->0`, `25->24`) via Rust unit tests.
- **Dynamic 3D Scene & Camera (`Cartographic3DView.tsx`, `BodyInspector.tsx`):** Stripped active `systemName` dynamically from 3D labels and dropdowns, generalized `isMajor` label visibility through nested planetary barycentre chains, dynamically generated quick-focus camera presets (Stars + top planetary barycentres) for non-HIP 88323 systems, scoped carriers/Lagrange pairs to the active system, and illuminated stars dynamically.
