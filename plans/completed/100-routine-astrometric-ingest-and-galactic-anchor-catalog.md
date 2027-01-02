---
id: 100
title: "Routine Astrometric Ingest Pipeline & Self-Owned Galactic Anchor Catalog"
status: done
target_version: v2.1
priority: P1
ai_connectivity: low
depends_on: [22, 39, 79, 84]
shipped_modules:
  - "data/galactic_anchors.json"
  - "src-tauri/src/sourcing/astrometric_ingest.rs"
  - "src-tauri/src/commands/astrometry.rs"
  - "src/lib/ipc/astrometry.ts"
tags: [galaxy, astrometry, ingest, anchors, superpowers, journals, flight-history, spansh]
updated: 2027-01-02
---

# Plan 100: Routine Astrometric Ingest Pipeline & Self-Owned Galactic Anchor Catalog

> **Antigravity Prompt (Standalone):**
> Implement Plan 100 ([`plans/backlog/100-routine-astrometric-ingest-and-galactic-anchor-catalog.md`](plans/backlog/100-routine-astrometric-ingest-and-galactic-anchor-catalog.md)): build a callable, resumable **Astrometric Ingest Routine** (`run_astrometric_ingest` Tauri IPC + Galactic Map toolbar trigger + polite background schedule) that continuously populates AI-Relic's own local star/system catalog from three verified sources: (1) all local Elite Dangerous `Journal.*.log` files & historical flight logs (lifting the 250-jump cap into an unbounded `visited_systems` + `flight_history_jumps` ledger), (2) a curated canonical **Galactic Anchors & Superpower Headquarters** registry (`data/galactic_anchors.json` covering Sol, Achenar, Alioth, Polaris, Shinrarta Dezhra, HIP 88323, HIP 88536, California Nebula, Colonia, Sagittarius A*, Beagle Point, Maia, Merope, etc., with multi-role tags such as `superpower_hq`, `permit_locked`, `nav_anchor`, `ytec_home`, `lore_landmark`), and (3) polite, read-only on-demand Spansh hydration for unhydrated anchors/visited hubs (strictly paused in Local-Only Mode and throttled while Elite Dangerous is running). Expose Anchor & Superpower HQ filter layers directly on `GalacticMapView.tsx` so our own self-contained Milky Way catalog works today and feeds seamlessly into Plan 84. Verify with `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.

---

## 1. Purpose

Right now, `GalacticMapView.tsx` plots our ~140 adopted `managed_systems`, Sol `(0, 0, 0)`, and a hard-capped 250-jump local journal tail (`galaxy_journal.rs`). That makes the map feel narrowly tethered to one bubble slice instead of growing organically into **YKE Technologies' own astrometric database**.

A dedicated, callable **Routine Astrometric Ingest** process lets AI-Relic steadily build and maintain its own clean, authoritative Milky Way catalog without shipping a bloated 500 MB third-party dump or leaking telemetry outbound:
- **Zero fake stars:** Every coordinate comes from real local journals, canonical astrometric anchors, or read-only Spansh dumps.
- **Dual-role Superpower HQ & Anchor classification:** Systems like **Sol** (Federation HQ + Galactic Origin), **Achenar** (Empire HQ + Permit-Locked), **Alioth** (Alliance HQ + Permit-Locked), and **Polaris** (Permit-Locked Thargoid/Lore Anchor) carry explicit structured roles so the Galactic Map can frame human space and deep-space expeditions cleanly at every zoom level.

---

## 2. Architecture

### 2.1 Curated Galactic Anchor & Superpower HQ Registry (`data/galactic_anchors.json`)
Bundled locally (zero network dependency to render) with exact `f64` galactic coordinates `[x, y, z]` in light-years and canonical `systemAddress`:

| Anchor System | Primary Role | Secondary Tags | Coordinates (LY) |
|---|---|---|---|
| **Sol** | Federation HQ | `superpower_hq`, `galactic_origin`, `permit_locked` | `[0, 0, 0]` |
| **Achenar** | Empire HQ | `superpower_hq`, `permit_locked` | `[67.5, -119.46875, 24.84375]` |
| **Alioth** | Alliance HQ | `superpower_hq`, `permit_locked` | `[-33.65625, 72.46875, -20.65625]` |
| **Polaris** | Permit-Locked Anchor | `lore_landmark`, `permit_locked`, `nav_anchor` | `[-322.6875, 194.59375, -212.4375]` |
| **Shinrarta Dezhra** | Pilots' Federation HQ | `pilots_federation`, `permit_locked`, `nav_anchor` | `[55.71875, 17.59375, 27.15625]` |
| **HIP 88323** | YTEC Primary Home | `ytec_home`, `trailblazers_hub` | exact `f64` from survey |
| **HIP 88536** | YTEC Colony Frontier | `ytec_colony`, `trailblazers_hub` | exact `f64` from DB |
| **California Sector BA-A e6** | California Nebula Anchor | `lore_landmark`, `ytec_origin` | verified coordinates |
| **Maia** / **Merope** | Pleiades Sector Anchors | `lore_landmark`, `thargoid_theatre` | verified coordinates |
| **Colonia** | Deep-Space Hub | `nav_anchor`, `deep_space_hub` | `[-9530.5, -910.28125, 19808.125]` |
| **Sagittarius A*** | Galactic Core | `galactic_core`, `nav_anchor` | `[25.21875, -20.90625, 25899.96875]` |
| **Beagle Point** | Rim Anchor | `galactic_rim`, `nav_anchor` | `[-1111.5625, -134.21875, 65269.75]` |

