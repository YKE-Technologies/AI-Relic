---
id: "91"
title: "Ergonomic Reading System, Monochrome + Additive Chromatic Layering, Element Taxonomy & Universal Appearance Config"
status: completed
target_version: "v2.1"
priority: p0
ai_connectivity: none
depends_on:
  - "[[74-universal-ui-system]]"
  - "[[85-theme-architecture-v2-chromatic-contract-and-visual-craft-system]]"
  - "[[63-unified-config-settings-architecture]]"
  - "[[30-per-display-viewport-and-compact-profiles]]"
shipped_modules:
  - src/lib/appearance/apca.ts
  - src/lib/appearance/oklch.ts
  - src/lib/appearance/appearanceConfig.ts
  - src/lib/appearance/colorEngine.ts
  - src/lib/appearance/__tests__/colorEngine.test.ts
  - src-tauri/src/appearance_config.rs
  - src/components/settings/AppearanceStudioSection.tsx
  - src/components/ui/PageHeader.tsx
  - src/components/ui/ListRow.tsx
  - src/components/ui/ControlBar.tsx
  - src/components/ui/EmptyState.tsx
  - src/styles/tokens.css
  - src/main.tsx
tags: [plan, design-system, ergonomics, apca, oklch, monochrome, typography, config, accessibility]
updated: 2026-12-30
---

> **Antigravity Prompt (Copy-Paste Ready):**
> Implement Plan 91 (`plans/backlog/91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config.md`) in AI-Relic (`C:\Users\YTEC\Projects\AI-Relic`). Do not edit until Dylan approves the finished 6-pass plan. Build the OKLCH + APCA Monochrome-Base + Additive-Chromatic color engine (`src/lib/appearance/colorEngine.ts`), lift AI-Relic's optical typography scale out of the 10–11 px eye-strain floor (`12px` meta floor / `13–14px` body / proportional sans default with monospace strictly for numeric cells and codes), enforce the 14-archetype Element Standard across `src/components/ui/` and primary workspaces, and ship the human-friendly `%APPDATA%\YTEC\AI-Relic\appearance.json` universal config file + shareable `.relic-theme.json` packs wired into Settings -> Appearance. Verify with `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and a multi-page visual check.

# Plan 91: Ergonomic Reading System, Monochrome + Additive Chromatic Layering, Element Taxonomy & Universal Appearance Config

> **Status:** Planned (`v2.1`, 6-Pass Hardened Spec — zero app code touched yet)
> **Depends on:** [[74-universal-ui-system]], [[85-theme-architecture-v2-chromatic-contract-and-visual-craft-system]], [[63-unified-config-settings-architecture]], [[30-per-display-viewport-and-compact-profiles]]
> **Goal:** Make AI-Relic as effortless to read from normal chair distance as Discord, Antigravity, VS Code, and modern web browsers by fixing our root typographic and perceptual-contrast defects, rebuilding styling around a pure monochrome luminance ladder with strictly additive color/gradient overlays, standardizing every UI element archetype, and exposing all appearance choices through one universal, human-friendly config file and Settings Studio.

---

## 1. Pass 1 — Forensic Diagnosis: Why AI-Relic Strains Eyes Compared to Discord, Antigravity & Browsers

Before proposing fixes, we measured the actual live codebase (`126` `.tsx` components and `src/styles/tokens.css`). Four concrete, measurable root causes explain why reading AI-Relic requires leaning forward in your chair:

### Empirical Measurements from the Live Codebase
| Signal Measured | Current AI-Relic Reality | Discord / Antigravity / Linear / VS Code | Ergonomic Impact |
|---|---|---|---|
| **Dominant font sizes** | `text-micro` (`10px`): **1,350** uses; `text-caption` (`11px`): **679** uses; `text-xs` (`12px`): **348** uses; `text-sm` (`14px`): **61** uses; `text-base` (`16px`): **38** uses. **80.7% of all text classes are 10–11 px.** | Body: `13–14px` (`15–16px` chat/reading); UI labels: `13–14px`; absolute metadata floor: `12px` (virtually zero `10px` text). | At 100% Windows scaling from normal chair distance (~60–70 cm), `10px` has an x-height of ~5 physical pixels — physically below the APCA readable floor, forcing posture lean-in. |
| **Monospace overuse** | `font-mono-tabular`: **758** uses vs `font-sans`: **64** uses (**12:1 monospace dominance**), often applied to whole panels, cards, headers, and descriptions. | Proportional sans-serif (`gg sans` / `Inter` / `Segoe UI Variable`) for ~95% of UI; monospace strictly reserved for numeric columns, codes, and callsigns. | Monospace destroys natural word-shape (bouma) scanning and renders thinner stems under Windows ClearType at small sizes, slowing scan speed ~20–25%. |
| **ALL-CAPS + wide tracking** | `uppercase`: **1,111** uses; `tracking-[...]`: **307** uses (including `<h2>` panel titles in `Panel.tsx` set to `11px` uppercase `tracking-[0.14em]`!). | Sentence case for headings, buttons, tabs, nav labels, and rows; uppercase restricted strictly to short 1–3 word category eyebrows. | ALL-CAPS flattens ascender/descender silhouettes; combined with `10–11px` monospace and wide tracking, labels splinter into individual letters instead of readable words. |
| **Near-black halation + dark crush** | `--relic-void: #090A0D` (`OKLCH L ≈ 14%`), `--relic-inset: #0B0D12` (`L ≈ 15%`), `--relic-panel: #101218` (`L ≈ 18%`), `--relic-elevated: #161922` (`L ≈ 21%`), paired with `--relic-text: #E6E8EE` (`L ≈ 93%`) and `--text-hint: #7E879E`. | Discord `#1E1F22` -> `#2B2D31` -> `#313338` (`L ≈ 24–32%`) + `#DBDEE1` (`L ≈ 90%`) + `#949BA4`; VS Code Dark Modern `#181818` -> `#1F1F1F` -> `#252526`. | Pitch-dark `#090A0D` with bright `#E6E8EE` triggers retinal **halation (blooming)** on thin strokes; meanwhile `#090A0D`, `#0B0D12`, and `#101218` sit in the compressed dark-crush zone of standard IPS panels (~3% lightness step), collapsing container hierarchy unless you squint at 1px hairlines. |

