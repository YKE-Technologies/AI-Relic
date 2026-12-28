---
id: "65"
title: "Experimental Cockpit Themes & Visual Depth"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[36-app-shell-visual-styling-and-cockpit-polish]]"
shipped_modules: []
tags: [plan, grok, themes, appearance, ui, visual-depth]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/65-experimental-cockpit-themes-and-visual-depth.md in full, then implement Plan 65 (M65.0-M65.3) following the locked decisions in Section 3. Keep the five existing cockpit theme presets (fusion, amber, contrast, crimson, emerald) 100% unchanged and pixel-identical whenever no experimental theme is selected. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, do not mass-rewrite components, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 65 in plans/backlog/ for Grok review in plans/review/65-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 65: Experimental Cockpit Themes & Visual Depth

> **Identity: Grok**
> **Status:** Completed 2026-12-28 (`tsc --noEmit`: 0 errors; `vitest run --maxWorkers=2`: 48 files, 338 tests passed).
> **Source:** 2026-12-28 read-only inspection of `src/styles/tokens.css`, `src/lib/uiPrefs.ts`, `src/components/settings/UiCustomizationPanel.tsx`, the shell components and a class-usage count across `src/`. Requested by Dylan: experimental visual directions (gradients, drop shadows, glass, depth) that each live in their own selectable theme, so switching back to the current look is one click.

---

## 1. Verified Findings: Current Theme System & How Isolated It Really Is

### 1.1 How a theme is applied today
- There are **five cockpit presets**, stored per account as `palette` in `ai-relic:ui-prefs:v1:<userId>`: `fusion` (default, "Containment Monochrome"), `amber`, `contrast`, `crimson`, `emerald` (`src/lib/uiPrefs.ts:40-105`).
- `applyUiPaletteToDocument()` (`uiPrefs.ts:182-190`) sets `html[data-ui-palette="<id>"]` and writes `--relic-accent`, `--relic-accent-hi`, `--relic-accent-rgb` as inline styles on `<html>`. It is called on save (`uiPrefs.ts:169`) and at boot (`src/App.tsx:213`).
- The picker is the **Cockpit Theme Preset** grid in `src/components/settings/UiCustomizationPanel.tsx:444-477` (`grid-cols-2 lg:grid-cols-5`), rendered under Settings -> Appearance.
- `tokens.css` is the only CSS file under `src/`.

### 1.2 What is token-driven
- Chassis tokens on `:root` (`tokens.css:9-17`): `--relic-void`, `--relic-panel`, `--relic-elevated`, `--relic-inset`, `--relic-border`, `--relic-border-strong`, text tokens. Semantic aliases (`tokens.css:20-36`) and Tailwind v4 `@theme inline` colors (`tokens.css:419-439`) expose them as `bg-surface-panel`, `border-hairline`, `text-ink`, etc.
- The shell uses those tokens: app root and page canvas `bg-surface-canvas` (`App.tsx:403, 440`), TitleBar `bg-surface-panel border-hairline` (`TitleBar.tsx:210`), NavRail `bg-surface-panel border-hairline` (`NavRail.tsx:325`), Settings modal header (`SettingsPage.tsx:173`).
- Shared panel classes: `.relic-panel` (`tokens.css:113-119`, 83 uses in 31 files), `.relic-kpi` (`:122-128`, 27 uses in 8 files), `.relic-inset` (`:131-134`, 22 uses in 7 files), `.hud-grid-bg` (`:157-162`, 10 uses, applied to `<main>` at `App.tsx:418`).
- Per-preset chassis overrides: amber/crimson/emerald (`tokens.css:167-190`), contrast (`tokens.css:446-459`).

