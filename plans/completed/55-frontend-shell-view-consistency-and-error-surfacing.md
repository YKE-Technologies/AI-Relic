---
id: "55"
title: "Frontend Shell, View Consistency & Error Surfacing"
status: completed
target_version: "v1.6.3"
priority: p2
ai_connectivity: low
identity: Grok
depends_on:
  - "[[51-hybrid-navrail-map-zoom-ladder]]"
  - "[[53-release-ready-mcp-cli-and-view-control]]"
shipped_modules: []
tags: [plan, grok, frontend, react, keybinds, dashboard, sub-tabs, error-handling, voice]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/55-frontend-shell-view-consistency-and-error-surfacing.md in full, then implement Plan 55 (M55.1–M55.6) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: fix only the verified items listed, keep Plan 53's useBridgeSubTab behavior unchanged, keep Nadir UI inside <AiGate>, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 55 in plans/backlog/ for Grok review in plans/review/55-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 55: Frontend Shell, View Consistency & Error Surfacing

> **Identity: Grok**
> **Status:** Completed 2026-12-28 (`tsc --noEmit`: 0 errors; `vitest run --maxWorkers=2`: 35 test files / 274 tests passed).
> **Source:** 2026-12-28 frontend UX pass (`src`), plus Review 23 F5 re-verified in live code. F6–F8 added 2026-12-28 from the new-user walkthrough (Construction vs. Dashboard counts, Appearance modal, low-contrast secondary text).
> **Reviews 23, 30, 39 frontend items:** Review 30 F1, F3, F4 are fixed (`uiPrefs.ts:340-414`, `appStore.ts:1119-1158`, `HaulingTab.tsx:204`). Review 39 F1, F3–F9 are fixed (`appStore.ts:684-695`, `:752-775`, `GalacticMapView.tsx:1130-1134`, `MapScaleBreadcrumb.tsx:32-34`, `Cartographic3DView.tsx:1221-1228`). Review 23 F5 is still open (F1 below).

---

## 1. Verified Findings (live code, 2026-12-28)

