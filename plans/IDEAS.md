# Feature Ideas (not yet plans)

Raw ideas captured from Dylan. Nothing here is approved or scheduled. Turn an entry into a `plans/backlog/` plan before implementing.

## 2026-12-28 - Commodity search

### 1. Carry the Construction tab's commodity search to the Commodities tab and everywhere commodities appear
- Reuse the commodity search that already exists on the Construction tab (don't build a second one).
- Expose it on the Commodities tab and on any other surface that lists commodities, so any commodity can be searched and the nearest sellers found.

### 2. Make commodity search location-aware by default
- Clicking search should default to "nearest to my current location" (the live in-game system), not to a fixed system like HIP 88323.
- Use case: away from HIP 88323, want to grab colony construction materials on the way back without first re-pointing the search manually.
- Keep the option to pin search to a chosen system (e.g. the colony) when wanted.
- Related existing work: Plan 62 auto-follow in-game system (`airelic.navigation.autoFollowSystem.v1`) and the hardcoded-HIP-88323 cleanup.

### 3. Interaction detail (applies to 1 and 2)
- Keep it simple: each commodity row gets a search button on its right-hand side.
- Clicking it slides the search panel out to the side, already filtered to that commodity and sorted nearest to the current location.

## Corporate BGS intelligence view (scenario, 2026-12-28)

> **Status:** Notes only — not an approved plan. Dylan's full spoken description was cut off on the call, so only this high-level gist was captured; fill in the specifics before turning this into a `plans/backlog/` plan.

### Framing & Intent
- Dylan is framing AI-Relic as if built for **iTechnologies Corporation** in a real operational context rather than a fan app — holding security, ops, and decision-support UI to a professional standard.
- **Scenario:** Viewing and analyzing **BGS (Background Simulation)** data at a high level for a corporation — an executive-level overview of faction and system state across managed systems rather than digging through per-panel detail.

### Existing Codebase Anchors
- **Left nav group:** `System & BGS` (`src/components/shell/NavRail.tsx:84-91`) containing **Overview** (`economy`), **Factions**, and **Territory**.
- **Multi-system scope:** `public.managed_systems` (migration `0009_multi_system_colony.sql`, enriched with `region_id`, `control_status`, `population`, `primary_economy`, `hydrated` in `0011_colony_regions.sql`) and `public.colony_regions`.
- **Faction scope:** `public.squadrons` and `public.squadron_factions` (migration `0008_squadron_factions.sql`, seeded with YKE Technologies primary and XPA secondary).

### Open Questions for Dylan
- **Metrics that matter:** Which BGS signals belong at the executive layer (influence trends, active/pending/recovering states, conflicts/wars/elections, expansion/retreat risk, security/economy health)?
- **Audience & permissions:** Is this view Architect-only (leadership) or visible to all approved squadron members?
- **Time range & history:** Current snapshot only, or historical trend tracking (daily tick diffs, 7-day / 30-day curves)?
- **Granularity:** Multi-system / region-level aggregate roll-up, per-system drill-down, or both?

## Unified squadron statistics, rewards and promotions (vision, 2026-12-28)

> **Status:** Notes only, not an approved plan. Recorded from Dylan's voice revisions of Plan 76.

- **Framing (Dylan):** one statistics system that is global across the app, so the squadron can operate as an actual corporation in the game universe, with rewards, promotions and contribution tracking. It unifies mining, missions, colonization and hauling, and later engineering, into one contribution-and-reward framework, so squadrons can see statistics and who is contributing versus who is not.
- **Missions piece:** [[backlog/76-dedicated-missions-tab|Plan 76]] builds the dedicated Missions tab, separate from Factions, tracking intentional mission contracts only, plus a small local per-pilot mission summary. Plan 76 stays local-only.
- **Existing pieces:** per-commander colony haulage from `depot_contributions` (`load_hauler_stats`, `db/mod.rs:3661`); local-pilot mining yields (`mining_yield_events`); Multi-Discipline Career Telemetry (`db/mod.rs:4825`); squadron rank from `SquadronStartup` (Plan 46); Engineering Bench as a Mining sub-tab (Plan 47). Only hauler claims sync per pilot today.
- **Follow-up umbrella plan should cover:** per-pilot contribution statistics across activities, cloud sync, privacy of opted-in sharing, rewards, promotions, and the squadron dashboard.
- **Engineering tab:** Dylan wants a dedicated Engineering tab; recorded as a follow-up in Plan 76 (Q5, default its own plan).
- **Research gaps:** no saved research on squadron promotion rules or a rewards framework; no Pilot's Handbook import found.
