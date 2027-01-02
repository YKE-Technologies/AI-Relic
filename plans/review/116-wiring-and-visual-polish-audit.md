# Engineering Audit — Wiring Completeness, Monolith Discipline & Visual Verification

**Date:** 2027-01-02
**Trigger:** Deep self-audit after rapid Stage 18–20 backlog execution (`108`, `89`, `90`, `113`, `101`, `97`, `107`).

## Gaps Identified
1. **Plan 113 (i18n & E2EE Comms Translation):**
   - `useI18n()` was only wired into Settings and the translator widget; `NavRail` remained 100% hardcoded English.
   - `CommsMessageTranslator.tsx` was created and unit-tested but never mounted on message rows in `CommsPage.tsx`.
2. **Plan 90 (Dynamic Cross-Domain Squadron Event Engine):**
   - `ActiveEventBanner.tsx` was only mounted on `HaulingPage.tsx` (omitted from `MiningPage`, `TradePage`, `MissionsPage`, `FactionsPage`).
   - `record_expedition_checkin` was manual-click only instead of automatically firing on `FSDJump` / `Location` journal events in `parser.rs`.
3. **Plan 97 (Faction Support & Donation Mission Ledger):**
   - `ytec_pilot_faction_donations` (`0024`) and local `squadron_faction_donations` existed, but `sync_global_state` did not push/pull collective donation rows yet, causing Global mode to silently fall back to local data.
4. **Plan 107 (Corporate Economy NAV Terminal):**
   - `CorporateTreasuryPanel.tsx` used rough constants (`12,500 Cr/t`, `5B/carrier`, `carriers.length` as controlled system count) instead of real `getHangarSummary()`, `getCommodityTreasury()`, and `listYtecTerritory()` telemetry.
5. **Settings Surface Fatigue:**
   - `Settings -> General` stacked 6 always-expanded `relic-panel` cards (`AppUpdatesPanel`, `LocalDirectoriesPanel`, `LanguageAndTranslationPanel`, `Commander Profile`, `Journal Watcher`, `Telemetry`), creating vertical box fatigue.
6. **Skipped Live Visual Pass:**
   - UI plans were verified via `tsc`, `vitest`, and `uiTokenAudit.test.ts` without capturing live WebView2 screenshots via `scripts/relic-ctl.ps1`.
7. **Unapplied Supabase Migrations:**
   - `0016`, `0017`, `0024`, `0028`, and `supabase/functions/discord-relay/index.ts` timed out during the earlier MCP call and remained local-only until applied.

## Remediation Actions
- Added a permanent **End-to-End Wiring & Live Visual Verification** guardrail to `AGENTS.md`.
- Closed Gaps 1–5 directly in code with full Rust + TypeScript verification.
- Re-tested Supabase MCP connectivity to push pending migrations and Edge Function.
