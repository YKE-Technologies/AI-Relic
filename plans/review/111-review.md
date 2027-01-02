---
id: "111-review"
plan: "[[111-mission-board-visual-hierarchy-and-ledger-de-noising]]"
status: verified
reviewed: "2027-01-02"
---

# Review 111: Mission Board Visual Hierarchy & Contract Ledger De-Noising

## Verification Summary
- De-noised `MissionCard` in `src/components/missions/MissionsPage.tsx` by collapsing bordered metadata pill stacks (`shape`, `bgsStateTag`, `Wing`) and bordered faction-effect rows into clean inline typography (~80% fewer borders, 0% data lost).
- Added a calm, sticky-header expandable **Contract Ledger** table as the default Mission History view (`Ledger | Cards` toggle), revealing full faction INF/REP breakdown, Focus System, and Dismiss controls on row click.

## Commands Run
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 83/83 files passed
- `npm.cmd run build` -> clean
