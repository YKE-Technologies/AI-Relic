---
id: "67"
title: "Roster Declutter: Relocate Career Telemetry & Colony Haulage Ledger"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[46-commander-career-dashboard]]"
shipped_modules: []
tags: [plan, grok, roster, profile, hauling, ui, declutter]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/67-roster-declutter-and-telemetry-relocation.md in full, then implement Plan 67 (M67.1-M67.3) following the locked decisions in Section 3. Move the panels without changing their data sources or backend commands. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 67 in plans/backlog/ for Grok review in plans/review/67-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 67: Roster Declutter: Relocate Career Telemetry & Colony Haulage Ledger

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** Dylan (2026-12-28 voice): Roster shows "all these fucking numbers and I did not come to the roster for a bunch of fucking numbers." Grounded in a 2026-12-28 read-only inspection of `src/components/social/ProfileRosterPage.tsx`, `src/components/social/CareerDashboardPanel.tsx`, and `src/components/construction/HaulingTab.tsx`.

---

## 1. Verified Findings

- `ProfileRosterPage` serves two views: `App.tsx:459` renders `<ProfileRosterPage mode="roster" />` and `App.tsx:460` renders `<ProfileRosterPage mode="my_profile" />`.
- Inside the `subTab === "roster"` section (`ProfileRosterPage.tsx:1247-1688`):
  - **Squadron Shift Clocks** strip: `:1268-1310`.
  - Empty-roster notice: `:1312-1336` (contains a hardcoded `HIP 88323` at `:1327`, covered by Plan 68).
  - **Member cards** grid: `:1338-1496`, including each member's `HOME CARRIER` callsign (`:1430`) and `DELIVERED / CLAIMS` (`:1438`).
  - **Multi-Discipline Career Telemetry**: `:1504-1580`. Four tiles: Colony Hauling (`:1524-1534`), Mining & Rhino (`:1536-1546`), Trade Cashflow (`:1548-1565`), Exploration & Exo (`:1567-1577`), plus a "Role Posture" label (`:1511-1519`). Data: `disciplineStats` from `getMultiDisciplineStats()` (`ipc.ts:1328`, command `get_multi_discipline_stats`).
  - **HIP 88323 Colony Haulage Ledger**: `:1582-1683`. Header totals DELIVERED / RUNS / BUILT SLOTS (`:1591-1606`), per-CMDR "Squadron Contributors" tonnage bars (`:1616-1656`), "Top Hauled Commodities" sliced to 8 (`:1661-1678`). Data: `haulerStats` from `getHaulerStats()` (`ipc.ts:1209`, command `get_hauler_stats`, backed by `db::load_hauler_stats` over `depot_contributions`).
- Both stats are fetched on mount for both modes (`:176-181`), even though they only render on Roster.
- **Profile** (`subTab === "my_profile"`) renders `<CareerDashboardPanel />` (`:1245`), the Plan 46 journal lifetime-stats panel (ranks, reputation, squadron standing). Dashboard renders `<CareerDashboardPanel variant="compact" />` (`DashboardPage.tsx:433`). The Career Telemetry strip uses different data (journal activity aggregates), so it complements rather than duplicates the Career panel.
- **Construction -> Hauling** (`HaulingTab.tsx`, 1388 lines) already has `activeSystemName = snapshot?.systemName || "HIP 88323"` (`:154-155`), a "Combined Colony Haulage Rollup" section (`:660-676`), and a "Completed Constructions" archive at the bottom (`:1300-1385`). It uses `useCollapsibleSet` sections (`combined_rollup`, `completed_depots`).

## 2. Goal
Roster becomes a clean people and shift-clock directory. Career Telemetry lives on Profile; the Colony Haulage Ledger lives on Construction -> Hauling.

## 3. Locked Decisions
1. Move, do not duplicate: each panel is removed from Roster and rendered in exactly one new home.
2. Keep the existing IPC calls and backend commands unchanged. Move the fetch to the page that renders the panel, so Roster stops fetching stats it no longer shows.
3. Extract each panel into its own component (e.g. `src/components/social/CareerTelemetryStrip.tsx` and `src/components/construction/ColonyHaulageLedgerPanel.tsx`) so the destination pages can import it without importing `ProfileRosterPage`. Keep markup and styling the same apart from the heading change in Decision 5.
4. Career Telemetry goes on Profile (`mode="my_profile"`) directly above `<CareerDashboardPanel />` (`:1245`). It is not added to Dashboard.
5. The Colony Haulage Ledger goes on Construction -> Hauling after the "Combined Colony Haulage Rollup" section, as a collapsible section consistent with the existing Hauling sections. Its heading becomes `{activeSystemName} Colony Haulage Ledger` using the existing `activeSystemName` in `HaulingTab.tsx:154-155`; no hardcoded `HIP 88323`.
6. Roster keeps the shift clocks, empty-roster notice, and member cards (including `HOME CARRIER`).

## 4. Milestones

### M67.1 - Relocate Multi-Discipline Career Telemetry (`ProfileRosterPage.tsx:1504-1580`)
- Extract the strip into `CareerTelemetryStrip` (Decision 3), keeping the four tiles and Role Posture label.
- Render it on Profile above `CareerDashboardPanel`; load `getMultiDisciplineStats()` there.

### M67.2 - Relocate Colony Haulage Ledger (`ProfileRosterPage.tsx:1582-1683`)
- Extract the ledger into `ColonyHaulageLedgerPanel` with a `systemName` prop for the heading.
- Render it in `HaulingTab.tsx` per Decision 5; load `getHaulerStats()` there. Keep the empty state text.

### M67.3 - Keep Roster a Clean People & Shift Directory + Tests
- Remove both panels and their now-unused state/fetches/imports from `ProfileRosterPage.tsx` when in roster mode (and from profile mode if unused there).
- Vitest: the repo has no `.tsx` component tests and no Testing Library, but several tests read component source with `readFileSync` (e.g. `src/lib/__tests__/aiGate.test.ts`). Use that pattern or extracted pure helpers:
  - `ProfileRosterPage.tsx` no longer contains `Multi-Discipline Career Telemetry` or `Colony Haulage Ledger`, and still contains `Squadron Shift Clocks:` and `HOME CARRIER`.
  - Profile path renders `CareerTelemetryStrip`; `HaulingTab.tsx` renders `ColonyHaulageLedgerPanel`.
  - Ledger heading uses the system name prop and contains no literal `HIP 88323`.

## 5. Out of Scope
- Changing per-member card stats (`DELIVERED / CLAIMS`).
- Changing hauler or discipline stat calculations.
