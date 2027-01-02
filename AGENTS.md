---
description: Canonical Project Context, Guardrails, Commands & Workflow for YKE Network
---

# YKE Network (YKE Technologies — HIP 88323 Colony Operations)

Standalone Windows desktop application dedicated to developing and coordinating the **HIP 88323** (`SystemAddress: 560182888811`) Elite Dangerous Trailblazers colony for **YKE Technologies (YTEC)**, framed diegetically as an authenticated pre-ban AI Relic salvaged from the California Nebula and suspended inside a YTEC fusion containment core.

> **Single Source of Truth:** This file (`AGENTS.md`) is the canonical instruction file for all AI agents and IDE assistants (Antigravity, Continue, Cursor, and external tools). Tool-specific wrappers (such as `.continue/rules/continue.md`) defer here.

## Read These First

Every architectural, mathematical, and visual decision is self-contained inside these tracked files. Do not rely on prior chat memory.

1. [PLANS.md](PLANS.md) & [plans/README.md](plans/README.md) — Active engineering plans & Obsidian vault (`plans/backlog/`, `plans/completed/`, `plans/review/`, `plans/research/`, `plans/ROADMAP.md`, `plans/_templates/plan-template.md`). Always check `plans/README.md` before opening individual plan files.
2. [docs/PLAN.md](docs/PLAN.md) — Frozen v1 architecture blueprint, schemas, IPC contracts, and original phase gates.
3. [docs/HIP_88323_SURVEY.md](docs/HIP_88323_SURVEY.md) — Exact astronomical bounds, unit conversions, barycentre parent reconstruction rules, scale ladder (`5 × 10^12 : 1`), and `f64` precision proof.
4. [docs/HIP_88323_COLONY_PLAN.md](docs/HIP_88323_COLONY_PLAN.md) — Verified 4-era, 77-slot zero-cannibalization **Two-Light Accord** colony blueprint.
5. [docs/LORE_IDENTITY.md](docs/LORE_IDENTITY.md) — Canonical ED AI Relic lore, monochrome containment chassis, blackbody thermal spectrum (`Crimson ↔ Fusion Blue`), and Suspended Fusion Core UI motif.

## Locked Stack & Directory Map

- **Desktop Runtime:** Tauri 2 (Rust backend + Windows WebView2 + React 19 + TypeScript + Vite + Tailwind CSS 4 + Three.js + Zustand). Ships as a standalone Windows `.exe` / installer.
- **Local Persistence:** Embedded SQLite (`rusqlite`, WAL mode) in `%APPDATA%\YTEC\YKE-Network\yke-network.db` plus rotating diagnostics in `logs\app.log` and `logs\crash.log`.
- **Shared YTEC Backend:** Private Supabase project (Postgres + RLS + Discord OAuth + YTEC allowlist). Optional **Local-Only Mode** disables all outbound cloud sync and presence.
- **Directory Map:**
  - `src/` — Frontend: `components/` (`ai`, `archive`, `bgs`, `bridge`, `carriers`, `commodities`, `construction`, `dashboard`, `dev`, `economy`, `engineering`, `galaxy`, `map3d`, `mining`, `missions`, `orrery2d`, `planetary`, `relic`, `settings`, `shell`, `social`, `trade`, `ui`), `lib/` (`ipc/` barrel), `store/appStore.ts`, `styles/tokens.css`, `App.tsx`, `main.tsx`.
  - `src-tauri/` — Rust backend: `src/` (`ai_core`, `auth`, `commands`, `crypto`, `db`, `journal`, `math`, `sourcing`, `sync`, `diagnostics.rs`, `lib.rs`, `main.rs`), `resources/lore_seed.sqlite`, `tauri.conf.json`, `Cargo.toml`.
  - `supabase/` — `migrations/0001..0025` (`0013` on hold; `0014` RLS hardening, `0015` squadron roleplay, `0021` collective DB, `0022` comms reactions & `0025` Realtime trim live) and legacy `bootstrap_all.sql`.
  - `plans/` — `backlog/`, `completed/`, `review/`, `research/`, `README.md`, `ROADMAP.md`, `_templates/`.
  - `docs/` — Frozen blueprints, lore, and reference specs.
  - `data/` — Static JSON datasets (commodities, baselines, orbital vectors, catalog).
  - `relic-lab/` — Python training/eval tooling for the optional local Nadir model.
  - `dist/` and `src-tauri/target/` — Build outputs; never edit.

