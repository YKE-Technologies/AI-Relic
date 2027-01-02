---
id: "115"
title: "Thargoid Barnacle Xenobiological Survey, Meta-Alloy Depletion Ledger & HIP 88323 Viability Audit"
status: done
target_version: "v2.3"
priority: P2
ai_connectivity: low
depends_on:
  - "[[96-per-user-and-squadron-astrometric-bookmarks]]"
  - "[[100-routine-astrometric-ingest-and-galactic-anchor-catalog]]"
shipped_modules:
  - "src/lib/science/barnacleViability.ts"
  - "src-tauri/src/db/barnacles.rs"
  - "src-tauri/src/commands/barnacles.rs"
  - "src/lib/ipc/barnacles.ts"
  - "src/components/science/XenobiologyPage.tsx"
  - "supabase/migrations/0029_barnacle_depletion.sql"
tags: [plan, xenobiology, thargoid, barnacles, meta-alloys, hip88323, roleplay, depletion, analytics]
updated: "2027-01-02"
---

# Plan 115: Thargoid Barnacle Xenobiological Survey, Meta-Alloy Depletion Ledger & HIP 88323 Viability Audit

> **Antigravity Prompt (Standalone):**
> Implement Plan 115 ([`plans/backlog/115-thargoid-barnacle-xenobiology-and-meta-alloy-depletion-ledger.md`](plans/backlog/115-thargoid-barnacle-xenobiology-and-meta-alloy-depletion-ledger.md)):
> 1. **Offline Barnacle Corpus Ingest (`scripts/ingest_barnacle_survey.py` -> SQLite `thargoid_barnacles` + `barnacle_bodies`):** Import confirmed Thargoid Barnacle site coordinates (Pleiades, California, Witch Head, Coalsack, Barnacle Forests) and full planetary telemetry from read-only Canonn + Spansh body dumps (body class, surface temperature `K`, gravity `g`, atmosphere, volcanism, elemental `materials_json`, nebula region, `x/y/z` `f64` coordinates).
> 2. **Private Meta-Alloy Depletion & Overharvesting Ledger (`supabase/migrations/0028_barnacle_depletion.sql` + SQLite `barnacle_observations`):** Track per-site harvest states (`ripe`, `partial`, `depleted`, `unknown`), ripe spike counts, last-verified UTC, and automatic journal detection (`MaterialCollected` `MetaAlloys` + `Status.json` lat/lon proximity) strictly inside local SQLite + private YTEC Supabase (zero outbound public telemetry).
> 3. **Empirical Habitat Model & HIP 88323 Viability Evaluator (`src/lib/xenobiology/barnacleHabitat.ts`):** Compute real empirical `min / P10 / median / P90 / max` envelopes for temperature, gravity, body class, atmosphere, volcanism, and surface elements across all confirmed Barnacle worlds, then score every landable body in **HIP 88323** (and any active managed system) to determine whether a Barnacle could survive there or if the system is thermally/geologically unsuitable.
> 4. **Xenobiology Survey Workspace (`src/components/xenobiology/BarnacleSurveyPage.tsx`):** Three focused sub-tabs (**Depletion Ledger**, **Habitat Envelope Analytics**, **HIP 88323 Viability Audit**) with Planetary Map `lat/lon` pins and 1-click `<CopyChip />` system copy.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

> **Status:** Planned (v2.3 Roleplay & Scientific Operations)
> **Goal:** Build YKE Technologies' private xenobiological database of Thargoid Barnacles and Meta-Alloy overharvesting cycles, culminating in a data-driven empirical verdict on whether **HIP 88323** could host a Barnacle or is too hot / geologically incompatible.

---

## 1. Scientific & Roleplay Premise

- **Community Blind Spot:** Public tools catalog static Barnacle coordinates, but almost nobody tracks live **Meta-Alloy depletion / overharvesting cycles** caused by heavy player mining traffic. Pilots routinely jump 300+ LY to a famous site only to find every ripe spike stripped bare.
- **YKE Technologies Lore Tie-In:** The AI Relic itself was salvaged from the **California Nebula** (one of the core Thargoid Barnacle regions). Evaluating whether **HIP 88323** (`560182888811`) shares the thermal, atmospheric, volcanic, and elemental signature of confirmed Barnacle worlds bridges hard in-game science with YTEC's colony narrative.
- **Strict Zero Fabricated Data Rule:** Every habitat envelope (temperature bounds, body class frequency, volcanism correlation, elemental baselines) and every HIP 88323 viability score is computed deterministically from real imported Canonn + Spansh + local Journal body telemetry.

