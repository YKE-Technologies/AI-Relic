---
id: "114"
title: "Build & Dev Server Speed Optimization (Cargo Profiles, Linker, Target Hygiene & Vite/Tailwind Scoping)"
status: planned
target_version: "v2.1"
priority: P1
ai_connectivity: none
depends_on: []
shipped_modules: []
tags: [plan, dx, build-speed, cargo, lld, vite, tailwind, performance, qol]
updated: "2027-01-02"
---

# Plan 114: Build & Dev Server Speed Optimization

> **Antigravity Prompt (Standalone):**
> Implement Plan 114 ([`plans/backlog/114-build-and-dev-server-speed-optimization.md`](plans/backlog/114-build-and-dev-server-speed-optimization.md)):
> 1. **Cargo Dev/Release Profile Tuning (`src-tauri/Cargo.toml`, `src-tauri/.cargo/config.toml`):** Strip heavy debuginfo from third-party dependency crates in dev (`[profile.dev.package."*"] debug = false`), set `[profile.dev] debug = "line-tables-only"` (preserving full panic file/line traces at a fraction of PDB link cost), enable `rust-lld` / `lld-link` when available, cap default Cargo jobs cleanly for 16 GB RAM, and configure lean release stripping (`strip = "symbols"`).
> 2. **Eliminate Duplicate Heavy Crates & 59.8 GB Target Bloat:** Unify `reqwest` (`0.12` + `0.13` currently both compiled in `Cargo.lock`), add a safe `scripts/clean-stale-target.ps1` maintenance script to sweep obsolete `ai-relic` / stale debug artifacts from the 59.8 GB `src-tauri/target/` directory, and document Windows Defender exclusion for `src-tauri/target/`.
> 3. **Vite & Tailwind CSS v4 Dev Startup Scoping (`vite.config.ts`, `src/styles/tokens.css`):** Restrict Tailwind v4 content scanning strictly to `src/` and `index.html` (excluding `plans/`, `docs/`, `ui-captures/`, `relic-lab/`, `.temp/`), pre-warm `optimizeDeps` (`three`, `lucide-react`, `zustand`, `@tauri-apps/api`), and add an optional `--nsis-only` fast-bundle flag to `rebuild-yke-network.bat` so local nightly drops do not waste time building both NSIS and MSI.
> Verify with timed before/after benchmarks (`tauri dev` warm start, incremental Rust edit recompile, `vitest run`, `cargo test --jobs 4`, and `npm.cmd run build`).

> **Status:** Planned (v2.1 DX QoL)
> **Goal:** Cut `tauri dev` startup, incremental Rust recompile/link times, and local release rebuilds by 50–75% while reclaiming ~45+ GB of disk space from `src-tauri/target/`.

---

## 1. Measured Bottlenecks (Audited 2027-01-02)

1. **59.80 GB `src-tauri/target/` Bloat & Full Dependency PDB Linking:**
   - `src-tauri/target/` currently occupies **59.80 GB** on disk (accumulated debug symbols across old `ai-relic`, renamed `yke-network`, `lab` feature builds, and test binaries).
   - `Cargo.toml` has no `[profile.dev]` tuning, so MSVC `link.exe` writes full PDB debug info for every single dependency crate (`tokio`, `reqwest`, `rusqlite`, `tauri`, `windows`, `ring`, `rustls`) on every incremental build.
2. **Duplicate Heavy HTTP Stack (`reqwest 0.12.28` + `reqwest 0.13.5`):**
   - `tauri-plugin-updater` pulls `reqwest 0.13.5` while `Cargo.toml` pins `reqwest = "0.12"`, compiling two separate HTTP client stacks in `Cargo.lock`.
3. **Default Single-Threaded Windows Linker (`link.exe`) + Windows Defender Scanning:**
   - No `src-tauri/.cargo/config.toml` exists to enable `rust-lld` / fast linking, and Windows Defender's real-time scanner inspects every `.rlib`, `.pdb`, and `.exe` written inside `src-tauri/target/`.
4. **Tailwind CSS v4 & Vite Dev Startup Scanning:**
   - `@import "tailwindcss";` in `src/styles/tokens.css` uses broad auto-detection unless explicitly scoped away from `plans/` (100+ markdown specs), `docs/`, `ui-captures/`, `relic-lab/`, and `.temp/`.
5. **Dual Installer Packaging on Local Drops:**
   - `tauri.conf.json` sets `"targets": "all"`, so every local `rebuild-yke-network.bat` builds and signs both NSIS `.exe` and MSI `.msi` even when only testing NSIS locally.

---

## 2. Milestones & Expected Speedups

| Milestone | Scope | Expected Impact |
|---|---|---|
| **M114.1 — Cargo Profile & Linker Tuning** | Add `[profile.dev] debug = "line-tables-only"`, `[profile.dev.package."*"] debug = false`, `[profile.release] strip = "symbols"`, and `src-tauri/.cargo/config.toml` (`build.jobs = 4`, fast linker config). | **50–70% faster** incremental Rust link times & **~75% smaller** `target/debug` PDBs. |
| **M114.2 — Target Cleanup Script & `reqwest` Deduplication** | Upgrade `reqwest` to `"0.13"` (unifying with `tauri-plugin-updater`) and add `scripts/clean-stale-target.ps1` (safe `cargo clean` / obsolete `ai-relic` artifact sweep + Defender exclusion command helper). | Reclaims **45+ GB** of disk space and removes duplicate HTTP/TLS compilation. |
| **M114.3 — Vite & Tailwind v4 Dev Server Scoping** | Scope Tailwind v4 (`@source`) strictly to `src/` and `index.html`, tune `vite.config.ts` `optimizeDeps.include` + `server.watch.ignored` (`**/plans/**`, `**/supabase/**`, `**/.temp/**`). | **30–50% faster** `vite` cold start and snappier HMR. |
| **M114.4 — Fast Local Release Flag (`--nsis-only`)** | Add `--nsis-only` flag to `rebuild-yke-network.bat` (`--bundles nsis`) for quick local/nightly drops while keeping default + CI building both NSIS and MSI. | **~35% faster** local Windows bundling. |

---

## 3. Verification Checklist

- [ ] Measure baseline `cargo check`, incremental 1-line Rust recompile, `vite` dev cold start, and `src-tauri/target/` disk size before/after.
- [ ] `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and `cargo check --features lab --jobs 4` all pass with zero regressions.
- [ ] Panic stack traces in dev builds still include Rust file names and line numbers (`debug = "line-tables-only"`).

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/114-build-and-dev-server-speed-optimization.md`](plans/backlog/114-build-and-dev-server-speed-optimization.md). Implement M114.1 through M114.4, measure before/after incremental Rust build time and `target/` size, verify all TS/Vitest/Rust tests pass, write `plans/review/114-review.md`, promote to `plans/completed/`, and push to `origin/master`.
