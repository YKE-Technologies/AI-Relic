---
id: "30"
title: "Per-Display Viewport & Proportional Zoom: Monitor Detection, True WebView Zoom up to 200%, Table Column Ergonomics & Compact Profiles"
status: review
target_version: "v1.5.3"
priority: p1
ai_connectivity: low
identity: Grok
depends_on: []
shipped_modules:
  - src-tauri/src/display.rs
  - src-tauri/src/lib.rs
  - src-tauri/src/commands.rs
  - src/lib/types.ts
  - src/lib/ipc.ts
  - src/lib/uiPrefs.ts
  - src/lib/__tests__/displayProfiles.test.ts
  - src/store/appStore.ts
  - src/App.tsx
  - src/styles/tokens.css
  - src/components/shell/TitleBar.tsx
  - src/components/shell/NavRail.tsx
  - src/components/settings/UiCustomizationPanel.tsx
  - src/components/construction/HaulingTab.tsx
  - src/components/construction/CommodityCodexTab.tsx
tags: [plan, grok, shell, ui, multi-display, accessibility, zoom, tables]
updated: 2026-12-27
---

# Plan 30: Per-Display Viewport & Proportional Zoom — Monitor Detection, True WebView Zoom up to 200%, Table Column Ergonomics & Compact Profiles