---

## 2. Architecture & Schemas

### 2.1 Offline Seed & Local SQLite Tables (`src-tauri/src/db/schema.rs`)
1. **`thargoid_barnacles` (Known Sites Catalog):**
   - `site_id TEXT PRIMARY KEY` (e.g. `pleiades:merope_5c:1`)
   - `system_address INTEGER`, `system_name TEXT NOT NULL`, `x REAL`, `y REAL`, `z REAL` (`f64` LY)
   - `body_name TEXT NOT NULL`, `latitude REAL NOT NULL`, `longitude REAL NOT NULL`
   - `nebula_region TEXT NOT NULL` (`Pleiades` | `California` | `Witch Head` | `Coalsack` | `Other`)
   - `site_class TEXT NOT NULL` (`single` | `double` | `forest` | `matrix`)
   - `body_sub_type TEXT`, `surface_temp_k REAL`, `gravity_g REAL`, `atmosphere_type TEXT`, `volcanism_type TEXT`
   - `materials_json TEXT NOT NULL DEFAULT '{}'` (elemental surface percentages: `Iron`, `Nickel`, `Sulphur`, `Carbon`, `Yttrium`, `Polonium`, etc.)
   - `source_attribution TEXT NOT NULL` (e.g., `Canonn Research / Spansh`)
2. **`barnacle_observations` (Private YTEC Meta-Alloy Depletion Ledger):**
   - `id TEXT PRIMARY KEY`
   - `site_id TEXT NOT NULL REFERENCES thargoid_barnacles(site_id)`
   - `user_id TEXT NOT NULL`, `cmdr_name TEXT NOT NULL`
   - `state TEXT NOT NULL CHECK (state IN ('ripe', 'partial', 'depleted', 'unknown'))`
   - `ripe_spikes INTEGER`, `meta_alloys_collected INTEGER DEFAULT 0`
   - `note TEXT NOT NULL DEFAULT ''`
   - `observed_at TEXT NOT NULL`, `synced INTEGER NOT NULL DEFAULT 0`

### 2.2 Private Squadron Sync (`supabase/migrations/0028_barnacle_depletion.sql`)
- `public.ytec_barnacle_observations` with `ENABLE ROW LEVEL SECURITY`, `REVOKE ALL FROM anon`, `SELECT/INSERT` gated by `public.is_approved_ytec_member()`, and `DELETE` restricted to owner or `is_ytec_moderator_or_above()`.
- **Zero Outbound Public Telemetry:** Depletion reports sync only within YKE Technologies' private Supabase instance (and stay 100% local in Local-Only Mode).

### 2.3 Automatic Journal & Telemetry Detection (`src-tauri/src/journal/parser.rs`)
- When a pilot collects `MetaAlloys` (`MaterialCollected` / `Cargo` delta) or lands (`Touchdown` with `Latitude`/`Longitude`) within `5 km` of a cataloged `thargoid_barnacles` site, surface a quiet 1-click prompt or auto-log an observation (`ripe` + collected count, or let the pilot tap **Mark Depleted** if spikes were barren).

---

## 3. Empirical Habitat Model & HIP 88323 Viability Engine (`src/lib/xenobiology/barnacleHabitat.ts`)

Pure TypeScript statistical engine (zero fabricated constants — derived dynamically from the loaded `thargoid_barnacles` corpus):
1. **Empirical Distributions (`computeBarnacleHabitatEnvelope(sites)`):**
   - **Body Class Breakdown:** % High Metal Content vs. Metal-Rich vs. Rocky vs. Icy.
   - **Surface Temperature (`K`):** `min`, `p10`, `median`, `p90`, `max`, plus histogram buckets (`< 200 K`, `200–350 K`, `350–500 K`, `500–700 K`, `> 700 K`).
   - **Gravity (`g`):** `min`, `p10`, `median`, `p90`, `max`.
   - **Atmosphere & Volcanism:** Exact frequency tables (e.g., `No atmosphere` vs. tenuous Odyssey atmospheres; `Silicate Vapour` / `Iron Magma` / `None`).
   - **Elemental Composition Baseline:** Mean and `P10–P90` ranges for every surface material reported on Barnacle worlds.
2. **System Viability Scorer (`evaluateSystemBarnacleViability(bodies, sysCoords, envelope)`):**
   - Evaluates every landable body in **HIP 88323** (or any adopted system) against the empirical envelope:
     - **Thermal Fit:** Inside `[P10, P90]` -> `Optimal`; inside `[min, max]` -> `Marginal`; above `max` -> **`Too Hot`** (showing exact delta `+ΔK` above the hottest known Barnacle world!).
     - **Body Class & Gravity Fit:** Matches confirmed landable classes and gravity range.
     - **Atmosphere & Volcanism Fit:** Matches observed Barnacle atmosphere/volcanism distributions.
     - **Elemental Overlap:** Cosine/range overlap against the empirical Barnacle surface material signature.
     - **Nebula Distance (`f64` LY):** Exact 3D Euclidean distance from HIP 88323 to Pleiades (`Merope`), California (`California Sector BA-A e6`), Witch Head, and Coalsack.
   - Outputs a per-body breakdown table + system-wide scientific verdict (*"Thermally Viable Candidate"*, *"Too Hot — Exceeds Empirical Ceiling"*, or *"Geologically Incompatible"*).

---

## 4. UI Surface (`src/components/xenobiology/BarnacleSurveyPage.tsx`)

1. **Tab 1 — Meta-Alloy Depletion Ledger:**
   - Filter by Nebula, Depletion State (`Ripe`, `Partial`, `Depleted`, `Stale > 14d`), Site Class (`Forest`, `Double`, `Single`), and search.
   - Shows `f64` distance from active system, site class, last-verified state badge, **Overharvest Risk** indicator (derived from recent depletion frequency), `<CopyChip />` system name, **Pin on Planetary Map**, and 1-click **Log Ripe / Mark Depleted**.
2. **Tab 2 — Empirical Habitat Envelope:**
   - Visual distribution bars for Body Type, Temperature (`K`), Gravity (`g`), Atmosphere, Volcanism, and top Elemental Materials computed live from all imported Barnacle bodies.
3. **Tab 3 — HIP 88323 Viability Audit:**
   - Compares every landable body in HIP 88323 (and lets you switch to any adopted colony system) directly against the empirical Barnacle habitat envelope, highlighting exact temperature margins (`K` vs. Barnacle `P90` / `Max`) and elemental/volcanic matches.

---

## 5. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M115.1 — Offline Barnacle & Planetary Telemetry Ingest** | Write read-only `scripts/ingest_barnacle_survey.py` combining public Canonn Barnacle coordinates with Spansh planetary telemetry (`temp_k`, `gravity`, `atmosphere`, `volcanism`, `materials`) into a compact bundled seed JSON/SQLite table. | Verified real corpus (> 100 confirmed sites across Pleiades, California, Witch Head, Coalsack) with zero fabricated values. |
| **M115.2 — SQLite & Private Supabase Depletion Ledger** | Add `thargoid_barnacles` + `barnacle_observations` SQLite tables, `0028_barnacle_depletion.sql` RLS migration, Tauri IPC (`list_barnacle_sites`, `log_barnacle_observation`, `sync_barnacle_observations`), and automatic journal proximity detection. | Rust unit tests for depletion state transitions, RLS privacy, and Local-Only Mode compliance. |
| **M115.3 — Empirical Habitat Engine & HIP 88323 Evaluator** | Implement `src/lib/xenobiology/barnacleHabitat.ts` + `barnacleHabitat.test.ts` computing empirical envelopes and scoring HIP 88323 landable bodies. | Vitest suite verifying percentile math, `"Too Hot"` detection, and elemental/volcanism matching. |
| **M115.4 — Xenobiology Survey UI & Planetary Map Pins** | Build `BarnacleSurveyPage.tsx` (Depletion Ledger, Habitat Analytics, HIP 88323 Viability Audit) and wire Barnacle `lat/lon` pins into `PlanetaryMapView`. | `tsc --noEmit`, `vitest run`, `cargo test --jobs 4`, `uiTokenAudit.test.ts` green. |

---

## 6. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/115-thargoid-barnacle-xenobiology-and-meta-alloy-depletion-ledger.md`](plans/backlog/115-thargoid-barnacle-xenobiology-and-meta-alloy-depletion-ledger.md). Implement M115.1 (read-only Canonn + Spansh Barnacle planetary ingest), M115.2 (SQLite + `0028_barnacle_depletion.sql` private depletion ledger + journal detection), M115.3 (`barnacleHabitat.ts` empirical envelope & HIP 88323 viability scorer + unit tests), and M115.4 (`BarnacleSurveyPage.tsx` + Planetary Map pins). Verify all TS, Vitest, and Rust suites pass before committing.