## Non-Negotiable Guardrails

1. **Squadron-Scoped Discipline (HIP 88323 Primary Home):** Keep **HIP 88323** (`560182888811`) pinned as YKE Technologies' Primary Home and default boot anchor. Outward expansion runs through the registered Squadron & dynamic intake architecture.
2. **Zero Outbound Public Telemetry:** Never transmit YTEC build plans, carrier cargo, journals, or research notes to Raven Colonial, EDDN, EDSM, or Inara. Community market lookups (Spansh / Ardent) are strictly one-way read-only.
3. **`f64` Physics + Floating Origin Only:** All Keplerian 4D propagation, parent-chain transforms, and distance calculations run in `f64` SI units (`m`, `s`, `rad`). Never pass raw world meters to GPU `float32`; always apply hierarchical compression or camera-relative Floating Origin subtraction (`pos_f64 - camera_f64`) before casting to `f32`. Never hallucinate stars — star fields must use real/in-game catalog data.
4. **Local AI Core (Nadir) Off by Default & External:** Nadir (`llama-server.exe` + GGUF weights) stays outside the main installer, ships **OFF by default (Zero-AI Mode)**, downloads nothing until explicitly opted in into `%APPDATA%\YTEC\YKE-Network\relic_core\` with SHA-256 verification, binds `127.0.0.1` with a per-session bearer token, and keeps its 10-tool read-only charter untouched (no shell/filesystem write tools).
5. **Privacy & Hygiene:** Never commit personal ED journals, OAuth tokens, Supabase service keys, `control-bridge.json`, or machine-specific user paths to tracked files. Store secrets in Windows Credential Manager via Tauri keyring.
6. **Plan → Implement → Review Loop:** Create new specs in `plans/backlog/` with a concise, standalone copy-pastable **Antigravity Prompt** at the very top (right after YAML frontmatter) and a detailed follow-up prompt at the bottom. After implementation, review changes into `plans/review/<NN>-review.md`; promote a plan to `plans/completed/` and update `plans/README.md` only once code and tests pass, **every new UI component is visibly mounted in its target workspace(s)** (no orphaned widgets or placeholder math), **cloud sync tables are wired end-to-end**, and UI-touching plans are visually verified via `scripts/relic-ctl.ps1 shot` whenever the desktop app is running. Keep directory structure shallow — do not churn folders just for tidiness.
7. **Git & Automated Shipping (`origin/master`):** Repo hooks in `.githooks/` (`git config core.hooksPath .githooks`) enforce Conventional Commits (`feat|fix|ui|perf|refactor|sync|docs|test|build|ci|chore(scope): summary`) and secret/path hygiene. Once a plan or bugfix is fully verified (`tsc --noEmit`, `vitest run`, and `cargo test --jobs 4` green), stage only its relevant files, update `CHANGELOG.md` under `[Unreleased]`, create one atomic Conventional Commit, and push directly to `origin/master`. Cut versioned GitHub Releases only via `scripts/bump-version.ps1 -Version X.Y.Z -Tag` when asked to release.

## Commands & Workflow (Windows PowerShell 5.1)

- **Shell:** PowerShell 5.1 on Windows. Never emit bash syntax (`&&`, `export`, `rm -rf`, heredocs); chain commands with `;`. Use `npm.cmd` / `npx.cmd` so PowerShell execution policy does not block `.ps1` shims.
- **16 GB RAM Build Discipline:** Always pass `--jobs 4` to `cargo` commands to keep peak memory and CPU headroom smooth alongside Elite Dangerous.
- **Commands (from repo root):**
  - Dev: `npm.cmd run dev` | App: `npm.cmd run tauri dev`
  - Frontend typecheck / tests / build: `npx.cmd tsc --noEmit` | `npx.cmd vitest run` | `npm.cmd run build`
  - Rust check / tests: `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` | `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`
- **Discipline:** Read files before editing; never invent paths, symbols, or APIs; verify every imported `ipc.ts` function signature before calling it, grep the whole file for every removed identifier after refactoring, and read TypeScript interfaces all the way through their closing `}` before authoring test fixtures; run `npx.cmd tsc --noEmit` after every TypeScript edit batch; report real command output and never claim a build or test passed without running it.
