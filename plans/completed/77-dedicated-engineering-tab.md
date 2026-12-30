---
id: "77"
title: "Dedicated Engineering Tab: Promote Plan 47's Engineering Bench from a Mining Sub-Tab to a Top-Level Nav Entry"
status: completed
approval: pending-dylan
target_version: "v1.6.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[47-engineering-bench]]"
  - "[[74-universal-ui-system]]"
  - "[[76-dedicated-missions-tab]]"
shipped_modules: []
tags: [plan, grok, engineering, nav, mining, sqlite, contribution-vision]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 77 (approval: pending-dylan) and answered Open Questions Q1-Q3 if he wants to override the defaults. Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\77-dedicated-engineering-tab.md in full and implement Plan 77 (M77.1-M77.4) following the locked decisions D1-D9 in Section 4: add an "engineering" view as its own top-level entry in the left nav, in the "Colony Ops" group directly after Mining (NavRail.tsx:76-83); render the existing Plan 47 EngineeringBenchTab unchanged on a new Engineering page, keeping its engineer grid, roll history, synthesis log, engineered modules and rebuild button; remove the "Engineering" sub-tab from the Mining page (MiningPage.tsx:22-30, 209, 650-651) and leave one small link on Mining that opens Engineering; make a bridge request for Mining sub-tab "engineering" open the Engineering view, while a remembered Mining sub-tab "engineering" falls back to Active Run; register engineering in NavSection, VALID_NAV_SECTIONS, WORKSPACE_KEYBIND_TARGETS, HIDEABLE_WORKSPACES and the bridge view list; change no engineering tables, parser arms, commands or backfill; add no engineering contribution metrics (that belongs to Plan 78, plans/backlog/78-unified-corporation-contribution-rewards-promotions.md); and write no Supabase migration (never apply 0013_npc_encounters.sql). Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/77-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 77: Dedicated Engineering Tab

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source or database changed.
> **Source:** Dylan (2026-12-28 voice), while revising Plan 76: engineering should get its own dedicated tab, because it is a whole subsection of the game and currently has no tab, while mining already exists as a tab. He then decided (Plan 76 Q5) that it is its own plan, not part of Plan 76. Grounded in a read-only check of `src/components/shell/NavRail.tsx`, `src/components/mining/MiningPage.tsx`, `src/components/mining/EngineeringBenchTab.tsx`, `src/lib/bridge/controlBridge.ts`, `src/lib/shell/subTabMemory.ts`, `src/lib/keybinds.ts`, `src/lib/uiPrefs.ts`, `src/lib/types.ts`, `src/App.tsx`, `src-tauri/src/control_bridge.rs`, `src-tauri/src/db/engineering.rs`, `src-tauri/src/journal/engineering.rs`, `commands.rs`, the bridge tests, completed Plan 47, and Plan 76.

---

## 1. Context

Completed Plan 47 built the Engineering Bench, but placed it as a sub-tab of the Mining page (Plan 47 decision D1, "New 'Engineering' tab on the Mining page"). That placement was intentional at the time. Dylan now wants Engineering as its own tab, so this plan promotes it without changing what the bench does.

Plan 76 (D17) records this as a separate plan. Engineering data may later feed the unified contribution system in [[78-unified-corporation-contribution-rewards-promotions|Plan 78]]; this plan only notes that (Section 6).

---

## 2. Verified Current State (read-only, 2026-12-28)

### 2.1 The bench today
- `src/components/mining/EngineeringBenchTab.tsx` (474 lines) exports `EngineeringBenchTab` (`:279`), which takes no props. It loads `getEngineerProgress`, `getEngineeringHistory` and `getEngineeredModules` (`:292-294`), refreshes on `journal://updated` (`:311`), and offers `backfillEngineering` (`:328`). Sections: header "Engineering Bench" (`:342-346`), Engineers (`:380-383`), Roll history (`:389-392`), Synthesis log (`:408-411`), Engineered modules (`:435-439`).
- Mining hosts it: `MiningPage.tsx` imports it (`:22`), `type MiningSubTab = "active" | "sites" | "materials" | "engineering"` (`:24`) and `MINING_TABS` (`:25-30`), persisted sub-tab with default `active` (`:49-53`), bridge sub-tab hook (`:64`), "Engineering" tab button (`:209`), render (`:650-651`).
- Data and commands (Plan 47, local SQLite only): `engineer_progress`, `engineering_crafts`, `synthesis_log` (`db/engineering.rs:27-49`); `get_engineer_progress`, `get_engineering_history`, `get_engineered_modules`, `backfill_engineering` (`commands.rs:5822-5847`, registered `lib.rs:605-609`); parser dispatch `parser.rs:753-758`; one-time backfill flag `ENGINEERING_BACKFILL_KEY`.

