---
id: "72"
title: "Keep the Selected System Across Journal Refreshes and Snapshot Reloads"
status: completed
approval: approved
target_version: "v1.6.4"
priority: p1
ai_connectivity: none
identity: Grok
depends_on:
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
  - "[[62-auto-follow-in-game-system-selection]]"
shipped_modules: []
tags: [plan, grok, journal, systems, store, race, audit]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 72 (approval: pending-dylan). Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\72-journal-refresh-keeps-selected-system.md in full and implement Plan 72 (M72.1-M72.3) following the locked decisions D1-D5 in Section 3: in src/store/appStore.ts, make refreshJournalStatus, loadSnapshot, triggerJournalRescan, updateJournalPath and setActiveLayer keep the current store snapshot whenever a system switch started during the request or the fetched snapshot belongs to a different system than the one now selected, while still applying their non-snapshot fields, and add Vitest coverage for a selection change mid-refresh. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/72-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 72: Keep the Selected System Across Journal Refreshes and Snapshot Reloads

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source changed.
> **Source:** 2026-12-28 code audit hotspot (journal refresh snaps the UI back), re-verified against the working tree on 2026-12-28 at about 5:00 PM ET after Plans 62-66 landed. Files read: `src/store/appStore.ts`, `src/App.tsx`, `src/lib/ipc.ts`, `src-tauri/src/commands.rs`, `plans/completed/62-auto-follow-in-game-system-selection.md`, `plans/README.md`, `src/store/__tests__/autoFollowInGameSystem.test.ts`.

---

## 1. Problem (Verified Evidence)

### 1.1 Changed since the audit: Plan 62 added a partial guard to `refreshJournalStatus`
- The audit (2:19 PM) found `refreshJournalStatus` writing `snapshot` with no `activeSwitchSeq` check. Plan 62 landed afterwards; its README row says it added an "`activeSwitchSeq` guard on `refreshJournalStatus`" (`plans/README.md`, completed row 62). `appStore.ts` was last modified 2026-12-28 3:42 PM ET.
- Current code, `src/store/appStore.ts:936-965`:
  - `:937`: `const seqBefore = activeSwitchSeq;`
  - `:945`: `const staleSnapshot = seqBefore !== activeSwitchSeq;`
  - `:947-949`: `const nextSnap = staleSnapshot ? s.snapshot : snap;` then `snapshot: nextSnap`.
  - `:958-960`: `maybeFollowInGameSystem()` runs only when not stale.
- This covers the audit's exact sequence: refresh starts, the user switches system, the refresh resolves. The switch bumps `activeSwitchSeq` (`:564`) after `seqBefore` was captured, so the stale snapshot is dropped.
- **It does not cover a switch that was already in progress when the refresh started.** `activeSwitchSeq` is bumped when a switch starts, not when it finishes. If the user switches first and a refresh starts while that switch is still running, `seqBefore` already holds the new value. When the refresh resolves, `seqBefore === activeSwitchSeq`, so its snapshot is written even if the switch has since applied the new system.

### 1.2 Why the in-flight window is real
- `set_active_system` (`src-tauri/src/commands.rs:4208-4290`) writes the new `active_system_address` only near the end (`:4278-4281`), after an optional Spansh/Ardent import (`:4236-4266`). Until then, `get_system_snapshot` (`commands.rs:36-43`) returns the **old** system.
- `set_active_system` then emits `journal://updated` (`:4284-4286`), and `src/App.tsx:275-277` turns journal push events into `refreshJournalStatus()`. Any journal event during a slow switch does the same.
- Sequence that still snaps back:
  1. User selects system B. `switchManagedSystem` bumps `activeSwitchSeq` and awaits `setActiveSystem(B)`, which may be importing.
  2. A journal event triggers `refreshJournalStatus`. `seqBefore` = current seq. Its `getSystemSnapshot` reads system A (B not yet persisted).
  3. The switch finishes, persists B, and `applyAdoptedSnapshot` shows B (`:583-584`).
  4. The refresh resolves. `seqBefore === activeSwitchSeq`, so it writes the snapshot of A. The UI snaps back to A.