### 1.3 Where hardcoded hexes dominate
- Across `src/` (185 `.ts`/`.tsx` files): **6,252** arbitrary Tailwind hex class occurrences (`bg-[#...]`, `border-[#...]`, `text-[#...]`, ...) in 76 files, versus **1,110** semantic token class occurrences in 25 files, plus about **1,762** hex literals in inline `style`/SVG props.
- Most common: `border-[#242936]` 757, `text-[#8B93A7]` 740, `text-[#EDF2FA]` 456, `bg-[#090A0D]` 403, `text-[#6CC6FF]` 362, `bg-[#101218]` 199, `bg-[#161922]` 93.
- Page headers are hardcoded, e.g. `border-b border-[#262D3D] bg-[#11141C]/95` (Commodities, Construction, Mining, Codex, GalNet, Lore, Timeline, Tourist Beacons, Field Logs, NPC Encounters). `FlightStatusStrip` footer is `border-[#242936] bg-[#101218]` (`FlightStatusStrip.tsx:105`).
- Existing depth is minimal and hardcoded: `.relic-panel` and `.relic-kpi` carry an inset top highlight and a black drop shadow (`tokens.css:115-118, 125-127`); `.relic-kpi` has a vertical gradient. There are **zero** `bg-gradient-to-*` / `bg-linear-to-*` utility uses in components, about 30 Tailwind shadow utilities (mostly modals/popovers), and 13 `backdrop-blur` uses in 8 files (mostly overlays, modals and 3D map panels).

### 1.4 The existing isolation mechanism (and its limits)
- Because most components hardcode hexes, the non-default presets do **not** rely on tokens alone. `tokens.css:193-305` contains a compatibility layer of `html[data-ui-palette]:not([data-ui-palette="fusion"]) .<class> { ... !important }` rules that remap specific hardcoded classes (`bg-[#090A0D]`, `bg-[#101218]`, `bg-[#11141C]/95`, `border-[#242936]`, `border-[#262D3D]`, `text-[#3B9EFF]`, `bg-[#3B9EFF]/10..20`, etc.) onto the chassis/accent tokens. `contrast` adds text lifts (`tokens.css:462-473`).
- That layer only covers the classes it lists. Less common hardcoded surfaces are not remapped, for example `border-[#1E2330]` (13), `divide-[#1A202D]` (10), `bg-[#141822]` (8), `bg-[#131722]` (7), `bg-[#1A202D]` (7), and they keep their default navy tint under amber/crimson/emerald.
- Status colors (`#4FB39A`, `#D93848`, `#D99B38`, `#FF4D5E`) are deliberately stable across presets (`tokens.css:38`).

**Honest conclusion:** themes are isolated at the *token and override-rule* level, not at the component level. A new preset can change the shell, shared panel classes and the listed hardcoded classes without touching components, but it cannot reach every hardcoded hex or inline SVG color. That is acceptable for experimental themes: the depth treatments (gradients, shadows, glass, glow) attach to the shell, page headers and shared panel classes, which is where depth reads visually anyway. No mass component rewrite is needed, and none is proposed.

### 1.5 Design research takeaways (dark dashboard / glass guidance)
- Depth comes from luminance steps plus one consistent light direction, not from many bright colors. Keep glows low-alpha and limited to active/selected states.
- Glass only stays legible over smooth backgrounds. Measure text contrast against the lightest part behind the glass (WCAG 4.5:1 body text, 3:1 large text and meaningful UI graphics).
- Do not stack translucent glass on translucent glass; keep tables, dense lists, inputs, tooltips and error states opaque or near-opaque.
- Provide a solid fallback when transparency is reduced or contrast is increased.

---

## 2. Five Experimental Theme Concepts & Milestones

Each concept is a separate preset. Selecting any existing preset removes the experimental attribute and restores that preset exactly as it renders today. All five keep body text at or above current contrast and keep tables/inputs opaque, so they stay readable at 150% zoom on the 1080p tablet.

