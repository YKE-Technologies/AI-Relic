---
name: Project Map
description: Directory layout, module locations, commands and technical constants for AI-Relic. Use when locating code or deciding where a change belongs.
alwaysApply: false
---

# AI-Relic Project Map (YKE Technologies — HIP 88323)
## Core Architecture
- **Frontend**: React 19, TypeScript, Tailwind CSS 4, Vite, Three.js, Zustand.
- **Backend (native)**: Tauri 2 (Rust).
- **Database/Auth**: Supabase (Postgres + RLS). Local SQLite (rusqlite) for cache/offline.

## Directory Map
- `src/` - frontend. Subfolders: `components/` (carriers, commodities, construction, map3d, orrery2d, planetary, relic, settings, shell, social, status), `lib/` (commodities, construction, orbital, social, status, telemetry, trailblazers, ipc.ts, types.ts), `store/appStore.ts`, `styles/tokens.css`. Entry: `main.tsx`, `App.tsx`.
- `src-tauri/` - Rust backend. `src/` modules: ai_core, auth, crypto, db, journal, math, sourcing, sync, plus `commands.rs`, `lib.rs`, `main.rs`. Config: `tauri.conf.json`, `Cargo.toml`.
- `supabase/` - `migrations/0001..0006` and `bootstrap_all.sql`.
- `docs/` - HOME.md, COMMANDS.md, PLAN.md, ROADMAP.md, HIP_88323_SURVEY.md, LORE_IDENTITY.md, CONSTRUCTION_SLOTS.md, TRAILBLAZERS_MANUAL.md, YTEC_CLOUD_SETUP.md, `issues/`, `nadir/`, and `plans/`.
- `data/` - JSON datasets (commodities, baselines, orbital vectors, catalog).
- `relic-lab/` - Python tooling for the local "nadir" model: `configs/`, `datasets/`, `train/`, `eval/`, `rag/`, `tools/`, `tests/`, `outputs/`, `work/`. See `relic-lab\README.md` and `TRAINING_PLAYBOOK.md`.
- `ui-captures/` - gitignored live UI review screenshots + paired JSON telemetry sidecars (`Ctrl+Shift+S`).
- `dist/` - build output. Do not edit.
- `src-tauri\target/` - Rust build output. Do not edit.

## Commands (run from project root in PowerShell)
- Dev server: `npm.cmd run dev`
- Typecheck + build: `npm.cmd run build`
- Tests: `npm.cmd run test`
- Desktop app: `npm.cmd run tauri dev`
- Rust check: `$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"; cargo check --manifest-path src-tauri\Cargo.toml`

## Technical Constants
- Physics in f64 SI units (m, s, rad). Scale ladder 5 x 10^12 : 1.
- Floating origin required before casting to f32 for GPU.