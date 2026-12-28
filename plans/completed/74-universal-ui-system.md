---
id: "74"
title: "Universal UI System, Sci-Fi HUD Design Language & User-Customizable Theme Layer"
status: completed
approval: approved
target_version: "v1.7.0"
priority: p1
ai_connectivity: none
identity: Grok
depends_on:
  - "[[30-per-display-viewport-and-compact-profiles]]"
  - "[[36-app-shell-visual-styling-and-cockpit-polish]]"
  - "[[55-frontend-shell-view-consistency-and-error-surfacing]]"
  - "[[65-experimental-cockpit-themes-and-visual-depth]]"
shipped_modules: []
tags: [plan, grok, ui, design-system, tokens, themes, hud, sci-fi, cyberpunk, vaporwave, display2, accessibility]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 74 (approval: pending-dylan) and answered Open Questions Q1-Q3 if he wants to override defaults. Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\74-universal-ui-system.md in full and implement Plan 74 phase by phase (M74.0-M74.6) following the locked decisions D1-D10 in Section 3: extend src/styles/tokens.css with the unified semantic token system, build the flat 10-component library in src/components/ui/ without reorganizing existing feature folders, migrate tabs in the Wave 1-4 order to retire hardcoded hex colors and arbitrary text-[Npx] sizes, add the user-customizable theme layer (glow/scanline/framing/density/motion controls + D9 contrast-floor guard) while preserving all 5 Plan 65 Experimental Themes and the D8 palette-suspension rule, keep optional HUD framing toggleable and DISPLAY2-safe, and never introduce decorative/hallucinated stars. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another after each phase: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When all phases and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/74-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 74: Universal UI System, Sci-Fi HUD Design Language & User-Customizable Theme Layer

> **Identity: Grok**
> **Status:** Approved by Dylan (2026-12-28 5:00 PM ET; `approval: approved`). Q1–Q3 resolved with defaults: Q1=Yes (`neon-overdrive` + `synth-horizon`), Q2=`minimal`, Q3=Single Custom Accent Picker with D9 contrast clamping.
> **Source:** Dylan (2026-12-28 voice) wants a universal design language across every tab in AI-Relic, deep user customization, and a cohesive sci-fi / cyberpunk / HUD / vaporwave aesthetic that replaces the current "dead and inconsistent" feel. Grounded in a 2026-12-28 read-only audit of all 20 workspace/chrome groups, `src/styles/tokens.css`, `src/lib/uiPrefs.ts`, `src/lib/__tests__/cockpitTheme.test.ts`, `src/lib/config/typeface.ts`, `src/components/settings/UiCustomizationPanel.tsx`, git history, and completed Plans 30, 36, 55, 63, and 65.

---

## 1. Change History & Verified Current State

This plan builds on recent intentional UI work rather than undoing it:

- **`cbf5ae3` (v1.1.0)** introduced per-account accent palettes (`data-ui-palette`), and **`5708a01`** patched `bg-[#11141C]` theme leakage.
- **Plan 30 (completed)** established per-monitor viewport profiles (`displayProfiles.ts`, `DISPLAY2` drawing-tablet zoom + `html[data-density="compact" | "tablet-hud"]` in `src/styles/tokens.css:419-439`). Styling must complement WebView zoom, never fight it.
- **Plan 36 (completed)** reconciled the default monochrome chassis tokens (`--relic-void: #090a0d`, `--relic-panel: #101218`, `--relic-elevated: #161922`, `--relic-border: #242936`, `--relic-text: #e6e8ee`), added semantic aliases (`--surface-*`, `--border-*`, `--text-*`), exposed them to Tailwind v4 via `@theme inline` (`src/styles/tokens.css:445-468`), and added the Deep-Space High Contrast preset (`contrast`).
- **Plan 55 (completed)** lifted low-contrast hardcoded `#5A6275` / `#656E85` hint text (`tokens.css:491-502`) and improved Settings scrollbar visibility (`tokens.css:504-523`).
- **Plan 63 (completed)** added `src/lib/config/typeface.ts` (`data-ui-typeface`, `--relic-font-sans`, `--relic-font-mono`) and unified Settings under `src/components/settings/`.
- **Plan 65 (completed)** shipped five Experimental Cockpit Themes (`obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey`) under `html[data-relic-theme="..."]` (`tokens.css:615-896`), added surface/depth hooks (`--relic-card-bg`, `--relic-specular`, `--relic-chrome-blur`, `--relic-accent-glow`, `tokens.css:46-69`), enforced **D8** in `src/lib/uiPrefs.ts` (`applyUiPaletteToDocument` suspends `data-ui-palette` and inline accent vars on the DOM while `data-relic-theme` is active without overwriting the saved palette), and enforced **D9** numeric contrast floors in `src/lib/__tests__/cockpitTheme.test.ts` (primary ≥ 12:1, secondary ≥ 7:1, hint ≥ 4.5:1, action ≥ 7:1, accent/focus ≥ 3:1).

