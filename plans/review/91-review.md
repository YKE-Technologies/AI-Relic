# Review: Plan 91 — Ergonomic Reading System, Monochrome + Additive Chromatic Layering, Element Primitives & Universal Appearance Config

**Date:** 2027-01-01  
**Status:** Verified & Promoted to `plans/completed/`

## Delivered Scope

1. **M91.1 — APCA-W3 + OKLCH Monochrome/Additive Color Engine (`src/lib/appearance/{apca,oklch,colorEngine,appearanceConfig}.ts`):**
   - Pure TypeScript APCA-W3 `calcAPCA` and sRGB <-> OKLab <-> OKLCH converter with chroma-preserving gamut clamping.
   - 4 Layer 0 achromatic monochrome chassis bases (`comfort-charcoal`, `deep-cockpit`, `midnight-obsidian`, `high-clarity-slate`) paired with Layer 1 strictly additive accent solving (`|Lc| >= 62` on worst-case `L2 Elevated` and solid button fills), luminance-invariant surface tinting (`0%..18%`), translucent gradient overlays (`<= 0.09` alpha), and APCA-solved semantic status channels.
   - Dedicated `--map-space-bg: #07090E` keeps WebGL/SVG deep-space canvases crisp.
2. **M91.2 — Optical Typography Lift & Shell Guards (`src/styles/tokens.css`, `Panel.tsx`, `NavRail.tsx`, `TitleBar.tsx`):**
   - Lifted the monotonic optical type scale out of the `10–11px` floor (`12px` micro floor, `13px` caption/`xs`, `13.5px` body-sm, `14px` body/`sm`, `16px` subhead, `18px` heading, `24px` KPI — all multiplied by `--relic-font-scale`).
   - Upgraded default sans stack to `"Segoe UI Variable Text"` with `font-optical-sizing: auto; text-rendering: optimizeLegibility;`, converted `Panel` headings to sentence-case 14px semibold, widened expanded `NavRail` to `w-52`, and lifted `TitleBar` to `h-12`.
3. **M91.3 — 14-Archetype Element Primitives (`src/components/ui/{PageHeader,ListRow,ControlBar,EmptyState}.tsx`):**
   - Added and exported the 4 missing canonical primitives from `src/components/ui/index.ts`, maintaining zero raw hex colors and zero arbitrary `text-[Npx]` sizes.
4. **M91.4 — Universal `appearance.json` Storage & Settings Studio (`src-tauri/src/appearance_config.rs`, `src/main.tsx`, `src/components/settings/AppearanceStudioSection.tsx`):**
   - Atomic save/load of `%APPDATA%\YTEC\AI-Relic\appearance.json` (never clobbering malformed external edits), bounded `%APPDATA%\YTEC\AI-Relic\themes\*.json` pack scanner, and `open_appearance_folder` IPC.
   - Synchronous zero-FOUC boot via `airelic.appearance.cache.v1` in `src/main.tsx` with async disk reconciliation.
   - Live APCA-W3 readability preview, 4 Layer 0 chassis cards, Layer 1 accent/tint/gradient/text-scale controls, and `.relic-theme.json` Import/Export mounted in `Settings -> Appearance`.

## Verification

- `npx.cmd tsc --noEmit`: 0 errors.
- `npx.cmd vitest run`: **77/77 files, 469/469 tests passed** (including `colorEngine.test.ts`, `cockpitTheme.test.ts`, `uiTokenAudit.test.ts`, `uiPrimitives.test.tsx`).
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`: **189/189 tests passed** (including `appearance_config::tests::saves_loads_and_preserves_malformed_user_drafts_safely`).
