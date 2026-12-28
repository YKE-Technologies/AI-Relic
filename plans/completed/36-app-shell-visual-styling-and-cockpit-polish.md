---
id: "36"
title: "App Shell Visual Styling, Theme & Cockpit Readability Polish: Semantic Design Tokens, Typography & Contrast Floor, Surface Cohesion & Curated Cockpit Presets"
status: planned
target_version: "v1.5.4"
priority: p1
ai_connectivity: low
identity: Grok
depends_on:
  - "[[30-per-display-viewport-and-compact-profiles]]"
  - "[[31-ingame-glanceable-flight-hauling-status-strip]]"
shipped_modules: []
tags: [plan, grok, shell, ui, styling, theme, tokens, contrast, readability]
updated: 2026-12-27
---

# Plan 36: App Shell Visual Styling, Theme & Cockpit Readability Polish — Semantic Design Tokens, Typography & Contrast Floor, Surface Cohesion & Curated Cockpit Presets

> **Status:** Planned (`v1.5.4`; Stage 11 App Shell & Multi-Display UX)
> **Identity:** Grok
> **Depends on:** [[30-per-display-viewport-and-compact-profiles]] (true WebView zoom and compact profiles decide how large text actually renders on `DISPLAY2`; styling must not fight zoom), [[31-ingame-glanceable-flight-hauling-status-strip]] (the upgraded status strip replaces today's dim `text-[10px] text-[#5A6275]` footer and should be styled from the same tokens)
> **Goal:** Give the AI-Relic app shell one coherent, lore-faithful cockpit look: semantic design tokens instead of scattered hardcoded hex values, a readable typography and contrast floor for the secondary drawing tablet, consistent panel, tab, hover and focus treatment across the shell, and a small set of curated cockpit presets in the existing per-account UI customization panel — all pure CSS, zero runtime overhead, and fully independent of Nadir (works identically in Zero-AI Mode).

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call review of the backlog. Of the eleven backlog plans, only Plans 30 (layout, zoom, table ergonomics) and 31 (status strip) touch the app shell, and neither is a visual styling pass. He agreed to slot a dedicated visual styling, theme and aesthetic polish plan for the shell.
- **Design anchor:** `docs/LORE_IDENTITY.md` §3 "Unified Visual System (Monochrome Chassis + Blackbody Thermal Spectrum)" and §4 typography, plus `docs/UI_GLOSSARY.md` §6 ("Crisp 1px hairlines, recessed inset surfaces, subtle background HUD grid, tabular monospace telemetry readouts, and restrained accent highlights (never glowing neon slop)").
- **What exists today (read-only inspection, 2026-12-27):**
  - **One stylesheet:** `src/styles/tokens.css` (imported by `src/main.tsx:3`, Tailwind v4 via `@import "tailwindcss"`). It defines `:root` tokens: `--relic-accent`, `--relic-accent-hi`, `--relic-accent-rgb`; chassis `--relic-void`, `--relic-panel`, `--relic-elevated`, `--relic-inset`, `--relic-border`, `--relic-border-strong`, `--relic-text`, `--relic-text-dim`, `--relic-text-muted`; thermal `--thermal-crimson(-hi/-wash)`, `--thermal-amber`, `--thermal-white`, `--thermal-fusion(-hi/-wash)`; status `--status-verified`, `--status-critical`. It also defines `.font-mono-tabular`, `.font-display`, `.relic-panel`, `.relic-kpi`, `.relic-inset`, `.relic-page-pad`, `.thermal-spectrum-bar`, `.hud-grid-bg`, and the palette remaps under `html[data-ui-palette]`.
  - **Existing per-account palettes:** `src/lib/uiPrefs.ts` defines `UiAccentPaletteId = "fusion" | "amber" | "crimson" | "emerald"` (`Fusion Blue`, `Cockpit Amber`, `Thermal Crimson`, `Survey Emerald`), stored in `localStorage` key `ai-relic:ui-prefs:v1:<userId>`. `applyUiPaletteToDocument` sets `data-ui-palette` and the three accent variables. `UiCustomizationPanel.tsx` (Settings > Appearance, `SettingsPage.tsx:252`) renders the palette buttons and NavRail workspace visibility.
- **Verified gaps:**
  1. **Components never use the tokens.** Across 66 `.tsx` files, `var(--relic` appears **0** times. Styling is hardcoded Tailwind arbitrary hex: `border-[#242936]` (783), `text-[#8B93A7]` (770), `text-[#4FB39A]` (619), `[#3B9EFF]` (618), `text-[#EDF2FA]` (467), `bg-[#090A0D]` (398), `bg-[#101218]` (228), `bg-[#161922]` (121), and so on.
  2. **Two competing chassis palettes.** `docs/LORE_IDENTITY.md` and the components use void `#090A0D`, panel `#101218`, elevated `#161922`, border `#242936`, text `#E6E8EE`, secondary `#8B93A7`. `tokens.css` `:root` instead declares `--relic-void: #07080b`, `--relic-panel: #11141c`, `--relic-elevated: #181d28`, `--relic-border: #262d3d`, `--relic-text: #eef1f7`, `--relic-text-dim: #9aa3b8`. So `.relic-panel` / `.relic-kpi` render slightly different surfaces than the hand-written `bg-[#101218] border-[#242936]` sections beside them (e.g. `HaulingTab.tsx:493`, `UiCustomizationPanel.tsx` section, Dashboard cards `bg-[#101218]/92`).
  3. **Palette switching relies on a brittle override list.** Because colors are hardcoded, non-fusion palettes work by enumerating exact class selectors with `!important` (`html[data-ui-palette]:not([data-ui-palette="fusion"]) .bg-\[#101218\]` and dozens more). Any new hardcoded shade silently ignores the chosen palette.
  4. **Low-contrast micro-text.** Arbitrary sizes across `.tsx`: `8px` ×19, `8.5px` ×13, `9px` ×229, `9.5px` ×62, `10px` ×592, `10.5px` ×19. Muted colors: `text-[#5A6275]` ×212, `text-[#656E85]` ×88. Measured WCAG contrast: `#5A6275` is **3.07:1** on `#101218` and **2.87:1** on `#161922`; `#656E85` is **3.67:1** on `#101218`. Both fail the 4.5:1 floor for small text. `#8B93A7` passes (6.09:1) and `#9AA3B8` passes (7.40:1).
  5. **Concrete micro-text spots:**
     - `NavRail.tsx:196`: "Workspaces" header `text-[10px] ... text-[#5A6275]`; group labels (`:240`, `:274`) `text-[9.5px] ... text-[#5A6275]`; inactive nav icons `text-[#5A6275]` (`:165`); unread badge `text-[9px]` (`:177`).
     - `TitleBar.tsx`: `8px` badges (`:404`, `:409`), `9px`/`9.5px` dropdown labels (`:238`, `:254`, `:272`, `:282`, `:358`, `:414`, `:491`), inactive icon buttons `text-[#5A6275]` (`:620`, `:638`).
     - `HaulingTab.tsx`: table headers `text-[10px] text-[#8B93A7]` (`:646`, `:1109`); category `EXPAND`/`HIDE` hint `text-[9px] text-[#5A6275]` (`:724`, `:1191`); empty-hold `--` placeholder `text-[#5A6275]` (`:326`, `:750`, `:809`); claim chips `text-[9px]` (`:301`); "Net Colony Deficit" KPI label `text-[9px]` (`:463`) while the other three KPI labels are `text-[11px]` (`:397`, `:418`, `:435`); KPI captions `text-[11px] text-[#656E85]` (`:410`, `:429`, `:449`).
     - `UiCustomizationPanel.tsx`: palette hint `text-[9.5px] ... text-[#656E85]`; hidden workspace label `text-[#5A6275]`; section labels `text-[10px]`.
     - `SettingsPage.tsx` category labels `text-[9.5px] ... text-[#5A6275]` (`:180`, `:213`).
     - `App.tsx:341` footer `text-[10px] ... text-[#5A6275]` (Plan 31 replaces/upgrades this strip).
  6. **No keyboard focus styling.** `focus-visible:` appears **0** times in `.tsx`; `outline-none` appears 46 times (e.g. TitleBar search `focus:outline-none focus:border-[#3B9EFF]`, `:298`). Mouse hover states exist, but keyboard/pen users get no consistent focus ring.
  7. **Typography drift from lore.** `docs/LORE_IDENTITY.md` §4 specifies a geometric sans (`Space Grotesk` / `Rajdhani` / `Inter` fallback) with tabular monospace (`JetBrains Mono` / `IBM Plex Mono`). `tokens.css` sets body to `"Segoe UI", "Inter", ...` and `.font-mono-tabular` to `"JetBrains Mono", "Cascadia Mono", "Consolas", monospace`; no bundled font files or font links were found, so the intended faces only apply if installed on the machine. `.font-mono-tabular` is used 539 times, which is good, but it is opt-in per element.
  8. **No reduced-motion handling.** `prefers-reduced-motion` / `motion-reduce` appears 0 times, while `animate-core-spin`, `animate-core-spin-rev` and `animate-core-pulse` run continuously.
- **Non-Goals:**
  - No layout, zoom, density or table-column changes (Plan 30) and no status-strip content changes (Plan 31); this plan only styles them.
  - No Nadir UI, drawer, brief pills or voice surfaces (Plan 35); styling must not add any AI-branded element.
  - No arbitrary free-form color picker, no per-element color editing, no light theme.
  - No map rendering or star blackbody color changes (3D/2D map physics coloring stays as is).
  - No new network calls, fonts downloaded at runtime, or backend/IPC changes.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only
- [ ] Styling is pure CSS/token work: no new processes, timers, or runtime cost, and identical behavior with Nadir off (Zero-AI Mode) or on
- [ ] Stays inside the `docs/LORE_IDENTITY.md` monochrome chassis + Wien blackbody spectrum; presets are a small curated set, not an arbitrary theme picker
- [ ] Existing saved per-account palettes (`fusion`, `amber`, `crimson`, `emerald`) and hidden-workspace prefs keep working unchanged

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** No schema change.
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`):** None.
- **Preference storage:** Existing `localStorage` `ai-relic:ui-prefs:v1:<userId>` via `src/lib/uiPrefs.ts`. A new preset id (if added) extends `UiAccentPaletteId` and is validated on load exactly like the current ids; unknown ids still fall back to `"fusion"`.

### 3a. Unified Semantic Design Tokens (`src/styles/tokens.css`)

- **Reconcile the chassis to the lore values actually rendered today.** Set the default (`fusion`) `:root` chassis tokens to the `docs/LORE_IDENTITY.md` §3 values the components already use: `--relic-void: #090a0d`, `--relic-panel: #101218`, `--relic-elevated: #161922`, `--relic-border: #242936`, `--relic-text: #e6e8ee`, secondary `#8b93a7`. Keep `--relic-inset` for recessed surfaces (components use `#090A0D` / `#0B0D12` insets). This makes `.relic-panel`, `.relic-kpi` and `.relic-inset` match adjacent hand-styled sections. Existing amber/crimson/emerald chassis overrides stay.
- **Add semantic aliases (names are proposals; keep them in `tokens.css`):**
  - Surfaces: `--surface-canvas`, `--surface-panel`, `--surface-elevated`, `--surface-inset`, `--surface-hover` (elevation tiers).
  - Hairlines: `--border-hairline`, `--border-strong`, `--border-focus`.
  - Text: `--text-primary`, `--text-secondary` (`#8B93A7` or lighter), `--text-muted` (must be ≥ 4.5:1 on `--surface-panel` and `--surface-elevated`; `#8B93A7` qualifies, `#5A6275` and `#656E85` do not), `--text-disabled` (decorative/disabled only, never for information).
  - Accent: `--accent`, `--accent-hi`, `--accent-wash` mapped to the existing `--relic-accent*`.
  - Status along the Wien spectrum: `--status-nominal` (Fusion Blue `#3B9EFF`, live/active telemetry), `--status-active` (Tungsten Amber `#D99B38`, in progress / caution), `--status-warning` (Amber-Crimson transition, e.g. `--thermal-amber` → `--thermal-crimson` pairing already used by the Fusion Core alert), `--status-critical` (existing `#FF4D5E`), `--status-complete` (existing `--status-verified` `#4FB39A`). Note `#D93848` itself is only ~4.1:1 on `#101218`, so crimson used as small text should use `--thermal-crimson-hi` (`#F04E5E`, ~5.3:1) or pair with an icon.
- **Expose tokens to Tailwind utilities** with Tailwind v4 `@theme inline` in `tokens.css` (e.g. `--color-surface-panel: var(--surface-panel)`) so components can write `bg-surface-panel`, `border-hairline`, `text-muted` instead of `bg-[#101218]`. Because these resolve through CSS variables, palette and preset swaps work automatically and the `!important` selector list can shrink over time.
- **Migration scope:** convert `TitleBar.tsx`, `NavRail.tsx`, `UiCustomizationPanel.tsx`, `HaulingTab.tsx`, `DashboardPage.tsx`, `SettingsPage.tsx`, and the `App.tsx` shell frame/footer (or Plan 31 strip) first. Other workspaces migrate opportunistically later; keep the legacy remap selectors until hardcoded classes are gone from a surface.

### 3b. Typography & Glanceability Scale

- **Size floor:** informational text (labels, table headers, group headers, badges, hints, placeholders) is at least **11px** at 100% zoom. `8px`, `8.5px`, `9px` and `9.5px` text is removed from the scoped shell surfaces; `10px` is allowed only for non-essential uppercase tracking labels that still meet contrast, and never combined with `#5A6275`/`#656E85`. Plan 30 WebView zoom then scales everything proportionally on `DISPLAY2`.
- **Contrast floor:** replace informational `text-[#5A6275]` and `text-[#656E85]` with `--text-muted` / `--text-secondary` (≥ 4.5:1). Keep dim tones only for disabled controls and purely decorative marks.
- **Hierarchy:** define three text roles — page header, section bar (uppercase tracked label), table header/cell — as reusable classes in `tokens.css` so `HaulingTab`, `DashboardPage` and `SettingsPage` share the same sizes and weights. Fix the `HaulingTab` KPI strip so all four labels share one size (`Net Colony Deficit` is `9px` today).
- **Tabular numerals:** every tonnage, distance, credit, percentage and orbital figure uses `.font-mono-tabular` (already `font-variant-numeric: tabular-nums`). Audit the scoped surfaces for numeric cells missing it (e.g. the `Net Colony Deficit` value block at `HaulingTab.tsx:469-476` has no `font-mono-tabular`).
- **Fonts:** do not download fonts. Either bundle the lore faces locally (only if licensing and repo size are acceptable, decided by Dylan) or document the fallback stack; keep `.font-display` / `.font-mono-tabular` as the single place to change it.

### 3c. Cockpit Surface & Component Cohesion

- **Panel framing:** shell panels use `.relic-panel` (or the token equivalents) with the 1px hairline and the existing subtle inset top highlight; nested groups use `.relic-inset`; KPI tiles use `.relic-kpi`. Replace one-off `bg-[#101218] border border-[#242936]` and `bg-[#101218]/92` copies in the scoped surfaces.
- **Active indicators:** one active-state language — NavRail left bar (`activeBarColor`), Construction sub-tab `border-b-2` underline (`ConstructionPage.tsx:225`), TitleBar segmented `GLOBAL | LOCAL` control — all driven by `--accent` so they follow the chosen palette.
- **Hover / focus:** add a global `:focus-visible` rule in `tokens.css` (2px `--border-focus` outline or ring using `--accent`, offset 1px) that applies to buttons, links, inputs, tabs and sortable table headers, including elements that set `outline-none`. Hover states use `--surface-hover` and `--border-strong`.
- **Status glows:** keep glows subtle and reserved for live state (Fusion Core badge, critical alerts); no new neon shadows, per `docs/UI_GLOSSARY.md`.
- **Empty / loading states:** give empty states (e.g. `HaulingTab.tsx:882` "No active HIP 88323 depots detected yet…", `:1095-1103` pinned-empty notes) one shared inset style with `--text-secondary` copy.
- **Motion:** wrap `animate-core-spin*` / `animate-core-pulse` in `@media (prefers-reduced-motion: reduce)` to stop or slow them.

### 3d. Curated Cockpit Presets (`UiCustomizationPanel.tsx`)

- **Context:** `docs/LORE_IDENTITY.md` §3 says "No Arbitrary User Theme Picker in v1", while the shipped per-account customization (`docs/ROADMAP.md`: "Per-Account UI Customization", from `docs/issues/ISSUES_PASS_2.md`) already offers four accent palettes. Plan 36 respects both by keeping a **small curated set** of lore-rooted presets and adding no free color picker.
- **Presets:**
  1. **Containment Monochrome** (default) — the existing `fusion` palette: monochrome chassis + Fusion Blue accent. Label it with the lore name while keeping id `"fusion"`.
  2. **Elite Amber HUD** — the existing `amber` palette ("Classic Elite HUD amber").
  3. **Deep-Space High Contrast** (new, e.g. id `"contrast"`) — for dark-room and tablet play: same Fusion Blue accent, but `--text-secondary`/`--text-muted` lifted toward `#C5CCD9`/`#9AA3B8`, hairlines lifted to `--relic-border-strong`, and slightly stronger separation between canvas, panel and elevated surfaces. Implemented as one `html[data-ui-palette="contrast"]` token block.
  - Existing `crimson` and `emerald` palettes stay available (saved prefs must not break); they can sit in the same grid.
- **Mechanism:** pure CSS token swaps via the existing `data-ui-palette` attribute and accent variables. No runtime cost, no IPC, no AI dependency; presets apply identically in Zero-AI Mode.
- **Panel polish:** preset buttons get readable hint text (≥ 11px, `--text-secondary`), a visible selected state, and the shared `:focus-visible` ring.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M36.1 — Semantic tokens & typography/contrast floor** | Reconcile `:root` chassis tokens to lore values; add semantic surface/border/text/accent/status aliases; expose via `@theme inline`; add text-role classes, 11px size floor and muted-contrast floor; reduced-motion rule | Default `fusion` look is visually unchanged except `.relic-panel`/`.relic-kpi` now match `#101218`/`#242936` neighbors (before/after screenshots of Dashboard and Hauling). A small Vitest or script check computes contrast of `--text-muted` and `--text-secondary` against `--surface-panel` and `--surface-elevated` and asserts ≥ 4.5:1 for every preset. `rg` over the scoped files finds no `text-[8px]`, `text-[8.5px]`, `text-[9px]`, `text-[9.5px]`, and no informational `text-[#5A6275]` / `text-[#656E85]`. Amber/crimson/emerald palettes still recolor surfaces. |
| **M36.2 — Shell & hauling surface polish** | Migrate `TitleBar`, `NavRail`, `HaulingTab`, `DashboardPage`, `SettingsPage`, `App.tsx` frame to tokens/semantic utilities; unify panel framing, active indicators, hover; global `:focus-visible` ring; shared empty-state style; tabular numerals audit; style Plan 31 strip from tokens if it has landed | Manual dev check on primary monitor and `DISPLAY2` (with Plan 30 zoom): NavRail group labels, TitleBar badges and Hauling table headers readable at a glance; Tab key shows a clear focus ring on nav buttons, TitleBar controls, sub-tabs, sortable headers and inputs; all four Hauling KPI labels share one size; numeric columns align. Palette switching still works on every migrated surface. |
| **M36.3 — Curated cockpit presets in `UiCustomizationPanel`** | Rename/label `fusion` as Containment Monochrome, keep Elite Amber HUD, add Deep-Space High Contrast token block, keep crimson/emerald; preset button polish; persistence validation | Settings > Appearance shows the curated presets; selecting each swaps tokens instantly with no reload; selection survives restart per account; an existing saved `crimson`/`emerald` preference still loads. High Contrast preset passes the M36.1 contrast check with margin. With Nadir off, presets behave identically and no AI UI appears. Full gate: `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run by Antigravity while Elite Dangerous is not running). |

Sequencing: after Plans 30 and 31 (so zoom, compact profiles and the status strip exist to style against). Independent of Plan 35 and all Stage 12 Nadir plans; `M36.1` → `M36.2` → `M36.3`.

---

## 5. Risks & Edge Cases

- **Visual regressions from token reconciliation:** changing `:root` chassis values shifts `.relic-panel`, `.relic-kpi`, `body` background and scrollbars slightly. Capture before/after screenshots and keep the change limited to matching the lore values already rendered by components.
- **Legacy remap selectors:** the `!important` palette overrides target exact hardcoded classes. Removing a hardcoded class is fine, but renaming one without migrating it to tokens can make a palette stop applying; migrate surface by surface and re-test all palettes.
- **Tailwind v4 `@theme inline`:** confirm generated utilities resolve to the CSS variables (so `data-ui-palette` swaps propagate) rather than baking static values.
- **Text growth on the tablet:** raising 8–10px labels to 11px uses a little more space; rely on Plan 30 zoom/compact profiles and truncation with `title` tooltips rather than shrinking text again.
- **Lore vs. customization:** keep presets curated and finite; do not add a free color picker, per `docs/LORE_IDENTITY.md` §3.
- **Status color meaning:** accent palettes recolor the accent, but status semantics (complete teal, critical red, warning amber) must stay distinguishable in every preset so delivered/deficit states are never confused.
- **Crimson text contrast:** `#D93848` is below 4.5:1 on panels; use `#F04E5E` for small crimson text.
- **Fonts:** bundling Space Grotesk / JetBrains Mono adds assets; treat as optional and never fetch fonts over the network.
- **Scope creep:** 66 components use hardcoded colors; this plan scopes the shell, Hauling, Dashboard and Settings. Remaining workspaces are follow-up cleanup, not part of these milestones.