### 2.1 Obsidian Glass
- **Palette:** canvas `#06070A`, surface `rgba(18, 21, 29, 0.72)` over canvas, elevated `#1A1E28`, primary accent `#7FB8FF`, secondary accent `#B8C4D9` (cool silver), text `#ECEFF5`, secondary text `#A3ABBD`.
- **Treatments:**
  1. Frosted shell chrome only: TitleBar, NavRail and page headers get `backdrop-filter: blur(12px) saturate(1.15)` with a translucent fill; panels and tables stay solid.
  2. 1px specular top edge on `.relic-panel` / `.relic-kpi`: `inset 0 1px 0 rgba(255,255,255,0.08)`.
  3. Two-layer ambient shadow `0 1px 2px rgba(0,0,0,0.45), 0 12px 32px rgba(0,0,0,0.35)` for soft separation instead of hard borders.

### 2.2 Ion Wake
- **Palette:** canvas `#05080F`, surface `#0B1220`, elevated `#111B2E`, primary accent `#38D9F5` (ion cyan), secondary accent `#6E8CFF` (indigo), text `#E6F1FA`, secondary text `#9FB2C8`.
- **Treatments:**
  1. Directional header gradient on page headers and TitleBar: `linear-gradient(90deg, rgba(56,217,245,0.10) 0%, rgba(11,18,32,0) 55%)`.
  2. Canvas atmosphere on `<main>`: one large radial wash `radial-gradient(120% 80% at 50% -10%, rgba(110,140,255,0.10), transparent 60%)` behind the existing grid.
  3. Active/selected nav item and focused KPI get a restrained edge glow `0 0 0 1px rgba(56,217,245,0.35), 0 0 14px rgba(56,217,245,0.18)`; idle elements get none.

### 2.3 Ember Flight Deck
- **Palette:** canvas `#0A0806`, surface `#15100B`, elevated `#1F1811`, primary accent `#F0A23A` (warm amber), secondary accent `#E0663A` (burnt orange), text `#F4EBDD`, secondary text `#BDAE99`. Distinct from the existing flat `amber` preset by adding depth, not just hue.
- **Treatments:**
  1. Top-lit panel gradient `linear-gradient(180deg, #1F1811 0%, #15100B 100%)` on `.relic-panel` and `.relic-kpi`.
  2. Warm hairline border `rgba(240,162,58,0.22)` replacing cool grey hairlines on shared panels.
  3. Subtle vignette on the canvas edges `radial-gradient(140% 100% at 50% 50%, transparent 60%, rgba(0,0,0,0.45) 100%)`, static, no animation.

### 2.4 Graphite Horizon
- **Palette:** canvas `#0B0C0E`, surface `#141619`, elevated `#1C1F23`, primary accent `#D5DCE6` (brushed silver), secondary accent `#8FA4B8` (steel blue), text `#F1F3F6`, secondary text `#AEB6C2`. The most restrained option: depth without neon.
- **Treatments:**
  1. Brushed horizontal header sheen `linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0) 100%)`.
  2. Multi-layer neutral drop shadow `0 1px 1px rgba(0,0,0,0.5), 0 8px 24px rgba(0,0,0,0.32)` on panels and KPI cards.
  3. Specular hairline borders using a vertical gradient border illusion: top border `rgba(255,255,255,0.10)`, other sides `#262A30`.

### 2.5 Verdant Survey
- **Palette:** canvas `#050A08`, surface `#0C1512`, elevated `#12201B`, primary accent `#5FCBB0` (survey emerald), secondary accent `#D6C27A` (muted brass), text `#E7F3EE`, secondary text `#A3B8B0`. Distinct from the existing flat `emerald` preset by adding depth.
- **Treatments:**
  1. Faint cartographic mesh on `<main>`: `.hud-grid-bg` lines tinted `rgba(95,203,176,0.07)` plus a larger 128px major grid at `rgba(214,194,122,0.04)`.
  2. KPI cards get a 2px left accent rail in the secondary brass at 60% alpha.
  3. Low-alpha rim light on elevated surfaces: `inset 0 0 0 1px rgba(95,203,176,0.10)`, no outer glow.