> **Status:** In Review (`v1.5.3`, implemented 2026-12-27; verified with `cargo clippy --all-targets -- -D warnings` 0 warnings, `52/52` Rust tests, `67/67` Vitest tests, `tsc && vite build` green; awaiting Grok `plans/review/30-review.md`)
> **Identity:** Grok
> **Depends on:** None (independent of the Nadir track; audit tracks Plans 23 & 24 are done)
> **Recommended first Antigravity pass — Pass 1 (Tablet First-Aid):** `M30.2` true proportional zoom + `M30.4` proportional table chasm & hide-completed, shipped before full multi-monitor persistence (`M30.1`, `M30.3`, `M30.5`, `M30.6`).
> **Goal:** Make AI-Relic aware of which monitor its window is on, and automatically apply a saved per-display profile whose headline is **true proportional zoom** (Tauri v2 `webview.set_zoom`, `0.75`–`2.00`) so the whole UI — including every hardcoded `text-[...px]` size — scales up cleanly on the small secondary drawing tablet monitor, together with **proportional table column layout** that removes the dead horizontal gap between `COMMODITY` and `DELIVERED` in full-width manifest tables such as Construction > Hauling. Per-display layout density, TitleBar density, and optional NavRail collapse remain as supporting profile options.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Raised by Dylan on a voice call (2026-12-27) while in-game. A small drawing tablet monitor sits under the main primary monitor. The tablet "displays stuff" remarkably smaller than the primary, so the AI-Relic viewport changes appearance when the window is moved onto it. Dylan wants the app to take into account which display it is on. Nadir is parked; the app shell and UI come first.
- **Priority shift (Dylan, same call, after looking at the live app on the tablet):** The left NavRail can already be minimized by hand, so it is not the real problem. The real problems are (a) the zoom level — he wants the scale increased while keeping proportions, "small be better" meaning the content should read larger and tighter rather than stretched — and (b) the gaps: the gap between the commodity name and its tag and the `DELIVERED` column is enormous because the list is forced to fit the full page width, when the scale could be increased while retaining proportion.
- **Live observation (`\\.\DISPLAY2`, AI-Relic maximized on the drawing tablet at 125% zoom, Construction > Hauling):** The zoom control is already at its maximum. Completed 0 t rows (e.g. Copper, Ceramic Composites, Liquid Oxygen) take up almost half the table height and push active rows such as Foods below the bottom edge. The `COMMODITY` column is separated from `DELIVERED` by a very wide empty band while the row text itself stays tiny.
- **Hardware observation:** Both `\\.\DISPLAY1` (primary) and `\\.\DISPLAY2` (secondary drawing tablet) report `1920x1080`. Because the pixel counts match, the difference comes from physical panel size (pixel density) and/or Windows per-monitor DPI scaling, neither of which the app reads today.
- **Current Gap:** AI-Relic has no monitor or display awareness, and its zoom is both capped and incomplete.
  1. **Fixed window geometry.** `src-tauri/tauri.conf.json` hardcodes `width: 1360`, `height: 860`, `minWidth: 800`, `minHeight: 540` (`decorations: false`, frameless `TitleBar`). Nothing re-evaluates size or bounds when the window changes monitors.
  2. **No monitor queries.** `src-tauri/src/lib.rs` has no `on_window_event` handling for `Moved`, `ScaleFactorChanged`, or `Resized`, and nothing calls `current_monitor()`. The frontend capability file (`src-tauri/capabilities/default.json`) only grants window minimize/maximize/close/drag/is-maximized, so monitor detection belongs in Rust and should be emitted to the frontend.
  3. **Scale is global, not per display, and hard-capped at 125%.** `uiScale` in `src/store/appStore.ts` (persisted as `relic.ui.scale`, clamped `0.75`–`1.25` in `setUiScale` at line 430, stepped through `[0.75, 0.85, 0.9, 1, 1.1, 1.25]` by `stepUiScale` at line 440) is one value for every monitor. The TitleBar zoom-in button is disabled at `uiScale >= 1.25` (`src/components/shell/TitleBar.tsx:692`), so on the drawing tablet Dylan is already maxed out with no way to go larger.
  4. **Zoom is `rem`-only and does not scale proportionally.** `src/App.tsx:158` implements `uiScale` as `document.documentElement.style.fontSize = `${(16 * uiScale).toFixed(2)}px``. Changing the root font size only scales values expressed in `rem` (Tailwind's default `text-xs`, `text-sm`, spacing, etc.). `src/components/construction/HaulingTab.tsx` alone contains **58** hardcoded `text-[...px]` classes (`text-[9px]`, `text-[10px]`, `text-[11px]`, `text-[12px]`), and other views use the same `text-[10px]` / `text-[11px]` / `text-[12px]` pattern; pixel values ignore the root font size entirely. So raising zoom to 125% enlarges some text and spacing but leaves most table text and labels at their original pixel size — the UI does not scale up as one proportional whole, and the stretched full-width layout stays stretched.
  5. **Full-width tables create a dead horizontal gap.** In `HaulingTab.tsx` the depot manifest table (`line 1108`, `<table className="w-full ... text-[11px]">`) and the rollup table (`line 645`) stretch across the whole viewport. Every numeric column has a fixed width (`DELIVERED` `w-28`, `REMAINING` / `IN SHIP` / `ON CARRIERS` / `NET DEFICIT` `w-24`, `CLAIMED` `w-20`, `ACTIONS` `w-36`), but the `COMMODITY` column has no width, so under automatic table layout it absorbs all leftover horizontal space. The commodity name and its badge sit at the far left while `DELIVERED` and the other numbers are pushed to the far right, leaving a massive empty chasm between them.
  6. **Completed rows crowd out active rows on small displays.** Rows whose remaining amount is 0 t stay in the manifest at full row height, so on the tablet they consume a large share of the visible table and push still-needed commodities off-screen. There is no "hide completed" filter for commodity rows.
  7. **NavRail collapse is global and width-based only (secondary).** `navCollapsed` (`relic.ui.navCollapsed`, `toggleNavCollapsed`) is a single preference. `NavRail.tsx` adds a local `compactViewport` flag that forces collapse when `window.innerWidth < 1024`. Because both displays report the same resolution, this breakpoint treats them identically. Dylan can already collapse the rail manually, so per-display collapse is an optional convenience, not a headline fix.
  8. **Customization ignores displays.** `UiCustomizationPanel.tsx` and `AccountUiPrefs` in `src/lib/uiPrefs.ts` only cover `palette` and `hiddenWorkspaces` (localStorage key `ai-relic:ui-prefs:v1:<userId>`).
- **Non-Goals:** Any Nadir / AI Core change (Plans 25–29 stay parked); multi-window or pop-out workspaces; changing map rendering, `f64` orbital math, or the Floating Origin; redesigning individual workspace pages beyond density tokens and table column sizing.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] Display profiles are local-only UI preferences; no new network calls, and existing `uiScale` / `navCollapsed` preferences keep working as the fallback defaults
- [ ] Switching to WebView zoom never double-scales with the old root `font-size` mechanism, and a saved `relic.ui.scale` value carries over as the starting zoom

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** No schema change. Profiles live in `localStorage` next to the existing UI prefs.
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`) & window events (`src-tauri/src/lib.rs`):**
  - Add a `DisplayInfo` payload: `{ fingerprint, name, isPrimary, physicalWidth, physicalHeight, positionX, positionY, scaleFactor, workAreaWidth, workAreaHeight }`, built from `window.current_monitor()` (`Monitor::name()`, `size()`, `position()`, `scale_factor()`, `work_area()`) plus `window.primary_monitor()` to flag the primary.
  - **Fingerprint:** monitor name (e.g. `\\.\DISPLAY2`) plus physical resolution and scale factor, so a profile survives restarts but does not silently apply to a different panel that later takes the same `DISPLAYn` slot. Keep a name-only fallback match.
  - Add `get_current_display() -> DisplayInfo` and `list_displays() -> Vec<DisplayInfo>` (`window.available_monitors()`) for the settings panel.
  - In `setup`, register `on_window_event` on the main window; on `Moved`, `ScaleFactorChanged`, and `Resized`, recompute the current display and, only when the fingerprint changes (debounce rapid `Moved` events while dragging), `emit` a `display://changed` event with `DisplayInfo`. Emit once after startup so the initial display is known.
  - **Proportional zoom command:** add `set_ui_zoom(scale: f64)` that clamps to `0.75`–`2.00` and calls Tauri v2 `webview.set_zoom(scale)` on the main webview (Rust side, so no extra frontend capability is required). WebView zoom scales the entire rendered page — px, rem, borders, icons, spacing — exactly like browser zoom, which is the proportional scaling Dylan asked for.
  - Optional: `set_window_min_size(width, height)` to relax `minWidth`/`minHeight` on small logical work areas, and a safe-bounds clamp (`set_size` / `set_position`) so a window sized for the primary is not left partly off-screen or larger than the tablet work area.
