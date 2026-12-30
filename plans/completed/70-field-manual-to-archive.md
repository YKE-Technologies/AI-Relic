---
id: "70"
title: "Move Field Manual from Construction to the Archive"
status: completed
approval: pending-dylan
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[53-release-ready-mcp-cli-and-view-control]]"
  - "[[55-frontend-shell-view-consistency-and-error-surfacing]]"
shipped_modules: []
tags: [plan, grok, construction, archive, field-manual, navigation, ui]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 70 (approval: pending-dylan). Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\70-field-manual-to-archive.md in full and implement Plan 70 (M70.1-M70.3) following the locked decisions D1-D4 in Section 3: add Field Manual as a Lore Archive sub-tab that loads the catalog and ledger itself, replace Construction's Field Manual sub-tab with a link that jumps to Archive -> Field Manual through the existing applyPageSubTab + setActiveView mechanism, fall a remembered or bridge Construction "manual" back to Hauling, and do not reorganize other files. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/70-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 70: Move Field Manual from Construction to the Archive

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source changed.
> **Source:** Dylan (2026-12-28 voice) wants Field Manual moved out of Construction into the Archive group, with Construction linking to it. Grounded in a 2026-12-28 read-only inspection of `ConstructionPage.tsx`, `FieldManualTab.tsx`, `LoreArchivePage.tsx`, `NavRail.tsx`, `subTabMemory.ts`, `useBridgeSubTab.ts`, `controlBridge.ts`, and `ControlBridgeListener.tsx`.

---

## 1. Verified Findings

### 1.1 Field Manual lives in Construction today
- `src/components/construction/ConstructionPage.tsx:17-23`: `type ConstructionSubTab = "hauling" | "planning" | "timeline" | "manual"` and `CONSTRUCTION_TABS` lists the same four ids.
- `:45-49`: `usePersistedSubTab<ConstructionSubTab>("construction", "hauling", CONSTRUCTION_TABS)`; `:50`: `useBridgeSubTab("construction", CONSTRUCTION_TABS, subTab, setSubTab)`.
- `:126-136`: the tab strip array; `:135` is `{ id: "manual", label: "Field Manual", icon: BookOpen }`, the fourth tab after Hauling, Planning and Timeline. `:229-262` renders every entry as a button that calls `setSubTab(tab.id)`.
- `:347-349`: `{subTab === "manual" && (<FieldManualTab catalog={catalog} ledger={ledger} />)}`.
- `:156`: header subtitle ends "and colony field manual."
- `src/components/construction/FieldManualTab.tsx:18-21, 52`: props are `catalog: TrailblazersCatalog | null` and `ledger: PlanLedgerSummary | null`. It reads no store itself. Its collapse state uses `useCollapsibleSet("manual.cards")` (`:53`), which is independent of which page hosts it.

### 1.2 Where `catalog` and `ledger` come from
- `catalog`: `ConstructionPage.tsx:27` reads `useAppStore((s) => s.catalog)`. The store fills it in `loadSnapshot` (`src/store/appStore.ts:516-520`, `catalog` set at `:539`) from `getTrailblazersCatalog()` (`src/lib/ipc.ts:257`, command `get_trailblazers_catalog`). It is global store state, not Construction-only.
- `ledger`: `ConstructionPage.tsx:64-67` computes `evaluateConstructionPlan(plans, catalog, bodies)` in a `useMemo`, returning `null` when `catalog` is null. `plans` and `bodies` come from `snapshot` (`:33, :37`), and `snapshot` is also global store state (`:26`).
- `evaluateConstructionPlan` signature: `src/lib/trailblazers/planner.ts:448` `(plans, catalog, bodies)`.
- So any page can reproduce both values with the same store selectors and the same `evaluateConstructionPlan` call. No new loader or command is needed.

