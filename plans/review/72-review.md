---
plan_id: "72"
plan_file: "plans/completed/72-journal-refresh-keeps-selected-system.md"
reviewer: Grok
implementer: Grok
verdict: pass
reviewed: 2026-12-28
---

# Plan 72 Review: Keep the Selected System Across Journal Refreshes and Snapshot Reloads

## Summary
Closed the remaining in-flight system-switch snapshot race in `src/store/appStore.ts` per locked decisions D1-D5. Kept Plan 62's `activeSwitchSeq` guard in `refreshJournalStatus` and extended all five snapshot writers (`refreshJournalStatus`, `loadSnapshot`, `triggerJournalRescan`, `updateJournalPath`, and `setActiveLayer`) to capture `activeSwitchSeq` before their awaits and drop any fetched snapshot whose `systemAddress` differs from the currently selected snapshot while still applying non-snapshot fields (`journalStatus`, `authStatus`, `aiCoreStatus`, `catalog`, `liveTelemetry`, `loading: false`). Added 7 Vitest race tests in `src/store/__tests__/journalRefreshSelectionRace.test.ts`.

## Acceptance Checklist
1. Both orderings (refresh first or switch first) keep the newer selected system on screen — **Pass**.
2. `loadSnapshot`, `triggerJournalRescan`, `updateJournalPath`, and `setActiveLayer` behave identically — **Pass**.
3. Normal same-system refreshes still apply snapshot and status updates — **Pass**.
4. Journal, auth, and AI core status still update when a stale snapshot is dropped — **Pass**.
5. Plan 62 auto-follow tests pass unchanged (9/9) — **Pass**.
6. `cargo test --jobs 2` (199 passed, 0 warnings), `npx.cmd tsc --noEmit` (0 errors), `npx.cmd vitest run --maxWorkers=2` (49 files, 350 passed) — **Pass**.

## Findings / Gaps
- None.

## Follow-Up Actions
- None for Plan 72. Promoted to `plans/completed/`.