| ID | Severity | Location | Defect & impact |
|---|---|---|---|
| F1 | P3 | `src/lib/comms/voiceWing.ts:457-459` | An ICE candidate whose peer entry does not exist yet is dropped (`if (!entry) return;`). Candidates arriving after the peer exists but before `setRemoteDescription` are queued correctly (`:460-462`). A candidate that arrives before the offer/join creates the peer is lost, which can delay or prevent that peer's connection. Review 23 F5. |
| F2 | P3 | `src/lib/keybinds.ts:11-30` (`WORKSPACE_KEYBIND_TARGETS`) | The keybind target list omits `squadron`, which is a NavRail entry (`NavRail.tsx:109`) and reachable from the TitleBar (`TitleBar.tsx:459`). Settings → Keybinds cannot assign a shortcut to Squadron. (`galnet`, `beacons`, `codex` are Lore Archive sub-tabs, so their absence is intentional.) |
| F3 | P2 | `src/components/dashboard/DashboardPage.tsx` | The Dashboard has no link to the Galactic Map added by Plan 39: its map shortcuts go to `map3d` (`:144`) and `orrery2d` (`:486`) only. Its load failures are silent (F5). |
| F4 | P3 | `ConstructionPage.tsx:43`, `MiningPage.tsx:48`, `CommoditiesPage.tsx:38`, `LoreArchivePage.tsx:127`, `EconomyPage.tsx:60`, `FactionsPage.tsx:67`, `ProfileRosterPage.tsx:192` | Sub-tabs live in component `useState`, and `App.tsx:427-460` mounts a page only while it is the active view, so leaving and returning resets the sub-tab to its default. No sub-tab persistence exists anywhere in `src`. |
| F5 | P2 | Data-load `.catch(() => {})` sites: `DashboardPage.tsx:43, 46`; `status/YtecTerritoryPanel.tsx:75, 78`; `status/CodexPage.tsx:29`; `status/TimelineView.tsx:62`; `status/TouristBeaconsPage.tsx:38`; `status/FieldLogsView.tsx:30`; `social/ProfileRosterPage.tsx:175, 178, 181`; `social/CommsPage.tsx:500` | A failed IPC load is swallowed and the page shows its empty state. For example, a failed `listGalnetArticles` leaves "Open Lore Archive > GalNet to sync dispatches." (`DashboardPage.tsx:454`), which reads as "no data" rather than "load failed". |
| F6 | P2 | Dashboard `src/components/dashboard/DashboardPage.tsx:187-195`; Construction `src/components/construction/ConstructionPage.tsx:114-116, 272`; Hauling `src/components/construction/HaulingTab.tsx:142-144, 423-427, 926-928` | The Dashboard "Active Construction" card shows the active depot count (`activeDepots`, `snapshot.depots` filtered `!complete && !failed`, `:69-71`) as its big number, but when `totalNetDeficit` is 0 its subtitle switches to `<N> planned slot(s) queued` (`:192-194`, `snapshot.plans` = `ConstructionPlanItem[]`, `types.ts:711`). Construction shows only the active depot count (`:272`, Hauling KPI `:423-427`) and never the planned-slot count, so "0 Active ... Depots" next to "77 planned slots queued" reads as a contradiction. The Hauling empty state adds "(or sync Global YTEC state)" (`:928`). Both counts come from the same `snapshot`; they measure different things and are labelled poorly. |
| F7 | P3 | `src/components/settings/UiCustomizationPanel.tsx:89, 243, 273`; `src/components/settings/SettingsPage.tsx:171, 283` | Developer-sounding Appearance labels: "Display & Viewport (Per-Monitor Profiles)" (`:89`), "Manifest Table Width" (`:243`), "NavRail Mode" (`:273`). The source spells `NavRail` correctly; the walkthrough's "NAVRRAIL MODE" is the uppercase CSS rendering, so this is a wording issue, not a misspelling. The walkthrough also saw Cockpit Theme Preset cards (`UiCustomizationPanel.tsx:446-476`) cut off at the bottom of Appearance at 150% zoom. In code the Settings content column is `overflow-y-auto` (`SettingsPage.tsx:283`) inside a modal capped at `h-[84vh]` `overflow-hidden` (`:171`), so the column should scroll; the scrollbar is 6px `#242936` on `#090A0D` (`tokens.css:62-70`), which is easy to miss. Whether the bottom is actually unreachable must be confirmed visually before changing layout. |
| F8 | P2 | `src/styles/tokens.css:33-35` | `--text-secondary` and `--text-muted` are both `#8b93a7` (about 6.4:1 on `#090A0D`, passes WCAG AA). The genuinely low-contrast grey is `--text-disabled: #5a6275` (`:35`), about 3.2:1 on `#090A0D` and 3.1:1 on panel `#101218`, below AA 4.5:1, and it is reused as ordinary hint/label text and placeholders via hardcoded `text-[#5A6275]` (about 196 matches across `src`, e.g. `BodyInspector.tsx:111`) and `placeholder:text-[#5A6275]`. `#656E85` appears about 131 times. At 150% zoom these small grey hints are the hardest text to read. |

Checked and not included:
- **Split `"general"` tab in `SettingsPage.tsx`:** the two `settingsTab === "general"` blocks (`:300` and `:551`) are both rendered when general is active; the cloud block between them is gated on `"cloud"`. Source order only, no visible defect.
- **Hardcoded colors:** thousands of hex classes exist across `src`, but no specific case was shown to break a theme. Skipped to avoid churn.
- **Listener-cleanup, window-control, audio `play()`, and diagnostics-report catches** (`TitleBar.tsx`, `App.tsx`, `voiceWing.ts`, `soundEngine.ts`, `ipc.ts:27, 41`) are intentionally silent and stay as they are.

---

## 2. Scope

**In scope:** F1–F8.
**Out of scope:** full theme/color migration beyond the muted-grey contrast fix in D8, Settings layout reorder, backend changes (Plan 54), Plan 53 bridge behavior, bridge settle detection (Plan 56 M56.4), the six hardcoded `HIP 88323` Settings labels (Plan 62 M62.4), welcome/account/first-run copy (Plan 64).

---

## 3. Locked Decisions