**Why the app still feels dead and inconsistent today:**
1. **Semantic tokens exist, but most tabs don't use them.** Across 20 workspace/chrome groups, there are **6,566 hardcoded hex color occurrences**, **1,627 arbitrary `text-[Npx]` font-size classes** (spanning 12 inconsistent sizes from `8px` to `13.5px`), and **1,177 raw duplicated panel wrappers** (`bg-[#...] border rounded-*`). Because of this, `tokens.css:219-331` and `tokens.css:898-1003` rely on 200+ lines of fragile `!important` hex-remap rules just to keep themes partially working.
2. **Zero shared UI primitives.** There is no `src/components/ui/` folder. Every tab hand-rolls its own panels, KPI cards, tab bars, badges, stat rows, tables, inputs, and modals with diverging border radii, paddings, and header treatments.
3. **No tactile sci-fi HUD language or customization depth.** `UiCustomizationPanel.tsx` (656 lines) lets the user pick a preset palette, an experimental theme, a typeface, and per-display zoom/density, but offers no glow/scanline/framing intensity controls, no custom contrast-checked accent tuning, and no cohesive HUD framing across workspaces.

---

## 2. Sci-Fi, Cyberpunk, HUD & Vaporwave UI Research

### 2.1 Cited References

| Domain | Source | Key Takeaways |
|---|---|---|
| **Elite Dangerous Cockpit HUD** | [Designing a Diegetic Interface for Complex In-Game Systems (Inkspot)](https://cargocollective.com/inkspot/Elite-Dangerous-Designing-a-Diegetic-Interface-for-Complex-In-Game) · [HUD/Center (Elite Dangerous Wiki)](https://elite.mistflux.co.uk/wiki/HUD/Center) · [Odyssey HUD Colour Modification (Frontier Forums)](https://forums.frontier.co.uk/threads/a-hud-colour-modification-that-works-in-odyssey-reduces-neon-orange.583790/) | Holographic diegetic framing works because every line has a functional job: tabular alignment, curved/angled peripheral brackets, strict color semantics (amber/orange = nominal, red = hostile/critical, cyan = shields/focus), and high dark-background contrast. Over-saturated neon orange causes eye fatigue in long sessions — controlled luminance matters. |
| **Territory Studio & HUDS+GUIS (FUI)** | [FUI: The Book — HUDS+GUIS](https://www.hudsandguis.com/fui) · [Territory Studio — Dune: Part Two UI](https://territorystudio.com/project/dune-part-two/) · [GamesBeat: Territory Studio Future-Facing Interfaces](https://gamesbeat.com/territory-studio-sf-designs-future-facing-interfaces-for-everything-from-cars-to-games-the-deanbeat/) | Film/game FUI creates "aliveness" through layered visual hierarchy: quiet dark chassis, crisp 1px hairlines, micro-ticks/telemetry indices at panel corners, and disciplined restraint — one focal accent per region, never competing neons everywhere. |
| **Sci-Fi Interfaces (Analysis)** | [Sci-Fi Interfaces Glossary](https://scifiinterfaces.com/scifiinterfaces-glossary/) · [Sci-Fi Spacesuits: Interface Locations](https://scifiinterfaces.com/2021/07/06/sci-fi-spacesuits-interface-locations/) | Distinguishes diegetic, spatial, and meta HUD elements. Good operational UIs separate *glanceable status* (persistent telemetry strips, high-contrast KPIs) from *deep inspection* (tables, drawers) so dense data never collapses into noise. |
| **Cyberpunk 2077 UI Breakdowns** | [A UX Analysis of Cyberpunk 2077's HUD (Prototypr)](https://prototypr.io/post/a-ux-analysis-of-cyberpunk-2077s-hud) · [Cyberpunk 2077 User Interface Part 1 (Behance)](https://www.behance.net/gallery/118663901/Cyberpunk-2077User-Interface-(Part-1)) · [Cyberpunk UI Design Review (Pixso)](https://pixso.net/tips/cyberpunk-ui/) | Uses 45° chamfered corners, asymmetric corner brackets, dual-tone high-energy accent pairs (crimson/cyan or amber/cyan), and uppercase tracked display headers paired with crisp tabular monospace readouts. Known pitfall: heavy chromatic aberration and low-contrast red-on-dark-red text hurt legibility. |
| **Open-Source Sci-Fi Web Frameworks** | [Arwes Design System](https://version1-breakpoint1.arwes.dev/docs/design-system) · [Arwes GitHub](https://github.com/arwes/arwes) · [augmented-ui v2 Docs](https://augmented-ui.com/docs/) | Arwes demonstrates clean React sci-fi framing (SVG/CSS corner frames, illumination layers, fast 120–220ms state transitions, and zero-animation fallback). `augmented-ui` demonstrates pure-CSS `clip-path` chamfered/notched corners without extra DOM wrappers or runtime JS cost. |
| **Vaporwave / Synthwave / Outrun Palettes** | [Cyberpunk & Synthwave Palette Archetypes (DeepConverters)](https://www.deepconverters.com/colorschema/monochrome-cyberpunk-duochrome-synthwave-palette-generator) · [10 Neon & Cyberpunk Color Palettes (Pikka)](https://pikka.app/blog/10-neon-cyberpunk-color-palette-ideas-glowing-hex-codes) · [6 Vaporwave Dark Mode Terminal Palettes (ColorAny)](https://colorany.com/color-palettes/vaporwave-dark-mode-terminal-screen-color-palettes/) | Vaporwave/outrun dark-mode terminals pair deep indigo/lilac-black canvases (`#0D0A18`–`#161126`) with desaturated pastel-cyan (`#70F0FF`) and magenta/coral accents (`#FF6EC7` / `#FF9CEE`) at controlled saturation (~65%) so body text stays calm and readable while borders and active states carry the retro-futuristic signature. |
| **Accessibility (Glow, Flicker, Motion)** | [W3C WAI WCAG 2.1 SC 2.3.2: Three Flashes](https://www.w3.org/WAI/WCAG21/Understanding/three-flashes) · [WCAG 2.3.1 Three Flashes or Below Threshold](https://www.equalweb.com/academy/standards/criterion-2-3-1.html) | Zero rapid flicker or >3 Hz flashing anywhere. Glow must never bleed behind small body text (halos reduce effective character contrast). All ambient motion and scanlines must respect `prefers-reduced-motion: reduce` and an explicit in-app reduced-motion toggle. |

### 2.2 Pattern Extraction: What Fits AI-Relic vs. What Hurts Readability

| Pattern | Verdict | How AI-Relic Uses (or Rejects) It |
|---|---|---|
| **Corner brackets & 45° chamfered corners** | **Adopt (optional, toggleable)** | Pure CSS `::before`/`::after` 8px L-brackets and optional `clip-path` chamfers on primary `Panel` / `KpiCard` / `Modal` containers. Zero extra DOM nodes; scales cleanly with WebView zoom. |
| **Subtle multi-stop accent glow** | **Adopt (slider 0–100%)** | Apply only to borders, active nav indicators, primary action buttons, and focus rings via `--relic-glow-intensity`. Never apply `text-shadow` blur to body copy or dense table cells. |
| **Micro-grid & top-edge specular hairline** | **Adopt (subtle)** | Already partially present (`.hud-grid-bg`, `--relic-specular`). Standardize opacity tokens so panels feel like physical containment instruments without competing with tables. |
| **Monospace + Display typography pairing** | **Adopt (strict scale)** | Uppercase tracked display/sans headers (`tracking-[0.12em]`) paired with `tabular-nums` monospace readouts and a clean 7-step type scale replacing the 12 arbitrary `text-[Npx]` sizes. |
| **Optional CRT scanline overlay** | **Adopt (off by default, slider 0–100%)** | Pointer-events-none `repeating-linear-gradient` overlay capped at ≤ 8% opacity at 100% slider, auto-disabled under `prefers-reduced-motion` or `tablet-hud` density. |
| **Fast, crisp motion timing** | **Adopt (120–200ms)** | `cubic-bezier(0.2, 0.8, 0.2, 1)` for hover, tab switch, and drawer transitions. Zero idle bounce/flicker loops. |
| **Chromatic aberration / RGB text split / heavy CRT flicker / full-screen neon wash** | **Reject** | Directly harms readability in dense logistics tables, hauling manifests, and `DISPLAY2` tablet sessions, and violates WCAG 2.3.x / D9 contrast floors. |
| **Decorative / random starfields or spiral-arm backdrops** | **Hard Reject (Project Rule)** | **No hallucinated stars.** Any star field or galaxy backdrop in AI-Relic must come strictly from real in-game or catalog data, never decorative CSS/canvas random stars. |

---

## 3. Locked Decisions & Open Questions

### Locked Decisions (D1–D10)

- **D1 — Extend `src/styles/tokens.css` as the single source of truth.** Do not introduce a CSS-in-JS runtime or a second stylesheet tree. All new tokens (spacing, typography, radii, glow, motion, z-index, framing) live in `src/styles/tokens.css` and are exposed to Tailwind v4 via `@theme inline`.
- **D2 — Shallow, flat component library in `src/components/ui/`.** Add exactly 10 focused primitives (`Panel`, `Card`, `Button`, `TabBar`, `Badge`, `StatReadout`, `DataTable`, `Input`, `Toast`, `Modal`) plus `src/components/ui/index.ts`. Do not move, rename, or reorganize existing feature folders under `src/components/*`.
- **D3 — Preserve all 5 Classic Palettes and all 5 Plan 65 Experimental Themes intact.** `fusion`, `amber`, `contrast`, `crimson`, `emerald` and `obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey` must keep their exact IDs, swatches, and visual identity.
- **D4 — Preserve Plan 65 D8 (palette suspension) and D9 (contrast floors) verbatim.** `applyUiPaletteToDocument` continues suspending `data-ui-palette` when `data-relic-theme` is active without overwriting the saved palette. Every built-in theme and every user-customized color override must pass D9 floors: primary ≥ 12:1, secondary ≥ 7:1, hint ≥ 4.5:1, action ≥ 7:1, accent/focus ≥ 3:1 (tested in `cockpitTheme.test.ts`).
- **D5 — Strict 7-step typography scale; ban new arbitrary `text-[Npx]` classes.** Replace the 12 scattered pixel sizes (`8px`, `8.5px`, `9px`, `9.5px`, `10px`, `10.5px`, `11px`, `12px`, `12.5px`, `13px`, `13.5px`) with semantic type tokens (`text-micro` = 10px floor, `text-caption` = 11px, `text-body-sm` = 12px, `text-body` = 13px, `text-subhead` = 14px, `text-heading` = 16px, `text-kpi` = 22px). Sub-10px text (`8px`–`9.5px`) is eliminated for `DISPLAY2` legibility.
- **D6 — Optional, pure-CSS HUD framing with zero layout shift.** Corner brackets, 45° chamfered corners, and scanlines are controlled by `data-hud-frame="off|minimal|tactical"`, `--relic-glow-scale`, and `--relic-scanline-opacity` on `<html>`. Toggling them never changes box dimensions or triggers reflow.
- **D7 — `DISPLAY2` and Plan 30 viewport profiles take precedence.** Under `html[data-density="tablet-hud"]`, scanlines auto-suppress, corner chamfers tighten, padding uses compact scale tokens, and typography never shrinks below the 10px micro floor before WebView zoom.
- **D8 — Keep existing `tokens.css` `!important` hex-remap rules until Wave 4 completes.** Do not remove `tokens.css:219-331` or `tokens.css:898-1003` during early waves; delete them only in M74.6 after every tab has migrated off hardcoded hex classes and regression tests pass.
- **D9 — Zero-AI Mode, Local-Only Mode, and Nadir's 10-tool charter remain untouched.** The UI system is 100% client-side CSS/React with zero network calls or AI dependencies.
- **D10 — No hallucinated stars or decorative random backdrops.** All canvas/panel depth uses gradients, subtle engineering grids, specular hairlines, and framing geometry — never random starfields.

### Open Questions for Dylan (Resolved 2026-12-28 with Defaults)

- **Q1 — New Cyberpunk & Vaporwave Experimental Themes:** Should Plan 74 add 2 new built-in Experimental Themes alongside the 5 Plan 65 themes — **`neon-overdrive`** (cyberpunk deep-slate + electric cyan/crimson accent) and **`synth-horizon`** (vaporwave deep-indigo + pastel mint/magenta accent, D9 contrast-verified)? **Resolved (2026-12-28):** Yes — added `neon-overdrive` and `synth-horizon` (both D9 contrast-verified).
- **Q2 — Default HUD Framing Mode for Existing Users:** When Plan 74 ships, should existing users default to `hudFrame: "minimal"` (subtle 8px corner brackets on primary panels, 0% scanlines) or `hudFrame: "off"` (exact current flat borders until toggled on)? **Resolved (2026-12-28):** `"minimal"` (subtle 8px corner brackets, 0% scanlines).
- **Q3 — Custom Accent Color Picker Scope:** In `UiCustomizationPanel.tsx`, should custom color tuning be a single **Custom Accent Hue/Hex Picker** (auto-deriving hi/wash/action-text with D9 enforcement) or full multi-slot editing (canvas + panel + accent)? **Resolved (2026-12-28):** Single Custom Accent Picker that auto-derives hi/wash/action-text and clamps to D9.

---

## 4. Unified Design Token System (`src/styles/tokens.css`)

All new tokens layer cleanly onto the existing `:root` and `@theme inline` blocks in `src/styles/tokens.css:3-100` and `445-468`.

### 4.1 Semantic Color Roles (Existing + Normalized)

| Role | CSS Variable | Tailwind Utility (`@theme inline`) | Default (`:root`) | Notes |
|---|---|---|---|---|
| Canvas | `--surface-canvas` | `bg-surface-canvas` | `var(--relic-void)` (`#090a0d`) | App root & page backdrop |
| Panel | `--surface-panel` | `bg-surface-panel` | `var(--relic-panel)` (`#101218`) | Primary workspace container |
| Elevated | `--surface-elevated` | `bg-surface-elevated` | `var(--relic-elevated)` (`#161922`) | Cards, popovers, active rows |
| Inset | `--surface-inset` | `bg-surface-inset` | `var(--relic-inset)` (`#0b0d12`) | Inputs, nested lists, code/logs |
| Hover / Selected | `--surface-hover`, `--surface-selected` | `bg-surface-hover`, `bg-surface-selected` | `var(--relic-elevated)` | Overridden per Plan 65 theme |
| Hairline / Strong Border | `--border-hairline`, `--border-strong` | `border-hairline`, `border-line-strong` | `#242936` / `#32394b` | Replaces all `border-[#242936]`, `border-[#262D3D]` |
| Ink Primary / Secondary / Hint / Disabled | `--text-primary`, `--text-secondary`, `--text-hint`, `--text-disabled` | `text-ink`, `text-ink-secondary`, `text-ink-tertiary`, `text-ink-disabled` | `#e6e8ee` / `#8b93a7` / `#7e879e` / `#5a6275` | D9 enforced on every theme |
| Accent / Accent Hi / Wash | `--accent`, `--accent-hi`, `--accent-wash` | `text-accent`, `bg-accent`, `text-accent-hi` | `#3b9eff` / `#6cc6ff` / `rgba(59,158,255,0.13)` | Driven by palette, Plan 65 theme, or custom picker |
| Primary Action | `--relic-action-bg`, `--relic-action-bg-hover`, `--relic-action-text` | `bg-action`, `text-action-ink` *(new)* | `var(--relic-accent)` / `#070a10` | ≥ 7:1 contrast floor (D9) |
| Status (Wien Spectrum) | `--status-nominal`, `--status-active`, `--status-warning`, `--status-critical`, `--status-complete` | `text-status-*`, `bg-status-*` | `#3b9eff`, `#d99b38`, `#f04e5e`, `#ff4d5e`, `#4fb39a` | Add `--status-*-wash` (12% alpha) for badges/banners |

### 4.2 Spacing, Typography, Radii, Glow, Motion & Z-Index Tokens

- **Spacing scale (density-aware):**
  - `--space-panel-pad`: `1rem` (comfortable) / `0.75rem` (compact) / `0.625rem` (tablet-hud)
  - `--space-card-pad`: `0.75rem` / `0.625rem` / `0.5rem`
  - `--space-section-gap`: `1rem` / `0.75rem` / `0.625rem`
  - `--space-inline-gap`: `0.5rem` / `0.375rem` / `0.375rem`
- **Typography scale (replaces 1,627 `text-[Npx]` classes):**
  - `--text-micro: 0.625rem` (10px floor; uppercase labels, telemetry badges)
  - `--text-caption: 0.6875rem` (11px; table headers, metadata, secondary buttons)
  - `--text-body-sm: 0.75rem` (12px; dense table cells, compact copy)
  - `--text-body: 0.8125rem` (13px; default body copy, inputs)
  - `--text-subhead: 0.875rem` (14px; panel titles, section headers)
  - `--text-heading: 1rem` (16px; page titles)
  - `--text-kpi: 1.375rem` (22px; primary KPI numbers, `font-mono-tabular`)
- **Borders & Radii:**
  - `--radius-sm: 4px` (badges, tight inputs), `--radius-md: 6px` (buttons, tabs, insets), `--radius-lg: 8px` (panels, KPI cards), `--radius-xl: 10px` (modals, drawers), `--hud-chamfer: 8px` (45° clip-path cut when `data-hud-frame="tactical"`).
- **Glow & Shadow (scaled by user slider `--relic-glow-scale: 0..1`):**
  - `--glow-accent-sm: 0 0 calc(10px * var(--relic-glow-scale)) rgba(var(--relic-accent-rgb), calc(0.28 * var(--relic-glow-scale)))`
  - `--glow-accent-md: 0 0 calc(20px * var(--relic-glow-scale)) rgba(var(--relic-accent-rgb), calc(0.35 * var(--relic-glow-scale)))`
  - `--shadow-panel`: maps to existing `--relic-card-shadow` so Plan 65 themes keep their exact depth signatures.
- **Motion:**
  - `--motion-fast: 120ms`, `--motion-base: 180ms`, `--motion-slow: 260ms`, `--ease-hud: cubic-bezier(0.2, 0.8, 0.2, 1)`.
  - Under `@media (prefers-reduced-motion: reduce)` or `html[data-reduced-motion="true"]`, all three duration tokens collapse to `0ms`.
- **Z-Index layers:**
  - `--z-base: 1`, `--z-sticky: 20`, `--z-chrome: 30` (TitleBar/NavRail), `--z-drawer: 40` (Nadir/Probes), `--z-modal: 50`, `--z-toast: 60`, `--z-scanlines: 70` (`pointer-events: none`).

---

## 5. Component Library (`src/components/ui/`)

Single flat directory `src/components/ui/` + `index.ts` barrel (no nested subdirectories, no moving existing feature files):

| Component | File | Purpose & Token Contract |
|---|---|---|
| **Panel** | `Panel.tsx` | Primary workspace container (`.relic-panel`, optional header bar with icon/eyebrow/actions, optional HUD corner brackets/chamfer via `data-hud-frame`, density-aware `--space-panel-pad`). |
| **Card** | `Card.tsx` | Elevated focal or KPI card (`.relic-kpi`, `variant="elevated" | "inset" | "interactive"`, consistent hover border + focus ring). |
| **Button** | `Button.tsx` | `variant="primary" | "secondary" | "ghost" | "danger"`, `size="sm" | "md"`. Primary uses `--relic-action-bg` / `--relic-action-text` (≥7:1 D9) and optional `--glow-accent-sm`. |
| **TabBar** | `TabBar.tsx` | Unified horizontal sub-tab bar (replaces hand-rolled tab strips across Construction, Archive, Settings, Status, Social) with `aria-selected`, active accent underline/glow, and keyboard arrow support. |
| **Badge** | `Badge.tsx` | Status/category pill (`tone="nominal" | "active" | "warning" | "critical" | "complete" | "neutral"`), uses `--status-*-wash` + `--status-*` ink, `text-micro` uppercase tabular. |
| **StatReadout** | `StatReadout.tsx` | Label + `font-mono-tabular` value + optional delta/unit/sublabel; standardizes KPI readouts across Dashboard, Carriers, Mining, Economy, and Profile. |
| **DataTable** | `DataTable.tsx` | Styled wrapper over `.relic-manifest-table` with sticky header, consistent row hover/selected tokens, sortable column header styling, and compact/`tablet-hud` row padding. |
| **Input** | `Input.tsx` | `TextInput`, `SelectInput`, and `SearchInput` on `--surface-inset` + `--border-hairline` with `--border-focus` ring and readable `--text-hint` placeholder. |
| **Toast** | `Toast.tsx` | Shared toast item primitive consumed by `src/components/shell/ToastViewport.tsx` so toast tones, borders, and copy/dismiss actions match the universal token language. |
| **Modal** | `Modal.tsx` | Accessible dialog frame (`--surface-popover`, `--z-modal`, backdrop scrim, Escape-to-close, optional HUD corner framing) for confirmations, sign-in, and detail inspectors. |

---

## 6. Per-Tab Consistency Audit & Migration Order

Verified via read-only scan of all 20 workspace/chrome groups on 2026-12-28 (**6,566** hardcoded hex color occurrences, **155** inline `style={{}}` blocks, **1,627** arbitrary `text-[Npx]` font sizes, **1,177** raw duplicated `bg-[#...]` panel wrappers):

| Tab / Group | Files | Hardcoded Hex | Inline `style` | Arbitrary `text-[Npx]` (Distinct Sizes) | Raw Panel Wrappers | `.relic-*` / Semantic Token Uses | Example `file:line` |
|---|---:|---:|---:|---|---:|---:|---|
| **Dashboard** | 1 | 19 | 0 | 20 (`11px`) | 0 | 10 / 66 | `DashboardPage.tsx:197` (`#4FB39A`), `:144` (`text-[11px]`) |
| **Maps: Galactic** | 1 | 20 | 56 | 34 (`9,10,11px`) | 2 | 15 / 109 | `GalacticMapView.tsx:1303` (`#F5C97B`), `:1373` (raw panel) |
| **Maps: 3D** | 5 | 371 | 13 | 82 (`8,9,9.5,10,11px`) | 64 | 4 / 20 | `BodyInspector.tsx:87` (`#101218`), `:97` (`text-[9px]`) |
| **Maps: 2D Orrery** | 1 | 91 | 1 | 14 (`8,9,10,11px`) | 14 | 0 / 0 | `Orrery2DView.tsx:58` (`#2E86DE`), `:133` (raw panel) |
| **Maps: Planetary** | 2 | 387 | 3 | 74 (`8.5,9,9.5,10,11px`) | 72 | 0 / 0 | `PlanetaryMapView.tsx:107` (`#D99B38`), `:1339` (`text-[10px]`) |
| **Colony Ops: Construction** | 16 | 1,322 | 28 | 360 (`9,9.5,10,10.5,11px`) | 231 | 15 / 148 | `ActiveShipCargoBar.tsx:120` (`#101218`), `:154` (`text-[9px]`) |
| **Colony Ops: Commodities** | 2 | 50 | 0 | 8 (`10,11px`) | 9 | 0 / 0 | `CommoditiesPage.tsx:79` (`#07080B`), `:81` (`#262D3D`) |
| **Colony Ops: Carriers** | 3 | 275 | 4 | 65 (`9,9.5,10,11px`) | 49 | 6 / 0 | `CarrierBackfillPanel.tsx:130` (`#262D3D`), `:161` (`text-[10px]`) |
| **Colony Ops: Mining** | 2 | 245 | 1 | 54 (`9,9.5,10,11px`) | 42 | 10 / 0 | `EngineeringBenchTab.tsx:67` (`#8B93A7`), `:78` (`text-[9px]`) |
| **System & BGS: Overview** | 5 | 428 | 10 | 96 (`8.5,9,9.5,10,10.5,11px`) | 71 | 15 / 0 | `EconomyPage.tsx:187` (`#07080B`), `:206` (raw panel) |
| **System & BGS: Factions** | 5 | 486 | 10 | 107 (`8,8.5,9,9.5,10,11px`) | 83 | 4 / 0 | `FactionsPage.tsx:126` (`#4FB39A`), `:128` (`#F04E5E`) |
| **System & BGS: Territory** | 2 | 244 | 7 | 41 (`8,8.5,9,9.5,10,10.5,11px`) | 43 | 0 / 0 | `YtecTerritoryPanel.tsx:210` (`#5A6275`), `:222` (raw panel) |
| **Archive** | 6 | 582 | 0 | 87 (`9,10,11,12.5,13,13.5px`) | 124 | 0 / 0 | `LoreArchivePage.tsx:91` (`#6CC6FF`), `:92` (raw panel) |
| **Nadir (Relic + AI)** | 10 | 230 | 0 | 64 (`9,10,11,12,12.5px`) | 44 | 6 / 114 | `RelicChatPage.tsx:497` (`#090A0D`), `:499` (`#242936`) |
| **Social: Forums** | 1 | 413 | 1 | 63 (`8,8.5,9,9.5,10,10.5,11px`) | 92 | 0 / 0 | `CommsPage.tsx:99` (`#050609`), `:107` (`#090A0D`) |
| **Social: Gallery** | 1 | 98 | 0 | 14 (`9,9.5,10,11px`) | 21 | 0 / 0 | `GalleryPage.tsx:290` (`#07080B`), `:292` (`#242936`) |
| **Social: Squadron** | 1 | 159 | 3 | 21 (`9,9.5,10,10.5,11px`) | 33 | 0 / 0 | `SquadronPage.tsx:41` (`#3B9EFF`), `:238` (raw panel) |
| **Social: Roster & Profile** | 4 | 588 | 5 | 168 (`9,9.5,10,11,12px`) | 91 | 1 / 17 | `ProfileRosterPage.tsx:117` (`#3B9EFF`), `:126` (raw panel) |
| **Settings** | 7 | 175 | 6 | 158 (`9,10,10.5,11,12px`) | 35 | 17 / 276 | `ControlBridgePanel.tsx:110` (`#4FB39A`), `:156` (raw panel) |
| **Shell Chrome** | 13 | 383 | 7 | 97 (`9,9.5,10,11,12px`) | 57 | 1 / 96 | `CockpitIncidentPanel.tsx:136` (`#F04E5E`), `:169` (`text-[9px]`) |
| **TOTAL** | **88** | **6,566** | **155** | **1,627** | **1,177** | **104 / 946** | — |

*(Note: Canvas/WebGL draw-call color constants inside Galactic/3D/2D/Planetary map renderers are legitimately programmatic and remain in map renderer helpers; only DOM HUD overlays and inspectors migrate to semantic tokens.)*

### Migration Order (4 Waves)

1. **Wave 1 — Shell Chrome, Dashboard & Settings** (`src/components/shell/`, `dashboard/`, `settings/`): Immediate app-wide lift on every screen, lowest risk (already highest semantic token adoption).
2. **Wave 2 — Colony Ops** (`construction/`, `commodities/`, `carriers/`, `mining/`): Highest daily-use tabs and largest hex concentration (1,892 hex occurrences across 23 files).
3. **Wave 3 — System & BGS + Archive + Nadir** (`status/`, `relic/`, `ai/`): Unifies Overview, Factions, Territory, Lore Archive, and Nadir chat/panels (1,970 hex occurrences).
4. **Wave 4 — Social + Map HUD Overlays** (`social/`, `galaxy/`, `map3d/`, `orrery2d/`, `planetary/`): Finishes Forums, Gallery, Squadron, Roster/Profile, and map inspector overlays, then retires the legacy `!important` hex-remap blocks in `tokens.css`.

---

## 7. User-Customizable Theme Layer

Extends `AccountUiPrefs` in `src/lib/uiPrefs.ts` (backward-compatible optional fields with safe defaults; old saved JSON loads cleanly) and `src/components/settings/UiCustomizationPanel.tsx`:

1. **Theme & Palette Selector (existing + expanded):**
   - Keeps all 5 Classic Palettes (`fusion`, `amber`, `contrast`, `crimson`, `emerald`) and all 5 Plan 65 Experimental Themes (`obsidian-glass`, `ion-wake`, `ember-flight-deck`, `graphite-horizon`, `verdant-survey`).
   - Optionally adds **`neon-overdrive`** (cyberpunk) and **`synth-horizon`** (vaporwave) if Dylan confirms Q1 — both authored directly in `tokens.css` under `html[data-relic-theme="..."]` and verified by `cockpitTheme.test.ts` against D9 floors.
   - **D8 invariant preserved:** Selecting an Experimental Theme suspends `data-ui-palette` on `<html>` without overwriting `prefs.palette`.
2. **Custom Accent Override with Live D9 Contrast Guard:**
   - Optional `customAccentHex?: string | null` (Q3 default). A pure helper `validateAccentContrast(hex, themeOrPalette)` checks:
     - Accent vs `--surface-panel` ≥ 3.0:1 (D9 accent/focus floor)
     - Derived `--relic-action-text` (`#070a10` or `#f4f7fc`, auto-selected for highest contrast) vs accent ≥ 7.0:1 (D9 action floor)
   - If a user picks a too-dark or low-contrast hex, the UI displays the exact contrast ratio and auto-clamps luminance to the nearest D9-compliant shade (with a Reset button).
3. **HUD Visual Controls (persisted per account in `AccountUiPrefs`):**
   - **Glow Intensity** slider (`0%–100%`, default `45%` → sets `--relic-glow-scale`).
   - **Scanline Overlay** slider (`0%–100%`, default `0%` → sets `--relic-scanline-opacity`, capped at `0.08` max alpha).
   - **HUD Framing** segmented toggle: `Off` | `Minimal` (8px corner brackets) | `Tactical` (brackets + 45° chamfered corners + header telemetry tick).
   - **Density** selector: `Comfortable` | `Compact` | `Tablet HUD` (wired directly to Plan 30's per-display profile so `DISPLAY2` keeps its own saved density).
   - **Motion** selector: `System` | `Reduced` (sets `data-reduced-motion="true"`, collapsing `--motion-*` to `0ms` and disabling scanlines).
   - **Live Preview Strip** at the top of `UiCustomizationPanel.tsx` rendering a mini `Panel`, `Badge`, `Button`, and `StatReadout` so changes are immediately visible before leaving Settings.

---

## 8. Optional HUD-Style Sci-Fi Framing Elements

All framing elements are pure CSS in `src/styles/tokens.css`, toggleable via `html[data-hud-frame]`, and carry zero layout shift:

- **Corner Reticle Brackets (`minimal` & `tactical`):** `.relic-hud-frame` uses `::before` and `::after` linear-gradient 8px×8px L-brackets in `rgba(var(--relic-accent-rgb), 0.55)` on top-left/bottom-right corners, brightening to `var(--accent-hi)` on `:focus-within`.
- **45° Chamfered Corners (`tactical` only):** Inspired by `augmented-ui`, applies `clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)` on top-level `Panel` and `Modal` surfaces, with a subtle inner border line so no content is clipped.
- **Telemetry Header Bar:** `Panel` headers render a left-aligned 2px vertical accent pip, uppercase tracked title (`text-caption tracking-[0.14em]`), optional right-aligned status `Badge` or action slot, and a 1px hairline divider.
- **Scanline Overlay (opt-in slider > 0%):** Fixed `pointer-events: none` pseudo-layer at `--z-scanlines` using `repeating-linear-gradient(to bottom, transparent 0 2px, rgba(0,0,0,var(--relic-scanline-opacity)) 2px 4px)`. Automatically disabled when `prefers-reduced-motion: reduce`, `data-reduced-motion="true"`, or `data-density="tablet-hud"`.

---

## 9. Viewport Scaling & `DISPLAY2` Ergonomics

`DISPLAY2` (Dylan's smaller drawing-tablet monitor below `DISPLAY1`) is a first-class constraint:

- **Complements Plan 30 WebView zoom:** All typography uses `rem` tokens rooted at browser default so `set_webview_zoom` scales everything proportionally without clipping.
- **Eliminates sub-10px text:** Auditing revealed `text-[8px]`, `text-[8.5px]`, `text-[9px]`, and `text-[9.5px]` across 14 of 20 tabs (e.g., `Orrery2DView.tsx:246`, `BodyInspector.tsx:97`, `FactionsPage.tsx`). Migrating to `text-micro` (10px floor) directly improves tablet readability.
- **`tablet-hud` framing guard:** When `html[data-density="tablet-hud"]` is active, `--space-panel-pad` tightens to `0.625rem`, `--hud-chamfer` reduces to `5px`, scanlines auto-hide, and `TabBar` wraps cleanly with ≥ 32px touch/stylus target height.
- **Per-display profile tests:** Extend `src/lib/__tests__/displayProfiles.test.ts` to verify density + framing + scanline suppression behavior on `tablet-hud`.

---

## 10. Phased Migration Plan, Tests, Acceptance Criteria, Out of Scope & Risks

### Phases

- **M74.0 — Token & CSS Foundation:** Add spacing, 7-step typography, radii, glow-scale, motion, z-index, and optional HUD framing CSS rules to `src/styles/tokens.css` + `@theme inline`. Zero visual regressions to existing presets/themes.
- **M74.1 — Shallow Component Library (`src/components/ui/`):** Implement the 10 primitives + `index.ts` with unit tests for keyboard focus, variants, and token classes.
- **M74.2 — User-Customizable Theme Layer:** Extend `src/lib/uiPrefs.ts` (glow, scanlines, framing, reduced-motion, custom accent + D9 contrast guard), optional `neon-overdrive` & `synth-horizon` themes (if Q1 approved), and upgrade `UiCustomizationPanel.tsx` with sliders + live preview.
- **M74.3 — Wave 1 Migration (Shell Chrome, Dashboard, Settings):** Migrate `shell/`, `dashboard/`, `settings/` to `src/components/ui/` and semantic tokens.
- **M74.4 — Wave 2 Migration (Colony Ops):** Migrate `construction/`, `commodities/`, `carriers/`, `mining/` (1,892 hex colors, 331 raw panels).
- **M74.5 — Wave 3 Migration (System & BGS, Archive, Nadir):** Migrate `status/`, `relic/`, `ai/` (1,970 hex colors, 365 raw panels).
- **M74.6 — Wave 4 Migration (Social, Map Overlays) & Legacy Cleanup:** Migrate `social/` and DOM HUD overlays in `galaxy/`, `map3d/`, `orrery2d/`, `planetary/`; remove obsolete `!important` hex-remap rules from `tokens.css`; run full regression + contrast + audit gate.

### Verification & Regression Tests

Run sequentially after each phase:
1. `cargo test --jobs 2` (ensure zero Rust regressions)
2. `npx.cmd tsc --noEmit` (0 TypeScript errors)
3. `npx.cmd vitest run --maxWorkers=2` including:
   - Extended `src/lib/__tests__/cockpitTheme.test.ts`: verify all 5 Classic Palettes, all 5 Plan 65 Experimental Themes (plus any new themes), D8 suspension/restoration, D9 contrast floors (12:1 / 7:1 / 4.5:1 / 7:1 / 3:1), and `validateAccentContrast` clamping on bad user hex inputs.
   - New `src/components/ui/__tests__/uiPrimitives.test.tsx`: render and variant/accessibility assertions for `Panel`, `Card`, `Button`, `TabBar`, `Badge`, `StatReadout`, `DataTable`, `Input`, `Toast`, `Modal`.
   - New `src/lib/__tests__/uiTokenAudit.test.ts`: static lint test asserting zero new raw `bg-[#...]` / `text-[#...]` / `text-[8px]`–`text-[9.5px]` regressions in migrated directories.
   - Extended `src/lib/__tests__/displayProfiles.test.ts`: verify `tablet-hud` density & scanline auto-suppression rules.

### Acceptance Criteria

- Every workspace tab uses `src/components/ui/` primitives and semantic tokens; DOM hardcoded hex count drops from **6,566** to **0** outside canvas/WebGL map renderers and explicit theme swatch previews.
- Zero sub-10px arbitrary `text-[Npx]` classes remain in any tab.
- All 5 Classic Palettes and all 5 Plan 65 Experimental Themes pass D8 and D9 tests unchanged.
- User customization sliders (glow, scanlines, HUD framing, density, reduced-motion, custom accent) apply live, persist per account, and enforce D9 contrast floors.
- `DISPLAY2` (`tablet-hud` + WebView zoom) renders cleanly with no clipped headers, overlapping brackets, or illegible text.
- Zero decorative/hallucinated starfields anywhere in CSS or components.

### Out of Scope

- Rewriting Three.js / WebGL / Canvas2D map rendering engines or adding new map data layers (handled in Plans 50 and 73).
- Changing backend Rust IPC commands, Supabase schemas, Nadir's 10-tool charter, or audio/sound-pack systems.
- Reorganizing existing `src/components/<feature>/` directory layout.

### Risks & Mitigations

- **WebView2 GPU/compositor cost of glow & `backdrop-filter` blur (RTX 3070, 16 GB RAM):** `backdrop-filter` stays restricted to shell chrome (`TitleBar`, `NavRail`, sticky headers) and `obsidian-glass`, never on scrolling table rows; glow uses lightweight `box-shadow` only on active/focal elements, and `prefers-reduced-transparency` solid fallbacks (`tokens.css:1005-1019`) remain intact.
- **Readability regression from cyberpunk/vaporwave neon accents:** Hard-gated by D9 automated tests in `cockpitTheme.test.ts` and runtime `validateAccentContrast` clamping — no theme or user slider can drop text below 4.5:1 / 7:1 / 12:1 floors.
- **Large diff churn across 88 TSX files:** Mitigated by strict Wave 1–4 phasing where legacy `tokens.css` remaps stay active until Wave 4 finishes, keeping the app shippable and green after every single phase.
