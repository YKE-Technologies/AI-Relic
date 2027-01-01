---
id: 94
title: "Canonical Elite Terminology, Frontier Name Normalization Engine & Faction Hierarchy Lexicon"
status: planned
target_version: v2.1
priority: P1
ai_connectivity: none
depends_on: [43, 47, 48, 51, 88]
shipped_modules: []
tags: [terminology, normalization, lexicon, navrail, factions, engineering, modules, ships, ux]
updated: 2027-01-01
---

# Plan 94: Canonical Elite Terminology, Frontier Name Normalization Engine & Faction Hierarchy Lexicon

> **Antigravity Prompt (Standalone):**
> Implement Plan 94 ([`plans/backlog/94-canonical-terminology-name-normalization-and-faction-hierarchy.md`](plans/backlog/94-canonical-terminology-name-normalization-and-faction-hierarchy.md)): build a centralized **Frontier Name Normalization Engine** (`src/lib/elite/nameNormalizer.ts` with optional Rust parity in `src-tauri/src/journal/names.rs`) that transforms malformed Frontier internal strings (modules, ships, engineering blueprints & experimentals, materials, commodities, and mission/suit identifiers such as `"Shield Booster ShieldBooster HeavyDuty"` or `"$int_...;"`) into crisp, human-readable cockpit labels across Engineering, Hangar, Outfitting, Missions, and Commodities. Standardize **Major Faction (Superpower)** vs **Minor Faction** hierarchy terminology across Factions, Territory, Squadron, and Galactic Map. Replace generic `"PILOT OPS"` (and any similar informal labels) in `NavRail.tsx` with official grounded terminology aligned with `plans/research/domain-lexicon-and-terminology.md`. Add comprehensive unit tests in `src/lib/elite/__tests__/nameNormalizer.test.ts` and verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Problem Statement

Three related terminology and naming defects currently erode AI-Relic's polish:
1. **Malformed Frontier Raw Names:** Frontier's Journal, `Loadout`, `ModulesInfo.json`, `EngineerCraft`, `Outfitting.json`, and `Shipyard.json` emit inconsistent internal tokens and duplicated concatenations such as:
   - `"Shield Booster ShieldBooster HeavyDuty"` instead of `"0A Shield Booster · G5 Heavy Duty"`
   - `"int_hyperdrive_size5_class5"` / `"int_hyperdrive_overcharge_size5_class5"` instead of `"5A Frame Shift Drive (SCO)"`
   - `"CobraMkIII"` / `"Type9_Military"` / `"Krait_Light"` instead of `"Cobra Mk III"`, `"Type-10 Defender"`, `"Krait Phantom"`
   - `"$ShieldBooster_HeavyDuty;"` / `"special_shieldbooster_chunky"` instead of `"Heavy Duty"` / `"Super Capacitors"`
   - Duplicate prefix/type concatenation where both module display name and internal blueprint prefix are glued together.
2. **Blurred Faction Hierarchy Terminology:** In Elite Dangerous lore and BGS mechanics:
   - **Major Factions** are the **Superpowers** (`Federation`, `Empire`, `Alliance`, plus `Independent` alignment).
   - **Minor Factions** are local/regional organizations (`YKE Technologies`, `Xenological Protection Agency`, `HIP 69738 Independent Union`).
   Using loose `"Faction"` labels everywhere blurs hierarchical mapping between Superpowers, Powerplay powers, Minor Factions, and Player Squadrons.
3. **Informal / Generic NavRail Category Labels:** `"PILOT OPS"` feels generic ("AI slop") compared to official, grounded labels like `"TRAILBLAZERS"`. Every category header and section title should match the precision of our domain lexicon ([`plans/research/domain-lexicon-and-terminology.md`](../research/domain-lexicon-and-terminology.md)).

---

## 2. Core Architecture

### 2.1 Centralized Frontier Name Normalization Engine (`src/lib/elite/nameNormalizer.ts`)
Create one authoritative, zero-dependency pure normalizer module used by Engineering, Hangar, Outfitting, Missions, Trade, Commodities, and Telemetry:

1. **Ship Hull Dictionary (`formatShipName(raw)`):**
   - Complete canonical mapping for all 40+ Frontier ship IDs (including Trailblazers/Odyssey era hulls: `panthermkii`, `corsair`, `cobramkv`, `mandalay`, `type8`, `python_nx` -> `Python Mk II`, `type9_military` -> `Type-10 Defender`, `krait_light` -> `Krait Phantom`, `empire_trader` -> `Imperial Clipper`, `federation_corvette` -> `Federal Corvette`, `independant_trader` -> `Keelback`, etc.).