- **D1 (F1):** When an ICE candidate arrives for an unknown peer, create or look up the peer entry (or hold the candidate in a per-sender queue) and flush it after `setRemoteDescription`, the same way `pendingIce` works today. Do not create peers for senders that never join.
- **D2 (F2):** Add `{ id: "squadron", label: "Squadron" }` to `WORKSPACE_KEYBIND_TARGETS`.
- **D3 (F3):** Add a "Galactic Map" shortcut on the Dashboard next to the existing map shortcuts, using `setActiveView("galaxy")` and existing Dashboard styling. No redesign.
- **D4 (F4):** Persist each page's sub-tab in a small module-level or store map keyed by view, restored on mount. Plan 53's `useBridgeSubTab` keeps working unchanged: a bridge `nav <view> --tab <id>` still sets the tab through the page setter, and the persisted value follows that setter. Do not persist across app restarts unless trivial.
- **D5 (F5):** At the listed data-load sites only, record the failure with the existing frontend diagnostics reporter (`src/lib/diagnostics/errorReporter.ts`) and show a short inline "Couldn't load …" note instead of the empty-state text. Leave intentionally silent catches alone.
- **D6 (F6):** On the Dashboard "Active Construction" card and on Construction (header `:272` and Hauling KPI `:423`), show both counts in plain language, e.g. "0 active depots · 77 planned slots", using the existing `activeDepots` filter and `snapshot.plans.length`. Do not change how depots or plans are loaded. Replace the Hauling empty-state text (`HaulingTab.tsx:926-928`) with plain wording that says no construction sites have reported live commodity needs yet and that planned slots are listed under Planning; remove "(or sync Global YTEC state)".
- **D7 (F7):** Rename Appearance labels to plain wording without changing stored values: "Display & Viewport (Per-Monitor Profiles)" → "Display & Zoom (saved per monitor)"; "Manifest Table Width" → "Table Width"; "NavRail Mode" → "Sidebar Mode". First confirm at 150% zoom on a 1080p display (only when Elite Dangerous is closed, or from a bridge screenshot) whether the Appearance column scrolls to the last theme preset. If it scrolls, make the scrollbar easier to see on the Settings content column only; if the bottom is unreachable, fix the flex/overflow chain (`SettingsPage.tsx:171, 209, 283`) so every preset is reachable. Do not change modal size otherwise.
- **D8 (F8):** Raise contrast of ordinary muted hint text that uses `#5A6275` / `#656E85` to at least 4.5:1 on `#090A0D` and `#101218`, e.g. by pointing those hint usages at `--text-muted` (`#8b93a7`) or introducing a readable hint value, while keeping truly disabled controls visually distinct. Keep the teal/dark cockpit aesthetic. Hardcoded hex usages may be covered by the existing palette-override pattern (`tokens.css:461-473`) rather than editing hundreds of class strings. Verify each accent palette (fusion, amber, crimson, emerald, contrast) still reads correctly.

---

## 4. Milestones

### M55.1 — Voice & keybinds (F1, F2)
- Implement D1, D2. Extend `voiceWing.test.ts` with an ICE-before-peer case.

### M55.2 — Dashboard & sub-tabs (F3, F4)
- Implement D3, D4. Add a Vitest case that a bridge sub-tab change is reflected after leaving and returning to the page.

### M55.3 — Error surfacing (F5)
- Implement D5 at the listed sites only.

---


### M55.4 — Reconcile Construction vs. Dashboard depot/slot counts (F6)
- Implement D6. Add a Vitest case that the Dashboard card and Construction show the same active-depot and planned-slot counts for a snapshot with 0 active depots and planned slots.

### M55.5 — Appearance labels & bottom reachability (F7)
- Implement D7.

### M55.6 — Low-contrast secondary text (F8)
- Implement D8. Add a Vitest check that the hint/muted text colors used for ordinary text meet 4.5:1 on `#090A0D`.

## 5. Verification Gate

Only with Elite Dangerous closed: `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` if Rust was touched (F1–F8 are frontend only). Report exact results. Leave Plan 55 in `plans/backlog/` for review.

---

## 6. Acceptance Criteria (added for F6–F8)

1. Dashboard "Active Construction" and Construction (header and Hauling) show the same active-depot count and the same planned-slot count, labelled in plain language, so "0 active depots" and "77 planned slots" no longer read as a contradiction.
2. The Hauling empty state no longer says "sync Global YTEC state".
3. At 150% zoom on 1080p, every Cockpit Theme Preset card in Settings → Appearance can be reached, and the scroll affordance is visible.
4. Appearance labels read "Display & Zoom (saved per monitor)", "Table Width", and "Sidebar Mode"; stored preference values are unchanged.
5. Ordinary muted hint text reaches at least 4.5:1 contrast on `#090A0D` and `#101218`, and the teal/dark cockpit look is preserved across palettes.
6. Existing M55.1–M55.3 acceptance still holds.
