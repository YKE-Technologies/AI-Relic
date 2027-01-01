---
id: 98
title: "Annotated UI Audit Fixes: Global Table Width, Mission Grid & Clear, Dashboard/Profile De-Boxing, Carriers cAPI Relocation & Dynamic Mining"
status: planned
target_version: v2.0.1
priority: P1
ai_connectivity: none
depends_on: [30, 81, 83, 87, 88]
shipped_modules: []
tags: [ui-audit, layout, tables, missions, dashboard, profile, carriers, mining, map3d, archive]
updated: 2027-01-01
---

# Plan 98: Annotated UI Audit Fixes & Page Layout Overhaul

> **Antigravity Prompt (Standalone):**
> Implement Plan 98 ([`plans/backlog/98-annotated-ui-layout-audit-fixes-and-page-redesign.md`](plans/backlog/98-annotated-ui-layout-audit-fixes-and-page-redesign.md)), derived directly from `ui-captures/DEV_NOTES.md` and all 6 annotated captures in `ui-captures/*_annotated.png`:
> 1. **Fix Global Table Right-Edge Void (`M98.1`):** Fix the global `data-table-layout` / table container CSS causing a ~30% blank gap on the right side of wide tables (`Hauling` Combined Colony Haulage Rollup and all full-width data tables).
> 2. **Redesign Mission Cards & Add Clear Closed Contracts (`M98.2`):** Eliminate the 55% dead right half of Active & History mission cards using a dense responsive 2-column grid (3-column on ultrawide) and add local Dismiss / Clear Failed & Completed actions while keeping Active contracts visually highlighted.
> 3. **De-Box Dashboard & Profile + Add NavRail Profile Slot (`M98.3`):** Reorganize `DashboardPage.tsx` (removing redundant NavRail-duplicate hero buttons and consolidating the 9 stacked boxes into 3–4 calm asymmetric operational zones) and `ProfileRosterPage.tsx` (consolidating into clean top-level tabs under a slim identity header) and give **Profile** a dedicated slot in `NavRail.tsx`.
> 4. **Move Frontier cAPI Setup from Carriers to Settings (`M98.4`):** Move the `FRONTIER CAPI OAUTH2 PKCE` setup bar out of `CarriersPage.tsx` into `SettingsPage.tsx`, leaving only a compact `cAPI Linked` indicator + `Pull /fleetcarrier` button on Carriers.
> 5. **Dynamic Multi-System Mining & 3D Map Spacetime Filter Cleanup (`M98.5`):** Replace remaining hardcoded `HIP 88323` bindings in Mining with active-system `systemAddress`/`systemName` routing, and remove the broken Gravitational Spacetime Filter from `Cartographic3DView.tsx`.
> 6. **Codex / Lore Text Sanitizer (`M98.6`):** Strip leaked `"""` triple-quote artifacts and render verse/speech passages cleanly as formatted blockquotes in `LoreArchivePage` / `TimelineView` / `CodexPage`.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Evidence From Live Annotated Captures

Every milestone in this plan traces directly to a concrete capture in `ui-captures/`:

| Capture / Note | Observed Visual / Functional Defect | Milestone |
|---|---|---|
| `hauling_20261230_123011_263_annotated.png` | Giant ~30% blank black void to the right of the `Combined Colony Haulage Rollup` table (global table-layout issue affecting multiple pages) | `M98.1` |
| `missions_20261231_115205_579_annotated.png` | Full-width mission cards leave >55% empty space on the right across both `Active` and `History`; no way to dismiss/clear completed or failed contracts | `M98.2` |
| `dashboard_20261230_201445_456_annotated.png` | 9 distinct stacked/nested box frames create a cluttered "box-inside-box" wall; hero duplicates 6 NavRail buttons | `M98.3` |
| `profile_20261230_204611_675_annotated.png` | Account Profile stacks 5 busy card sections vertically AND lacks a dedicated NavRail slot | `M98.3` |
| `carriers_20261231_061140_970_annotated.png` | `FRONTIER CAPI OAUTH2 PKCE (/FLEETCARRIER)` technical auth bar sits inside the operational Carriers page instead of Settings | `M98.4` |
| `DEV_NOTES.md` (`mining`, `2026-12-29`) | Mining page binds to `HIP 88323` instead of dynamically following the active selected system | `M98.5` |
| `DEV_NOTES.md` (`map3d`, `2026-12-21`) | Gravitational Spacetime Filter in 3D Map is broken and adds toolbar noise; scrap for now | `M98.5` |
| `archive_20261221_112409_annotated.png` | Raw `"""` triple quotes and broken stanza spacing leak into `The Federation - Introduction` Codex source entry | `M98.6` |