2. **Module & Slot Formatter (`formatModuleName(raw, opts?)`):**
   - Parses `$int_..._sizeN_classM_name;`, `$hpt_..._fixed_large_name;`, and already-partially-localized strings.
   - Extracts **Class + Rating** (`5A`, `0A`, `4D`), **Mount** (`Fixed`, `Gimballed`, `Turreted`), **Variant** (`SCO`, `Pre-Engineered`, `Guardian`, `Enhanced AX`, `Sirius`), and clean canonical module name (`Frame Shift Drive`, `Shield Booster`, `Cargo Rack`, `Collector Limpet Controller`).
3. **Engineering Blueprint & Experimental Deduplication (`formatEngineeringSpec(moduleName, blueprintRaw, grade?, experimentalRaw?)`):**
   - Strips redundant module-type prefixes from Frontier blueprint IDs (`ShieldBooster_HeavyDuty` -> `Heavy Duty`, `FSD_LongRange` -> `Increased Range`, `Weapon_Overcharged` -> `Overcharged`, `Armour_HeavyDuty` -> `Heavy Duty`, `Misc_LightWeight` -> `Lightweight`).
   - Maps internal experimental IDs (`special_shieldbooster_chunky` -> `Super Capacitors`, `special_fsd_heavy` -> `Mass Manager`, `special_thrusters_clean` -> `Drag Drives`, `special_auto_loader` -> `Auto Loader`, etc.).
   - Collapses duplicated tokens (`"Shield Booster ShieldBooster HeavyDuty"` -> `{ module: "Shield Booster", blueprint: "Heavy Duty", display: "Shield Booster · Heavy Duty" }`) via structured token deduplication so even unknown future Frontier tokens render cleanly in Title Case without repetition!
4. **On-Foot Suits, Weapons & Commodities/Materials Cleanup (`formatSuitName`, `formatMaterialName`):**
   - Unifies `$..._name;` token stripping across `OnFootCrewPanel`, `EngineeringPage`, `MiningPage`, and `MissionsPage`.

### 2.2 Canonical Major vs Minor Faction Hierarchy (`src/lib/elite/factionHierarchy.ts`)
Define explicit typed taxonomy helpers shared across `FactionsPage`, `TerritoryPage`, `SquadronPage`, `GalacticMapView`, and Plan 93's `CorporationsPage` / `GalnetEntityGraph`:
- **`MajorFaction` (Superpower):** `"Federation" | "Empire" | "Alliance" | "Independent"` (always labeled **Major Faction / Superpower** in headers, filters, and graph legends, never conflated with Minor Factions).
- **`MinorFaction`:** Local/regional BGS organizations (`YKE Technologies`, `Xenological Protection Agency`, `HIP 69738 Independent Union`), carrying `allegiance: MajorFaction`, `government`, `influence`, and `states`.
- **`Squadron`:** Player organization (`[YTEC] YKE Technologies`) aligned to a supported Minor Faction and Major Faction.
- Update labels, table column headers, filter dropdowns, and tooltips across `FactionsPage`, `YtecTerritoryPanel`, `SquadronPage`, and `GalacticMapView` to use this exact hierarchy consistently.

### 2.3 NavRail Category & Shell Terminology Refinement (`NavRail.tsx`)
Audit all category headers in `NavRail.tsx` and align them with grounded Elite Dangerous / aerospace / FinTech terminology (confirming final labels with Dylan before editing):

| Current Header | Proposed Canonical Header | Rationale |
|---|---|---|
| `MAPS` | `ASTROMETRY` (or keep `CARTOGRAPHY`) | Matches our astrometry/orbital identity |
| `TRAILBLAZERS` | `TRAILBLAZERS` (keep) | Official Frontier expansion name, already crisp |
| `PILOT OPS` | **`FLIGHT DECK`** (alt: `COMMANDER` or `OPERATIONS`) | Official starship/cockpit term; eliminates generic "Ops" filler |
| `SYSTEM & BGS` | `JURISDICTION & BGS` (or `SYSTEM & FACTIONS`) | Clearer Major/Minor faction governance framing |
| `ARCHIVE` | `ARCHIVE` (or `INTELLIGENCE`) | Pairs cleanly with Plan 93's expanded GalNet/Codex/Corporations tabs |
| `SQUADRON` | `SQUADRON` (keep) | Canonical Frontier term |

