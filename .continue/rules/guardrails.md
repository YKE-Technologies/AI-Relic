---
name: Guardrails
description: Non-negotiable AI-Relic constraints and commands
alwaysApply: true
---

# Guardrails
1. Scope: HIP 88323 only (SystemAddress 560182888811). No multi-system tracking.
2. No outbound telemetry of build plans, cargo, journals, or notes to EDSM, EDDN, Inara, Raven Colonial, or any public API. Market lookups (Spansh/Ardent) are read-only.
3. Physics in f64 SI units (m, s, rad). Subtract camera position in f64 (`pos_f64 - camera_f64`) before casting to f32 for the GPU.
4. Local AI core (llama.cpp sidecar) is Phase 7 only: OFF by default, SHA-256 pinned, localhost bearer token, no shell or filesystem-write tools.
5. Never commit journals, OAuth tokens, Supabase service keys, or `C:\Users\` paths. Tokens go in Windows Credential Manager via the Tauri keyring.
6. Finish and verify each phase gate in docs/PLAN.md before starting the next.

# Commands (project root, PowerShell)
- `npm run dev` | `npm run build` (tsc + vite build, no Rust) | `npm run test` (vitest) | `npm run tauri dev`
- Rust: `cargo check --manifest-path src-tauri\Cargo.toml`

# Sources of truth
docs/PLAN.md, docs/ROADMAP.md, docs/HIP_88323_SURVEY.md, docs/LORE_IDENTITY.md. Read them with the file tool when needed. Do not answer from memory.