- **True proportional WebView zoom (replaces the root `font-size` approach):**
  - **Why the current approach fails:** `src/App.tsx:158` sets `document.documentElement.style.fontSize = (16 * uiScale)px`. That only rescales `rem`-based values. Hardcoded `text-[...px]` classes — 58 in `HaulingTab.tsx` alone, plus `text-[10px]` / `text-[11px]` / `text-[12px]` across other views — stay fixed, so the UI scales unevenly and never gets proportionally larger. The 125% ceiling (`TitleBar.tsx:692`, `appStore.ts` clamp and step list) compounds this on the tablet.
  - **Replacement:** stop writing the root `font-size` for zoom (leave it at the browser default `16px`) and apply the effective zoom through `set_ui_zoom` → `webview.set_zoom`. Every element, including px-sized text, then scales together and keeps its proportions.
  - **Range and steps:** raise the cap from `1.25` to `2.00`; allow `0.75` to `2.00`, e.g. steps `[0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2]` (10–15% increments). Update the clamp in `setUiScale` / per-display zoom setter and the step list in `stepUiScale`.
  - **Controls stay in sync:** the TitleBar zoom-out / percentage / zoom-in buttons (`TitleBar.tsx` lines 670–692) drive the active display's zoom, the zoom-in button is disabled only at `>= 2.00`, the percentage label shows the effective zoom, and clicking the percentage resets to 100%. `Ctrl+-` / `Ctrl+=` / `Ctrl+0` in `App.tsx` use the same steps and range.
  - **Migration:** on first run after the change, seed the zoom from the existing `relic.ui.scale` value so Dylan's current 125% is preserved until he raises it.
  - **Follow-up (optional, not required for proportional zoom):** once WebView zoom is in place, hardcoded px text sizes are no longer a blocker; converting them to `rem` can be a later cleanup for consistency only.