---

## 3. Milestones

- **M94.1 — Frontier Name Normalizer Core (`src/lib/elite/nameNormalizer.ts`):** Ship, Module, Engineering Blueprint, Experimental Effect, Suit, and raw `$token;` normalization + anti-duplication heuristic (`"Shield Booster ShieldBooster HeavyDuty"` -> `"Shield Booster · Heavy Duty"`).
- **M94.2 — Wire Normalizer Across All Operational Views:** Apply cleanly in `EngineeringPage.tsx`, `ShipHangarPanel.tsx`, `OnFootCrewPanel.tsx`, `CommoditiesPage.tsx` (Outfitting/Shipyard sub-tabs), `MissionsPage.tsx`, `FlightStatusStrip.tsx`, and `DashboardPage.tsx`.
- **M94.3 — Major vs Minor Faction Hierarchy Standard:** Create `src/lib/elite/factionHierarchy.ts` and standardize Superpower (Major Faction) vs Minor Faction labels, badges, and filters across `FactionsPage`, `YtecTerritoryPanel`, `SquadronPage`, and `GalacticMapView`.
- **M94.4 — NavRail & UI Terminology Audit:** Rename `"PILOT OPS"` (after confirming Dylan's preferred label from `FLIGHT DECK` / `COMMANDER` / `STARPORT SERVICES`) and sweep remaining generic placeholder terms against `plans/research/domain-lexicon-and-terminology.md`.
- **M94.5 — Automated Regression Suite:** Author `src/lib/elite/__tests__/nameNormalizer.test.ts` covering 40+ ships, core/utility/hardpoint modules, SCO FSDs, engineering blueprints, experimentals, and ugly concatenated strings; run full `tsc` + `vitest`.

---

## 4. Verification Checklist

- [ ] `npx.cmd tsc --noEmit` exits `0`.
- [ ] `npx.cmd vitest run` passes all suites including `src/lib/elite/__tests__/nameNormalizer.test.ts`.
- [ ] Zero raw `$...;` tokens or duplicated `"Shield Booster ShieldBooster HeavyDuty"` strings appear in Engineering, Hangar, Outfitting, or Missions.
- [ ] Major Faction (Superpower) and Minor Faction labels are strictly distinct across Factions, Territory, and Squadron views.
- [ ] `"PILOT OPS"` is replaced cleanly in `NavRail.tsx` and any matching tests/docs.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md), [`plans/research/domain-lexicon-and-terminology.md`](plans/research/domain-lexicon-and-terminology.md), and [`plans/backlog/94-canonical-terminology-name-normalization-and-faction-hierarchy.md`](plans/backlog/94-canonical-terminology-name-normalization-and-faction-hierarchy.md) completely, then implement Milestones `M94.1` through `M94.5`:
> 1. Create `src/lib/elite/nameNormalizer.ts` covering canonical Frontier ship names (40+ hulls including Odyssey/Trailblazers ships), module class/rating/mount/variant formatting, engineering blueprint & experimental effect mapping, and duplicate-prefix stripping (`"Shield Booster ShieldBooster HeavyDuty"` -> `"Shield Booster · Heavy Duty"`).
> 2. Wire `nameNormalizer.ts` into `EngineeringPage.tsx`, `ShipHangarPanel.tsx`, `OnFootCrewPanel.tsx`, `CommoditiesPage.tsx` (Modules & Ships tabs), `MissionsPage.tsx`, `FlightStatusStrip.tsx`, and `DashboardPage.tsx`.
> 3. Create `src/lib/elite/factionHierarchy.ts` formalizing **Major Faction (Superpower)** vs **Minor Faction** vs **Squadron** labels and apply consistently across `FactionsPage.tsx`, `YtecTerritoryPanel.tsx`, `SquadronPage.tsx`, and `GalacticMapView.tsx`.
> 4. Replace `"PILOT OPS"` in `NavRail.tsx` with the approved grounded category label (`FLIGHT DECK` unless Dylan specifies another) and verify `uiTokenAudit.test.ts` and `frontendShellConsistency.test.ts`.
> 5. Author `src/lib/elite/__tests__/nameNormalizer.test.ts`, run `npx.cmd tsc --noEmit` and `npx.cmd vitest run`, and report real output.
