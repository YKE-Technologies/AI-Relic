# Phase <N>: <Short Feature Title>

- **Status:** `Draft` | `Approved` | `In Progress` | `Verified`
- **Target Area:** Frontend | Rust Backend | Supabase | Docs
- **Depends On:** `<previous phase or gate>`

## 1. Goal (2-3 Sentences)
What concrete problem does this solve for HIP 88323 / YTEC commanders, and what does "done" look like?

## 2. Guardrails Check
- [ ] Hard-scoped to HIP 88323 (`560182888811`)
- [ ] Zero outbound public telemetry (no Raven Colonial / EDDN / EDSM / Inara writes)
- [ ] Preserves `f64` orbital physics & Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Keyring / `%APPDATA%` only)
- [ ] Local AI Core remains OFF by default (if touching Phase 7)

## 3. Data, Schema & IPC Changes
- **Local SQLite (`src-tauri/src/db/mod.rs`):**
- **Supabase Migration (`supabase/migrations/`):**
- **Tauri Commands / Events (`commands.rs` / `ipc.ts`):**

## 4. UI Surfaces
- Which existing tabs/panels change, or what new view/drawer is added?
- Responsive check required at `1280x760` and `1100x720`?

## 5. Verification Gate
1. Unit tests (`cargo test`, `npm.cmd run test`):
2. Build check (`npm.cmd run build`):
3. Live manual/browser acceptance check:
