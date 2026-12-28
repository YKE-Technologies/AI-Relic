---
id: "17"
title: "Closing Integration Seams, Lore Seed, Squadron Gallery & v1.2 Hardening"
status: done
target_version: "v1.2"
priority: p0
ai_connectivity: high
depends_on:
  - "[[15-squadron-bank-credits-and-ranks]]"
  - "[[16-galactic-lore-timeline]]"
shipped_modules:
  - src/lib/comms/shareCard.ts
  - src/components/social/GalleryPage.tsx
  - src-tauri/resources/lore_seed.sqlite
  - supabase/migrations/0007_gallery_storage.sql
tags: [plan, v1.2, integration, gallery, lore-seed]
updated: 2026-12-27
---

# Plan 17: Closing Integration Seams & v1.2 Release Hardening

## Verbatim Architectural Diagnosis (2026-12-21)

Stepping back across the whole codebase, here are the five real places where the app feels disconnected or still has meaningful gaps:

**1. Workspaces are still cul-de-sacs (nothing feeds into Comms or each other)**
We have strong individual tools (`Construction`, `Mining`, `Carriers`, `YTEC Territory`, `Lore Archive`), but they do not talk to one another yet. If you spot a conflict in `YTEC Territory`, a Steel bottleneck in `Construction`, a ring hotspot in `Mining`, or a key GalNet/Beacon clue in `Lore Archive`, there is no one-click **Share to Comms** action to drop a clickable ops card into `#general` or `#hauling`. Similarly, your `Pinned Commodities` wishlist from `Commodities` does not surface on `Dashboard` or filter `Construction`, and `Dashboard` does not yet surface `YTEC Territory` conflict/retreat alerts or unread `Comms` messages.

**2. Fresh-install lore seeding gap (works on your PC, empty for a friend)**
Your local `relic.db` now has `3,575` GalNet dispatches (`3301–3312`), `729` Tourist Beacons, `88` Codex articles, `343` Timeline events, `40` Field Logs, and `359` Community Goals because we ingested them directly into your `%APPDATA%` database. If you hand a release `.exe` to a squadron colleague today, their fresh `relic.db` would start with zero Beacons, zero Codex, zero Timeline, zero Field Logs, and only post-3306 GalNet. Bundling a single compressed read-only lore seed (or pre-built `lore_seed.sqlite` Tauri resource) that hydrates on first launch fixes that cleanly for every user.

**3. Two visual generations side by side**
The newer pages (`Dashboard`, `Lore Archive`, `Timeline`, `Tourist Beacons`, `Codex`, `Field Logs`) share a tight full-width 3-column HUD layout with dynamic-height cards and filter pill bars. Older pages (`2D Orrery`, `Carriers`, `System Overview`, `Comms`) still use the earlier vertical card-stack style and behave differently at `85%` zoom on `1920×1080` (`2D Orrery` spacing is still the biggest visual holdout).

**4. Scope framing between HIP 88323 and YTEC's 387-system territory**
`YTEC Territory` (`387` systems, `136` controlled) currently sits under a header titled `"HIP 88323 System Factions"`, and clicking a system in `YTEC Territory` or `Tourist Beacons` does not yet show its distance in LY from `HIP 88323` or from your current ship even though we already store `(x, y, z)` coordinates. Clarifying that `HIP 88323` is your **Focus Colony** while `YTEC Territory` is your **Squadron BGS Pulse** (and showing distance in LY + conflict alerts on `Dashboard`) would make the two halves feel intentional rather than bolted on.

**5. Unverified 2-user seams and uncommitted state**
Multi-user Supabase sync (`architect` vs. `hauler` RLS, shared claims, E2EE DM exchange with a second real colleague) and live Frontier cAPI carrier login are still only 1-user / unit-test verified. On top of that, today's entire wave of work is still uncommitted in git.

---

## Bona Fide Execution Plan (5 Sequenced Milestones)

### Milestone A — Seal & Tag `v1.2.0` Baseline (Addresses Issue #5, Part 1)
- **Goal:** Lock today's verified wave (`37/37` Rust tests, `50/50` Vitest, clean production `vite build`) into a clean commit and annotated tag `v1.2.0` before layering cross-tab wiring on top.
- **Scope:** Stage all tracked code, docs, and `relic-lab` v2.1 configs/scripts (strictly excluding `docs/issues/_SCRATCH.md`, `ui-captures/`, `relic-lab/work/`, and `relic-lab/outputs/` binaries).
- **Acceptance Gate:** `git status` shows only untracked local scratch/captures; `git tag v1.2.0` created.

---

### Milestone B — Cross-Modal Ops Bridge & Dashboard Pulse (Addresses Issue #1 & Issue #4)
- **Goal:** Eliminate workspace cul-de-sacs and unify `HIP 88323` (Focus Colony) with `YTEC Territory` (387-system Squadron BGS Pulse).
- **Concrete Changes:**
  1. **Structured `Share to Comms` Action (`src/lib/comms/shareCard.ts`):** Add a single reusable helper + button (`Share to Comms`) on:
     - `YtecTerritoryPanel.tsx` (conflict/retreat system alert card)
     - `LoreArchivePage.tsx` / `TimelineView.tsx` (lore clue / dispatch citation card)
     - `ConstructionPage.tsx` (depot shortage card)
     - `MiningPage.tsx` (ring hotspot / Rhino yield summary)
     Posts a compact formatted message with an embedded `[JUMP:view:id]` tag into `#general` or `#hauling` (`sendChannelMessage`), and `CommsPage.tsx` renders `[JUMP:...]` as a clickable one-click jump button back to that exact view!
  2. **Distance in LY in `YtecTerritoryPanel.tsx`:** Compute 3D Euclidean distance `sqrt((x-hx)^2 + (y-hy)^2 + (z-hz)^2)` from `HIP 88323` (`snapshot.starPosLy`) right in the sortable table (`Dist LY` column, sortable ascending/descending!).
  3. **Scope Framing in `FactionsPage.tsx`:** Dynamic header title switching cleanly between `HIP 88323 Focus Colony BGS` (on `Factions / Conflicts / States`) and `YKE Technologies Galactic Territory (387 Systems)` (on `YTEC Territory`).
  4. **Dashboard Upgrade (`DashboardPage.tsx`):** Add a **Squadron Territory Pulse** card showing `Controlled` / `Present` / active `Conflicts & Low-INF Alerts` pulled from `listYtecTerritory()`, plus your `Pinned Commodities` wishlist chips from `activeProfile.pinnedCommodities`.
- **Acceptance Gate:** Posting a Share card from `YTEC Territory` or `Lore Archive` lands in `Comms`, clicking its jump button navigates cleanly, `Dist LY` sorts accurately, and `Dashboard` displays live territory alerts + pinned commodities.

---

### Milestone C — Bundled Offline Lore Seed for Fresh Installs (Addresses Issue #2)
- **Goal:** Guarantee any colleague installing `AI-Relic.exe` on a brand-new PC gets the full `5,210`-record Lore Archive (`GalNet 3301–3312`, `729` Tourist Beacons, `88` Codex Knowledge Base, `343` Timeline events, `40` Field Logs, `359` Community Goals, `30` Entity Aliases, and `lore_fts`) on first boot with zero Python scripts required.
- **Concrete Changes:**
  1. Add a build script (`relic-lab/scripts/export_lore_seed.py`) that exports only the read-only lore tables from `relic.db` into a compact, gzipped or standalone read-only SQLite seed file `src-tauri/resources/lore_seed.sqlite` (~5–6 MB, or ~1.8 MB `.zst`/`.gz` decompressed on first boot into `relic.db`).
  2. Register `resources/lore_seed.sqlite` in `src-tauri/tauri.conf.json` (`bundle.resources`).
  3. In `db::open_and_initialize` (`src-tauri/src/db/mod.rs`), if `codex_entries` or `tourist_beacons` or `timeline_events` is empty, run `ATTACH DATABASE 'lore_seed.sqlite' AS seed`, copy all lore tables + rebuild `lore_fts` in one transaction (~200 ms), and `DETACH`.
- **Acceptance Gate:** Delete/rename a test `relic.db`, launch `ai-relic`, and confirm all 6 `Lore Archive` tabs (`Timeline`, `Cross-Reference`, `Field Logs`, `GalNet`, `Tourist Beacons`, `Codex`) hydrate automatically in `<500 ms` with zero network calls.

---

### Milestone D — Visual Harmonization & 2D Orrery Pass (Addresses Issue #3)
- **Goal:** Bring older pages (`2D Orrery`, `Carriers`, `System Overview`, `Comms`) up to the same widescreen `85%`–`100%` polish as the newer 3-column HUD pages.
- **Concrete Changes:**
  1. Run a single automated visual sweep via Dev MCP (`navigate_view` + `capture_view` + Layout X-Ray JSON) across `dashboard`, `orrery2d`, `construction`, `mining`, `carriers`, `economy`, `factions`, `archive`, `comms`, `roster`, and `profile`.
  2. Fix `Orrery2DView.tsx` planet spacing/scaling so `Star A` and `Cluster BC` sit cleanly without overlap or dead voids at both `100%` and `85%` UI scale.
  3. Standardize header spacing and dynamic card heights across `Carriers`, `System Overview`, and `Comms` so no card stretches awkwardly into empty viewport space.
- **Acceptance Gate:** Zero `oversized` Layout X-Ray flags and clean visual inspection across all primary views.

---

### Milestone E — Live 2-User Cloud & Frontier cAPI Verification Gate (Addresses Issue #5, Part 2)
- **Goal:** Close the final unverified live integration seams before sharing a friend cut.
- **Concrete Changes:**
  1. **2-User Supabase & E2EE Test:** Invite one YTEC colleague (`hauler` role in `ytec_members`), verify they sign in via Discord OAuth, pull Global HIP 88323 depots/plans/carriers with zero local journals, claim a hauling run, and exchange a verified E2EE DM (checking Safety Number match).
  2. **Live Frontier cAPI Smoke Test:** Authenticate one YTEC Fleet Carrier via `Settings > Frontier cAPI` PKCE flow, confirm authoritative cargo manifest + tritium + market balance sync into `fleet_carriers` and respect the 15-minute rate-limit cooldown.
- **Acceptance Gate:** Both 2-user Supabase/E2EE and Frontier cAPI carrier pull verified live end-to-end, then tag `v1.2.1` / `v1.3.0`.