### 2.2 Places that know "engineering" as a Mining sub-tab
- `controlBridge.ts:71`: `mining: ["active", "sites", "materials", "engineering"]`.
- Tests: `src/components/bridge/__tests__/ControlBridgeListener.test.ts:127, 137-148`; `src/lib/bridge/__tests__/controlBridge.test.ts:76-108`; `src/lib/__tests__/plan55FrontendShell.test.ts:89-119`.
- `control_bridge.rs:1416-1421` test expects `nav mining --tab engineering` to resolve to `activeView: mining`; `scripts/test-relic-ctl.ps1:267` uses `nav mining --tab=engineering`.
- Remembered sub-tab: `usePersistedSubTab` returns the default when the saved value is not in `validTabs` (`subTabMemory.ts:5-15`), so a remembered `engineering` falls back to `active` once it is removed from `MINING_TABS`. It is in memory only, not on disk.

### 2.3 Navigation today
- `NavRail.tsx`: Dashboard pinned alone at the top (`:353-356`). Plan 76 adds Missions to that pinned block, directly under Dashboard.
- Groups (`:65-98`): Maps; **Colony Ops** with Construction, Commodities, Carriers, Mining (`:76-83`); System & BGS; Archive. Bottom dock: Forums, Gallery, Squadron, Roster (`:106-111`).
- `NavSection` (`types.ts:5-28`) has no `engineering` value. Mining route: `App.tsx:447` (lazy import `:63-65`).
- Registries: `VALID_NAV_SECTIONS` (`controlBridge.ts:22-46`), `WORKSPACE_KEYBIND_TARGETS` (`keybinds.ts:11-32`), `HIDEABLE_WORKSPACES` (`uiPrefs.ts:113-128`), bridge description `control_bridge.rs:582`.

### 2.4 History
`git log` shows the Plan 47 files only in the squashed commit `85b01aa` ("Plans 23-74 work"), so the completed Plan 47 file is the record of intent. Its Mining placement was intentional then; Dylan's request now overrides it.

---

## 3. Goal and Non-Goals

**Goal:** Engineering is its own top-level nav entry that shows the existing Plan 47 Engineering Bench unchanged, and Mining no longer carries it as a sub-tab.

**Non-goals**
- New engineering features (blueprint recipes, shopping lists, roll prediction), as Plan 47 excluded.
- Engineering contribution metrics or any squadron sharing (Plan 78).
- Moving or renaming `EngineeringBenchTab.tsx` or the engineering Rust modules.
- Supabase work.

---

## 4. Locked Decisions & Open Questions

### Locked Decisions (D1–D9)
- **D1 — Promote, do not rebuild.** The Engineering view renders the existing `EngineeringBenchTab` with the same data, sections and rebuild button. No change to `db/engineering.rs`, `journal/engineering.rs`, the parser arms, commands or backfill.
- **D2 — Placement: "Colony Ops" group, directly after Mining** (`NavRail.tsx:76-83`). Engineering uses the materials Mining gathers, and it lived inside Mining until now, so pilots find it beside Mining. It is not pinned under Dashboard: that block is for Dashboard and, per Plan 76 D2, Missions as the first piece of the cross-activity contribution vision. See Q1.
- **D3 — Remove the Mining sub-tab.** Drop `engineering` from `MiningSubTab`, `MINING_TABS`, the tab button and the render in `MiningPage.tsx`, and from `KNOWN_PAGE_SUB_TABS.mining`. Mining keeps one small "Engineering" link that opens the Engineering view.
- **D4 — Old routes still land on Engineering.** A bridge request `mining` + sub-tab `engineering` opens the `engineering` view instead of failing. A remembered Mining sub-tab of `engineering` falls back to `active` through the existing `validTabs` check.
- **D5 — Register the view everywhere views are listed:** `NavSection`, `VALID_NAV_SECTIONS`, `WORKSPACE_KEYBIND_TARGETS`, `HIDEABLE_WORKSPACES`, the `App.tsx` route (lazy, like Mining), and the bridge view list description. Apply the same hidden-workspace rule the groups use (`NavRail.tsx:363-365`).
- **D6 — Keep files where they are.** `EngineeringBenchTab.tsx` stays in `src/components/mining/` unless a thin `EngineeringPage.tsx` wrapper is needed for the page header. No directory reorganization.
- **D7 — Local only.** No Supabase table, sync or migration. `0013_npc_encounters.sql` stays on hold and is never applied.
- **D8 — No commit or push** as part of implementation.
- **D9 — No contribution metrics here.** Engineering contribution figures for the unified system are a Plan 78 question (Section 6).

