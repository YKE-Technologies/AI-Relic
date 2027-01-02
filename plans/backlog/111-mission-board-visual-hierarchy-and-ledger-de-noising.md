---
id: "111"
title: "Mission Board Visual Hierarchy & Contract Ledger De-Noising"
status: planned
target_version: "v2.2"
priority: P1
ai_connectivity: none
depends_on:
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
  - "[[98-annotated-ui-layout-audit-fixes-and-page-redesign]]"
shipped_modules: []
tags: [plan, missions, visual-hierarchy, declutter, ledger, ux, ui-capture]
updated: "2027-01-02"
---

# Plan 111: Mission Board Visual Hierarchy & Contract Ledger De-Noising

> **Antigravity Prompt (Standalone):**
> Implement Plan 111 ([`plans/backlog/111-mission-board-visual-hierarchy-and-ledger-de-noising.md`](plans/backlog/111-mission-board-visual-hierarchy-and-ledger-de-noising.md)) based on `ui-captures/missions_20270102_004422_324_annotated.png`:
> 1. **Eliminate Box-Inside-Box Visual Overload (Zero Data Removed):** Refactor `MissionsPage.tsx` so every mission keeps 100% of its data (credits, commodity progress, route, issuer/target, INF/REP effects, share/dismiss controls) while cutting bordered pill/box count per contract by ~80%.
> 2. **History -> High-Density Contract Ledger (Default) + Expandable Detail:** Replace the noisy 3-column grid of boxed History cards with a calm, scannable tabular **Contract Ledger** (`Status | Contract | Route | Payout | INF/REP | Closed`) with 1-click inline expansion (or slide-out inspector) for full faction breakdown, commodity share, and actions, plus a `Ledger | Cards` toggle.
> 3. **Active Missions -> Crisp 2-Layer Hierarchy:** Keep Active contracts prominent with a thin borderless progress bar, single status badge, plain muted metadata line (no bordered pill stacks for `WING` / `SOURCE & RETURN` / `INF++` / `REP++`), and hover-revealed action icons.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `uiTokenAudit.test.ts`.

> **Source Capture:** `ui-captures/missions_20270102_004422_324_annotated.png` (`DEV_NOTES.md`: *"The mission board changes are solid, in terms of density a lot more is able to fit onto a single page, but that sorta comes at a cost... Right now, it's quite literally information overload. I can't immediately picture how this would be improved, without removing information we'd want to keep. It might be more of a visual issue than information overload."*)

---

## 1. Root Cause Analysis (From Capture Inspection)

The data on the Mission Board is valuable; the overload is **visual weight flattening**:
- Each card currently renders **7 to 11 bordered rectangular boxes** at equal contrast: `[COMPLETE]`, `[SOURCE & RETURN]`, `[WING]`, 3 bordered action buttons, an inner bordered commodity box, `[16,754,419 Cr]`, `[INF ++]`, `[REP ++]`, and 1–2 bordered faction-effect rows (`[YKE Technologies · HIP 88323 INF +++ REP +++]`).
- Across 12 visible cards on screen, the eye faces **100+ competing borders** with no primary focal point.

---

## 2. Target Visual Grammar (Keep 100% of Data, Cut 80% of Borders)

### 2.1 Strict 3-Tier Visual Hierarchy
- **Tier 1 (Primary Scan — Bright Ink):** Status dot/label + Contract Title + Credit Reward (right-aligned tabular mono).
- **Tier 2 (Operational Context — Secondary Ink, Zero Borders):** Plain middot-separated metadata (`Source & Return · Wing · HIP 88323 -> Evangelisti Reach`) and a clean 2 px progress bar without an enclosing inner box.
- **Tier 3 (Progressive Disclosure — Quiet / Expandable):** Faction INF/REP breakdown rows and `Locate / Share / Dismiss` icon buttons tuck into subtle hover-revealed controls (Active) or 1-click expandable detail rows (History).

### 2.2 Mission History: Calm Contract Ledger Table (Default)
- Default History to a clean, sticky-header **Contract Ledger** (`Status | Contract & Type | Issuer & Route | Payout | BGS Impact | Closed`) where 15–20 completed contracts scan effortlessly in one glance.
- Clicking any row expands its full detail drawer inline (exact cargo share, per-faction `INF+++` / `REP+++`, timestamp, and actions).
- Keep a quiet `Ledger | Cards` view switcher in the filter bar for commanders who prefer cards.

---

## 3. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M111.1 — De-Noised Active Contract Card** | Remove inner cargo box and bordered metadata pill stacks on Active contracts; enforce 3-tier contrast hierarchy and hover-revealed action icons. | Visual check + `MissionsPage.test.ts` green. |
| **M111.2 — Expandable History Contract Ledger** | Add sticky-header tabular Contract Ledger as the default History view with inline row expansion for full BGS faction effects & cargo breakdown, plus `Ledger | Cards` toggle. | `tsc --noEmit`, `vitest run`, `uiTokenAudit.test.ts` green. |

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/111-mission-board-visual-hierarchy-and-ledger-de-noising.md`](plans/backlog/111-mission-board-visual-hierarchy-and-ledger-de-noising.md). Refactor `src/components/missions/MissionsPage.tsx` to preserve 100% of contract data while removing box-inside-box pill clutter and adding the default expandable Contract Ledger for Mission History.