### 1.3 Archive today
- `src/components/shell/NavRail.tsx:92-96`: group `Archive` with one item, `{ id: "archive", label: "Lore Archive", icon: Layers }`. `:360-362` appends Nadir to that group only when AI is enabled.
- `src/App.tsx:108-110, 462`: view `archive` renders the lazy `LoreArchivePage`.
- `src/components/status/LoreArchivePage.tsx:42-58`: `ArchiveSubTab` and `ARCHIVE_TABS` = `timeline`, `crossref`, `field_logs`, `galnet`, `beacons`, `codex`, `npc_encounters`.
- `:128-132`: `usePersistedSubTab<ArchiveSubTab>("archive", "crossref", ARCHIVE_TABS)`; `:133`: `useBridgeSubTab("archive", ARCHIVE_TABS, subTab, setSubTab)`.
- `:216-226`: the strip's label/icon tuples. `:249-263`: non-`crossref` tabs render inside `<Suspense>` with lazy imports declared at `:23-40`.

### 1.4 Navigation and the existing cross-page sub-tab jump
- Navigation is one `activeView` value changed by `setActiveView` (`ConstructionPage.tsx:30`). Each page keeps its own sub-tab through `usePersistedSubTab`.
- `src/lib/shell/subTabMemory.ts:3`: persisted sub-tabs are an in-memory `Map` (kept across view switches within a session, not written to disk). `:5-15` `getPersistedSubTab` returns the saved value only if it is in `validTabs`, otherwise the default. `:17-19` `setPersistedSubTab` exists but no UI code calls it (only `plan55FrontendShell.test.ts`).
- **Existing jump mechanism:** `applyPageSubTab(view, subTab)` in `src/lib/bridge/controlBridge.ts:268-290`. If the target page is mounted it calls its registered setter immediately; if not, it stores the sub-tab in `pendingSubTabs` (`:288`), and `registerPageSubTab` applies it when the page mounts (`:256-260`). The bridge uses exactly this after switching views: `src/components/bridge/ControlBridgeListener.tsx:203` `store.setActiveView(...)`, then `:215-216` `applyPageSubTab(target.resolvedView, target.subTab)`. The registered setter is the page's persisted setter (`useBridgeSubTab.ts:30-35`), so the jumped-to sub-tab is also remembered for later visits.
- Comms jump tags (`CommsPage.tsx:1599`) only call `setActiveView(jumpView)` and cannot target a sub-tab, so they are not sufficient here.

### 1.5 Control bridge registry
- `src/lib/bridge/controlBridge.ts:69-88` `KNOWN_PAGE_SUB_TABS`: `:70` `construction: ["hauling", "planning", "timeline", "manual"]`; `:78-86` `archive` lists the 7 sub-tabs.
- `:125-129` `validSubTabsForView` prefers the live registry of a mounted page and falls back to `KNOWN_PAGE_SUB_TABS`.
- `:187-191`: an unknown sub-tab is rejected with `Invalid subTab '<x>' for view '<view>'. Valid sub-tabs: ...`.
- The Rust side (`src-tauri/src/control_bridge.rs`) passes `subTab` through as a string and keeps no sub-tab list, so no Rust change is needed. No script in `scripts/` references `manual`.
- `src/lib/bridge/__tests__/controlBridge.test.ts:60-72` checks that each tabbed surface has sub-tabs but does not assert specific ids.

### 1.6 Docs that mention the old location (not code)
- `docs/SITE_MAP.md:84, 148` and `docs/UI_GLOSSARY.md:24` list Field Manual under Construction.

---

## 2. Goal

Field Manual becomes a sub-tab of Lore Archive in the Archive group. Construction keeps a simple link in the old tab's place that opens Archive on Field Manual. The single-`activeView` and per-page sub-tab pattern stays as it is.

---

## 3. Locked Decisions