### Open Questions for Dylan
- **Q1 — Placement:** default "Colony Ops", directly after Mining. Alternative: pinned under Dashboard beside Missions, as a second piece of the contribution vision.
- **Q2 — Link on Mining:** default yes, one small "Engineering" link where the sub-tab was. Alternative: no link.
- **Q3 — Old bridge route `mining --tab engineering`:** default redirect to the Engineering view. Alternative: reject it as an unknown sub-tab.

---

## 5. Existing Research to Leverage
Use saved research only; do no new research.

| File | Relevant to |
|---|---|
| `plans/completed/47-engineering-bench.md` | What the bench stores and shows (§3), original placement (D1) |
| `plans/research/elite-dangerous/journal-event-audit-and-feature-ideas.md` §3.6 (`:280-285`) | Engineering events: `EngineerProgress`, `EngineerCraft`, `Synthesis`, engineered modules |
| `plans/backlog/76-dedicated-missions-tab.md` §4, D17 | Why Engineering is a separate plan; nav placement reasoning for Missions |

**Gap:** no saved research on engineering contribution metrics (Section 6).

---

## 6. Later: Engineering and the Unified Contribution System (Plan 78)
Not built here. Candidate local figures already stored by Plan 47, all local pilot only, with no commander column:
- engineer unlocks and ranks (`engineer_progress`),
- roll count and levels (`engineering_crafts`) and materials spent (`engineering_crafts.ingredients_json`),
- synthesis count and materials (`synthesis_log.materials_json`).

Which of these count as squadron contribution is undefined; Plan 78 lists it as a research gap.

---

## 7. Milestones

### M77.1 — Inspect, then add the view
- Read `MiningPage.tsx` and `EngineeringBenchTab.tsx` before editing.
- Add `engineering` to `NavSection`; add the Colony Ops entry after Mining with a suitable icon (`Wrench` is already imported by `MiningPage.tsx`).
- Add `src/components/engineering/EngineeringPage.tsx` only if a page wrapper is needed; otherwise render `EngineeringBenchTab` directly in `App.tsx`.

### M77.2 — Remove the Mining sub-tab and add the link
- Remove `engineering` from Mining's sub-tab type, list, button and render; remove the now-unused import.
- Add one small link on Mining that calls `setActiveView("engineering")` (Q2).

### M77.3 — Bridge and registries
- Register `engineering` in the view registries (D5).
- Remove `engineering` from `KNOWN_PAGE_SUB_TABS.mining` and redirect `mining` + `engineering` to the Engineering view (D4, Q3).
- Update the tests listed in Section 2.2 to the new behaviour.

### M77.4 — Tests
Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.
- Vitest: nav shows Engineering in Colony Ops after Mining and opens the bench; Mining no longer shows the Engineering sub-tab and shows the link; `engineering` is accepted by `VALID_NAV_SECTIONS`; the old bridge route opens Engineering; a remembered `engineering` Mining sub-tab falls back to `active`.
- Rust: existing Plan 47 tests still pass; the bridge test for `mining --tab engineering` matches the chosen redirect behaviour.

---

## 8. Files to Touch
- `src/components/mining/MiningPage.tsx` (remove sub-tab, add link)
- `src/components/mining/EngineeringBenchTab.tsx` (unchanged unless a wrapper needs it)
- `src/components/shell/NavRail.tsx`, `src/App.tsx`
- `src/lib/types.ts`, `src/lib/bridge/controlBridge.ts`, `src/lib/keybinds.ts`, `src/lib/uiPrefs.ts`, `src-tauri/src/control_bridge.rs`
- Bridge and shell tests listed in Section 2.2, `scripts/test-relic-ctl.ps1` if it asserts the old route
- `plans/README.md` on completion
- Not touched: engineering tables, parser, commands, `supabase/migrations/*`.

---

## 9. Acceptance Criteria
1. The left nav shows **Engineering** in "Colony Ops" directly after Mining, and it opens the Engineering Bench.
2. The bench shows the same Engineers, Roll history, Synthesis log and Engineered modules as before, with the rebuild button working.
3. Mining no longer has an Engineering sub-tab; its link opens Engineering.
4. `nav mining --tab engineering` opens the Engineering view (default Q3).
5. No engineering data, table or backfill behaviour changes.
6. No Supabase migration is written or applied.
7. `cargo test --jobs 2`, `npx.cmd tsc --noEmit` and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 10. Out of Scope
- Engineering contribution metrics and squadron sharing ([[78-unified-corporation-contribution-rewards-promotions|Plan 78]]).
- New engineering features beyond Plan 47's bench.
- Any release build; builds follow the current batch rule.