### 2.2 Local SQLite Astrometric Catalog (`galactic_systems` & `flight_history_jumps`)
- **`galactic_systems`:** Unified local star table keyed by `system_address` storing `name`, `x_ly`, `y_ly`, `z_ly`, `star_class`, `allegiance` (Major Faction), `controlling_faction` (Minor Faction), `anchor_roles_json`, `visit_count`, `first_visited_at`, `last_visited_at`, `source_provenance` (`anchor | local_journal | archived_journal | managed | spansh`), `hydrated_bodies` flag.
- **`flight_history_jumps`:** Unbounded jump ledger (`timestamp_utc`, `from_address`, `to_address`, `jump_dist_ly`, `ship_type`, `is_carrier_jump`, `provenance`) replacing the 250-jump ceiling in `galaxy_journal.rs`.

### 2.3 Callable & Scheduled Routine Ingest (`src-tauri/src/sourcing/astrometric_ingest.rs`)
Expose `run_astrometric_ingest(options)` via Tauri IPC (callable on-demand from Galactic Map & Settings -> Diagnostics/Data, plus optional polite automatic pass on app idle):
1. **Stage A (Instant Offline — < 200 ms):** Seed/reconcile `data/galactic_anchors.json` and all `managed_systems` into `galactic_systems`.
2. **Stage B (Local Journal Sweep — Resumable Cursor):** Incrementally parse all `FSDJump`, `Location`, `CarrierJump`, `FSSDiscoveryScan`, and `Scan` events across local `Journal.*.log` files (and optional user-selected backup folder from Plan 92 Pillar 10) into `galactic_systems` + `flight_history_jumps`, tracking per-file byte cursors so re-runs only scan new lines.
3. **Stage C (Polite Background Hydration — Strictly Skipped in Local-Only Mode):** For anchor systems or top-visited systems lacking full body/station metadata, hydrate up to `N` systems per batch (default `5`, polite `1.2 s` spacing, automatically paused while Elite Dangerous is actively flying) via our existing shared Spansh pipeline (`import_pipeline.rs`).
4. Emit live progress events (`astrometric://ingest-progress`) so the UI shows a quiet, non-blocking progress bar (`Ingested 1,420 systems · 14 anchors · 3,890 jumps`).

### 2.4 Galactic Map Surface (`GalacticMapView.tsx`)
- Add clean **Anchors & Superpower HQs** and **Visited Flight History** toggle pills in the Galactic Map layer bar.
- Distinguish Superpower HQs (`Federation`, `Empire`, `Alliance`, `Pilots' Federation`) with crisp distinct icons/rings and Permit-Locked markers (`Polaris`, `Sol`, `Achenar`, `Alioth`).
- Clicking any ingested star opens its system summary with 1-click **Hydrate & Open 3D System Map** or **Adopt into Workspace**.

---

## 3. Milestones

- **M100.1 — Curated Galactic Anchors Dataset (`data/galactic_anchors.json`):** Verified `f64` coordinates, `systemAddress`, and dual-role tags for all Superpower HQs, Polaris, California Nebula, Colonia, Sagittarius A*, Beagle Point, and YTEC anchors.
- **M100.2 — SQLite `galactic_systems` & Unbounded `flight_history_jumps`:** Schema migration + resumable journal ingest scanner (`src-tauri/src/sourcing/astrometric_ingest.rs`) lifting the 250-jump ceiling.
- **M100.3 — Callable `run_astrometric_ingest` IPC & Polite Hydration Queue:** Progress events, Local-Only guard, active-flight throttling, and Settings/Galactic Map "Run Astrometric Ingest" trigger.
- **M100.4 — Galactic Map Anchor & Visited Layers + Tests:** Render Superpower HQs, Permit-Locked anchors, and unbounded visited systems cleanly in `GalacticMapView.tsx`; add Rust + TypeScript tests.

---

## 4. Verification Checklist

- [ ] Running `run_astrometric_ingest` twice is 100% idempotent (zero duplicate jumps or systems).
- [ ] Local-Only Mode runs Stages A + B cleanly offline and makes zero outbound Spansh requests.
- [ ] Sol, Achenar, Alioth, Polaris, Shinrarta Dezhra, and HIP 88323 appear accurately with dual-role tags on `GalacticMapView`.
- [ ] `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/100-routine-astrometric-ingest-and-galactic-anchor-catalog.md`](plans/backlog/100-routine-astrometric-ingest-and-galactic-anchor-catalog.md) completely, then implement Milestones `M100.1` through `M100.4`:
> 1. Create `data/galactic_anchors.json` with verified `f64` coordinates, `systemAddress`, and multi-role tags (`superpower_hq`, `permit_locked`, `nav_anchor`, `ytec_home`, `lore_landmark`) for Sol, Achenar, Alioth, Polaris, Shinrarta Dezhra, HIP 88323, HIP 88536, California Sector BA-A e6, Maia, Merope, Colonia, Sagittarius A*, and Beagle Point.
> 2. Add `galactic_systems` and `flight_history_jumps` SQLite tables plus `src-tauri/src/sourcing/astrometric_ingest.rs` implementing resumable journal ingestion, anchor seeding, and Local-Only-safe polite Spansh hydration.
> 3. Expose `run_astrometric_ingest` and `get_astrometric_catalog_summary` via Tauri IPC with progress events (`astrometric://ingest-progress`).
> 4. Wire the **Superpower HQs & Anchors** layer, **Visited History** layer, and manual **Run Ingest** control into `GalacticMapView.tsx`, add unit tests, and run `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.
