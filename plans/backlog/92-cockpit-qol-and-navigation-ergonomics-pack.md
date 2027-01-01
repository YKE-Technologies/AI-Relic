---
id: 92
title: "General QoL & Cockpit Ergonomics Pack: Mouse 4/5 History, Quick Jump Palette, Clipboard Flow & Multi-Monitor Polish"
status: in-progress
target_version: v2.0.1
priority: P2
ai_connectivity: none
depends_on: [30, 51, 53, 55, 63]
shipped_modules:
  - src/lib/shell/navigationHistory.ts
  - src/lib/shell/__tests__/navigationHistory.test.ts
tags: [qol, navigation, mouse-buttons, command-palette, clipboard, ergonomics, multi-monitor, keybinds, webview2, tooltips, directories]
updated: 2027-01-01
---

# Plan 92: General QoL & Cockpit Ergonomics Pack

> **Antigravity Prompt (Standalone):**
> Implement Plan 92 ([`plans/backlog/92-cockpit-qol-and-navigation-ergonomics-pack.md`](plans/backlog/92-cockpit-qol-and-navigation-ergonomics-pack.md)) in clean, testable stages (`M92.1`–`M92.6`):
> 1. **Browser-Style Navigation History (`Mouse 4 / Mouse 5` + `Alt+Left/Right` + Per-Page Scroll Memory):** Pure bounded 64-entry history stack (`src/lib/shell/navigationHistory.ts`) integrated with `appStore.ts`, `subTabMemory.ts`, and `applyPageSubTab`, capture-phase WebView2 button `3`/`4` interception with native reload suppression, 80 ms debounce, active 3D drag guard (`e.buttons & 0b111 !== 0`), `settingsOpen` close-on-back, Zero-AI skipping, and per-page `scrollTop` restoration.
> 2. **Zero-AI Quick Jump & Action Palette (`Ctrl+P`):** Instant fuzzy launcher searching workspaces, sub-tabs, managed systems, fleet carriers, active depots, Comms rooms, and quick shell actions (always available outside `<AiGate>`).
> 3. **1-Click Copy Everywhere (`CopyChip`):** Subtle inline copy-to-clipboard with checkmark flash (zero toast spam) on system names, stations, carrier callsigns, mission destinations, trade hubs, and commodities for fast `Ctrl+V` into Elite Dangerous's Galaxy Map.
> 4. **Multi-Monitor Cockpit Ergonomics:** Tauri `Always-on-Top` pin (`Ctrl+Shift+T` + TitleBar toggle), persisted window monitor/bounds restoration with unplugged-monitor clamping, and opt-in compact TitleBar `←`/`→` arrows with destination tooltips.
> 5. **Table, Filter & `Esc` Layer Discipline:** Sticky headers on long data tables, preserved filter/sort state across tab switches, strict topmost-first `Esc` dismissal stack, and a live `?` Shortcuts Cheat Sheet generated from `keybinds.ts`.
> 6. **Proportional UI Element Scaling (`--relic-elem-scale`):** Drive Header (`TitleBar`), Footer (`FlightStatusStrip`), `NavRail`, buttons, inputs, icons, and table rows from a unified proportional CSS token scale (`85%` / `92%` / `100%` / `110%` / `120%`, independent of WebGL 3D canvases and complementary to WebView2 zoom + Plan 91 typography) so all shell chrome and interactive controls scale harmoniously across monitors.
> 7. **Page & Text Decluttering (Signal-Over-Noise Pass):** Audit `ui-captures/DEV_NOTES.md` and `ui-captures/*_annotated.png` first, then strip verbose multi-line explainer paragraphs, redundant hero subtitles, duplicate helper banners, and noisy micro-badges across workspaces, moving occasional context behind quiet `?` info tooltips or collapsed disclosures so pages read cleanly at a glance.
> Register all preferences in `src/lib/config/registry.ts`, add Settings -> Keybinds & Navigation / Appearance controls (including a live Mouse 4 / Mouse 5 tester), and verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4`.

---

## 1. Motivation & Design Philosophy

AI-Relic is used **live alongside Elite Dangerous**, usually on a second monitor between supercruise legs, docking approaches, and hauling loops. Friction in a companion cockpit app rarely comes from missing features; it comes from dozens of micro-annoyances repeated 50 times a session:
- Having to hunt back through `NavRail` after hopping `Missions -> Commodities -> Hauling -> 3D Map` instead of clicking Mouse 4.
- Losing your scroll position or search filters every time you click away from a long table and come back.
- Manually typing awkward procedural star names (`HIP 88536`, `Col 285 Sector ...`) into Elite's Galaxy Map instead of 1-clicking to copy.
- Having no fast keyboard launcher in Zero-AI Mode (since `Ctrl+K` is gated behind Nadir).
- Manually repositioning/pinning the window every time you launch beside Elite in borderless mode.

**Design Rules:**
- **Zero visual clutter:** Every QoL upgrade stays invisible or whisper-quiet until invoked (or opt-in in Settings).
- **100% Zero-AI & Local-Only compatible:** Everything works offline with zero cloud calls and zero AI dependencies.
- **Strictly semantic tokens:** All new overlays, chips, and buttons use `--relic-*` tokens with zero hardcoded hex or arbitrary pixel sizes.

---

## 2. Ten QoL Pillars

### Pillar 1 — Browser-Style Back & Forward Navigation (`Mouse 4 / Mouse 5`, `Alt+Left / Alt+Right`, Scroll Memory) — **IMPLEMENTED**

#### 1A. Bounded Linear History Stack (`src/lib/shell/navigationHistory.ts`)
Pure, framework-agnostic state machine (easy to unit-test with zero DOM mocks):
- `maxEntries = 64` linear stack with pointer `index`.
- Each `NavHistoryEntry` stores `{ view: NavSection, subTab: string | null, commsRoomId?: string | null, visitedAtMs: number }`.
- **Consecutive deduplication:** Re-clicking the current `(view, subTab, commsRoomId)` is a no-op.
- **Branch truncation:** Navigating to a new destination while `index < entries.length - 1` drops forward entries, matching Chrome/Edge/Discord.
- **Configurable Scope (`navigation.mouseBackForwardScope`):**
  - `"pages_and_subtabs"` (default): top-level view switches AND page sub-tab switches push history entries.
  - `"pages_only"`: only top-level view switches push entries; sub-tab changes update `entries[index].subTab` in place so returning restores your last sub-tab there.
- **Re-entrancy lock:** `navigateBack()` / `navigateForward()` suppress recording while restoring `activeView`, `subTab` (`setPersistedSubTab` + `applyPageSubTab`), and `activeCommsRoomId`.
- **Zero-AI / Hidden Workspace Safety:** Traversal automatically skips entries whose `view` is currently unavailable (e.g. `"relic"` when AI Core is disabled).
- **Settings Overlay Rule:** Pressing Mouse 4 while `settingsOpen` is true closes Settings cleanly instead of navigating behind the modal.

#### 1B. Windows WebView2 Mouse 4 / Mouse 5 Capture & Guards (`src/App.tsx`, optional `src-tauri/src/lib.rs`)
- Capture-phase `window` listeners (`{ capture: true }`) on `mousedown`, `mouseup`, and `auxclick` for `e.button === 3` (Mouse 4 / Back) and `e.button === 4` (Mouse 5 / Forward):
  - Always `e.preventDefault()` + `e.stopPropagation()` when enabled so Chromium/WebView2 never triggers a native browser back/forward reload.
  - Trigger navigation once on `mousedown` (snappy, matches Discord/VS Code) and swallow the companion `mouseup` / `auxclick`.
  - Honor `navigation.mouseBackForwardSwap` for left-handed or inverted mouse mappings.
- **Accidental-trigger guards:**
  - **Active 3D drag guard:** Ignore thumb-button bumps while Left, Middle, or Right mouse button is held (`(e.buttons & 0b111) !== 0`) during `Cartographic3DView`, `GalacticMapView`, `Orrery2DView`, or `PlanetaryMapView` camera drags.
  - **Keybind/Annotator guard:** Ignore while recording a keybind (`data-capture-input="true"`) or drawing in `UiCaptureAnnotatorModal`.
  - **80 ms debounce:** Absorbs double-clicking gaming-mouse micro-switches.
- **Keyboard Parity:** `Alt+ArrowLeft` / `Alt+ArrowRight` (when not inside a text input and `navigation.altArrowHistoryEnabled` is ON).
- **WebView2 Native Check:** Verify on live Windows 11 WebView2 that `WM_APPCOMMAND` (`APPCOMMAND_BROWSER_BACKWARD/FORWARD`) or swipe navigation doesn't steal Mouse 4/5 before DOM; if needed, disable `IsSwipeNavigationEnabled` via `webview2-com` in `src-tauri/src/lib.rs`.

#### 1C. Per-Page Scroll Position Memory (`src/lib/shell/scrollMemory.ts`)
- Maintain an in-memory `Map<string, number>` keyed by `${view}:${subTab ?? "root"}`.
- Save the primary scrollable container's `scrollTop` on unmount / view switch and restore it on `requestAnimationFrame` when returning via Mouse 4 / Mouse 5 or `NavRail`, so hopping `Hauling -> Commodities -> Back` lands on the exact row you were inspecting.

---

### Pillar 2 — Universal Quick Jump & Action Palette (`Ctrl+P` / `Ctrl+Shift+P`)

A fast, Zero-AI-native command palette (`src/components/shell/QuickJumpPalette.tsx`) mounted outside `<AiGate>`:
- **Instant Fuzzy Search Across 5 Groups:**
  1. **Workspaces & Sub-Tabs:** e.g. typing `his` -> `Missions > History`, `eng` -> `Engineering`, `app` -> `Settings > Appearance`.
  2. **Adopted & Managed Systems:** typing `885` -> `Switch System: HIP 88536`, `883` -> `Switch System: HIP 88323`.
  3. **Active Assets:** tracked Fleet Carriers (by callsign or name), active Construction Depots, and Comms channels/DMs.
  4. **Quick Cockpit Actions:** `Sync Global State`, `Toggle Local / Global Layer`, `Copy Current System Name`, `Toggle Always-on-Top`, `Toggle Compact Density`, `Reset UI Zoom (100%)`, `Go Back`, `Go Forward`.
  5. **Recent Jumps:** Shown immediately on empty query for 1-Enter bounce-back.
- **Keyboard-first UX:** `ArrowUp`/`ArrowDown` selection, `Enter` execute, `Tab` copy entity name (when applicable), `Esc` close. No mouse required.

---

### Pillar 3 — 1-Click Copy Everywhere (Elite Galaxy Map Clipboard Ergonomics)

Elite Dangerous requires pasting exact system, station, and carrier names into the in-game search bar constantly.
- Create a lightweight primitive `<CopyChip value={...} label={...} compact />` in `src/components/ui/CopyChip.tsx`:
  - Hovering reveals a subtle copy icon (or clicking a dedicated tiny copy button copies directly to clipboard via `navigator.clipboard.writeText`).
  - Inline `Check` icon micro-flash for `1.2 s` directly on the button (no noisy toast popups flooding the corner).
  - Optional `Shift+Click` copies `"SystemName / StationName"` where both exist.
- Wire into the highest-value flight surfaces:
  - `TitleBar.tsx` (active system name)
  - `MissionsPage.tsx` (origin/destination system & station, commodity name)
  - `TradePage.tsx` & `CommoditiesPage.tsx` (source/sell system, station, and commodity)
  - `CarriersPage.tsx` (carrier callsign and current system)
  - `HaulingPage.tsx` (active depot system & station name)

---

### Pillar 4 — Multi-Monitor Cockpit Ergonomics

#### 4A. Always-on-Top Pin (`Ctrl+Shift+T` + TitleBar Icon)
- Add a tiny Tauri command `set_window_always_on_top(enabled: bool)` in `src-tauri/src/commands/telemetry.rs` (wrapping `win.set_always_on_top(enabled)`).
- Surface a subtle `Pin` toggle button in `TitleBar.tsx` (lights up in `text-accent-hi` when pinned) + `Ctrl+Shift+T` hotkey, persisted optionally via `window.rememberAlwaysOnTop` (default OFF on boot so it never surprises on fresh start unless opted in).

#### 4B. Remember Window Position, Size & Maximized State Safely
- Persist last window `(x, y, width, height, maximized, monitorFingerprint)` on move/resize settle (debounced 500 ms) so AI-Relic reopens on the exact monitor and layout you left it on beside Elite Dangerous.
- **Unplugged-monitor guard:** On boot, verify the saved rect intersects at least one currently connected `available_monitors()` work area by >= 100×100 px; if Monitor 2 was disconnected, safely center on the primary monitor instead of spawning off-screen.

#### 4C. Optional Compact TitleBar History Arrows
- Opt-in (`navigation.showTitleBarHistoryButtons`, default `false` to preserve TitleBar minimalism): two compact `24×24` `ChevronLeft` / `ChevronRight` buttons left of the breadcrumb showing exact hover tooltips (`Back: Hauling (Depots)` / `Forward: Missions (Active)`).

---

### Pillar 5 — Table, Filter & Modal Layer Discipline

- **Sticky Table Headers:** Apply `sticky top-0 z-10 bg-surface-panel` across long scrollable tables (`HaulingPage`, `CommoditiesPage`, `TradePage`, `MissionsPage`, `ProfileRosterPage`) so column headers stay legible mid-scroll.
- **Session Filter & Sort Memory (`src/lib/shell/viewFilterMemory.ts`):** Preserve search queries, active filter pills, and sort columns in memory across tab switches on Missions, Commodities, Trade, and Hauling (with a 1-click `Reset filters` chip when non-default).
- **Unified Topmost-First `Esc` Stack (`src/lib/shell/escapeStack.ts`):** Register transient overlays with priority order (`popover -> quickJumpPalette -> shortcutsOverlay -> commsDrawer -> settingsModal -> blurInput`) so `Esc` always dismisses exactly one topmost layer cleanly.

---

### Pillar 6 — Auto-Synced Shortcuts Cheat Sheet (`?`) & Settings Polish

- **Live Shortcuts Cheat Sheet (`?` key when not typing, or button in Settings -> Keybinds):**
  - Clean two-column modal showing:
    - Navigation (`Mouse 4`, `Mouse 5`, `Alt+Left/Right`, `Ctrl+P`, `Ctrl+Shift+T`, `Esc`)
    - Active Workspace Keybinds dynamically read from `loadTabKeybinds()` (so custom F-Key / Numpad presets are always accurate!)
    - Zoom (`Ctrl++`, `Ctrl+-`, `Ctrl+0`) and Comms / Voice PTT bindings.
- **Settings -> Keybinds & Navigation (`SettingsPage.tsx`):**
  - Add a **Mouse & Cockpit Navigation** card containing all Plan 92 toggles plus a **Live Thumb Button Tester** (`Click Mouse 4 or Mouse 5 here to verify`) so users with Logitech G Hub / Razer Synapse / Corsair iCUE can immediately confirm their mouse sends standard XButton1/XButton2 events.

---

### Pillar 7 — Proportional Scale for UI Elements (Header, Footer, NavRail, Buttons & Controls)

Today, full-window WebView2 zoom (`set_zoom`) scales the entire viewport uniformly (including 3D WebGL canvas overlays and layout breakpoints), while shell chrome and controls (`TitleBar` `h-11`, `NavRail` `w-56`, `FlightStatusStrip` height, buttons, inputs, tabs, badges, and table rows) still use fixed utility dimensions that drift out of proportion across 1080p, 1440p, 4K, and vertical side monitors.

**Design (`src/styles/tokens.css` + `src/lib/display/elementScale.ts`):**
- Introduce a single root multiplier `--relic-elem-scale` (default `1`, stepped cleanly across `0.85` Compact / `0.92` Sleek / `1.00` Standard / `1.10` Comfortable / `1.20` Large, persisted per display profile alongside `uiScale` so Monitor 1 and Monitor 2 can each hold their own ergonomic proportion).
- Derive all structural chrome & interactive control dimensions proportionally via `calc(...)` tokens in `tokens.css`:
  - **Header (`TitleBar`):** `--relic-header-h: calc(44px * var(--relic-elem-scale))`
  - **Footer (`FlightStatusStrip`):** `--relic-footer-h: calc(32px * var(--relic-elem-scale))`
  - **Navigation Rail (`NavRail`):** `--relic-navrail-w: calc(224px * var(--relic-elem-scale))`, collapsed `--relic-navrail-collapsed-w: calc(56px * var(--relic-elem-scale))`, item height `--relic-nav-item-h: calc(34px * var(--relic-elem-scale))`
  - **Buttons & Inputs (`src/components/ui/Button.tsx`, `Input.tsx`, `TabBar.tsx`, shell toolbars):** `--relic-ctrl-h-sm`, `--relic-ctrl-h-md`, `--relic-ctrl-h-lg`, `--relic-ctrl-px`, `--relic-ctrl-py`, and `--relic-icon-sm` / `--relic-icon-md` scaled proportionally so icon-to-text alignment, hit targets (>= 32 px minimum at 100%), and button padding always stay balanced.
  - **Panels, Cards & Table Rows:** `--relic-panel-pad`, `--relic-card-gap`, and `--relic-table-row-h` derived from `--relic-elem-scale` (harmonizing with existing `data-density="compact" | "comfortable"` rather than fighting it).
- **Canvas & Breakpoint Isolation:** Scaling chrome and UI elements via `--relic-elem-scale` never blurs Three.js WebGL canvases (`Cartographic3DView`, `GalacticMapView`, `PlanetaryMapView`), never alters devicePixelRatio, and composes cleanly with Plan 91's monotonic typography scale (`12 / 13 / 14 px` floor) so text never drops below readable limits at `0.85`.
- **Settings Surface (`UiCustomizationPanel.tsx` -> Display & Viewport):** Add a clean **Element Proportion Scale** segmented control (`85%` / `92%` / `100%` / `110%` / `120%`) with instant live preview on Header, Footer, NavRail, and Buttons.

---

### Pillar 8 — Page & Text Decluttering (Signal-Over-Noise Sweep)

Many pages currently suffer from verbose explanatory paragraphs, redundant header/card subtitles, stacked status banners, and dense clusters of micro-badges that make the workspace feel spammy instead of scannable during live flight. Annotated screenshots and page-dedicated notes logged in `ui-captures/DEV_NOTES.md` and `ui-captures/*_annotated.png` pinpoint concrete pain spots to resolve directly.

**Execution Rules:**
1. **Start From Real User Captures:** Inspect `ui-captures/DEV_NOTES.md`, all `ui-captures/*_annotated.png` files, and their `*.json` sidecars first so every marked layout and copy issue is addressed directly rather than guessed.
2. **One-Line Title / Zero Explainer Wall Rule:** Replace multi-sentence intro blurbs under page titles and section headers with either nothing (when the title + controls are self-explanatory) or a single concise phrase (<= 8 words). Move detailed mechanics explanations behind a quiet `?` tooltip icon or a collapsed `<details>` disclosure.
3. **Badge & Pill Budget:** Cap inline card metadata to at most 2–3 high-signal badges (status, urgency, primary metric); fold secondary attributes into plain muted metadata text or hover tooltips instead of bordered pill stacks.
4. **Kill Duplicate & Redundant Chrome:** Remove repeated page names inside sub-headers, redundant "how this works" callout boxes once data is present, and duplicate action buttons that already exist in the page toolbar or NavRail.
5. **Breathing Room Over Wall-to-Wall Text:** Increase visual quiet space around primary data (active missions, hauling deficits, trade spreads, fleet status, roster) so the commander's eye lands on actionable numbers first, never paragraphs of boilerplate copy.

---

### Pillar 9 — Structured Hover Tooltips for Iconized Buttons

Icon-only action buttons (especially across `Planning`, `Hauling`, `Carriers`, `Maps`, and `Comms`) currently rely inconsistently on slow native browser `title` attributes or lack descriptions altogether, making their purpose non-obvious at a glance.
- Build a lightweight, zero-dependency `<IconTooltip label="..." detail="..." shortcut="..." />` primitive in `src/components/ui/IconTooltip.tsx` (200 ms hover delay, auto-flips away from viewport edges, shows action name + optional 1-line purpose + optional keybind chip, accessible via `aria-label` and keyboard focus).
- Audit every icon-only button across **Planning / Hauling / Construction**, **3D/2D/Galactic/Planetary Maps**, **Missions**, **Trade**, and **Comms** and upgrade them to consistent hover descriptions.

---

### Pillar 10 — Local File & Directory Settings with Native Folder Picker

Today Settings only offers a raw text box for `ed_journal_path`, while other local data folders (F10 Screenshots folder, Sound Packs folder, SQLite DB / Logs, and Local Exports) cannot be browsed or redirected from the UI.
- Add a clean **Local Directories & Storage** card in Settings -> General (`Journals & Status`):
  - Native Windows folder picker (`Browse...`) plus 1-click **Open Folder** and **Reset to Default** buttons for:
    - **Elite Dangerous Journals** (`ed_journal_path`, auto-detected default `%USERPROFILE%\Saved Games\Frontier Developments\Elite Dangerous`)
    - **F10 Planetary Screenshots** (`ed_screenshots_path`, default `%USERPROFILE%\Pictures\Frontier Developments\Elite Dangerous`)
    - **Custom Sound Packs** (`soundpacks_path`, default `%APPDATA%\YTEC\AI-Relic\soundpacks`)
    - **Local Exports / Backups** (`exports_path`, default `%USERPROFILE%\Documents\AI-Relic`)
  - Show live validation badges (path exists, file count detected, read/write status) before applying changes.

---

## 3. Config Registry Additions (`src/lib/config/registry.ts`)

All preferences are device-scoped (`localStorage`), zero SQLite or Supabase migrations required:

| Config ID | Storage Key | Type | Default | Description |
|---|---|---|---|---|
| `navigation.mouseBackForwardEnabled` | `airelic.nav.mouseHistory.enabled.v1` | `boolean` | `true` | Enable Mouse 4 (Back) and Mouse 5 (Forward) navigation history |
| `navigation.mouseBackForwardScope` | `airelic.nav.mouseHistory.scope.v1` | `"pages_and_subtabs" \| "pages_only"` | `"pages_and_subtabs"` | Record page sub-tabs as history steps or top-level pages only |
| `navigation.mouseBackForwardSwap` | `airelic.nav.mouseHistory.swap.v1` | `boolean` | `false` | Swap Mouse 4 and Mouse 5 directions |
| `navigation.altArrowHistoryEnabled` | `airelic.nav.mouseHistory.altArrows.v1` | `boolean` | `true` | Enable `Alt+Left` / `Alt+Right` keyboard Back/Forward parity |
| `navigation.showTitleBarHistoryButtons` | `airelic.nav.mouseHistory.titleBarButtons.v1` | `boolean` | `false` | Show compact `←` / `→` buttons in TitleBar |
| `navigation.rememberScrollPosition` | `airelic.nav.scrollMemory.enabled.v1` | `boolean` | `true` | Restore page scroll offset when returning to a tab |
| `window.rememberBounds` | `airelic.window.rememberBounds.v1` | `boolean` | `true` | Reopen window on last monitor/position (clamped if monitor disconnected) |
| `display.elementScale` | `airelic.display.elementScale.v1` | `0.85 \| 0.92 \| 1 \| 1.1 \| 1.2` | `1` | Proportional scale multiplier for Header, Footer, NavRail, Buttons, Inputs, and Table rows |

---

## 4. Milestones

- **M92.1 — Navigation History Engine & Scroll Memory:** **DONE** (`src/lib/shell/navigationHistory.ts`, `subTabMemory.ts`, `appStore.ts`, `KeybindsPanel.tsx`, `TitleBar.tsx`, `navigationHistory.test.ts`).
- **M92.2 — WebView2 Mouse 4/5 Listener, `Alt+Arrows` & `Esc` Stack:** Mouse 4/5 & `Alt+Arrows` **DONE** in `src/App.tsx`; unified `escapeStack.ts` remaining.
- **M92.3 — Universal Quick Jump Palette (`Ctrl+P`) & Shortcuts Overlay (`?`):** Zero-AI fuzzy launcher (`QuickJumpPalette.tsx`) and live `ShortcutsOverlay.tsx` driven by `keybinds.ts`.
- **M92.4 — 1-Click Copy Everywhere (`CopyChip`) & Sticky Table/Filter Memory:** `src/components/ui/CopyChip.tsx` wired into TitleBar, Missions, Trade, Commodities, Carriers, and Hauling; sticky headers + `viewFilterMemory.ts`.
- **M92.5 — Multi-Monitor Cockpit Ergonomics & Settings Controls:** `set_window_always_on_top` + TitleBar Pin (`Ctrl+Shift+T`), safe window-bounds persistence in Rust, and native Windows folder pickers for Journals, F10 Screenshots, Sound Packs, and Local Exports (Pillar 10).
- **M92.6 — Proportional UI Element Scaling:** Add `--relic-elem-scale` and proportional chrome/control CSS tokens (`--relic-header-h`, `--relic-footer-h`, `--relic-navrail-w`, `--relic-ctrl-h-*`, `--relic-icon-*`, `--relic-table-row-h`) in `tokens.css`, wire `TitleBar`, `FlightStatusStrip`, `NavRail`, and `src/components/ui/*` primitives (`Button`, `Input`, `TabBar`, `DataTable`), and expose `display.elementScale` (`85%`–`120%`) in `UiCustomizationPanel.tsx` with per-display persistence.
- **M92.7 — Page/Text Decluttering & Iconized Button Hover Tooltips:** Review every entry in `ui-captures/DEV_NOTES.md` and `ui-captures/*_annotated.png`, ship `<IconTooltip />` across Construction/Planning/Hauling/Map/Social icon-only buttons (Pillar 9), and execute the signal-over-noise copy diet (Pillar 8).
- **M92.8 — Automated Tests & Verification:** Unit tests for scroll/filter memory, escape stack, fuzzy palette ranking, element-scale clamping/token audit, directory validation, and Rust off-screen window clamp logic; full `tsc`, `vitest`, and `cargo test` green.

---

## 5. Verification Checklist

- [ ] `npx.cmd tsc --noEmit` exits `0`.
- [ ] `npx.cmd vitest run` passes all suites including `navigationHistory.test.ts`, `quickJumpPalette.test.ts`, `escapeStack.test.ts`, `configRegistry.test.ts`, and `uiTokenAudit.test.ts`.
- [ ] `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` pass with 0 warnings.
- [ ] Live Windows desktop smoke checks:
  - [ ] Mouse 4 / Mouse 5 walk cleanly through pages, sub-tabs, and restored scroll offsets without triggering WebView2 native reloads or interrupting 3D map drags.
  - [ ] `Ctrl+P` opens in Zero-AI Mode, switches systems/tabs in 1 Enter, and `Esc` dismisses only the topmost layer.
  - [ ] Clicking any `<CopyChip />` copies exact in-game names for Elite's Galaxy Map with a subtle checkmark flash.
  - [ ] Always-on-Top pin (`Ctrl+Shift+T`) floats cleanly over borderless windows, and restarting reopens on the saved monitor (or clamps safely if disconnected).
  - [ ] Stepping **Element Proportion Scale** (`85%` -> `120%`) scales Header, Footer, NavRail, buttons, inputs, icons, and table rows harmoniously with zero clipping or blurred WebGL canvases.
  - [ ] Every annotated screenshot and note logged in `ui-captures/DEV_NOTES.md` and `ui-captures/*_annotated.png` is reviewed and resolved with cleaner, lower-noise page layouts.

---

## 6. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md), [`plans/backlog/92-cockpit-qol-and-navigation-ergonomics-pack.md`](plans/backlog/92-cockpit-qol-and-navigation-ergonomics-pack.md), `ui-captures/DEV_NOTES.md`, and all annotated captures in `ui-captures/*_annotated.png` completely, then implement Milestones `M92.1` through `M92.8`:
> 1. Implement `src/lib/shell/navigationHistory.ts`, `src/lib/shell/scrollMemory.ts`, `src/lib/shell/viewFilterMemory.ts`, and `src/lib/shell/escapeStack.ts` as pure, unit-tested modules, add `subscribeSubTabChanges` to `src/lib/shell/subTabMemory.ts`, and wire `navigateBack`/`navigateForward` into `src/store/appStore.ts`.
> 2. Wire capture-phase Mouse 4 (`button === 3`) and Mouse 5 (`button === 4`) interception with native WebView2 reload suppression, 80 ms debounce, active 3D drag guard (`(e.buttons & 0b111) !== 0`), `Alt+Left/Right` parity, and topmost-first `Esc` handling in `src/App.tsx`.
> 3. Build the Zero-AI `QuickJumpPalette` (`Ctrl+P`), live `ShortcutsOverlay` (`?`), and `src/components/ui/CopyChip.tsx` (wired into TitleBar, Missions, Trade, Commodities, Carriers, and Hauling) using strictly semantic `--relic-*` tokens, and add sticky headers + persisted filter/sort memory to long data tables.
> 4. Add `set_window_always_on_top` (`Ctrl+Shift+T` + TitleBar Pin) and safe off-screen-clamped window bounds persistence in Rust (`src-tauri/src/commands/telemetry.rs` + `src-tauri/src/display.rs`), register the 8 device-scoped prefs in `src/lib/config/registry.ts`, and add the Mouse & Cockpit Navigation section (with live Mouse 4/5 tester) in `SettingsPage.tsx` plus opt-in TitleBar `←`/`→` buttons.
> 5. Add `--relic-elem-scale` and proportional chrome/control dimension tokens in `src/styles/tokens.css` (`--relic-header-h`, `--relic-footer-h`, `--relic-navrail-w`, `--relic-ctrl-h-*`, `--relic-icon-*`, `--relic-table-row-h`), migrate `TitleBar`, `FlightStatusStrip`, `NavRail`, and `src/components/ui/*` primitives to use them cleanly without disturbing WebGL canvases or readable font floors, and expose the `display.elementScale` (`85%`–`120%`) control in `UiCustomizationPanel.tsx`.
> 6. Execute the **Page & Text Decluttering Sweep (`M92.7`)** guided directly by `ui-captures/DEV_NOTES.md` and `ui-captures/*_annotated.png`: strip verbose explainer walls, deduplicate banners/headers, cap pill clutter, and tuck optional help behind quiet `?` tooltips.
> 7. Add unit tests across TypeScript and Rust, run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and report real command output.
