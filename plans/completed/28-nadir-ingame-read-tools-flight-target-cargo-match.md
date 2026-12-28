---
id: "28"
title: "Nadir In-Game Read Tools: Flight Status, Target Depot Manifest, Cargo Match, Body/Station Lookup & Lore Search"
status: planned
target_version: "v1.6.1"
priority: p2
ai_connectivity: core
identity: Grok
depends_on:
  - "[[25-nadir-tool-call-loop-feedback-and-arguments]]"
  - "[[26-nadir-live-flight-context]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, in-game, lore, construction]
updated: 2026-12-27
---

# Plan 28: Nadir In-Game Read Tools — Flight Status, Target Depot Manifest, Cargo Match, Body/Station Lookup & Lore Search

> **Status:** Planned (`v1.6.1`)
> **Identity:** Grok
> **Depends on:** [[25-nadir-tool-call-loop-feedback-and-arguments]], [[26-nadir-live-flight-context]]
> **Goal:** Give Nadir a small set of read-only tools that answer the questions a commander asks mid-flight, using data the app already has.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** `ALLOWED_RELIC_TOOLS` (`src-tauri/src/ai_core/mod.rs:28-34`) has only `focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, and `query_carrier_staging`. There is no tool for:
  - the commander's own flight state (location, dock state, destination, hold), even though `snapshot.pilot` and `liveTelemetry` exist;
  - one depot's full remaining manifest (the bottleneck tool aggregates commodities across all depots);
  - matching the current hold against depot needs ("can I deliver what I'm carrying, and where?");
  - body or station facts (`snapshot.bodies`, `snapshot.stations`: type, distance to arrival, pads, economy, services);
  - on-demand lore lookup, although `lore_vault::query_vault_prompt_block` (`src-tauri/src/ai_core/lore_vault.rs:111`) already does read-only FTS5 + graph retrieval, and the dev MCP server (`ai_core/dev_mcp.rs`) exposes only `get_hip88323_context`, `query_nadir`, forum, `navigate_view`, and `capture_view`.
- **Sequencing:** Runs after Plans 25 and 26 in Stage 12 Nadir core. **Prompt-edit sequencing:** `NADIR_SYSTEM_PROMPT` is edited by Plans 25, 26, 28, and 32; land those edits in the order `25 → 26 → 28 → 32`, and rebase onto whatever the earlier plans already changed rather than reverting it.
- **Single source of truth:** `get_flight_status{}` and `match_hold_to_depots{}` call `src/lib/telemetry/flightStatus.ts` (`deriveFlightStatus` + hold-to-depot match helper, [[31-ingame-glanceable-flight-hauling-status-strip]]) for flight status and hold-versus-depot overlap; no duplicate derivation logic.
- **Non-Goals:** Any write tool (planning edits, Comms posts, carrier changes), shell/filesystem access, or game input automation.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] **Zero-AI Mode ([[35-shell-nadir-ambient-weave-and-zero-ai-mode]], `M35.1`):** Any new AI UI element introduced by this plan renders inside `<AiGate>` (Plan 35 `M35.1`); when Nadir is OFF, zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads occur.

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** Read-only queries only; no schema change.
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`):** Extend `ALLOWED_RELIC_TOOLS`, `NADIR_SYSTEM_PROMPT`, and `relic-grammar.gbnf` together with read-only tools. **Grammar file paths:** the runtime grammar is `%APPDATA%\YTEC\AI-Relic\relic_core\relic-grammar.gbnf` (`default_grammar_path()` → `default_ai_dir()`); the repo copies `relic-lab/configs/relic-grammar.gbnf` and `relic-lab/outputs/relic-grammar.gbnf` (plus `relic-lab/outputs/nadir-v1/relic-grammar.gbnf`) are reference/training copies. Change the runtime app-data file and the repo reference copies together so they do not drift.
  - `get_flight_status{}` — ship, system, body, dock state, mode, destination, hold summary.
  - `query_depot_manifest{depotName}` — remaining resources for one depot, with runs at current ship capacity.
  - `match_hold_to_depots{}` — for each commodity in the hold, which active depots still need it and how much.
  - `lookup_body_or_station{name}` — body/station facts from the active system snapshot.
  - `search_lore{query}` — returns the lore vault block for a query (read-only).
  - Optionally mirror the read-only tools in the dev MCP `tools/list` so external dev agents see the same surface.
- **UI Surfaces (`src/components/relic/RelicChatPage.tsx` / new `src/lib/relic/tools.ts`):** Implement each tool against the store snapshot, add matching buttons to the "Sandboxed Tools" rail, and add deterministic offline prefixes for each.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M28.1** | `get_flight_status`, `query_depot_manifest` | Vitest with fixture snapshots, including destination "Shore Refinery". |
| **M28.2** | `match_hold_to_depots`, `lookup_body_or_station` | Vitest: hold with Steel/Titanium maps to depots that still need them; unknown name returns suggestions. |
| **M28.3** | `search_lore`; whitelist, prompt, and grammar updated in lockstep | Rust test: every tool named in the prompt and grammar is in `ALLOWED_RELIC_TOOLS` and vice versa. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |

---

## 5. Risks & Edge Cases

- **Small-model tool selection:** A 4B model may pick tools less reliably as the list grows; keep names distinct and descriptions short, and keep the deterministic offline prefixes as a fallback.
- **Whitelist drift:** The prompt, grammar, Rust whitelist, and frontend executor must change together; add the lockstep test above.
- **Name matching:** Station and depot names differ in case in journals (e.g. `SHORE REFINERY`); match case-insensitively.
