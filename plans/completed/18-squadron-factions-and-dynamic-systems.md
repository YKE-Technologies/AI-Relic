---
id: "18"
title: "Squadron Registry, Associated Minor Factions & Dynamic System Intake (Umbrella)"
status: done
target_version: "v1.2.1-v1.4"
priority: p0
ai_connectivity: core
depends_on:
  - "[[17-integration-seams-and-v1-2-plan]]"
shipped_modules:
  - src-tauri/src/db/mod.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/bgs.rs
  - src-tauri/src/sourcing/system_assets.rs
  - src-tauri/src/journal/parser.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands.rs
  - src/components/social/SquadronPage.tsx
  - src/components/status/YtecTerritoryPanel.tsx
  - src/components/status/DynamicSystemProbeDrawer.tsx
  - src/components/shell/TitleBar.tsx
  - src/components/orrery2d/Orrery2DView.tsx
  - src/lib/orbital/orreryLayout.ts
  - supabase/migrations/0008_squadron_factions.sql
  - supabase/migrations/0009_multi_system_colony.sql
tags: [plan, umbrella, squadron, factions, multi-system, hip88536]
updated: 2026-12-27
---

# Plan 18: Squadron Registry, Associated Minor Factions & Dynamic System Intake (Umbrella)

> **Status:** Done (`v1.2.1`–`v1.4`, verified 2026-12-27 across all 3 stages: Stage 1 Squadron & Probe, Stage 2 [[19-hip-88536-multi-system-switching-and-journal-intake]], Stage 3 [[20-recursive-2d-orrery-and-multi-system-cloud-sync]])

Architectural umbrella delivering YKE Technologies' transition from hardcoded single-faction and single-system assumptions into a **Squadron-Centric Multi-Faction & Dynamic Multi-System Operations Platform**, keeping **HIP 88323** pinned as Primary Home while proving zero-baseline dynamic intake on **`HIP 88536`** (`Xenological Protection Agency`).

---

## Delivered Stages

- **Stage 1 (`v1.2.1`, Done):** Account-linked `squadrons` & `squadron_factions` registry (`0008_squadron_factions.sql`), multi-faction Spansh territory sync (`YKE Technologies` + `Xenological Protection Agency`), `SquadronPage.tsx`, and live read-only `DynamicSystemProbeDrawer.tsx`.
- **Stage 2 (`v1.3`, Done — [[19-hip-88536-multi-system-switching-and-journal-intake]]):** Transactional SQLite `system_address` composite-PK migration, `managed_systems` registry, dynamic SI `f64` Spansh Keplerian & barycentre ingester (`ingest_spansh_system_dump`), generalized `parser.rs` journal ingestion across adopted colonies, TitleBar **Managed System Switcher**, and 1-click **"Adopt into Workspace"** button.
- **Stage 3 (`v1.4`, Done — [[20-recursive-2d-orrery-and-multi-system-cloud-sync]]):** Recursive topology-agnostic `Orrery2DView.tsx` (`orreryLayout.ts` + Vitest suite) and multi-system Supabase colony sync (`0009_multi_system_colony.sql` + `ytec_client.rs`).
