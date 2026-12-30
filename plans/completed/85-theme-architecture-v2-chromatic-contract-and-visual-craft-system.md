---
id: "85"
title: "Theme Architecture v2, Chromatic Contract, Prose Typography & Visual Craft Primitives"
status: completed
target_version: "v1.8.1"
priority: p1
ai_connectivity: none
depends_on:
  - "[[36-app-shell-visual-styling-and-cockpit-polish]]"
  - "[[65-experimental-cockpit-themes-and-visual-depth]]"
  - "[[74-universal-ui-design-system-and-token-overhaul]]"
shipped_modules: []
tags: [plan, ui, themes, typography, design-system, visual-qa]
updated: 2026-12-30
---

## Antigravity Prompt

> Implement **Plan 85** (`plans/backlog/85-theme-architecture-v2-chromatic-contract-and-visual-craft-system.md`) in order across **M85.1 -> M85.5**:
> 1. **M85.1:** Add the **Chromatic Separation Contract** (`auditThemeChromaticSeparation` in `src/lib/uiPrefs.ts` + automated perceptual separation tests in `src/lib/__tests__/cockpitTheme.test.ts` alongside WCAG D9 luminance checks), promote `Ion Wake` and `Ember Flight Deck` to curated Signature Themes in `UiCustomizationPanel.tsx` (keeping all saved IDs backward-compatible), refine `Ember Flight Deck` and `Graphite Horizon` secondary interactive accents in `src/styles/tokens.css`, and add a static guard in `src/lib/__tests__/uiTokenAudit.test.ts` forbidding hardcoded palette classes (`barClass`/`textClass`) or hardcoded scrollbar hex in UI components.
> 2. **M85.2:** Add a dedicated `--relic-font-prose` token and `.relic-prose` class in `src/lib/config/typeface.ts` and `src/styles/tokens.css` so long-form Lore Archive, Codex, GalNet, Tourist Beacons, and Field Manual prose stays readable even when `terminal-mono` or `classic-crisp` is selected (with an opt-in "Monospace Lore Dossiers" toggle in Settings -> Appearance, OFF by default).
> 3. **M85.3:** Ship 3 new Chromatic-Contract-verified signature themes (`california-salvage`, `astral-observatory`, `zaonce-exchange`) in `src/styles/tokens.css`, `src/lib/uiPrefs.ts`, `src/components/settings/UiCustomizationPanel.tsx`, and `scripts/relic-ctl.ps1`, plus a live 4-channel **Chromatic Separation Preview** strip (Primary Action + Profit + Caution + Alert) in Appearance Settings.
> 4. **M85.4:** Extract the winning 10-pass visual craft patterns into reusable `src/components/ui/` primitives (`MagnitudeBarRow`, `SpatialIconRail`, `QuietDeltaBadge`), adopt them across Dashboard, Mining, and Map viewports without regressions, and cover them in `src/components/ui/__tests__/uiPrimitives.test.tsx`.
> 5. **M85.5:** Add a `--theme-smoke` regression mode to `scripts/relic-ctl.ps1` that captures 4 key scrolled views across curated themes and fails non-zero on any `horizontalOverflowPx > 0` or `lastError != null`, plus unit tests in `scripts/test-relic-ctl.ps1`.
>
> Respect `AGENTS.md`: zero raw Tailwind hex or arbitrary `text-[Npx]`, pure CSS tokens, offline local fonts only, never commit secrets, and run `npx.cmd tsc --noEmit` after every TypeScript edit batch (hold `vitest`/`cargo`/`vite build` if `EliteDangerous64.exe` is running).

---

# Plan 85: Theme Architecture v2, Chromatic Contract, Prose Typography & Visual Craft Primitives

> **Status:** Planned (`v1.8.1`)
> **Depends on:** [[36-app-shell-visual-styling-and-cockpit-polish]], [[65-experimental-cockpit-themes-and-visual-depth]], [[74-universal-ui-design-system-and-token-overhaul]]
> **Origin:** Synthesized directly from the 10-Pass Intimate Visual Craft & 11-Theme Audit (668 scrolled captures, `pass-01/` through `pass-10/`, 2026-12-29).
> **Goal:** Turn the empirical conclusions of the 10-pass visual audit into enforceable theme-system architecture, 3 new flagship themes, protected prose typography, reusable micro-visual/icon-rail primitives, and an automated scrolled visual QA gate.