### Why Passing WCAG 2.1 (4.5:1) Still Hurt Your Eyes
Earlier plans (`Plan 36`, `Plan 55`, `Plan 65`) verified **WCAG 2.1** (`>= 4.5:1`), which is known in modern perception science to fail badly in dark mode:
- WCAG 2.1 treats light-on-dark and dark-on-light symmetrically and ignores **font size and stroke weight**.
- Exact APCA-W3 measurements on AI-Relic's current palette expose the problem starkly:
  - Current `--relic-text` (`#E6E8EE`) on `#101218`: **`Lc -92.3`** (high halation spike vs. Discord's calm `#DBDEE1` on `#313338` at **`Lc -80.5`**).
  - Current `--text-secondary` (`#8B93A7`) on `#101218`: **`Lc -43.5`** — **below APCA's `Lc 60` readable body floor by 16.5 points!**
  - Current `--text-hint` (`#7E879E`) on `#101218`: **`Lc -37.6`** — at `10px`, physically unreadable from normal chair distance.
  - Current `--text-disabled` (`#5A6275`) on `#101218`: **`Lc -20.8`** — virtually invisible on IPS monitors.
- **Decision:** Replace WCAG 2.1-only checks with **APCA-W3 (Accessible Perceptual Contrast Algorithm)** polarity-aware `Lc` floors combined with an **OKLCH binary-search solver** in `colorEngine.ts`.

---

## 2. Perceptual Contrast & Typography Standard (APCA-W3 Verified + OKLCH)

### A. Verified APCA-W3 `|Lc|` Contrast Floors (Light Text on Dark Surface)
| Text Role | Font Size (Default Comfort Scale) | Weight | Minimum APCA `|Lc|` | Verified Comfort Target |
|---|---|---|---|---|
| **Primary Body & Values** | `14px` (`0.875rem`) / `13.5px` dense tables | `400–500` | **`>= 75`** (sweet spot `80–86`, capped `<= 90` to avoid halation) | `#DCDFE6` on `#1E2128` (`Lc -84.4`, matching Discord's `-80.5` zone) |
| **Headings & KPI Readouts** | `16px–24px` (`1rem–1.5rem`) | `600` | **`>= 78`** | `#E6E9F0` on `#1E2128` (`Lc -90.5`) |
| **Secondary Descriptions & Labels** | `13px–14px` (`0.8125rem–0.875rem`) | `400–500` | **`>= 60`** (computed against `L2 Elevated` worst case!) | `#B8BFCB` on `#262A33` (`Lc -63.9`, **+20 Lc over old `#8B93A7`**) |
| **Metadata / Timestamps / Eyebrows** | **`12px` hard floor** (`0.75rem`) | `500` | **`>= 50`** (`>= 60` in High-Clarity mode) | `#A4ACB9` on `#262A33` (`Lc -53.1`, **+15.5 Lc over old `#7E879E`**) |
| **Interactive Accent Text & Links** | `13px–14px` | `500–600` | **`>= 62`** (solved dynamically via OKLCH `L` binary search!) | Blue `#6DBAFF` / Amber `#E8AD4A` / Emerald `#64CCA8` / Crimson `#FF8A97` |
| **Primary Action Button Ink on Fill** | `13px–14px` | `600` | **`>= 62`** (positive or negative polarity, auto-picked) | Auto-selects dark `#0B0E14` vs light `#F5F7FA` by higher `|Lc|` |
| **Disabled / Placeholder** | `13px` | `400` | **`>= 35`** (subordinate yet legible; up from old `-20.8`) | `#7D8596` on `#14171C` (`Lc -36.0`) |

### B. Ergonomic Optical Type Scale (Eliminating the 10px Floor)
| Token | Old Value | New Ergonomic Default (`scale = 1.0`) | Line Height | Font Channel Rule |
|---|---|---|---|---|
| `--text-micro` | `10px` (`0.625rem`) | **`12px` (`0.75rem`)** | `1.35` | Proportional sans (weight `500`); mono **only** for short tags/codes |
| `--text-caption` | `11px` (`0.6875rem`) | **`13px` (`0.8125rem`)** | `1.40` | Proportional sans default; `tabular-nums` for inline stats |
| `--text-body-sm` | `12px` (`0.75rem`) | **`13.5px` (`0.84375rem`)** | `1.45` | Proportional sans; table cells & dense rows |
| `--text-body` | `13px` (`0.8125rem`) | **`14px` (`0.875rem`)** | `1.50` | Proportional sans; primary reading & form copy |
| `--text-subhead` | `14px` (`0.875rem`) | **`16px` (`1rem`)** | `1.35` | Proportional sans semibold (`600`), sentence case |
| `--text-heading` | `16px` (`1rem`) | **`18px` (`1.125rem`)** | `1.30` | Proportional sans semibold (`600`), sentence case |
| `--text-kpi` | `22px` (`1.375rem`) | **`24px` (`1.5rem`)** | `1.15` | Sans or mono with `font-variant-numeric: tabular-nums` |

*All 7 tokens multiply cleanly by `--relic-font-scale` (`0.88` Compact Cockpit -> `1.00` Comfort Default -> `1.12` Relaxed -> `1.25` Large Reading), independent of Plan 30's WebView hardware zoom!*

### C. Windows ClearType, Optical Sizing & Shell Layout Guards (Pass 3)
1. **Default Sans Stack Upgrade:** Switch default `--relic-font-sans` to `"Segoe UI Variable Text", "Segoe UI", "Inter", system-ui, -apple-system, sans-serif` with `font-optical-sizing: auto; text-rendering: optimizeLegibility;` so Windows 11 ClearType renders fuller, steadier stems at `13–14px` (gracefully falling back to `"Segoe UI"` on Windows 10).
2. **Proportional Sans by Default; Monospace Strictly Scoped:** Reserve `font-mono-tabular` for numeric table cells, credits, tonnage, coordinates, Market IDs, carrier callsigns, UTC clocks, and approval IDs. Convert panel containers, descriptions, buttons, sub-tabs, and nav labels from `font-mono-tabular` to proportional sans + `tabular-nums` (`font-variant-numeric: tabular-nums` works on `Segoe UI Variable` without switching to monospace!).
3. **Shell Width & Overflow Guards for the +18–20% Scale Lift:**
   - **NavRail:** Widen expanded rail from `w-44` (`176px`) to `w-52` (`208px`, keeping `w-13` collapsed and `< 1024px` auto-collapse) so `13–14px` labels + active count pills (`Hauling`, `Missions`, `Squadron +1`) never truncate.
   - **TitleBar:** Lift standard height from `h-11` (`44px`) to `h-12` (`48px`, `h-10` compact) so the System Switcher, UTC clock, and Account pill breathe cleanly at `13px`.
   - **Dense Tables & `DISPLAY2` 150% Zoom:** Never compound `DISPLAY2` zoom with auto-boosted font scale (`--relic-font-scale` stays `1.0` unless user opts in); audit `HaulingTab`, `TradePage`, `MissionsPage`, `CommoditiesPage`, and `YtecTerritoryPanel` horizontal scroll containers at `1360x860` (`100%`) and `DISPLAY2` (`150%`) to guarantee zero horizontal page spill or clipped controls.

---

## 3. Two-Layer Color Architecture: Pure Monochrome Base + Additive Chromatic Layer

To satisfy Dylan's core design vision cleanly without becoming convoluted, color is split into two strictly orthogonal layers computed deterministically in `src/lib/appearance/colorEngine.ts`:

### Layer 0 — Achromatic Monochrome Luminance Ladder (`Chroma C ≈ 0`)
The entire app must first read effortlessly in **100% pure grayscale** (zero color required to distinguish canvas, panel, elevated card, inset input, border, hover state, or text hierarchy).

Four curated Layer 0 **Chassis Luminance Bases** (users choose the brightness envelope that matches their monitor & room lighting):
1. **`comfort-charcoal` (New Default — Discord / VS Code Ergonomic Zone):**
   - `L-1 Inset / Input`: `oklch(0.18 0.004 250)` (`#111317`)
   - `L0 Canvas`: `oklch(0.21 0.004 250)` (`#17191E`)
   - `L1 Panel`: `oklch(0.25 0.005 250)` (`#20232A`)
   - `L2 Elevated / Card`: `oklch(0.295 0.005 250)` (`#2A2E37`)
   - `L3 Hover / Selected`: `oklch(0.34 0.006 250)` (`#353A45`)
   - `Border Hairline`: `oklch(0.37 0.006 250)` (`#3E4451`), `Border Strong`: `oklch(0.47 0.008 250)` (`#586070`)
2. **`deep-cockpit` (Darker Low-Glare Flight Deck):** Shifted `-0.035` OKLCH L (`#111318` canvas -> `#181B22` panel -> `#21252E` card).
3. **`midnight-obsidian` (Legacy `#090A0D` OLED / Dark-Room Mode):** Preserves the original lore dark void for OLED users who want deep black.
4. **`high-clarity-slate` (Brighter Neutral Studio / Daylight Room):** Shifted `+0.035` OKLCH L (`#1E2127` canvas -> `#272B33` panel -> `#313640` card) with boosted `Lc >= 68` secondary ink.

### Layer 1 — Strictly Additive Chromatic, Tint & Gradient Overlay
Once Layer 0 establishes readability and elevation, **all color is applied additively on top** through a deterministic OKLCH solver (`colorEngine.ts`):
1. **Perceptually Solved Accent Tokens (`accentHex`):** Rather than fixing every hue to one hardcoded lightness (which fails for reds/blues because sRGB luminance weights red at `0.2126` vs green at `0.7152`), `colorEngine.ts` splits `accentHex` into **two solved tokens** using binary search over OKLCH `L` (with `C` capped `<= 0.16` to eliminate chromatic vibration):
   - **`--accent-hi` / accent text & icons:** Solved against `L2 Elevated` (worst-case brightest card surface) until **`|calcAPCA(accentText, L2)| >= 62`**.
   - **`--relic-action-bg` + `--relic-action-text`:** Solved so solid button fill stays recognizable to the user's chosen hue while auto-selecting dark `#0B0E14` vs. crisp white `#F5F7FA` button ink for **`|calcAPCA(actionInk, actionBg)| >= 62`**.
2. **Additive Surface Tint (`tintStrength`: `0%` to `18%`):** Adds chroma `C = tintStrength * 0.14` at the chosen tint hue onto Layer 0 surfaces in OKLCH space **while keeping OKLCH lightness `L` mathematically invariant (`L_out === L_mono`)**, then re-checks every surface/ink pair with APCA and adjusts ink `L` automatically if any tinted surface shifts `|Lc|` by more than `1.0`. At `0%`, the entire chassis is pure achromatic monochrome with colored accents only; at `6–12%`, panels gain calm atmosphere with zero elevation loss.
3. **Additive Gradient Layer (`gradientMode`: `none` | `top-bloom` | `horizon-sweep` | `panel-sheen` | `thermal-edge`):** Rendered as translucent overlay gradients (`alpha <= 0.10` on canvas, `<= 0.06` on panels, strictly behind text). Worst-case gradient peak color is composited over `L1`/`L2` inside the unit test suite to prove text `|Lc|` never drops below floors even at the brightest gradient pixel.
4. **Protected Semantic Status Channel:** `nominal` (info), `active` (in-progress/warning amber), `critical` (error/danger red), and `complete` (verified emerald) are also APCA-solved against `L2 Elevated` (`|Lc| >= 60` for status text, wash alpha `<= 0.14`) and checked by the Plan 85 Chromatic Separation Contract (`Delta-E OKLCH`).

---

## 4. Canonical UI Element Taxonomy (14 Archetypes)

Every screen in AI-Relic composes from 14 standardized element archetypes with locked typographic, spacing, and surface contracts:

| # | Archetype | Surface Layer | Typography Contract | Spacing / Target Contract | Primary Primitive |
|---|---|---|---|---|---|
| 1 | **Page Header** | Transparent over `L0` or subtle `L1` header band | Title `18px` (`--text-heading`, sans `600`, sentence case); subtitle `13px` secondary sans | `gap-3`, bottom divider `1px hairline`, right-aligned action cluster | `PageHeader` (new in `ui/`) |
| 2 | **KPI / Stat Card** | `L2 Elevated` + optional `2px` top status bar | Label `13px` sans `500` secondary (sentence case); Value `24px` `tabular-nums` `600`; Delta `12px` | `p-4`, min height `88px`, max 3 lines of info | `StatReadout` / `Card` |
| 3 | **Container Panel** | `L1 Panel` + `1px hairline` | Header title **`14px`–`15px` sans `600` (sentence case, NOT `11px` uppercase!)**; optional eyebrow `12px` muted | Header `px-4 py-3`, body `p-4` | `Panel` |
| 4 | **Inset / Nested Card** | `L-1 Inset` inside `L1 Panel` | Title `14px` sans `600`; body `13.5px` sans | `p-3`, `rounded-md` | `Card variant="inset"` |
| 5 | **Data Table** | `L1 Panel` shell, sticky `L2` header | Header `12px` sans `600` secondary (light tracking `0.04em`); cells **`13.5px` sans** for names, **`13.5px` mono `tabular-nums`** strictly for numbers/IDs | Row min height `38px` (`32px` compact), `px-3 py-2`, subtle hover `L3` | `DataTable` |
| 6 | **List / Feed Row** | `L-1` or `L1` divided list (`divide-hairline`) | Primary title `14px` sans `500–600`; metadata line `13px` secondary sans; numeric right column `tabular-nums` | Min height `44px`, `px-3.5 py-2.5`, clear hover & focus ring | `ListRow` (new in `ui/`) |
| 7 | **Magnitude Bar Row** | Proportional wash fill over `L1` | Left label `13.5px` sans `500`; right value `13.5px` `tabular-nums` | Min height `36px`, fill opacity capped at `<= 16%` so text APCA stays `>= 72` | `MagnitudeBarRow` |
| 8 | **Control Strip / Filter Bar** | `L1 Panel` or inline flex bar | Controls `13px` sans `500`; active toggle clear accent tint + border | `gap-2`, control height `32px`–`34px` | `ControlBar` (new in `ui/`) |
| 9 | **Tab Bar / Sub-Tab Strip** | Bottom hairline or pill rail on `L1` | `13px` sans `500–600` (sentence case, never wide-tracked ALL-CAPS) | Height `34px`, active bottom indicator `2px` accent | `TabBar` |
| 10 | **Button** | Solid accent (`Primary`), `L2` (`Secondary`), transparent (`Ghost`) | `13px` sans `500–600` (sentence case) | Min height `32px` (`28px` compact icon), icon-only buttons **must** carry `title` + `aria-label` | `Button`, `CopyNameButton` |
| 11 | **Badge / Status Pill** | `14%` semantic wash + `45%` semantic border | `12px` sans/mono `600`, max 2–3 words | `px-2 py-0.5`, single-line `whitespace-nowrap` | `Badge`, `QuietDeltaBadge` |
| 12 | **Form Input / Select / Textarea** | `L-1 Inset` + `1px border-strong` on hover, `2px accent` on focus | `14px` sans (`13.5px` compact), placeholder `Lc >= 38` | Min height `34px`, `px-3 py-1.5` | `TextInput`, `SelectInput`, `SearchInput` |
| 13 | **Drawer & Modal** | `L2 Elevated` over dimmed backdrop (`rgba(0,0,0,0.65)`) | Header `16px` sans `600`; body `14px` sans | Header `px-5 py-3.5`, body `p-5`, Escape closes | `Modal`, `CommsDrawer`, `SourcingDrawer` |
| 14 | **Empty State & Map HUD Overlay** | Empty: `L-1` dashed hairline; Map HUD: translucent `L1` (`92%` alpha) + subtle backdrop blur | Empty title `14px` `600` + 1-line guidance `13px`; Map HUD `12–13px` crisp `Lc >= 75` | Centered compact empty block (`py-8`), Map HUD edge-docked | `EmptyState` (new in `ui/`) |

---

## 5. Universal Human-Friendly Appearance Config (`appearance.json`)

### Goals
- Normal users **never touch JSON or CSS** — every option is a clear visual control in **Settings -> Appearance**.
- Power users and squadron leads get **one clean, self-documented JSON file** at `%APPDATA%\YTEC\AI-Relic\appearance.json` plus a drop-in `%APPDATA%\YTEC\AI-Relic\themes\*.relic-theme.json` folder (mirroring `soundpacks/`), making themes trivial to share on Discord without touching code.
- **Unbreakable Safety:** Every loaded or imported JSON file passes strict schema validation + `colorEngine.ts` APCA clamping. Malformed keys fall back to defaults with a friendly inline warning; low-contrast colors are auto-adjusted into safe OKLCH lightness bands before applying.

### Canonical `appearance.json` Schema (`schemaVersion: 1`)
```json
{
  "schemaVersion": 1,
  "profileName": "YTEC Comfort Monochrome",
  "base": {
    "chassis": "comfort-charcoal",
    "contrastBoost": "standard"
  },
  "chromaticLayer": {
    "accentHex": "#3B9EFF",
    "tintHueMode": "match-accent",
    "customTintHex": null,
    "tintStrength": 0.06,
    "gradientStyle": "top-bloom",
    "gradientIntensity": 0.45,
    "glowIntensity": 0.30,
    "scanlineOpacity": 0
  },
  "typography": {
    "fontPreset": "clean-humanist",
    "textScale": 1.0,
    "monoNumbersOnly": true,
    "uppercaseHeadings": false
  },
  "layout": {
    "density": "comfort",
    "hudFraming": "minimal",
    "motionMode": "system",
    "cursorStyle": "os"
  }
}
```

### Source-of-Truth Precedence, Zero-FOUC Boot & Lossless Migration (Pass 4)
To avoid split-brain between `localStorage` (`uiPrefs.ts`, `typeface.ts`, `displayProfiles`) and the new universal file:
1. **Canonical Ownership Split:**
   - `%APPDATA%\YTEC\AI-Relic\appearance.json` is the **single canonical source of truth** for portable visual appearance (`base`, `chromaticLayer`, `typography`, `layout.density`, `layout.hudFraming`, `layout.motionMode`, `layout.cursorStyle`).
   - Hardware-specific **per-monitor profiles** (Plan 30 `displayProfiles`: monitor ID, WebView zoom, compact table overrides) stay device-local in `localStorage` so sharing `appearance.json` between a desktop and a laptop never breaks monitor scaling.
2. **Zero-FOUC Boot Sequence:**
   - On every save, the frontend writes to disk via `save_appearance_config()` **and** updates a synchronous mirror `localStorage["airelic.appearance.cache.v1"]`.
   - Before React renders (`main.tsx`), AI-Relic synchronously applies `airelic.appearance.cache.v1` so there is **zero flash of old colors/sizes on launch**, then loads disk `appearance.json` asynchronously via Tauri IPC and reconciles if edited externally.
3. **One-Time Lossless Upgrade Migration:**
   - If `appearance.json` does not exist yet on first boot after upgrading from `v1.9.0`, AI-Relic reads legacy `uiPrefs` + `typeface` once, maps any saved legacy palette/experimental theme onto its equivalent `base` + `chromaticLayer` preset (preserving user choices while opting fresh installs cleanly into `Comfort Charcoal`), and writes `appearance.json`.
4. **Safe External Editing (Never Clobber User Drafts):**
   - If a user hand-edits `appearance.json` in VSCodium and introduces a JSON syntax error, `load_appearance_config()` returns `{ ok: false, error, line }` instead of overwriting their file. AI-Relic keeps the last valid cached config running and surfaces a clear inline repair banner + `"Reload Config"` button in **Settings -> Appearance**.
5. **Settings Search (`src/lib/config/registry.ts`) Integration:**
   - Index the new appearance controls (`chassis`, `textScale`, `tintStrength`, `gradientStyle`, `monoNumbersOnly`, `uppercaseHeadings`) in Plan 63's config registry so Settings search locates them immediately.

---

## 6. Architecture, Backend & IPC Surface

- **Rust Config File Storage (`src-tauri/src/appearance_config.rs` + `commands/telemetry.rs`):**
  - `load_appearance_config()` -> reads `%APPDATA%\YTEC\AI-Relic\appearance.json` (returns `None` on first boot so frontend migrates existing `localStorage` prefs cleanly once).
  - `save_appearance_config(config_json)` -> atomic temp-file + rename write to `appearance.json` (never corrupts on crash).
  - `list_custom_themes()` -> scans `%APPDATA%\YTEC\AI-Relic\themes\*.json` (bounded to 64 files, max 64 KB each, path-traversal safe).
  - `open_appearance_folder()` -> opens `%APPDATA%\YTEC\AI-Relic\` (or `themes\`) in Windows Explorer, matching `open_sound_packs_folder()`.
- **Frontend Color & Config Engine (`src/lib/appearance/`):**
  - `apca.ts` — pure TypeScript APCA-W3 `calcAPCA(fgHex, bgHex)` implementation (zero dependencies, ~65 lines, verified against official APCA reference test vectors).
  - `oklch.ts` — pure sRGB <-> linear RGB <-> OKLab <-> OKLCH conversion + gamut clipping (~90 lines).
  - `colorEngine.ts` — takes `AppearanceConfig` -> builds Layer 0 pure monochrome ladder -> composites Layer 1 additive tint + OKLCH-normalized accents + gradient CSS variables -> verifies every token pair against APCA `Lc` floors -> outputs concrete `#RRGGBB` + CSS variable map!
  - `appearanceConfig.ts` — `schemaVersion: 1` parser, validator, legacy `uiPrefs`/`typeface` one-time migrator, built-in curated presets (including migrated legacy themes like `Elite Amber HUD`, `Deep-Space High Contrast`, `Obsidian Glass`, `Astral Observatory`, `Zaonce Exchange`), and `.relic-theme.json` Import/Export helpers.
- **Settings UI (`src/components/settings/UiCustomizationPanel.tsx`):**
  - Reorganized into 4 calm, scannable sections with a **live interactive Element Preview Card** (showing a real KPI card, Data Table row, Button, Badge, Input, and paragraph right inside Settings so you immediately feel readability at chair distance!):
    1. **Reading Comfort & Typography:** Text Size Scale (`85%`–`125%`), Density (`Compact` / `Comfort` / `Relaxed`), Typeface, Sentence-Case vs Cockpit Caps.
    2. **Monochrome Base Chassis:** 4 visual cards (`Comfort Charcoal`, `Deep Cockpit`, `Midnight Obsidian`, `High-Clarity Slate`) + Contrast Boost.
    3. **Additive Color & Gradients:** Accent Swatches + Custom Color (with live APCA `Lc` readout!), Surface Tint slider (`0%` Pure Monochrome -> `18%`), Gradient Overlay style & intensity, HUD Framing & Glow.
    4. **Universal Config File & Shareable Themes:** Built-in & custom `%APPDATA%\themes\` gallery, `Import Theme`, `Export Theme`, `Open Config Folder`, `Reset to Comfort Default`.

---

## 7. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M91.1 — APCA + OKLCH Monochrome/Additive Color Engine** | Implement `src/lib/appearance/{apca,oklch,colorEngine}.ts` and wire `Comfort Charcoal` default + 4 monochrome bases + additive tint/gradient layering into `tokens.css`. | Vitest suite verifies APCA reference vectors, `Lc >= 75` primary, `Lc >= 60` secondary, `Lc >= 52` meta across all 4 bases x `0%..18%` tint x all accents, and `L_out === L_mono` luminance lock. |
| **M91.2 — Optical Typography Lift & Anti-Fatigue Sweep (Immediate Eye Relief)** | Raise `tokens.css` type scale (`12px` floor, `13px` caption, `13.5–14px` body, `--relic-font-scale`), upgrade `Panel.tsx` / `DataTable.tsx` / `Button.tsx` / `TabBar.tsx` / `Badge.tsx` to sentence-case proportional sans, and remove gratuitous `font-mono-tabular` + `uppercase` on non-numeric prose across top pages (`Dashboard`, `Hauling`, `Planning`, `Missions`, `Trade`, `Squadron`, `Roster`, `Settings`, `NavRail`, `TitleBar`). | Zero regressions on `DISPLAY2` `150%` zoom or `1360x860` desktop (`tsc --noEmit`, `vitest run`, visual screenshot audit checking zero clipped labels or broken tables). |
| **M91.3 — 14-Archetype Element Standard & Primitives** | Add `PageHeader`, `ListRow`, `ControlBar`, and `EmptyState` primitives in `src/components/ui/`, document the 14-archetype contract in `docs/UI_DESIGN_STANDARD.md`, and enforce zero hardcoded hex / arbitrary `text-[Npx]` via `uiPrimitives.test.tsx`. | All 14 archetypes exported, tested in `uiPrimitives.test.tsx`, and adopted on primary workspaces without visual drift. |
| **M91.4 — Universal `appearance.json` Config & Shareable `.relic-theme.json` Packs** | Add Rust `appearance_config.rs` IPC (`load`/`save`/`list_custom_themes`/`open_appearance_folder`), one-time migration from legacy `localStorage` keys (`uiPrefs`, `typeface`), and upgraded 4-section `UiCustomizationPanel.tsx` with live Element Preview + Import/Export/Reset. | Rust unit tests verify atomic write, path-traversal guard, malformed JSON fallback; Vitest verifies legacy migration, APCA clamping of hostile custom themes, and zero broken `configRegistry.test.ts` entries. |
| **M91.5 — Visual Chair-Distance Verification & Legacy Theme Compatibility** | Map existing signature/experimental themes onto Layer 0 + Layer 1 configs, update `cockpitTheme.test.ts` to enforce both APCA `Lc` and Chromatic Separation Contract, and run a live before/after screenshot check across 10 core pages at `100%` desktop and `150%` tablet zoom. | Full `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and visual confirmation that every page reads effortlessly without leaning in. |

---

## 8. Risks, Edge Cases & Compatibility Safeguards (Passes 5 & 6)

1. **Monotonic Font Scale Inversion (`text-xs` vs `text-micro`/`text-caption`):** AI-Relic has `348` uses of Tailwind's built-in `text-xs` (`12px`) alongside `1,350` `text-micro` and `679` `text-caption`. If only custom tokens scale, `text-caption` (`13px`) becomes larger than `text-xs` (`12px`). **Mitigation:** Override Tailwind v4 `@theme inline` `--text-xs: calc(0.8125rem * var(--relic-font-scale, 1))` (`13px`) and `--text-sm: calc(0.875rem * var(--relic-font-scale, 1))` (`14px`) alongside `--text-micro..--text-kpi` so the entire type ladder stays strictly monotonic (`12 <= 13 <= 13.5 <= 14 < 16 < 18 < 24`).
2. **WebGL Space Scenes Washed Out by Comfort Charcoal:** Lifting the UI chassis to `#17191E` / `#20232A` must never lighten starfield backdrops in `GalacticMapView`, `Cartographic3DView`, `PlanetaryMapView`, or `Orrery2DView`. **Mitigation:** Introduce a dedicated `--map-space-bg: #07090E` token for Three.js/SVG deep-space canvases while floating HUD overlays over maps use translucent `L1` (`rgba(32, 35, 42, 0.90)`) with `Lc >= 80` text.
3. **Existing `cockpitTheme.test.ts` Legacy Hex Assertions:** `cockpitTheme.test.ts` currently asserts exact `#090A0D` / `#101218` `:root` hex strings and parses only `#RRGGBB` values (not CSS `color-mix()`). **Mitigation:** Because `colorEngine.ts` computes exact APCA-verified `#RRGGBB` tokens in pure TypeScript (and maps all 15 legacy palettes/experimental themes onto Layer 0 + Layer 1 presets, including `midnight-obsidian` for the legacy `#090A0D` look), both static CSS defaults and runtime-generated configs remain 100% testable in Vitest Node without a headless browser, while `cockpitTheme.test.ts` upgrades cleanly from WCAG 2.1-only checks to APCA-W3 `Lc` + Chromatic Separation checks in `M91.5`.
4. **OS Accessibility Overrides (`prefers-contrast: more`, `prefers-reduced-transparency`, `prefers-reduced-motion`):** Must automatically clamp `gradientIntensity = 0`, `glowIntensity = 0`, `scanlineOpacity = 0`, disable `backdrop-filter`, and force `contrastBoost = "high"` (`Lc >= 85` primary, `Lc >= 70` secondary, `Lc >= 60` meta).
5. **Avoid Big-Bang Churn — Two-Wave Delivery:** Ship **Wave 1 (`M91.1 + M91.2`)** first as a focused, high-impact ergonomic upgrade (instant chair-distance eye relief via `Comfort Charcoal` + monotonic `12/13/14px` scale + `"Segoe UI Variable Text"` + `NavRail w-52` + sentence-case `Panel`/`DataTable`/`Button`/`TabBar`) and verify it live on desktop & laptop before executing **Wave 2 (`M91.3 + M91.4 + M91.5`)** (14-archetype primitives, `appearance.json` file engine, Theme Studio, and legacy theme consolidation).

---

## 9. Six-Pass Plan Refinement Log

- **Pass 1 (Forensic Diagnosis & Perceptual Science Baseline):** Quantified all 126 UI components (`1,350` `text-micro`, `679` `text-caption`, `758` `font-mono-tabular`, `1,111` `uppercase`, `#090A0D` halation), established APCA + OKLCH benchmarks against Discord / VS Code / Linear, framed the Layer 0 Monochrome + Layer 1 Additive Chromatic architecture, defined 14 UI element archetypes, and drafted `%APPDATA%\YTEC\AI-Relic\appearance.json`.
- **Pass 2 (APCA-W3 & OKLCH Mathematical Stress-Test):** Computed exact APCA-W3 `Lc` values via Node for existing tokens (`#8B93A7` secondary = `-43.5`, `#7E879E` hint = `-37.6`, `#5A6275` disabled = `-20.8`, `#E6E8EE` primary = `-92.3` vs Discord `-80.5`). Caught a real flaw in fixed-`L` accents (crimson `#F46877` only reached `Lc -44.1` vs amber `-61.6`), and upgraded Layer 1 to a two-token **OKLCH `L` binary-search APCA solver** evaluated against worst-case `L2 Elevated` + brightest gradient pixel.
- **Pass 3 (Shell Overflow, ClearType Optical Sizing & Numeric-Only Mono Pass):** Audited fixed shell bounds (`NavRail.tsx:501` `w-44` = `176px`, `TitleBar.tsx:219` `h-11` = `44px`) and caught truncation risks under the `10->12px` / `11->13px` lift. Specified widening `NavRail` (`w-52`), lifting `TitleBar` (`h-12`), switching default sans to `"Segoe UI Variable Text"` with `font-optical-sizing: auto`, decoupling `tabular-nums` from monospace so inline numbers align cleanly inside proportional sans, and preventing double-scaling on `DISPLAY2` `150%` zoom.
- **Pass 4 (Universal Config Source-of-Truth & Zero-FOUC Boot Pass):** Audited all 4 existing preference stores (`uiPrefs`, `typeface`, `displayProfiles`, `config/registry.ts`) to prevent `localStorage` vs `appearance.json` split-brain. Locked canonical ownership (`appearance.json` portable visuals vs device-local `displayProfiles`), added a synchronous `airelic.appearance.cache.v1` zero-FOUC boot mirror, defined one-time lossless migration from `v1.9.0`, and protected hand-edited broken JSON drafts from being overwritten.
- **Pass 5 (Tailwind v4 `@theme inline`, Legacy Theme Consolidation & Test Compatibility Pass):** Audited `tokens.css` (1,307 lines) and `cockpitTheme.test.ts` (606 lines). Confirmed `colorEngine.ts` computing concrete APCA-verified `#RRGGBB` values in pure TypeScript avoids CSS `color-mix()` test-harness opacity, enables all 15 legacy palettes/experimental themes to unify cleanly as 15-line `AppearanceConfig` presets, and keeps WebGL canvas colors accessible to Three.js/SVG.
- **Pass 6 (Adversarial Critique & Two-Wave Rollout Cutlist):** Caught the `text-xs` (`348` uses) vs `text-caption` scale-inversion hazard and locked monotonic `@theme inline` overrides (`--text-xs: 13px`, `--text-sm: 14px`); isolated `--map-space-bg: #07090E` so WebGL space views never wash out; enforced OS `prefers-contrast` / `prefers-reduced-transparency` overrides; and split delivery into **Wave 1 (immediate chair-distance eye relief)** followed by **Wave 2 (14-archetype standardization + `appearance.json` Theme Studio)**.

---

## 10. Open Decisions Before Implementation

1. **Default Launch Look for Existing Users:** When upgrading from `v1.9.0`, should existing users automatically adopt the new **`Comfort Charcoal` + `12/13/14px` ergonomic default** (with `Midnight Obsidian` 1 click away in Settings -> Appearance), or stay locked on `#090A0D` until they opt in? *(Recommended: opt everyone into `Comfort Charcoal` + ergonomic typography by default so squadron members get comfortable reading on Day 1, while preserving their chosen accent color and keeping `Midnight Obsidian` one click away.)*
2. **Scope of `appearance.json`:** Keep `appearance.json` focused strictly on visual appearance & shareable themes (so squadron members can safely swap `.relic-theme.json` files on Discord without leaking personal paths or keybinds), or also include non-secret behavior settings like keybinds and soundpack selection in a separate `preferences.json`? *(Recommended: keep `appearance.json` purely visual and shareable.)*

---

> **Detailed Follow-Up Prompt (For Execution Session — After Dylan Approves the 6-Pass Plan):**
> Read `AGENTS.md` and `plans/backlog/91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config.md` in full. Implement M91.1 through M91.5 in order, verifying each milestone with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`. Never break `DISPLAY2` proportional zoom, Plan 74 semantic token audits, or Local-Only Mode.