- **Per-display profiles (`src/lib/uiPrefs.ts`):**
  - Add `DisplayProfile { zoom: number; density: "standard" | "compact" | "tablet-hud"; tableLayout: "auto" | "proportional" | "full"; hideCompletedRows: boolean; navRail: "auto" | "expanded" | "collapsed"; compactTitleBar: boolean }` and `displayProfiles: Record<string, DisplayProfile>` keyed by fingerprint, stored in a machine-level key (displays belong to the PC, not the account) with a version suffix, e.g. `ai-relic:display-profiles:v1`. Validate and clamp `zoom` to `0.75`–`2.00` on load like `loadAccountUiPrefs` does.
  - Add `loadDisplayProfiles`, `saveDisplayProfile`, `resetDisplayProfile(fingerprint)`, and reuse the existing listener pattern (`subscribeAccountUiPrefs`) or a sibling subscription so the shell reacts live.
  - **Defaults:** primary display inherits today's behavior (`zoom` = current `uiScale`, `standard` density, `tableLayout: "auto"`, `navRail: "auto"`). A non-primary display with no saved profile gets a suggested default that favors readability (e.g. a larger zoom such as `1.5`, `compact` density, `tableLayout: "proportional"`) that the user can override; never overwrite an existing saved profile. NavRail collapse is not forced by the suggested default, since Dylan already collapses it manually when he wants to.
- **Display state (`src/store/appStore.ts`):** Track `currentDisplay: DisplayInfo | null` and the resolved `activeDisplayProfile`. Resolve effective zoom as the per-display `zoom` when set, otherwise the global `uiScale`. `Ctrl+-` / `Ctrl+=` / `Ctrl+0` and the TitleBar zoom buttons adjust the current display's zoom while a per-display profile is active, and fall back to the global zoom otherwise.
- **UI Surfaces:**
  - `src/App.tsx`: on mount call `get_current_display`, subscribe to `display://changed`, and apply the active profile: effective zoom via `set_ui_zoom` (Tauri `webview.set_zoom`) instead of the root `font-size` at line 158, and `data-density="standard|compact|tablet-hud"`, `data-table-layout`, and `data-display-profile` attributes on `document.documentElement`.
  - Density tokens (CSS in the existing stylesheet, e.g. `src/styles/tokens.css`): `compact` / `tablet-hud` reduce panel padding, card gaps, and table row height, and slightly tighten text sizes, without changing layout structure. Density complements zoom; it does not replace it.
  - `src/components/shell/NavRail.tsx` (optional convenience): resolve collapse from the active profile's `navRail` (`collapsed` forces icon-only `w-13`, `expanded` keeps `w-44` unless the user toggles, `auto` keeps the existing `navCollapsedPref || compactViewport` rule). Optional temporary hover/click expand (flyout overlay) while collapsed. The existing collapse button (`toggleNavCollapsed`) may write to the current display's profile when per-display profiles are enabled. This is secondary to zoom and table layout.
  - `src/components/shell/TitleBar.tsx`: zoom controls use the new `0.75`–`2.00` range and show the effective per-display zoom. Optional compact mode reduces the `h-11` header height and hides or condenses secondary controls (keep window controls, zoom controls, drag region, and the Managed System Switcher reachable).
  - `src/components/settings/UiCustomizationPanel.tsx`: new "Display & Viewport" section showing the current display (name, primary/secondary, resolution, scale factor), controls for zoom (`0.75`–`2.00`), density preset, table layout, "Hide completed (0 t)" rows, optional NavRail mode, and compact TitleBar for the current display, a list of known displays with saved profiles, and "Reset this display" / "Reset all displays" actions.

### 3a. Proportional Table & Content Width Ergonomics