- **D1 (Dylan):** Move Field Manual out of Construction into the Archive group as a new Lore Archive sub-tab, id `field_manual`, label "Field Manual", appended after `npc_encounters`. The archive view loads the catalog and ledger itself by reusing the same sources Construction uses: `useAppStore((s) => s.catalog)`, `useAppStore((s) => s.snapshot)`, and `evaluateConstructionPlan(snapshot?.plans ?? [], catalog, snapshot?.bodies ?? [])` guarded by `catalog ? ... : null`. Keep `FieldManualTab` in `src/components/construction/FieldManualTab.tsx` unchanged; import it (lazy, like the other archive modules) from `LoreArchivePage`.
- **D2 (Dylan):** Replace Construction's Field Manual sub-tab with a link/button in the same strip position that jumps to Archive -> Field Manual. It is not a Construction sub-tab: it never calls `setSubTab` and never shows the active-tab style. The jump uses the existing mechanism: `applyPageSubTab("archive", "field_manual")` then `setActiveView("archive")`. Keep the single-`activeView` and per-page sub-tab pattern; add no new navigation state.
- **D3 (Dylan):** Do not reorganize other directories or files beyond what this needs. Keep the structure shallow. No file moves.
- **D4 (decided from the code): a remembered or bridge Construction sub-tab of `"manual"` falls back to the default Construction sub-tab, Hauling. It does not redirect to the Archive.**
  - Remembered value: `getPersistedSubTab` already returns the default when the saved value is not in `validTabs` (`src/lib/shell/subTabMemory.ts:10-13`), and Construction passes `CONSTRUCTION_TABS` with default `"hauling"` (`ConstructionPage.tsx:45-49`). Once `"manual"` leaves `CONSTRUCTION_TABS`, a remembered `"manual"` opens Hauling with no extra code.
  - Bridge value: `validateNavigateRequest` rejects a sub-tab that is not in the view's list (`src/lib/bridge/controlBridge.ts:187-191`). Once `"manual"` leaves `KNOWN_PAGE_SUB_TABS.construction` (`:70`), `construction` + `manual` gets the standard invalid-sub-tab error that lists the valid ids.
  - Why not redirect: the remembered value is only in memory for the current session (`subTabMemory.ts:3`), so it cannot survive a restart and strand anyone. Redirecting would mean adding a legacy alias to the bridge validator and to Construction's mount path, which is new navigation behavior for a case that resolves itself. It would also move a user who asked for Construction to a different page. No script uses `construction` + `manual`.

---

## 4. Milestones

### M70.1 - Field Manual sub-tab in Lore Archive
**File:** `src/components/status/LoreArchivePage.tsx`
- Add `"field_manual"` to `ArchiveSubTab` (`:42-49`) and to `ARCHIVE_TABS` (`:50-58`), after `"npc_encounters"`.
- Add a lazy import of `FieldManualTab` from `"../construction/FieldManualTab"` next to the other lazy imports (`:23-40`).
- Add `["field_manual", "Field Manual", BookOpen]` to the strip tuples (`:216-226`). `BookOpen` is already imported (`:3`) and also used by Codex; acceptable, or use another already-available lucide icon if the duplicate reads as confusing.
- Render `{subTab === "field_manual" && <FieldManualTab catalog={catalog} ledger={ledger} />}` in the non-`crossref` branch (`:257-262`).
- In `LoreArchivePage`, read `catalog` and `snapshot` from `useAppStore` and compute `ledger` with the same `useMemo` logic as `ConstructionPage.tsx:64-67`.

### M70.2 - Construction link and legacy `manual` fallback
**File:** `src/components/construction/ConstructionPage.tsx`
- Remove `"manual"` from `ConstructionSubTab` (`:17`) and `CONSTRUCTION_TABS` (`:18-23`). This gives the D4 fallback for free.
- Remove the `manual` entry from `tabs` (`:135`) and render, after the Timeline button, a separate `<button type="button">` styled like an inactive tab with a small external-link affordance (e.g. lucide `ArrowUpRight`), label "Field Manual", `title="Open Field Manual in Lore Archive"`. Its `onClick` calls `applyPageSubTab("archive", "field_manual")` and then `setActiveView("archive")`.
- Remove the `subTab === "manual"` render (`:347-349`) and the `FieldManualTab` import (`:11`). Remove `BookOpen` from the import (`:2`) if it is no longer used.
- Update the subtitle at `:156` so it no longer says the field manual lives in Construction (e.g. drop ", and colony field manual").
- Update the comment at `:287` if it mentions Manual.