---

## 2. Detailed Milestone Specifications

### M98.1 — Global Table Full-Width Distribution Fix (`tokens.css`, `HaulingPage.tsx`, `CommoditiesPage.tsx`, `TradePage.tsx`)
- Audit why `data-table-layout="proportional"` (from Plan 30) shrinks wide tables to a fixed narrow width on 1440p / 85%-zoom displays instead of filling 100% of the card cleanly.
- Update the global table rules so tables always span `width: 100%` of their container with sensible column flex/min-max widths (e.g., primary name column expands cleanly while numeric tabular columns right-align tightly without giant dead chasms OR trailing right-edge voids).
- Verify on `Hauling`, `Commodities`, `Trade`, `Missions`, and `Roster` at both `85%`, `100%`, and `150%` zoom.

### M98.2 — Mission Board Responsive Card Grid & Closed-Contract Dismissal (`MissionsPage.tsx`)
- **Responsive Multi-Column Layout:** Render Active and History mission cards in a crisp `grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3` layout (tightening internal card geometry so title, badges, progress bar, route, and action strip fill the card cleanly with zero dead horizontal expanse!).
- **Active Highlighting vs Closed Filtering:** Keep Active contracts visually emphasized with subtle accent left-edge indicators (`border-l-2 border-l-accent`), and give History a compact status filter plus:
  - Per-card `Dismiss` (hide from board, stored locally in `localStorage` or SQLite `hidden_mission_ids` without deleting underlying BGS ledger history!).
  - Toolbar **Clear Failed** / **Clear Completed** / **Restore Hidden (N)** controls so pilots can keep their Mission Board spotless while preserving BGS influence & donation math accurately.

### M98.3 — Dashboard & Profile Structural De-Boxing + NavRail Profile Slot
- **NavRail (`NavRail.tsx`):** Add a clean, dedicated **Profile** entry (either a compact pinned Commander Footer button at the bottom of `NavRail` showing active CMDR name/rank, or a dedicated `Profile` row under `SQUADRON` beside `Roster`) so Account Profile is always 1 click away on the left rail.
- **Dashboard (`DashboardPage.tsx`):**
  - Trim the Hero into a slim 1-line Command Strip (greeting + active ship/system/watcher status) and remove the 6 redundant quick-launch buttons that already live 40 pixels away in `NavRail`.
  - Unify the Operational KPIs + Global Collective Totals into ONE clean metric bar (switching smoothly between Local & Global values instead of stacking two separate 4-card KPI strips on top of each other!).
  - Arrange primary content in a calm 2-column asymmetric workspace (Left 2/3: Active Construction Bottlenecks + Mandates; Right 1/3: Staged Carriers + Latest GalNet + compact Career strip) using hairline dividers instead of nested box-inside-box borders.
- **Profile (`ProfileRosterPage.tsx`):**
  - Replace the 5-band stacked wall with a clean slim Commander Header (avatar, CMDR name, division badge, active ship, quick Edit/Sign-Out) directly above unified top-level tabs: **`Overview` | `Loadout & Telemetry` | `Hangar` | `Kit & Crew` | `Career` | `Account & Security`**.
  - Move the `Multi-Discipline Career Telemetry` strip and `Career` lifetime table cleanly inside the `Career` tab (and compact key highlights into `Overview`), eliminating vertical sprawl completely!

### M98.4 — Relocate Frontier cAPI Setup from Carriers to Settings (`CarriersPage.tsx`, `SettingsPage.tsx`)
- Move the full **Frontier cAPI OAuth2 PKCE** configuration card (Client ID input, Link / Unlink, cooldown info) into `SettingsPage.tsx` (`cloud` / Account & Integrations tab, right below YTEC Cloud).
- On `CarriersPage.tsx`, remove the heavy top `FRONTIER CAPI OAUTH2 PKCE` banner completely and keep only a subtle header action:
  - When linked: compact `cAPI Linked` badge + `Pull /fleetcarrier` icon button.
  - When unlinked: subtle `Link cAPI in Settings` link that opens `Settings -> Account & Integrations`.