- **Problem:** On `HaulingTab.tsx`, the depot manifest table (line 1108) and rollup table (line 645) are `w-full` with an unbounded `COMMODITY` column, while every other column has a fixed width. The commodity column soaks up all spare width, producing the enormous empty gap between the commodity name/badge and `DELIVERED` (or `SITES` / `REMAINING` in the rollup). Combined with the broken px-ignoring zoom, the text stays small while the layout is stretched.
- **Deliverable — column sizing:** Stop letting `COMMODITY` absorb leftover width. Options, in order of preference:
  1. Give `COMMODITY` a capped, content-proportional width (e.g. `w-[28%]` / `max-w-[...]` with truncation + tooltip for long names) and distribute remaining width evenly across the numeric columns, so name and numbers sit close together and the row reads as one unit.
  2. Or use `table-layout: fixed` with a `<colgroup>` that assigns proportional widths to every column.
  3. Or place the table in a readable max-width container (e.g. centered or left-aligned `max-w-[1100px]`) instead of stretching edge to edge, keeping numeric columns adjacent to the commodity column.
- **Deliverable — balanced distribution with zoom:** Because WebView zoom reduces the effective CSS viewport width (at 175–200% a 1920 px wide window behaves like roughly 1100–960 CSS px), column sizing must stay balanced at high zoom: numeric columns keep `whitespace-nowrap`, and horizontal scrolling (`overflow-x-auto`) is the fallback only when columns genuinely cannot fit.
- **Deliverable — layout mode:** `tableLayout: "auto"` uses proportional columns when the effective CSS width is below a threshold (e.g. under ~1400 CSS px or zoom above 125%), `"proportional"` always uses the tightened layout, `"full"` keeps today's edge-to-edge behavior.
- **Deliverable — hide completed rows:** Add an optional "Hide completed (0 t)" toggle on the Hauling manifest (persisted, and settable per display via `hideCompletedRows`) so rows with 0 t remaining (e.g. Copper, Ceramic Composites, Liquid Oxygen) can be hidden and active rows such as Foods stay visible without scrolling on the tablet. Completed rows remain reachable by turning the toggle off.
- **Scope of similar tables:** Apply the same column-sizing treatment to other full-width manifest tables with the same pattern (e.g. the Hauling rollup table, Commodities, and Carrier Staging manifests) where an unbounded first column creates the same dead gap.
- **Acceptance:** On `DISPLAY2` at the tablet's saved zoom, the gap between a commodity name/badge and `DELIVERED` is no wider than a normal column gutter, text is proportionally larger, and with "Hide completed (0 t)" on, active commodities are visible without scrolling past completed rows.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M30.1** | Rust monitor detection: `DisplayInfo`, fingerprint, `get_current_display`, `list_displays`, `display://changed` on `Moved` / `ScaleFactorChanged` / `Resized` | Rust unit test for fingerprint construction and change detection (same monitor moved within itself emits nothing; crossing to the other monitor emits once). Manual dev check: event payload names `DISPLAY1` vs `DISPLAY2` with correct scale factor. |
| **M30.2** | True proportional zoom: `set_ui_zoom` → `webview.set_zoom`, range `0.75`–`2.00`, new step list, TitleBar and `Ctrl+-` / `Ctrl+=` / `Ctrl+0` sync, migration from `relic.ui.scale`; remove root `font-size` zoom in `App.tsx:158` | Vitest: clamp accepts `2.00` and rejects above it, stepping from `1.25` reaches `1.4`, `1.5`, `1.75`, `2`; saved 125% carries over. Manual dev check: at 150–200% the `text-[10px]` / `text-[11px]` table text in `HaulingTab.tsx` grows in proportion with the rest of the UI; TitleBar zoom-in stays enabled past 125% and disables only at 200%. |
| **M30.3** | Per-display profile storage in `uiPrefs.ts` and store resolution of effective zoom / density / table layout / hide-completed / NavRail mode | Vitest: load/save/reset round-trip, invalid or out-of-range stored zoom falls back or clamps to `0.75`–`2.00`, unknown display gets the suggested default, existing `relic.ui.scale` and `relic.ui.navCollapsed` still honored when no profile exists. |
| **M30.4** | Proportional table & content width ergonomics (section 3a): capped/proportional `COMMODITY` column or max-width container in `HaulingTab.tsx` depot and rollup tables and similar manifests; "Hide completed (0 t)" toggle | Manual dev check on `DISPLAY2`: no large empty gap between commodity name/badge and `DELIVERED`; columns stay balanced at 150–200% zoom; toggle hides 0 t rows and brings active rows into view. Vitest for the hide-completed filter if it is extracted as a helper. |
| **M30.5** | Apply profile in `App.tsx`; density tokens; optional `NavRail` per-display collapse; TitleBar zoom controls and optional compact `TitleBar`; "Display & Viewport" section in `UiCustomizationPanel.tsx`; optional min-size relaxation and safe-bounds clamp | Manual dev check: panel shows the current display, resolution, and scale factor; zoom up to 200% applies immediately to that display only; compact density tightens padding, card spacing, and row height; resets restore defaults. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |
| **M30.6** | End-to-end multi-display behavior | Drag AI-Relic from the primary monitor (`DISPLAY1`) to the secondary drawing tablet (`DISPLAY2`): the tablet profile (its saved zoom up to 200%, proportional table layout, compact density, optional collapsed NavRail / compact TitleBar) applies smoothly without flicker or reload. Drag back: the primary desktop profile and zoom are restored. Restart the app on each display: the saved profile for that display is applied on launch. A window straddling both displays follows the monitor holding most of the window and does not oscillate. |