### Milestones

#### M65.0 — Widen Semantic Depth & Contrast Tiers (Prerequisite)
- Widen `:root` in `src/styles/tokens.css` before implementing the five experimental themes, mapping every new default to today's computed look so the five existing presets remain 100% pixel-identical when `experimentalTheme` is unset:
  - **Primary action tier:** `--relic-action-bg`, `--relic-action-bg-hover`, `--relic-action-text` (`>= 7:1` contrast against `--relic-action-bg`), `--relic-action-border`, `--relic-action-glow`.
  - **Interactive surface tiers:** Separate `--surface-hover`, `--surface-selected`, and `--surface-popover` from `--relic-elevated`, and require each experimental theme to meet the strict monotonic surface-step minimums in **D9** (`L(canvas) < L(panel) < L(elevated) <= L(popover)`, `CR(canvas, panel) >= 1.055:1`, `CR(panel, elevated) >= 1.07:1`, `CR(canvas, elevated) >= 1.135:1`).
  - **Three distinct readable text tiers (D9 minimums):** `--text-primary` (`>= 12.0:1`), `--text-secondary` (`>= 7.0:1`, wired to `--relic-text-dim`), and `--text-tertiary` / `--text-hint` (`>= 4.5:1` WCAG AA, strictly dimmer than `--text-secondary`, with `--text-disabled` strictly dimmer than `--text-tertiary`).
- **Theme contrast gate:** Every `html[data-relic-theme="..."]` block added in M65.2 must populate all four tier groups (surface steps, primary action, three readable text tiers, and hairline/strong borders) and pass an automated Vitest contrast-ratio test verifying every numeric minimum in **D9**.

#### M65.1 — Surface/depth token hooks with zero visual change
- In `src/styles/tokens.css`, declare on `:root` new tokens whose defaults reproduce today's rendering exactly:
  - `--relic-card-bg` (default `var(--relic-panel)`), `--relic-card-border` (default `var(--relic-border)`), `--relic-card-shadow` (default the current `.relic-panel` shadow), `--relic-card-blur` (default `0px`).
  - `--relic-kpi-bg` (default the current `.relic-kpi` gradient), `--relic-kpi-shadow` (default current).
  - `--relic-inset-bg`, `--relic-inset-border` (defaults current `.relic-inset` values).
  - `--relic-header-bg` (default `var(--relic-panel)`), `--relic-header-grad` (default `none`), `--relic-chrome-bg` (default `var(--relic-panel)`), `--relic-chrome-blur` (default `0px`).
  - `--relic-canvas-grad` (default `none`), `--relic-accent-glow` (default `none`), `--relic-specular` (default current inset highlight color).
- Point `.relic-panel`, `.relic-kpi`, `.relic-inset` at these tokens. Style page headers through selectors on existing markup (`header.bg-\[\#11141C\]\/95`, TitleBar/NavRail via `bg-surface-panel`) rather than editing each page component. Where a hook needs a class on shell markup, limit edits to `TitleBar.tsx`, `NavRail.tsx`, `FlightStatusStrip.tsx` and `App.tsx`.
- Keep the existing non-fusion `.relic-kpi` override (`tokens.css:216-218`) working: it must still win for amber/crimson/emerald/contrast, or be rewritten to set `--relic-kpi-bg` with the same result.
- Verify by screenshot comparison of Dashboard, Construction and Settings at 150% for all five existing presets before and after (when Elite is closed).