### 1.3 Other snapshot writers still have no guard
- `loadSnapshot` (`appStore.ts:513-560`): writes `snapshot: snap` at `:538` with no check. Called at startup (`App.tsx:238`) and from `GalacticRegionsPanel.tsx:227, 247, 287`.
- `triggerJournalRescan` (`:967-975`): writes `snapshot: snap` at `:971`. Called from `SettingsPage.tsx:696, 712`, `EconomyPage.tsx:180`, `FactionsPage.tsx:137`.
- `updateJournalPath` (`:977-985`): writes `snapshot: snap` at `:981`. Called from `SettingsPage.tsx:750`.
- `setActiveLayer` (`:1079-1088`): writes `snapshot: snap` at `:1084`. Same pattern; not in the audit list but proven by the same code.
- For each of these, if the user switches system while the request is in flight, the resolved snapshot (read for the old system, or read before the switch persisted) replaces the new selection.

### 1.4 Other paths that change the selected system
- `switchManagedSystem` is the only store path that bumps `activeSwitchSeq` (`:564`).
- Adoption (`DynamicSystemProbeDrawer.tsx:64-69`) and astrometry refresh (`TitleBar.tsx:291-293`) apply their returned snapshot through `applyAdoptedSnapshot` (`:890`) without bumping `activeSwitchSeq`. Adoption also changes the backend active system (`commands.rs:4719`). A seq-only guard cannot see these, which is another reason to also compare system addresses.

---

## 2. Goal

The system the user (or auto-follow) has selected stays selected across journal refreshes, rescans, journal-path changes, snapshot reloads, and layer changes, whichever order the requests start and finish in. Refreshes still update journal status, auth, AI core status, and same-system snapshot data.

---

## 3. Locked Decisions