**File:** `src/lib/bridge/controlBridge.ts`
- `:70`: `construction: ["hauling", "planning", "timeline"]`.
- `:78-86`: add `"field_manual"` to `archive`.

### M70.3 - Tests (Vitest)
**File:** `src/lib/bridge/__tests__/controlBridge.test.ts` (extend) or a new `src/lib/__tests__/plan70FieldManualArchive.test.ts`.
1. **Bridge sub-tab registry:** `KNOWN_PAGE_SUB_TABS.construction` equals `["hauling", "planning", "timeline"]`; `KNOWN_PAGE_SUB_TABS.archive` contains `"field_manual"` and all 7 existing ids; `validateNavigateRequest({ view: "archive", subTab: "field_manual" }, true)` is ok; `validateNavigateRequest({ view: "construction", subTab: "manual" }, true)` is rejected with an error naming the valid construction sub-tabs (D4).
2. **Jump mechanism:** with no archive page registered, `applyPageSubTab("archive", "field_manual")` returns `{ ok: true, appliedImmediately: false }`; registering archive with its 8 ids then applies `"field_manual"`.
3. **Persisted legacy `manual` fallback:** `resetPersistedSubTabs()`, `setPersistedSubTab("construction", "manual")`, then `getPersistedSubTab("construction", "hauling", ["hauling", "planning", "timeline"])` returns `"hauling"` (D4). Also assert a remembered `"planning"` is still restored.
4. **Archive tab list / Construction link (source-level, the `readFileSync` pattern used by existing tests):** `LoreArchivePage.tsx` contains `"field_manual"` in `ARCHIVE_TABS` and renders `FieldManualTab`; `ConstructionPage.tsx` no longer contains `id: "manual"` or `subTab === "manual"`, and contains `applyPageSubTab("archive", "field_manual")`.

Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

---

## 5. Files to Touch
- `src/components/status/LoreArchivePage.tsx`
- `src/components/construction/ConstructionPage.tsx`
- `src/lib/bridge/controlBridge.ts`
- `src/lib/bridge/__tests__/controlBridge.test.ts` (or a new `src/lib/__tests__/plan70FieldManualArchive.test.ts`)
- `plans/README.md` on promotion
- Not touched: `FieldManualTab.tsx` (stays where it is), `NavRail.tsx`, `App.tsx`, `subTabMemory.ts`, `appStore.ts`, Rust.

---

## 6. Acceptance Criteria
1. Construction's sub-tab strip shows Hauling, Planning, Timeline, and a Field Manual link. Clicking Field Manual opens Lore Archive with the Field Manual sub-tab selected and shows the same manual content as before, including catalog version and ledger-derived "NEXT PORT" values.
2. Lore Archive's strip shows Field Manual after NPC Encounters. Selecting it directly works, and leaving and returning to Archive within the session restores it.
3. The Control Bridge can navigate to `archive` + `field_manual`. `construction` + `manual` is rejected with the valid-ids error.
4. A Construction sub-tab remembered as `"manual"` in the current session opens Hauling.
5. `FieldManualTab.tsx` is unchanged and stays in `src/components/construction/`. No directories are reorganized.
6. `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 7. Out of Scope
- Moving or renaming `FieldManualTab.tsx`.
- Adding a separate Field Manual entry to the NavRail Archive group.
- Updating `docs/SITE_MAP.md` and `docs/UI_GLOSSARY.md` wording (can be a follow-up).
- Plan 68's HIP 88323 wording inside `FieldManualTab.tsx:204, 391, 405`.
- Any release build; builds follow the current batch rule.