### M98.5 — Dynamic Multi-System Mining & 3D Map Spacetime Filter Removal
- **Dynamic Mining (`MiningPage.tsx` + `src-tauri/src/db/`):**
  - Audit all `HIP 88323` string literals and system-address defaults in Mining (ring hotspot recommendations, construction deficit cross-matching, session summary headers) and bind them strictly to the active selected system (`snapshot.systemAddress` / `snapshot.systemName`), matching Planning and Hauling.
- **3D Map Cleanup (`Cartographic3DView.tsx`):**
  - Remove the non-functioning **Gravitational Spacetime Filter** control and shader/overlay toggle so the 3D Map toolbar stays lean and every visible button works reliably.

### M98.6 — Archive & Codex Text Sanitizer (`src/lib/archive/formatLoreText.ts`, `TimelineView.tsx`, `CodexPage.tsx`)
- Add a clean pure formatter `formatLorePassage(raw: string)` that:
  - Strips escaped/malformed triple-quote delimiters (`"""` -> clean quotation / blockquote paragraphs).
  - Splits attribution lines (`— Alfred, Lord Tennyson...`, `— Isaac Gellan...`) cleanly onto styled citation lines.
  - Normalizes excessive blank lines and mixed `\r\n` endings across all Primary Archive Sources & Codex entries.

---

## 3. Verification Checklist

- [ ] `npx.cmd tsc --noEmit` exits `0`.
- [ ] `npx.cmd vitest run` passes all suites (including new tests for `formatLorePassage`, Mission dismiss/restore, and dynamic Mining active-system binding).
- [ ] `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passes.
- [ ] Live visual re-capture of `hauling`, `missions`, `dashboard`, `profile`, `carriers`, `mining`, `map3d`, and `archive` confirms every annotated red box, `?`, `X`, and arrow is resolved cleanly.

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md), [`plans/backlog/98-annotated-ui-layout-audit-fixes-and-page-redesign.md`](plans/backlog/98-annotated-ui-layout-audit-fixes-and-page-redesign.md), `ui-captures/DEV_NOTES.md`, and inspect the annotated PNGs in `ui-captures/*_annotated.png`, then implement Milestones `M98.1` through `M98.6`:
> 1. Fix the global table width CSS (`src/styles/tokens.css` and `HaulingPage.tsx` / `CommoditiesPage.tsx` / `TradePage.tsx`) so wide tables span 100% cleanly with zero right-edge void.
> 2. Upgrade `MissionsPage.tsx` Active & History views to a responsive multi-column card grid (`lg:grid-cols-2 2xl:grid-cols-3`) and add per-card Dismiss + toolbar Clear Failed / Clear Completed / Restore Hidden controls (preserving BGS ledger totals).
> 3. Reorganize `DashboardPage.tsx` (removing redundant NavRail-duplicate hero buttons and unifying Local/Global KPI strips into a clean asymmetric layout) and `ProfileRosterPage.tsx` (moving stacked Career/Telemetry bands into clean top-level tabs), and add a dedicated **Profile** slot to `NavRail.tsx`.
> 4. Move the `FRONTIER CAPI OAUTH2 PKCE` setup bar from `CarriersPage.tsx` into `SettingsPage.tsx` (`cloud` tab), keeping only a compact `cAPI Linked` + `Pull` control in Carriers' header.
> 5. Bind `MiningPage.tsx` and its deficit cross-matching dynamically to `snapshot.systemAddress` / `snapshot.systemName` (removing hardcoded `HIP 88323` bindings) and remove the broken Gravitational Spacetime Filter from `Cartographic3DView.tsx`.
> 6. Add `src/lib/archive/formatLoreText.ts` to strip `"""` artifacts and render Codex quotes cleanly in `TimelineView.tsx` and `CodexPage.tsx`.
> 7. Add unit tests, run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and report real output.