#### M65.2 — Register the five experimental themes
- Add `UI_EXPERIMENTAL_THEMES` in `src/lib/uiPrefs.ts` with ids `obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey`, each with name, hint and swatch colors.
- Add optional field `experimentalTheme: string | null` to `AccountUiPrefs` (default `null`). Existing stored prefs without the field load as `null`; `palette` keeps its current meaning and value.
- Apply per **D8**: when `experimentalTheme` is active, set `html[data-relic-theme="<id>"]`, remove `data-ui-palette`, and clear inline `--relic-accent`, `--relic-accent-hi`, `--relic-accent-rgb`, and `accentColor` from `<html>` so the experimental block is the sole source of truth without colliding with non-fusion `!important` remaps or inline styles. Leave stored `AccountUiPrefs.palette` untouched. Selecting any existing preset (or toggling off the active experimental theme) sets `experimentalTheme: null`, removes `data-relic-theme`, and restores `data-ui-palette` plus inline accent variables for the saved palette.
- In `tokens.css`, add one block per theme under `html[data-relic-theme="<id>"]` that sets chassis tokens, accent tokens and the M65.1 depth tokens. Add experimental-scoped versions of the existing hardcoded-class remap rules (`tokens.css:193-305`) so listed hardcoded surfaces follow the experimental chassis. Scope them so they never match when `data-relic-theme` is absent.
- Add an **Experimental Themes** row under the Cockpit Theme Preset grid in `UiCustomizationPanel.tsx`, same card style, with `aria-pressed`.

#### M65.3 — Performance / accessibility guards & tests
- `backdrop-filter` only on TitleBar, NavRail and page headers, blur radius <= 12px, never on scrolling table containers, and never nested.
- Under `@media (prefers-reduced-transparency: reduce)` and `@media (prefers-contrast: more)`, experimental themes fall back to solid `--relic-panel` fills and no blur.
- No animated gradients, glows or scanlines; existing `prefers-reduced-motion` rules (`tokens.css:537-543`) remain as they are.
- Vitest (extend `src/lib/__tests__/cockpitTheme.test.ts` pattern): old prefs without `experimentalTheme` load as `null`; unknown stored theme ids fall back to `null`; applying an experimental theme sets `data-relic-theme`; selecting an existing preset removes it; `:root` depth-token defaults equal the current `.relic-panel` / `.relic-kpi` / `.relic-inset` values; every experimental block defines the required tokens.

---

## 3. Locked Decisions

