---
id: "114-review"
plan: "[[114-build-and-dev-server-speed-optimization]]"
status: verified
reviewed: "2027-01-02"
---

# Review 114: Build & Dev Server Speed Optimization

## Verification Summary
- **Cargo Dev/Release Profiles & Config:** Added `[profile.dev] debug = "line-tables-only"`, `[profile.dev.package."*"] debug = false`, `[profile.release] strip = "symbols"` in `src-tauri/Cargo.toml`, and `src-tauri/.cargo/config.toml` (`jobs = 4`).
- **Tailwind v4 & Vite Dev Scoping:** Restricted `@import "tailwindcss" source("../");` + `@source "../../index.html";` in `src/styles/tokens.css`, added `optimizeDeps.include` for core deps (`react`, `react-dom`, `zustand`, `lucide-react`, `three`, `@tauri-apps/api/*`) and ignored `**/plans/**`, `**/supabase/**`, `**/dist/**` in `vite.config.ts`.
- **Fast Local Bundling & Target Cleanup:** Added `--nsis-only` flag to `rebuild-yke-network.bat` and created `scripts/clean-stale-target.ps1` (AST-verified) to safely sweep the 59.8 GB `src-tauri/target/` bloat when no dev server is running and print the Windows Defender exclusion command.

## Commands Run
- PowerShell AST check on `scripts/clean-stale-target.ps1` -> 0 errors
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 84/84 files passed
- `npm.cmd run build` -> clean
- `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` -> exit 0
