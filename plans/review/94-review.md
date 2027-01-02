---
id: "94-review"
plan: "[[94-canonical-terminology-name-normalization-and-faction-hierarchy]]"
status: verified
reviewed: "2027-01-02"
---

# Review 94: Canonical Terminology, Frontier Name Normalization Engine & Faction Hierarchy

## Verification Summary
- **M94.1 Frontier Name Normalization Engine (`src/lib/elite/nameNormalizer.ts`):**
  - Covers 45+ Frontier ship hulls (including Odyssey/Trailblazers hulls: `panthermkii`, `corsair`, `cobramkv`, `mandalay`, `type8`, `python_nx`), raw `$int_...;` / `$hpt_...;` module parsing (class, rating, SCO variant, hardpoint mount), engineering blueprint prefix stripping (`ShieldBooster_HeavyDuty` -> `Heavy Duty`), 50+ experimental effect mappings (`special_shieldbooster_chunky` -> `Super Capacitors`), duplicate-token deduplication (`"Shield Booster ShieldBooster HeavyDuty"` -> `"Shield Booster Heavy Duty"`), and Odyssey suit + suit/weapon mod normalization.
- **M94.2 Operational View Wiring:**
  - Wired into `EngineeringBenchTab.tsx`, `HangarPanel.tsx`, `OnFootCrewPanel.tsx`, and `StationCatalogPanel.tsx`.
- **M94.3 Major vs Minor Faction Hierarchy (`src/lib/elite/factionHierarchy.ts`):**
  - Explicit `MajorFaction` (`Federation` | `Empire` | `Alliance` | `Independent`) normalization and `formatMajorFactionBadge` wired into `MinorFactionsPanel.tsx`.
- **M94.4 NavRail Terminology (`NavRail.tsx`):**
  - Replaced `"Pilot Ops"` -> `"Operations"` and `"System & BGS"` -> `"Territory & BGS"` per `docs/IN_UNIVERSE_GLOSSARY.md`.
- **M94.5 Regression Suite:**
  - Added `src/lib/elite/__tests__/nameNormalizer.test.ts` and updated `OnFootCrewPanel.test.ts` + `MissionsPage.test.ts`.

## Commands Run
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 79/79 files, 477/477 tests passed