- **D1 (keep Plan 62's guard):** Keep the existing `seqBefore` / `staleSnapshot` check in `refreshJournalStatus` (`:937`, `:945`, `:958-960`), including skipping `maybeFollowInGameSystem` when stale.
- **D2 (close the in-flight gap by address):** A fetched snapshot is also stale when the store already has a snapshot and `snap.systemAddress !== s.snapshot.systemAddress`. None of these five actions changes the selected system; only `switchManagedSystem`, adoption, and astrometry refresh do, and each of those applies its own returned snapshot. So a fetched snapshot for a different system than the one currently shown is out of date relative to the user's selection.
- **D3 (apply to all five writers):** Apply D1 + D2 in `refreshJournalStatus`, `loadSnapshot`, `triggerJournalRescan`, `updateJournalPath`, and `setActiveLayer`. Each captures `activeSwitchSeq` before its `await`.
- **D4 (non-snapshot fields still update):** When the snapshot is dropped, still apply the action's other results: `journalStatus`, `authStatus`, `aiCoreStatus` in `refreshJournalStatus`; `catalog`, `journalStatus`, `authStatus`, `aiCoreStatus`, `liveTelemetry` and `loading: false` in `loadSnapshot`; `journalStatus` and `error: null` in rescan and path update. `setActiveLayer` keeps the layer the backend reports only when its snapshot is applied; when dropped, it leaves `activeLayer` as the newer state has it.
- **D5 (no new state):** No new store fields, counters, or modules. Use the existing module-level `activeSwitchSeq` (`:298`) and the address comparison inside the existing `set` callbacks. Do not change Rust.

---

## 4. Implementation Steps

### M72.1 - `refreshJournalStatus`
**File:** `src/store/appStore.ts`
- In the `set` callback (`:946-957`), compute `const keepCurrent = s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress;` and use `staleSnapshot || keepCurrent` to choose `s.snapshot`.
- Base the `maybeFollowInGameSystem` skip (`:958`) on the same combined condition, so auto-follow does not act on a dropped snapshot. Because the callback result is not visible outside, compute the combined stale flag before `set` from `get().snapshot` as well, or record it in a local variable assigned inside the callback.

### M72.2 - `loadSnapshot`, `triggerJournalRescan`, `updateJournalPath`, `setActiveLayer`
**File:** `src/store/appStore.ts`
- Capture `const seqBefore = activeSwitchSeq;` before the awaits in each action.
- Replace the direct `snapshot: snap` writes (`:538`, `:971`, `:981`, `:1084`) with a `set((s) => ...)` callback that keeps `s.snapshot` when `seqBefore !== activeSwitchSeq` or when `s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress`.
- In `loadSnapshot`, when the snapshot is dropped, do not recompute `selectedBodyId` / `compareBodyId` from the dropped snapshot (`:526-535`); keep the current values, which belong to the selected system.
- In `setActiveLayer`, when dropped, do not overwrite `activeLayer` from the dropped snapshot.

### M72.3 - Tests
See Section 5.

---

## 5. Tests

New Vitest file `src/store/__tests__/journalRefreshSelectionRace.test.ts`, using the same `vi.mock("../../lib/ipc")` pattern and snapshot factory as `src/store/__tests__/autoFollowInGameSystem.test.ts:1-80`, with deferred promises to control resolution order.

1. **Refresh starts, user switches, refresh resolves (audit's sequence):** start `refreshJournalStatus()` with `getSystemSnapshot` pending and returning system A; complete `switchManagedSystem(B)`; resolve the refresh with A. Expect `snapshot.systemAddress === B`. (Passes today through Plan 62's guard; locks it in.)
2. **Switch starts, refresh starts mid-switch, switch finishes, refresh resolves (remaining gap):** hold `setActiveSystem(B)` pending; start `refreshJournalStatus()` and resolve its `getSystemSnapshot` with A; resolve `setActiveSystem(B)` with B; then resolve the refresh. Expect `snapshot.systemAddress === B`. (Fails today.)
3. **Same mid-switch order for `triggerJournalRescan`, `updateJournalPath`, `loadSnapshot`, and `setActiveLayer`:** each resolves with A after B was applied. Expect B. (Fail today.)
4. **Normal refresh still applies:** no switch; refresh resolves with updated data for the same system. Expect the new snapshot object applied and `journalStatus` updated.
5. **Dropped snapshot still updates status:** in case 2, expect `journalStatus` to equal the value returned by the refresh.
6. **Existing Plan 62 tests still pass:** `src/store/__tests__/autoFollowInGameSystem.test.ts`.

Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

---

## 6. Acceptance Criteria
1. In both orderings (refresh first, or switch first), a refresh that resolves after the user selected another system leaves the newer selection on screen.
2. `loadSnapshot`, `triggerJournalRescan`, `updateJournalPath`, and `setActiveLayer` behave the same way.
3. With no selection change, refreshes apply normally, including journal-driven updates to the current system.
4. Journal, auth, and AI core status still update when a stale snapshot is dropped.
5. Plan 62 auto-follow behavior is unchanged.
6. `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 7. Out of Scope
- Changing `switchManagedSystem`, the Plan 38 transition overlay, or auto-follow rules.
- Rust changes to `set_active_system` or `get_system_snapshot`.
- Making adoption or astrometry refresh bump `activeSwitchSeq`.
- Any release build; builds follow the current batch rule.

---

## 8. Risks
- **Adoption observed first by a refresh:** adoption emits `journal://updated` (`commands.rs:4733`) before the drawer calls `applyAdoptedSnapshot`. If the refresh resolves first, D2 keeps the old system until `applyAdoptedSnapshot` applies the adopted one, which it does on return. No lasting difference.
- **Backend active system changed outside the store:** if some future path changed the backend active system without applying a snapshot in the store, refreshes would no longer pick it up. No such path exists today (Section 1.4).