- **D1 — Default look unchanged.** With no experimental theme selected, all five existing presets render pixel-identical to today. M65.1 token defaults must equal current computed values.
- **D2 — Isolation by attribute.** Experimental visuals live only inside `html[data-relic-theme="..."]` blocks in `tokens.css`. No experimental rule may apply without that attribute.
- **D3 — Separate from palette.** `palette` and its storage stay as they are; the experimental choice is an additional optional field. No key renames, no stored-value rewrites.
- **D4 — No mass component rewrite.** Do not convert the ~6,250 hardcoded hex classes to tokens in this plan. Reach them only through experimental-scoped copies of the existing remap rules. Unmapped rare hexes and inline SVG colors may keep their current color; note any visible mismatch in the review rather than refactoring.
- **D5 — Legibility first.** Tables, dense lists, inputs, tooltips and error states stay opaque. Body text contrast stays >= 4.5:1 against its surface; secondary text no dimmer than today's `#8B93A7` on its surface.
- **D6 — GPU-safe blur budget.** Blur only on static shell chrome, <= 12px, solid fallback for reduced transparency / more contrast.
- **D7 — Guardrails.** Nadir's 10-tool charter, Zero-AI Mode, Local-Only Mode and the Control Bridge are untouched. No network or external asset/font requests.
- **D8 — Suspend saved palette while an experimental theme is active.** `applyUiPaletteToDocument` (`src/lib/uiPrefs.ts:182-191`) writes `--relic-accent`, `--relic-accent-hi`, `--relic-accent-rgb`, and `accentColor` as inline styles on `<html>`, which would override stylesheet rules inside `html[data-relic-theme="..."]`; meanwhile `tokens.css:170-308` and `tokens.css:449-511` apply same-specificity chassis blocks and `!important` remaps (including `.relic-kpi`, `.hud-grid-bg`, and `contrast` text lifts) whenever `data-ui-palette` is set to a non-fusion preset. Therefore, activating an experimental theme suspends the saved palette on the DOM by removing `data-ui-palette` and clearing those inline accent properties while setting `data-relic-theme="<id>"`. The stored `AccountUiPrefs.palette` value is never overwritten or lost; switching back to any standard preset (or toggling the active experimental theme off) removes `data-relic-theme` and re-applies the saved `data-ui-palette` and inline accent variables verbatim.
- **D9 — Objective WCAG contrast & surface-step minimums.** Grounded in WCAG 2.x and measured against the current `fusion` baseline (`void #090a0d` -> `panel #101218` = `1.0574:1`, `panel` -> `elevated #161922` = `1.0664:1`, `void` -> `elevated` = `1.1277:1`; `--text-primary` 14.33–16.16:1, `--relic-text-dim` 6.94–7.83:1, `--text-secondary` 5.71–6.44:1, `--text-hint` 4.89–5.51:1 per Plan 55 M55.6), every experimental theme must satisfy these hard minimums in Vitest:
  - `--text-primary`: `>= 12.0:1` against `--surface-canvas`, `--surface-panel`, `--surface-elevated`, and `--surface-popover` (plus composited `--relic-chrome-bg` over `--surface-canvas` when translucent).
  - `--text-secondary` (wired to `--relic-text-dim`): `>= 7.0:1` (WCAG AAA) against `--surface-canvas`, `--surface-panel`, and `--surface-elevated`.
  - `--text-tertiary` and `--text-hint`: `>= 4.5:1` (WCAG AA normal text, matching Plan 55) against `--surface-canvas`, `--surface-panel`, and `--surface-elevated`, with strict hierarchy `CR(--text-disabled) < CR(--text-tertiary) < CR(--text-secondary) < CR(--text-primary)`.
  - `--relic-action-text` on `--relic-action-bg`: `>= 7.0:1` (WCAG AAA).
  - Essential UI / accent / focus indicator (`--relic-accent` / `--border-focus`): `>= 3.0:1` (WCAG AA non-text UI) against `--surface-canvas`, `--surface-panel`, and `--surface-elevated`.
  - Surface-step separation: strict monotonic luminance `L(canvas) < L(panel) < L(elevated) <= L(popover)`, adjacent steps `CR(canvas, panel) >= 1.055:1` and `CR(panel, elevated) >= 1.07:1`, and full span `CR(canvas, elevated) >= 1.135:1` (exceeding `fusion`'s `1.1277:1`).

---

## 4. Acceptance Criteria

1. With `experimentalTheme` unset, screenshots of Dashboard, Construction, Galactic Map and Settings -> Appearance at 150% match the pre-change build for each of `fusion`, `amber`, `contrast`, `crimson`, `emerald`.
2. Each of the five experimental themes can be selected in Settings -> Appearance, applies immediately without reload, and persists across restart for that account.
3. Selecting any existing preset after an experimental theme removes `data-relic-theme` and restores that preset exactly.
4. Stored prefs written before this plan load without error and show no experimental theme.
5. Under reduced transparency or increased contrast, experimental themes render solid surfaces with no blur.
6. Automated Vitest contrast checks pass for every experimental theme against all **D9** hard minimums (`--text-primary >= 12.0:1`, `--text-secondary >= 7.0:1`, `--text-tertiary` & `--text-hint >= 4.5:1` with strict tier ordering, `--relic-action-text` on `--relic-action-bg >= 7.0:1`, `--relic-accent >= 3.0:1`, and surface steps `CR(canvas, panel) >= 1.055:1`, `CR(panel, elevated) >= 1.07:1`, `CR(canvas, elevated) >= 1.135:1`), plus tests proving the saved `palette` is restored after leaving an experimental theme.
7. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run only when Elite Dangerous is closed).