---

## 5. Risks & Edge Cases

- **Identical reported resolutions:** Both displays report `1920x1080`, so resolution alone cannot distinguish them; the fingerprint must include the monitor name and scale factor, and the UI must let Dylan correct a misidentified display.
- **Monitor renumbering:** Windows can reassign `\\.\DISPLAYn` names after reconnects, driver updates, or docking. Fall back to name-only or resolution+scale matching, and keep orphaned profiles listed in settings so they can be reassigned or deleted rather than lost.
- **Scale factor vs physical size:** The OS scale factor does not capture physical panel size. If both displays use the same DPI scaling, automatic defaults cannot know the tablet is physically smaller, so the suggested default for non-primary displays is only a starting point and must be user-adjustable.
- **Double scaling during migration:** If the root `font-size` zoom and `webview.set_zoom` are both active, `rem` text scales twice. Remove the `App.tsx:158` root font-size write (or pin it to `16px`) in the same change that introduces WebView zoom.
- **WebView zoom and devicePixelRatio:** WebView zoom changes the effective viewport and can affect `devicePixelRatio`. Verify WebGL canvases (`Cartographic3DView`, `PlanetaryMapView` cap `devicePixelRatio`) stay sharp and correctly sized, screenshot annotation (`UiCaptureAnnotatorModal` uses `devicePixelRatio`) still maps coordinates correctly, and fixed/overlay elements (TitleBar, modals, tooltips) stay within the window at 200%.
- **Interaction with existing scaling:** Per-display zoom must compose with the global `uiScale` fallback and `Ctrl` shortcuts without conflicting values; the TitleBar percentage must always reflect the zoom actually applied.
- **High zoom shrinks effective width:** At 175–200% the effective CSS width drops, so layouts that rely on wide breakpoints may switch to narrower variants; check Hauling, Commodities, and the dashboard at 200% for wrapping or clipped columns.
- **Existing width breakpoint:** `NavRail`'s `compactViewport` (`innerWidth < 1024`) changes as zoom changes the effective CSS width; define precedence (profile mode first, breakpoint only in `auto`) to avoid fighting states.
- **Table column caps:** Capping the `COMMODITY` column must not truncate names unreadably; use truncation with a tooltip or allow wrapping for long commodity names and badges.
- **Window spanning / maximized moves:** Debounce `Moved` events and pick the monitor containing the largest portion of the window; handle maximized windows moved between displays via the system shortcut.
- **Minimum size:** `minWidth: 800` / `minHeight: 540` may exceed a small logical work area under high DPI scaling or high zoom; only relax minimums when the work area requires it, and keep layouts usable at the relaxed size.
- **Performance while gaming:** Event handling must stay cheap (no polling loop); compute the display only on window events, since Elite Dangerous is often running on the 16 GB machine.
- **Drawing tablet input:** Zoom and table controls, and any optional NavRail hover expand, should also work with pen/touch taps, since the secondary display is a drawing tablet.
