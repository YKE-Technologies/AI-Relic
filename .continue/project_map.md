# AI-Relic Project Map (YKE Technologies — HIP 88323)
## Core Architecture
- **Frontend**: React 19, TypeScript, Tailwind CSS 4, Vite, Three.js, Zustand.
- **Backend (native)**: Tauri 2 (Rust).
- **Database/Auth**: Supabase (Postgres + RLS). Local SQLite (rusqlite) for cache/offline.

## Directory Map
- `src/` - frontend. Subfolders: `components/` (carriers, construction, map3d, orrery2d, relic, settings, shell, social, status), `lib/` (commodities, construction, orbital, social, status, trailblazers, ipc.ts, types.ts), `store/appStore.ts`, `styles/tokens.css`. Entry: `main.tsx`, `App.tsx`.
- `src-tauri/` - Rust backend. `src/` modules: ai_core, auth, crypto, db, journal, math, sourcing, sync, plus `commands.rs`, `lib.rs`, `main.rs`. Config: `tauri.conf.json`, `Cargo.toml`.
- `supabase/` - `migrations/0001..0006` and `bootstrap_all.sql`.
- `docs/` - PLAN.md, ROADMAP.md, HIP_88323_SURVEY.md, LORE_IDENTITY.md, SLOTS.md, TRAILBLAZERS_MANUAL.md, YTEC_CLOUD_SETUP.md, and `plans/`.
- `data/` - JSON datasets (commodities, baselines, orbital vectors, catalog).
- `relic-lab/` - Python tooling for the local "nadir" model: `configs/`, `datasets/`, `train/`, `eval/`, `rag/`, `tools/`, `tests/`, `outputs/`, `work/`. See `relic-lab\README.md` and `TRAINING_PLAYBOOK.md`.
- `dist/` - build output. Do not edit.
- `src-tauri\target/` - Rust build output. Do not edit.

## Commands (run from project root)
- Dev server: `npm run dev`
- Typecheck + build: `npm run build`
- Tests: `npm run test`
- Desktop app: `npm run tauri dev`
- Rust check: `cargo check --manifest-path src-tauri\Cargo.toml`

## Technical Constants
- Physics in f64 SI units (m, s, rad). Scale ladder 5 x 10^12 : 1.
- Floating origin required before casting to f32 for GPU.