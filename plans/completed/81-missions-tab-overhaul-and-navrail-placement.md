---
id: "81"
title: "Missions Overhaul, Dedicated Passengers Tab & NavRail Placement"
status: completed
target_version: "v1.7.1"
priority: p2
ai_connectivity: low
depends_on:
  - "[[44-bgs-mission-influence-ledger]]"
  - "[[51-hybrid-navrail-map-zoom-ladder]]"
  - "[[76-dedicated-missions-tab]]"
  - "[[79-galactic-map-navigation-routes-and-journal-layers]]"
  - "[[80-squadron-cohesion-presence-identity-and-contextual-comms]]"
shipped_modules: []
tags: [plan, missions, navrail, ux, bgs, wmm, massacre, wing]
updated: 2026-12-30
---

# Plan 81: Missions Overhaul, Dedicated Passengers Tab & NavRail Placement

> **Antigravity Prompt:**
> Implement Plan 81 (`plans/backlog/81-missions-tab-overhaul-and-navrail-placement.md`): split `Colony Ops` in `NavRail.tsx` into `Colony Logistics` (`Construction`, `Commodities`, `Carriers`) and `Pilot Ops` (`Missions`, `Passengers`, `Mining`, `Engineering`), removing the orphan `Missions` slot above `Maps` and adding an active-count and urgent-expiry badge; promote `Passengers` from a Missions sub-tab to its own top-level `passengers` view (`PassengersPage.tsx`, mirroring Elite's Starport Services split between Mission Board and Passenger Lounge, registered across `NavSection`, `VALID_NAV_SECTIONS`, `keybinds.ts`, hideable workspaces, and Control Bridge with legacy `missions` + `passengers` sub-tab redirect); build `src/lib/missions/missionClassifier.ts` (Frontier `Name` categories/shapes, BGS state suffixes like `_CivilWar`/`_Expansion`, live expiry countdowns, ship-hold and multi-trip `CargoDepot` math, and Pirate Massacre parallel vs sequential stack efficiency); and streamline `MissionsPage.tsx` into 3 focused sub-tabs (`Active`, `History`, `BGS Ledger`) so active contracts sit immediately above the fold with clean commodity names, destination map focus handoff, and 1-click Wing Haul Help via `<CommsDrawer />`. Zero Supabase migrations required; verify with `tsc --noEmit`, `vitest run`, and Plan 74 UI token compliance.

> **Status:** Ready for Approval (Passengers dedicated-tab split locked per Dylan; confirm D1–D2 before coding)
> **Depends on:** Plans `44`, `51`, `76`, `77`, `79`, `80`
> **Research Inputs:** `plans/research/elite-dangerous/mission-board-categories.md`, `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md`
> **Goal:** Mirror Elite Dangerous's Starport Services separation by giving Passengers its own dedicated top-level tab alongside Missions inside a balanced `Pilot Ops` NavRail group, and turn Missions into an above-the-fold, flight-ready active contract cockpit.

---

## 1. Current Codebase Gap & Non-Goals

- **NavRail Placement Gap (`src/components/shell/NavRail.tsx`):**
  - Plan 76 pinned `Missions` as a standalone orphan directly under `Dashboard` and above `Maps`.
  - That breaks the rail's spatial hierarchy (`Dashboard` overview → `Maps` zoom ladder → operational groups), eats vertical space above the Map Zoom Ladder at 150% zoom on `DISPLAY2`, and separates Missions from the rest of the ship-flight workflow (`Construction`, `Commodities`, `Carriers`, `Mining`, `Engineering`).
- **Missions Page UX & Mechanical Gaps (`src/components/status/MissionsPage.tsx`):**
  - **Buried Active Contracts:** Pilots currently scroll past the header, 6-card lifetime summary strip, an always-expanded 230 px `GalaxyMapCard`, and the WMM bar before seeing a single active mission.
  - **Endless Single-Scroll Mix:** `Missions` stacks Active Missions, Mission History, and the entire Plan 44 `MissionInfluencePanel` on one long page instead of clean operational sub-tabs.
  - **Static & Raw Fields:** Expiry shows a static date string instead of a live countdown (`1h 42m left` with urgency coloring); commodities render raw journal tokens (`$Bertrandite_Name;`) instead of clean display names; `Name` prefixes/BGS state suffixes (`Mission_DeliveryWing_CivilWar`, `Mission_Courier_Expansion`) are not parsed into category badges or state context tags.
  - **Missing Flight-Loop Helpers:** No `N / 20` active mission slot gauge, no grouping/sorting by soonest expiry or destination system, no ship-hold tonnage match or trips-remaining readout on multi-trip wing deliveries (e.g. 5,724 t `CargoDepot` runs), no Pirate Massacre stacking efficiency check (different issuers = parallel kills vs same issuer = sequential), no 1-click destination focus on the Galactic Map or Sourcing jump, and heavy per-card `Squadron: Hidden` buttons cluttering every row even when master sharing is off.
- **Non-Goals:**
  - No Rust schema or Supabase migration changes (all needed fields already exist in `pilot_missions`, `mission_faction_effects`, `snapshot.pilot.cargo`, and `snapshot.activeProfile.shipCargoCapacity`).
  - No replacement of Plan 76's local-only visibility privacy model (remains hidden by default, zero automatic uploads).
  - No unverified BGS claim baked into UI copy (e.g. Dylan's Civil War delivery hypothesis stays a clean observation in research until verified by post-tick journal evidence).

---

## 2. Decisions (Locked & Remaining)

- **Locked (Dylan, 2026-12-29):**
  1. **Dedicated `Passengers` top-level tab (`PassengersPage.tsx`)** mirroring Elite Dangerous's Starport Services separation between Mission Board and Passenger Lounge.
  2. **Final NavRail grouping:** `Dashboard` (home anchor) → `Maps` (`Galactic Map`, `3D Map`, `2D Orrery`, `Planetary`) → **`Trailblazers`** (`Construction`, `Carriers`) → **`Pilot Ops`** (`Missions`, `Passengers`, `Mining`, `Engineering`) → `System & BGS` (`Overview`, `Factions`, `Territory`) → **`Archive`** (`Lore Archive`, `Commodities`) → `Comms` (`Forums`, `Gallery`, `Squadron`, `Roster`). Moving `Commodities` into `Archive` reflects its nature as a consistent game-wide reference ledger and search catalogue.

---

## 3. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home
- [x] Zero outbound public telemetry; local-only mission visibility defaults untouched
- [x] Preserves Control Bridge (`controlBridge.ts`) compatibility: `missions` view ID stays intact with sub-tabs (`active`, `history`, `bgs`) and legacy `missions` sub-tab aliasing to `active`; new top-level `passengers` view registered across `NavSection`, `VALID_NAV_SECTIONS` (26), `WORKSPACE_KEYBIND_TARGETS`, hideable workspaces, and `controlBridge.ts` (routing legacy `missions` + `passengers` sub-tab straight to `passengers`)
- [x] Completely outside `<AiGate>` (100% Zero-AI safe)
- [x] Plan 74 UI Token compliance (zero raw Tailwind hex or arbitrary pixel classes)

---

## 4. Architecture & Module Design

- **Pure Mission Classifier & Analyzers (`src/lib/missions/missionClassifier.ts`):**
  - Maps Frontier `Name` prefixes to in-game board categories (`Combat`, `Transportation`, `Freelance`, `Infiltration`, `Support`, `Thargoid`, `Passengers`, `Other`) and mission shapes (`Delivery`, `Source & Return`, `Mining`, `Courier`, `Donation`, `Massacre`, `Assassination`), following `plans/research/elite-dangerous/mission-board-categories.md`.
  - Extracts BGS state suffixes from raw `Name` (`_Expansion` → `Expansion`, `_CivilWar` → `Civil War`, `_War` → `War`, `_Boom` → `Boom`, `_Famine` → `Famine`, `_Outbreak` → `Outbreak`, `_Election` → `Election`, `_Bust` → `Bust`, `_Lockdown` → `Lockdown`).
  - Live expiry formatter (`formatExpiryCountdown(expiryIso, nowMs)`) returning `{ label, urgency: "ok" | "soon" | "urgent" | "expired", msRemaining }`.
  - Multi-trip cargo math (`computeMissionCargoProgress`): matches `mission.commodity` against live `snapshot.pilot.cargo`, calculates `remainingTons`, `inHoldTons`, and `tripsRemaining` from `shipCargoCapacity`.
  - Pirate Massacre Stack Analyzer (`evaluateMassacreStack`): groups active massacre missions by `targetFaction` + `destinationSystem`, counts unique issuer `faction`s (parallel stack multiplier) vs duplicate-issuer missions (sequential), and computes minimum kills required vs total kills across cards.
- **NavRail Update (`src/components/shell/NavRail.tsx`):**
  - Removes orphan `MISSIONS_ITEM` from directly under `Dashboard`.
  - Splits `Colony Ops` into `Colony Logistics` (`Construction`, `Commodities`, `Carriers`) and `Pilot Ops` (`Missions`, `Passengers`, `Mining`, `Engineering`) per D1.
  - Adds a compact live active-mission count badge on `Missions` (and active passenger count badge on `Passengers`), turning amber when any active contract expires in < 2 hours.
- **Dedicated Passengers Workspace (`src/components/status/PassengersPage.tsx`):**
  - Top-level `passengers` view in `App.tsx`, `types.ts`, `controlBridge.ts`, `keybinds.ts`, and `UiCustomizationPanel.tsx` hideable workspaces (mirroring Plan 77's Engineering promotion).
  - Separates **Active Passenger Manifests** (top, above the fold: VIP vs Bulk vs Sightseeing/Evacuation classification from `Name`, destination system/beacon, reward Cr, live expiry countdown, and 1-click **Focus on Galaxy Map**), an embedded `<GalaxyMapCard />` showing passenger destination systems + live plotted route, and **Passenger History** (completed/failed/abandoned with Robigo/sightseeing credit totals and filters).
  - Shares the same Plan 76 `getMissionLedger` data and local-only `squadronVisible` privacy toggles; leaves one subtle link between Missions and Passengers without duplicating full views.
- **Missions Page Redesign (`src/components/status/MissionsPage.tsx`):**
  - **Compact Header Bar:** Title + `N / 20 Slots` meter + subtle 10-min UTC board-refresh tick pill + Master Visibility toggle + Rebuild button.
  - **Sub-Tabs (`Active` | `History` | `BGS Ledger`):**
    - **`Active` (above-the-fold cockpit):**
      - Quick sort/group bar: `Sort: Expiry / Reward / Destination`, `Group by: Flat / Destination System / Category`, plus `Wing Only` and `Category` filter chips.
      - Conditional **WMM Share Readiness** card (when active wing mining missions exist) and **Massacre Stack Efficiency** card (when ≥ 2 massacre missions exist).
      - Active mission cards with clean display commodity names (`formatCommodityDisplayName`), category + BGS-state chips, live ticking expiry badge, live ship-hold match + `trips left` readout for `CargoDepot` missions, **Focus System** button (hands off to Galactic Map via `openGalaxyWithPreset`), **Request Wing Help** button (drafts into `#hauling-dispatch` via `<CommsDrawer />`), and a subtle icon-only visibility toggle when Master Sharing is off.
      - Embedded `<GalaxyMapCard />` (`Mission Destinations & Live Route`) placed cleanly **below** Active Missions (or collapsed by default when 0 active missions exist) so active contracts always own the top viewport.
    - **`History`:** Compact 6-metric summary strip + search input + existing window/status/faction/system filters + closed mission cards.
    - **`BGS Ledger`:** Dedicated home for Plan 44 `MissionInfluencePanel` (no longer buried at the bottom of a 2,000 px scroll).

---

## 5. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M81.1** | `src/lib/missions/missionClassifier.ts` (categories, shapes, BGS state tags, expiry countdown, cargo hold/trips math, massacre stack analyzer) | Vitest suite (`plan81MissionsOverhaul.test.ts`) verifying `Mission_DeliveryWing_CivilWar`, `Mission_Courier_Expansion`, `Mission_AltruismCredits`, `Mission_Collect`, massacre parallel vs sequential math, and expiry urgency buckets |
| **M81.2** | `NavRail.tsx` split (`Colony Logistics` + `Pilot Ops`), `passengers` top-level view wiring (`types.ts`, `App.tsx`, `controlBridge.ts`, `keybinds.ts`, hideable workspaces), and active-count/expiry badges | Updated NavRail & Control Bridge tests (`VALID_NAV_SECTIONS` = 26, legacy `missions` + `passengers` sub-tab redirect, `missions` sub-tabs `active`/`history`/`bgs`) |
| **M81.3** | `PassengersPage.tsx` dedicated lounge + `MissionsPage.tsx` above-the-fold `Active` cockpit, 3 sub-tabs, clean commodity names, map focus & wing-help `<CommsDrawer />` actions | `tsc --noEmit`, `vitest run`, Plan 74 zero-raw-hex audit, and live visual check at 100% and 150% zoom |

---

## 6. Risks & Edge Cases

- **Unmapped Frontier mission names:** Frontier does not publish an exhaustive `Name` list; `missionClassifier.ts` must always fall back cleanly to category `"Other"` without hiding or dropping the mission.
- **Control Bridge & persisted sub-tabs:** Existing saved sub-tab value `"missions"` in `localStorage` or external `relic-ctl` bridge calls must seamlessly map to `"active"` so nothing breaks on upgrade.
- **Clock ticks:** Use a single lightweight 30-second interval inside `MissionsPage` only while at least one active mission has an `expiry` timestamp (zero idle timers when empty).

---

## Follow-Up Prompt

> Lock Open Decisions D1–D3 with Dylan, implement Plan 81 (`M81.1` → `M81.3`), run `npx.cmd tsc --noEmit` and `npx.cmd vitest run`, verify visually at 100% and 150% zoom, write `plans/review/81-review.md`, and promote Plan 81 to `plans/completed/`.
