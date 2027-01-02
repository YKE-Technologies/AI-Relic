---
id: "92-review"
plan: "[[92-cockpit-qol-and-navigation-ergonomics-pack]]"
status: verified
reviewed: "2027-01-02"
---

# Review 92: General QoL & Cockpit Ergonomics Pack (+ Dev Review Changelog)

## Verification Summary
- **Pillar 1 (Previously Shipped):** Browser-style Mouse 4/5 + `Alt+Left/Right` navigation history & per-page scroll memory (`navigationHistory.ts`).
- **Pillar 2 (`QuickJumpPalette.tsx`):** Zero-AI `Ctrl+P` fuzzy launcher outside `<AiGate>` searching workspaces, managed systems, tracked carriers, active depots, and quick cockpit actions (`Tab` copies entity name).
- **Pillar 3 (`CopyChip.tsx`):** Whisper-quiet inline copy chip with 1.2 s checkmark flash and optional `Shift+Click` compound copy.
- **Pillar 4A (Always-on-Top Pin):** Rust `set_window_always_on_top` / `get_window_always_on_top`, TitleBar `Pin` button, and `Ctrl+Shift+T` shortcut.
- **Pillar 5 (`escapeStack.ts`, `viewFilterMemory.ts`):** Topmost-first `Esc` dismissal stack and in-memory per-view filter/sort persistence.
- **Pillar 6 (`ShortcutsCheatSheetModal.tsx`):** Live `?` shortcuts overlay auto-synced from `loadTabKeybinds()`.
- **Pillar 7 (`elementScale.ts`, `tokens.css`, `UiCustomizationPanel.tsx`):** Proportional `--relic-elem-scale` (`85%`–`120%`) applied synchronously at boot in `main.tsx` without blurring 3D WebGL canvases.
- **Pillar 9 (`IconTooltip.tsx`):** Accessible delayed hover/focus tooltip primitive for icon-only buttons.
- **Pillar 10 (`LocalDirectoriesPanel.tsx`, `telemetry.rs`):** Settings -> General **Local Directories & Storage** card with live existence/count badges and 1-click **Open** for Journals, F10 Screenshots, Sound Packs, AppData, and Logs.
- **Dev-Only Companion (`DevChangelogModal.tsx`, `vite.config.ts`):** Dev-only `/__dev_changelog/index.json` middleware + `Review Changelog (By Plan)` modal inside `DevFloatingWidget` with 1-click jump links directly to changed workspaces, verified 100% stripped from production bundles.

## Commands Run
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 81/81 files passed
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` -> 193/193 passed
- `npm.cmd run build` + `dist/assets` audit -> `ZERO_AI_AND_DEV_BUNDLE_CLEAN`
