---
id: "20"
title: "Recursive 2D Orrery & Multi-System Cloud Colony Sync"
status: done
target_version: "v1.4"
priority: p1
ai_connectivity: high
depends_on:
  - "[[19-hip-88536-multi-system-switching-and-journal-intake]]"
shipped_modules:
  - src/lib/orbital/orreryLayout.ts
  - src/lib/orbital/__tests__/orreryLayout.test.ts
  - src/components/orrery2d/Orrery2DView.tsx
  - supabase/migrations/0009_multi_system_colony.sql
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands.rs
tags: [plan, multi-system, orrery2d, supabase, cloud-sync]
updated: 2026-12-27
---

# Plan 20: Recursive 2D Orrery & Multi-System Cloud Colony Sync

> **Status:** Done (`v1.4` — Stage 3 of [[18-squadron-factions-and-dynamic-systems]], verified 2026-12-27: `41/41` Rust tests, `57/57` Vitest, `tsc && vite build` green)
> **Depends on:** [[19-hip-88536-multi-system-switching-and-journal-intake]]
> **Goal:** Make `Orrery2DView.tsx` render arbitrary star/barycentre topologies recursively and extend Supabase colony sync (`0009`) to coordinate multi-system Trailblazers builds (`HIP 88323`, `HIP 88536`, and future YTEC colonies) across all approved Squadron colleagues.

---

## 1. Delivered Scope

- **Recursive 2D Orrery (`src/lib/orbital/orreryLayout.ts`, `src/components/orrery2d/Orrery2DView.tsx`):**
  - Replaced hardcoded HIP 88323 `Star A / Star B / Star C / Cluster BC` lanes with `buildOrreryTopology(bodies, systemName)`, which dynamically resolves the primary arrival star, walks root stars and multi-star barycentres recursively, pairs circumbinary gas-giant lanes automatically, renders nested moons/binary pairs with capped visual depth (`depth < 4`), and computes live system-scoped legend counts.
  - Added Vitest suite (`src/lib/orbital/__tests__/orreryLayout.test.ts`) verifying single-star, trinary `HIP 88323`, and dynamic `HIP 88536` topologies.
- **Multi-System Cloud Colony Sync (`supabase/migrations/0009_multi_system_colony.sql`, `ytec_client.rs`, `commands.rs`):**
  - Created `public.managed_systems` seeded with Primary Home `HIP 88323` and protected by `is_approved_ytec_member()` / `is_ytec_architect()` RLS.
  - Added backwards-compatible `system_address BIGINT NOT NULL DEFAULT 560182888811` columns and indexes on `hip88323_plans`, `hip88323_depots`, `hip88323_notes`, and `hip88323_bodies`.
  - Updated `ytec_client.rs` (`sync_global_ytec`, `apply_global_sync_to_sqlite`, `pull_managed_systems`, `push_managed_system`, `merge_managed_systems_into_sqlite`) and `commands.rs` so global plans, depots, carriers, and adopted managed systems sync independently per star system.

---

## 2. Verification Gate (Passed 2026-12-27)

- `cargo test --manifest-path src-tauri\Cargo.toml`: **41/41 passed** (including `syncs_multi_system_plans_depots_and_managed_systems_independently`).
- `npm.cmd run test`: **57/57 passed** (including 3 new `orreryLayout.test.ts` topology tests).
- `npm.cmd run build`: `tsc && vite build` clean with zero errors.
