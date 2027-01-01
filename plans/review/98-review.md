---
plan_id: 98
reviewed_at: 2027-01-01
status: verified
---

# Review 98 — Annotated UI Audit Fixes & Page Layout Overhaul

All six milestones (`M98.1`–`M98.6`) derived from `ui-captures/DEV_NOTES.md` and the six annotated captures in `ui-captures/*_annotated.png` were implemented and verified with zero TypeScript or Vitest regressions.

## Shipped Changes
- **`M98.1` Global Table Width:** Removed the `980px` / `1120px` `max-width` cap on `.relic-manifest-wrap` in `src/styles/tokens.css` so Hauling (`Combined Colony Haulage Rollup`) and all manifest tables fill 100% width cleanly with balanced column shares (`32%–34%` commodity column) and zero right-edge void.
- **`M98.2` Mission Board Grid & Dismissal:** Converted Active and History mission lists in `src/components/missions/MissionsPage.tsx` into a responsive `grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3` card grid, added accent left-edge active highlights, and added local-persisted per-card Dismiss plus toolbar `Clear Failed`, `Clear Completed`, and `Restore` actions (leaving SQLite BGS ledger totals untouched).
- **`M98.3` Dashboard & Profile De-Boxing + NavRail Profile Slot:** Added a dedicated `Profile` item in `NavRail.tsx` (`SOCIAL_ITEMS`), collapsed `DashboardPage.tsx`'s redundant 6-button hero and dual stacked KPI bars into one slim command header + hairline-divided KPI bar + compact Global Collective footer strip, and moved `ProfileRosterPage.tsx`'s stacked `CareerTelemetryStrip` + `CareerDashboardPanel` into a dedicated `Career & Stats` tab (`profilePane = "career"`) while placing `CommanderDossierBanner` neatly inside `Loadout & Telemetry`.
- **`M98.4` Frontier cAPI Relocation:** Created `src/components/settings/FrontierCapiPanel.tsx`, mounted it in `SettingsPage.tsx` under `YTEC Cloud`, and removed the heavy `FRONTIER CAPI OAUTH2 PKCE` bar from `CarrierStagingPage.tsx` in favor of compact `Pull /fleetcarrier` and `cAPI Settings` header actions.
- **`M98.5` Dynamic Mining & 3D Map Cleanup:** Removed hardcoded `HIP 88323` bindings in `MiningPage.tsx`, added live ship-system mismatch detection with 1-click `Switch / Adopt` plus a managed-system selector in `Mining Sites`, and removed the broken Gravitational Spacetime Filter toggle and legend pill from `Cartographic3DView.tsx`.
- **`M98.6` Codex / Lore Text Sanitizer:** Added `src/lib/archive/formatLoreText.ts` + `src/lib/archive/__tests__/formatLoreText.test.ts` stripping leaked `"""` triple-quote artifacts and rendering quoted verses/speeches cleanly as styled blockquotes in `TimelineView.tsx` and `CodexPage.tsx`.

## Verification
- `npx.cmd tsc --noEmit`: 0 errors.
- `npx.cmd vitest run`: 71/71 test files, 450/450 tests passed.
