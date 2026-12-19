---
description: Project Context
---

# AI-Relic (YKE Technologies — HIP 88323 Colony Operations)

Standalone Windows desktop application dedicated exclusively to developing and coordinating the **HIP 88323** (`SystemAddress: 560182888811`) Elite Dangerous Trailblazers colony for **YKE Technologies (YTEC)**, framed diegetically as an authenticated pre-ban AI Relic salvaged from the California Nebula and suspended inside a YTEC fusion containment core.

## Read These First (Source of Truth)

Every architectural, mathematical, and visual decision is self-contained inside these tracked files. Do not rely on prior chat memory.

1. [docs/PLAN.md](docs/PLAN.md) — Frozen v1 architecture blueprint, schemas, IPC contracts, and original phase gates.
2. [docs/ROADMAP.md](docs/ROADMAP.md) — Living phase status tracker, post-v1 chronological roadmap (Phases 6B–11), and feature planning workflow (`docs/plans/`).
3. [docs/HIP_88323_SURVEY.md](docs/HIP_88323_SURVEY.md) — Exact astronomical bounds, unit conversions, barycentre parent reconstruction rules, scale ladder (`5 × 10^12 : 1`), and `f64` precision proof.
4. [docs/LORE_IDENTITY.md](docs/LORE_IDENTITY.md) — Canonical ED AI Relic lore, monochrome containment chassis, blackbody thermal spectrum (`Crimson ↔ Fusion Blue`), and Suspended Fusion Core UI motif.

## Locked Stack & Architecture

- **Desktop Runtime:** Tauri 2 (Rust backend + Windows WebView2 + React 19 + TypeScript + Vite + Tailwind CSS 4 + Three.js). Ships as a standalone taskbar-pinnable Windows `.exe`.
- **Local Persistence:** Embedded SQLite (`rusqlite`) in `%APPDATA%/YTEC/AI-Relic/` for local journal cache, HIP 88323 baseline snapshot, personal sandbox drafts, and offline operation.
- **Shared YTEC Backend:** Private Supabase project (Postgres + Row-Level Security + Discord OAuth + explicit YTEC member allowlist with `architect` and `hauler` roles). Serves Global HIP 88323 system data, live build plans, depot progress, and staged carrier inventories to authenticated colleagues immediately on login.
- **Fleet Carrier Telemetry:** Frontier cAPI OAuth2 PKCE (`/fleetcarrier`, rate-limited with >=15 min cooldown or event trigger) for authoritative carrier manifests, with local `CargoTransfer` + `Market.json` + `CarrierLocation` journal fallback.
- **Community Market Sourcing:** Strictly **one-way read-only** lookups (Spansh / Ardent) for nearby commodity supply.

## Non-Negotiable Guardrails

1. **Single-System Focus:** Hard-scoped to **HIP 88323** (`560182888811`). Do not drift into a general-purpose multi-system Elite Dangerous tracker.
2. **Zero Outbound Public Telemetry:** Never transmit YTEC build plans, carrier cargo, journals, or research notes to Raven Colonial, EDDN, EDSM, or Inara. (Optional per-user external sync is strictly deferred to Post-v1.)
3. **`f64` Physics + Floating Origin Only:** All Keplerian 4D propagation, parent-chain transforms, and distance calculations run in `f64` SI units (`m`, `s`, `rad`). Never pass raw world meters directly to GPU `float32`; always apply either per-parent hierarchical compression or camera-relative Floating Origin subtraction (`pos_f64 - camera_f64`) before casting to `f32`.
4. **Local AI Core Parked & Off by Default:** The bundled `llama.cpp` sidecar belongs strictly in **Phase 7**, ships **OFF by default**, downloads nothing until opted in, pins SHA-256 checksums for both binary and GGUF weights, binds `127.0.0.1` with a per-session random bearer token, and never receives shell/filesystem write tools or unconfirmed external write access.
5. **Privacy & Hygiene:** Never commit personal ED journals, OAuth tokens, Supabase service keys, or machine-specific user paths (`C:\Users\...`) to tracked files. Store user tokens in Windows Credential Manager via Tauri keyring.
6. **Chronological Phase Discipline:** Complete and verify each phase's acceptance gate in [docs/PLAN.md](docs/PLAN.md) before starting the next phase.


## Commands & Environment

- Windows + PowerShell. No bash syntax.
- Dev: `npm run dev` | Build: `npm run build` | Test: `npm run test` | App: `npm run tauri dev`
- Rust: `cargo check --manifest-path src-tauri\Cargo.toml`
- Directory map: see `.continue/project_map.md`.
- Never edit `dist/` or `src-tauri/target/`.