---

## 1. Empirical Evidence & Current Gaps

The 10-pass scrolled audit evaluated all 5 core palettes (`fusion`, `amber`, `contrast`, `crimson`, `emerald`), all 7 experimental themes (`obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey`, `neon-overdrive`, `synth-horizon`), all 5 typefaces, and all HUD frame modes across 33 views (668 screenshots total, `0` horizontal overflows, `0` runtime errors). Six structural findings now need architectural codification:

1. **Accent-vs.-Status Chromatic Collision (Gap):** Current WCAG tests in `src/lib/__tests__/cockpitTheme.test.ts` verify contrast against panel backgrounds, but do not check whether `--relic-accent` collides with the three fixed telemetry channels (`--status-complete` emerald, `--status-active` amber, `--status-critical`/`--status-warning` crimson). Every bottom-3 theme in the 11-theme audit (`Thermal Crimson` 56.6/70, `Verdant Survey` 60.2/70, `Elite Amber HUD` 61.3/70) lost points for accent-vs.-status collisions, while every top-6 theme (`Ion Wake` 66.5/70, `Deep-Space High Contrast` 65.7/70, `Containment Monochrome` 65.0/70, `Obsidian Glass` 63.9/70, `Graphite Horizon` 63.9/70, `Synth Horizon` 63.7/70) kept interactive accents cleanly separated in the cool/neutral spectrum.
2. **Legacy "Experimental" Framing vs. Real Quality (Gap):** `Ion Wake` (#1 overall, `9.50` avg) and `Ember Flight Deck` (`9.01` avg, +1.8 pts above base `Elite Amber HUD`) outperform legacy core palettes in both diegetic identity and surface hierarchy, yet remain tucked under an "Experimental" label in `UiCustomizationPanel.tsx`.
3. **Prose vs. Cockpit Typography Coupling (Gap):** `terminal-mono` and `classic-crisp` apply monospace to `--relic-font-sans`, making cockpit telemetry tables crisp while degrading long-form readability across Lore Archive, Codex, GalNet, Tourist Beacons, and Field Manual.
4. **Duplicated Visual Craft Patterns (Gap):** The 10-pass audit proved three repeatable high-ROI visual patterns: 36 px edge-docked vertical icon rails (`GalacticMapView`, `Cartographic3DView`), proportional magnitude bar rows (`DashboardPage`, `MiningPage`, `YtecTerritoryPanel`, `SquadronPage`, `TradePage`), and quiet zero-signal badges (`MinorFactionsPanel`). Without shared primitives in `src/components/ui/`, upcoming plans (especially Plan 84 Galactic Map and Plan 78 Contribution dashboards) will re-implement them inconsistently.
5. **Cross-Theme Leak Regression Surface (Gap):** Live cycling caught hardcoded blue `paletteSpec.barClass`/`textClass` in `NavRail.tsx` and navy scrollbars in `tokens.css`. These were fixed during Passes 02 and 08, but need permanent static test guards in `uiTokenAudit.test.ts` so future components cannot reintroduce theme leaks.
6. **Manual vs. Scripted Theme QA (Gap):** Half of all real visual bugs only appeared in `02_scrolled` captures. `scripts/relic-ctl.ps1` now supports `--pass`, `--two-shot`, `--palette`, `--theme`, `--typeface`, and `--hud-frame`, and should gain a fast `--theme-smoke` regression command that asserts zero overflow and zero runtime errors across curated themes in under 30 seconds.

### Non-Goals
- No Rust backend or SQLite/Supabase schema changes (`0013` remains untouched).
- No breaking renames of existing saved theme IDs (`fusion`, `amber`, `contrast`, `crimson`, `emerald`, `obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey`, `neon-overdrive`, `synth-horizon`) or `localStorage` keys.
- No online font CDNs or telemetry (100% offline Windows/system font stacks).
- No changes to Nadir AI Core or `<AiGate>`.

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [x] Zero outbound public telemetry (pure local CSS/TypeScript/PowerShell QA tooling)
- [x] Preserves `f64` orbital physics & camera-relative Floating Origin (3D Map HUD chrome only; zero math changes)
- [x] No secrets, tokens, or personal paths committed
- [x] Local Nadir AI Core stays opt-in and OFF by default
- [x] Zero raw Tailwind arbitrary hex classes (`bg-[#...]`) or arbitrary `text-[Npx]` sizes (Plan 74 compliant)

---

## 3. Architecture & Surface Plan

### 3.1 Chromatic Separation Contract (`src/lib/uiPrefs.ts`, `src/lib/__tests__/cockpitTheme.test.ts`)
- Add a pure helper `auditThemeChromaticSeparation(tokens)` in `src/lib/uiPrefs.ts` computing perceptual RGB/Lab distance (`deltaE76` or weighted redmean distance) between `--relic-accent` and each active telemetry channel (`--status-complete`, `--status-active`, `--status-warning`, `--status-critical`), returning `{ ok, minDistance, collisions }`.
- Enforce a minimum separation threshold in `cockpitTheme.test.ts` across all core palettes and signature themes so any future theme that lets buttons visually merge with profit, caution, or critical alerts fails CI immediately.
- Refine existing themes in `src/styles/tokens.css`:
  - **`ember-flight-deck`:** Keep warm amber panel gradients and borders, while introducing a cool-ice secondary link/focus cue (`--relic-accent-secondary: #7CC4FA`) and slightly cooler emerald completion contrast so warm cockpit framing stays unmistakable without blurring `Bulk Tax Risk` / `Soon` expiry pills.
  - **`graphite-horizon`:** Add an optional cool-steel primary-action accent (`--relic-action-bg: #6BA4E8` or refined titanium contrast rim) so primary CTAs (`Launch 3D Map`, `Source`) separate cleanly from neutral outline buttons while keeping 95%+ monochrome hardware restraint.
  - **Retire component usage of `barClass`/`textClass`:** Add static assertion in `src/lib/__tests__/uiTokenAudit.test.ts` that no file under `src/components/` references `barClass`, `textClass`, or `getPaletteSpec`, and that `tokens.css` scrollbar rules use CSS variables rather than literal hex.

### 3.2 Dedicated Prose Typography Channel (`src/lib/config/typeface.ts`, `src/styles/tokens.css`)
- Define `--relic-font-prose` in `:root` (`"Segoe UI Variable", "Segoe UI", "Inter", system-ui, sans-serif`) and utility class `.relic-prose { font-family: var(--relic-font-prose); }`.
- Add a per-machine preference `proseMonoOverride?: boolean` (default `false`) in `typeface.ts` so `terminal-mono` and `classic-crisp` govern cockpit headers, tables, and telemetry while long-form reading surfaces (`LoreArchivePage.tsx`, `CodexPage.tsx`, `GalnetPage.tsx`, `TouristBeaconsPage.tsx`, `FieldManualTab.tsx`) automatically stay humanist sans unless the commander explicitly opts into monospace dossiers.

### 3.3 Three New Chromatic-Contract Themes (`src/styles/tokens.css`, `src/lib/uiPrefs.ts`, `src/components/settings/UiCustomizationPanel.tsx`)
Extend `UiExperimentalThemeId` (keeping the storage key `experimentalTheme` backward-compatible while grouping themes in Settings UI as **Signature Themes** vs. **Classic Palettes**):

| Theme ID | Display Name | Chassis Void / Panel | Primary Accent | Secondary / Signature Detail | Best-Fit Workspaces |
|---|---|---|---|---|---|
| `california-salvage` | **California Salvage** | `#08090C` / `#101217` | `#DCE6F5` (Platinum Ivory) | 1 px Wien blackbody thermal top hairline (`crimson -> amber -> fusion`) on `.relic-kpi` cards; honors California Nebula salvage lore with zero status collision | Dashboard, Gallery, Archive, Mining, All-Rounder |
| `astral-observatory` | **Astral Observatory** | `#060814` / `#0C1022` | `#5CAEFF` (Starlight Blue) | Celestial brass-gold (`#E5C17B`) KPI top accent & subtle astrolabe coordinate grid; classic observatory instrumentation | Galactic Map, 3D Map, 2D Orrery, Planetary, Planning |
| `zaonce-exchange` | **Zaonce Exchange** | `#0A0D12` / `#121720` | `#4D8DFF` (Exchange Cobalt) | High-contrast ivory numerals (`#F5F8FC`), crisp `#2B3548` tabular gridlines, lifted `#BCC6D8` secondary labels | Trade Desk, Market Book, Macro Planner, Territory, Hauling |

- Upgrade `UiCustomizationPanel.tsx`:
  - Reorganize theme cards into **Signature Cockpit Themes** (leading with top-ranked `Ion Wake`, `Obsidian Glass`, `Ember Flight Deck`, `Graphite Horizon`, `California Salvage`, `Astral Observatory`, `Zaonce Exchange`, plus `Synth Horizon`, `Neon Overdrive`, `Verdant Survey`) and **Core Palettes** (`Containment Monochrome`, `Deep-Space High Contrast`, `Elite Amber HUD`, `Survey Emerald`, `Thermal Crimson`).
  - Expand the **Live HUD Preview** card to show a live 4-channel **Chromatic Separation Strip** (`Primary Action` | `+23.0M Cr` Complete | `Soon 18m` Caution | `Deficit` Critical) plus a live `D9 Contrast` & `Chromatic Separation` badge that updates dynamically when picking presets or custom accent hexes.

### 3.4 Shared Visual Craft Primitives (`src/components/ui/`)
Extract three focused, zero-bloat primitives exported from `src/components/ui/index.ts`:
1. **`MagnitudeBarRow.tsx` (`<MagnitudeBarRow />`):** Full-width row with proportional background fill bar (`pct: 0..100`), optional threshold tick mark (e.g., `75%` expansion), semantic tone (`accent` | `active` | `complete` | `critical`), left slot (name + badges), and right tabular metric + optional `%` share.
2. **`SpatialIconRail.tsx` (`<SpatialIconRail />`):** 36 px edge-docked vertical icon toolbar (`items` with `icon`, `label`, `active`, `tone`, `onClick`, optional `dividerBefore` / compact readout chip) enforcing consistent hit targets (`w-8 h-8`), hover tooltips, and backdrop framing across `GalacticMapView`, `Cartographic3DView`, and upcoming Plan 84.
3. **`QuietDeltaBadge.tsx` (`<QuietDeltaBadge />`):** Renders zero/neutral deltas (`0.0%`, `Steady`, `None`) as borderless muted typography (`text-ink-tertiary`) and reserves bordered semantic pills strictly for non-zero changes or active alerts.

### 3.5 Automated Scrolled Theme-Smoke QA Gate (`scripts/relic-ctl.ps1`)
- Add `theme-smoke` command (or `tour --theme-smoke`) to `scripts/relic-ctl.ps1` that sweeps 4 representative high-density views (`dashboard`, `missions:active`, `trade:desk`, `galaxy`) with `--two-shot` across 5 representative themes (`fusion`, `ion-wake`, `ember-flight-deck`, `california-salvage`, `zaonce-exchange`), restores the original appearance snapshot read before the run, and exits non-zero if any capture reports `horizontalOverflowPx > 0`, `lastError != null`, or `settled == false`.
- Update `scripts/relic-ctl.ps1` `--theme` validation allowlist to accept the 3 new theme IDs (`california-salvage`, `astral-observatory`, `zaonce-exchange`), and expand `scripts/test-relic-ctl.ps1` to test validation and restore behavior.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M85.1** | **Chromatic Contract & Token Guards:** Add `auditThemeChromaticSeparation()` in `uiPrefs.ts`, chromatic separation assertions in `cockpitTheme.test.ts`, `Ember Flight Deck` / `Graphite Horizon` polish in `tokens.css`, and static leak guards (`barClass`/`textClass`/scrollbar hex) in `uiTokenAudit.test.ts`. | `npx.cmd tsc --noEmit` exit `0`; `cockpitTheme.test.ts` and `uiTokenAudit.test.ts` pass (post-Elite); zero accent-vs.-status collisions across all 14 themes/palettes. |
| **M85.2** | **Prose Typography Separation:** Add `--relic-font-prose`, `.relic-prose`, and opt-in `proseMonoOverride` toggle (`typeface.ts`, `tokens.css`, `UiCustomizationPanel.tsx`); apply `.relic-prose` to Lore Archive, Codex, GalNet, Tourist Beacons, and Field Manual dossier bodies. | `src/lib/config/__tests__/typeface.test.ts` covers prose token & override toggle; visual check confirms `terminal-mono` keeps Lore dossiers in crisp humanist sans by default. |
| **M85.3** | **3 New Signature Themes & Appearance UI Upgrade:** Implement `california-salvage`, `astral-observatory`, and `zaonce-exchange` in `tokens.css` & `uiPrefs.ts`; reorganize `UiCustomizationPanel.tsx` into Signature Themes + Core Palettes with the live 4-channel Chromatic Separation Preview strip. | `cockpitTheme.test.ts` verifies WCAG D9 contrast (>= 4.5:1) + Chromatic Separation on all 3 new themes; Appearance preview renders all 4 semantic channels cleanly at 150% zoom with zero horizontal overflow. |
| **M85.4** | **Reusable Visual Craft Primitives:** Create `MagnitudeBarRow.tsx`, `SpatialIconRail.tsx`, and `QuietDeltaBadge.tsx` under `src/components/ui/`, export via `index.ts`, adopt in `DashboardPage.tsx`, `MiningPage.tsx`, `MinorFactionsPanel.tsx`, and `Cartographic3DView.tsx` / `GalacticMapView.tsx`, and add tests in `uiPrimitives.test.tsx`. | `npx.cmd tsc --noEmit` exit `0`; `uiPrimitives.test.tsx` passes; visual check confirms identical or cleaner pixel alignment on Dashboard, Mining, Factions, Galaxy, and 3D Map. |
| **M85.5** | **Automated Scrolled Theme-Smoke QA Gate:** Add `theme-smoke` subcommand and new theme IDs to `scripts/relic-ctl.ps1` (auto-restoring prior appearance snapshot) + unit tests in `scripts/test-relic-ctl.ps1`, and run a live smoke sweep capturing `california-salvage`, `astral-observatory`, and `zaonce-exchange`. | `scripts/test-relic-ctl.ps1` passes (`0` failed); live `theme-smoke` sweep finishes with `OV=0`, `ERR=0`, and restores the user's pre-run theme cleanly. |

---

## 5. Risks & Edge Cases

- **Backward Compatibility of Saved Appearance Prefs:** Never delete or rename any existing `UiAccentPaletteId` or `UiExperimentalThemeId` string; `loadAccountUiPrefs()` must silently accept all existing keys and fall back cleanly to `fusion` / `null` on unknown strings.
- **Custom User Accent Hexes:** When a commander picks a custom hex that lands close to emerald, amber, or crimson, do NOT silently override their chosen color; display an advisory `"Near Alert/Success Hue"` pill in the Live Chromatic Separation Preview while continuing to enforce D9 luminance clamping.
- **Windows High-Contrast / Reduced-Transparency Mode:** Ensure `california-salvage`, `astral-observatory`, and `zaonce-exchange` respect existing `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)` and `html[data-reduced-motion="true"]` rules in `tokens.css`.
- **Elite Dangerous Running Constraint:** All Plan 85 code is frontend TypeScript/CSS + PowerShell tooling, so `npx.cmd tsc --noEmit`, `scripts/test-relic-ctl.ps1`, and live Vite HMR visual verification can run immediately, while `npx.cmd vitest run` and production `npm.cmd run build` / `tauri build` wait until `EliteDangerous64.exe` is closed.

---

## Detailed Follow-Up Prompt

> Execute **Plan 85** (`plans/backlog/85-theme-architecture-v2-chromatic-contract-and-visual-craft-system.md`) milestone by milestone (`M85.1` -> `M85.2` -> `M85.3` -> `M85.4` -> `M85.5`). Before editing each file, read the target section in full to match existing exports and Plan 74 semantic tokens. Keep all saved `UiAccentPaletteId` and `UiExperimentalThemeId` strings intact so existing user preferences never break. After each milestone, run `npx.cmd tsc --noEmit` and verify `0` Plan 74 static audit hits. Once `M85.5` is complete, run `scripts/relic-ctl.ps1 theme-smoke` against the live app, visually inspect the screenshots of the three new themes (`california-salvage`, `astral-observatory`, `zaonce-exchange`) plus a `terminal-mono` Lore Archive dossier to verify `--relic-font-prose`, confirm the app restores the user's prior theme, and when `EliteDangerous64.exe` is closed run `npx.cmd vitest run` and write `plans/review/85-review.md` before promoting Plan 85 to `plans/completed/`.
