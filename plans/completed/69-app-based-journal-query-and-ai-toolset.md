---
id: "69"
title: "App-Based Journal Query & AI Toolset Integration"
status: completed
target_version: "v1.6.5"
priority: p2
ai_connectivity: low
identity: Grok
depends_on:
  - "[[41-global-npc-encounter-registry]]"
  - "[[53-release-ready-mcp-cli-and-view-control]]"
  - "[[56-ai-toolset-cli-hardening-and-bridge-test-coverage]]"
  - "[[58-npc-dossier-incident-cross-reference]]"
shipped_modules: []
tags: [plan, grok, proposed, brainstorm, journal, mcp, control-bridge, ai-toolset]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/69-app-based-journal-query-and-ai-toolset.md in full. Do NOT start implementation until Dylan has approved this proposed plan and locked Open Decisions D1-D5 in Section 6. Once approved, implement the locked slice following the AI-Relic Plan -> Implement -> Review loop: build only what the locked decisions authorize, keep Zero-AI Mode and Local-Only Mode intact (and keep Nadir's 10-tool charter untouched unless D4 explicitly unlocks it), do not commit or push, run cargo check --all-targets --jobs 2, cargo test --jobs 2, npx.cmd tsc --noEmit, and npx.cmd vitest run --maxWorkers=2 only when Elite Dangerous is closed, and leave Plan 69 in plans/backlog/ for Grok review in plans/review/69-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 69: App-Based Journal Query & AI Toolset Integration

> **Identity: Grok**
> **Status:** **PROPOSED (Brainstorm — Do Not Batch-Implement).** Needs Dylan's explicit go-ahead and answers to Open Decisions D1–D5 before any source code is edited.
> **Source:** Dylan (2026-12-28 voice) asked how to route natural-language journal questions (like "give me information on Ariel") through AI-Relic's own journal pipeline and AI toolset instead of an external assistant grepping raw `Journal.*.log` files. Grounded in a 2026-12-28 read-only audit of `src-tauri/src/journal/`, `src-tauri/src/db/`, `src-tauri/src/commands.rs`, `src-tauri/src/control_bridge.rs`, `scripts/relic-ctl.ps1`, `src-tauri/src/ai_core/`, and `src/lib/relic/tools.ts`.

---

## 1. Motivating Case Study: "Give Me Information on Ariel"

On 2026-12-28, answering "give me information on Ariel" required running `Select-String` across 15 raw `Journal.*.log` files in `%USERPROFILE%\Saved Games\Frontier Developments\Elite Dangerous`. Ariel turned out to be `$npc_name_decorate:#name=ARIEL;`, a Dangerous-rank Type-9 Heavy NPC trader encountered twice at the trading beacon near `HIP 88323 A 2`:
- **2026-12-28T20:33Z** (`Journal.2026-12-28T105133.01.log`, lines 1707–1721): flying for `YKE Technologies`, appeared in `ShipTargeted` and `ReceiveText` (`$Mission_Collect_MessengerChat1`, 81 Tea to Evangelisti Reach for 979,282 CR). Shields dropped 100% -> 0%, hull 100% -> ~90%, Drive subsystem targeted, followed by Dylan's local `SendText` (*"We know who you work for. We know where it is."*) and supercruise departure to Evangelisti Reach.
- **2026-12-22** (`Journal.2026-12-22T030957.01.log`, lines 266–267): flying for `HIP 69738 Independent Union` at the same beacon, advertising 63 Geological Equipment to Shore Refinery.

### What AI-Relic's Database Already Knew vs. What It Missed
- **Already captured in SQLite (~70% of the answer):** `npc_encounters` (`src-tauri/src/db/npc_encounters.rs:22`) already ingests `$npc_name_decorate:` pilots from `ShipTargeted` (`src-tauri/src/journal/npc_encounters.rs:280-410`) and attaches NPC `ReceiveText` lines (`Channel == "npc"`, `handle_receive_text` at `src-tauri/src/journal/npc_encounters.rs:456-477`) into `comms_lines_json` within a 2-minute window. `db::get_npc_dossier` (`src-tauri/src/db/npc_encounters.rs:752`) already returns Ariel's rank, ship, faction, legal status, bounty, sighting timestamps, system/body/station, `comms_lines`, `journal_file`, and Plan 58's killer cross-reference (`query_npc_killer_incidents` at `src-tauri/src/db/npc_encounters.rs:688`).
- **Why the assistant still had to grep raw files:**
  1. **No bridge exposure:** None of AI-Relic's ~20 journal query commands in `src-tauri/src/commands.rs` are exposed over the release Control Bridge (`127.0.0.1:47321`, `src-tauri/src/control_bridge.rs:561-625`) or `scripts/relic-ctl.ps1`.
  2. **Derived-table blind spots:** `apply_journal_event` (`src-tauri/src/journal/parser.rs:669`) parses each JSON line, dispatches to domain handlers, and **discards the raw JSON**. No raw event table exists. Specifically for Ariel, derived tables dropped: (a) `ShipTargeted` shield/hull/subsystem health progression, (b) `SendText` (zero references to `SendText` exist anywhere in `src-tauri/`; `comms_messages` at `src-tauri/src/db/mod.rs:420` is Squadron E2EE chat, not Elite Dangerous journal chat), (c) non-NPC `ReceiveText` or NPC `ReceiveText` outside the 2-minute target window, and (d) chronological navigation breadcrumbs (`SupercruiseEntry`/`SupercruiseExit`/`ApproachBody`, which mutate `pilot_state` in place at `src-tauri/src/journal/parser.rs:853-1055`).

---

## 2. Verified Codebase Reuse Inventory

### 2.1 Exists and Is Reusable Today

| Layer | Concrete Asset | Location | Notes |
|---|---|---|---|
| **Journal directory & backfill** | `resolve_journal_dir`, `default_ed_journal_dir` | `src-tauri/src/journal/mod.rs:32-50` | Resolves configured `ed_journal_path` or default ED Saved Games folder |
| **Unified backfill** | `run_pending_backfills` | `src-tauri/src/journal/parser.rs:90-175` | Single-pass idempotent scan of all `Journal.*.log` files gated by `app_settings` keys; never touches `journal_cursor` |
| **Live dispatch** | `apply_journal_event` | `src-tauri/src/journal/parser.rs:669-1485` | Central hook where every parsed JSON event (`ev: &Value`) flows through |
| **NPC & incident tables** | `npc_encounters`, `list_npc_encounters`, `get_npc_dossier`, `query_npc_killer_incidents` | `src-tauri/src/db/npc_encounters.rs:22, 482, 688, 752`; `commands.rs:5517-5545` | Already stores NPC sightings, factions, ships, NPC `ReceiveText` (`comms_lines_json`), and Plan 58 death cross-refs |
| **Other derived journal tables** | `cockpit_incidents` (`db/incidents.rs:30`), `pilot_missions` & `mission_faction_effects` (`db/bgs_missions.rs:23-54`), `system_bodies`/`system_stations`/`system_bgs_snapshots`/`managed_systems`/`ytec_systems` (`db/mod.rs:244-655`), `carrier_jump_schedule` (`journal/carrier_jumps.rs:45`), `npc_crew_members` & `suit_loadouts` (`db/on_foot_crew.rs:102-138`), `pilot_cost_events` (`db/cost_ledger.rs:87`), `pilot_finance_events` & `pilot_exploration_log` (`db/mod.rs:661-680`), `hangar_ships` (`db/hangar.rs:24`), `colonization_events` (`db/colonization_timeline.rs:28`) | `src-tauri/src/db/*.rs`, `commands.rs:5517-6010` | Rich, structured local SQLite coverage across Plans 41–61 |
| **SQLite FTS5 precedent** | `lore_fts` (`porter unicode61`), `episodes_fts`, `lore_records_fts` | `src-tauri/src/db/mod.rs:148-180`; `ai_core/domain_intel.rs:315`; `ai_core/lore_vault.rs:607` | FTS5 is already compiled into bundled SQLite and used in production |
| **Bounded table pruning** | `prune_bounded_tables` | `src-tauri/src/db/mod.rs:190-240` | Caps high-volume log tables (`mining_yield_events`, `pilot_finance_events`, `system_bgs_snapshots`) and runs `PRAGMA wal_checkpoint(TRUNCATE)` |
| **Release Control Bridge (MCP)** | `control_bridge.rs` (`127.0.0.1:47321`), `build_tools_list`, `handle_tool_call`, `handle_get_hip88323_context_tool` | `src-tauri/src/control_bridge.rs:22, 561-625, 984, 1001, 1189` | Compiled in release builds, bearer-token authenticated via `%APPDATA%\YTEC\AI-Relic\control-bridge.json`, reads `state.db.lock()` directly in Rust with zero frontend round-trip, works even when Zero-AI Mode is ON |
| **CLI wrapper** | `scripts/relic-ctl.ps1` (`Invoke-BridgeTool`) | `scripts/relic-ctl.ps1:189, 260-390` | Discovers port/token automatically and calls MCP `tools/call` on `127.0.0.1:47321` |
| **Hardware budget guards** | `DEFAULT_VRAM_FLOOR_MIB` (2048 MiB), `MEMORY_PRESSURE_FREE_RAM_MIB` (1536 MiB) | `src-tauri/src/ai_core/resource_budget.rs:14-16` | Protects Elite Dangerous on Dylan's 16 GB RAM / RTX 3070 PC |

### 2.2 Would Need to Be Built

- **Read-only entity fan-out query** (`lookup_journal_entity`) joining across existing SQLite tables for a single name/term.
- **Structured journal event query** (`query_journal_events`) supporting event-type, text, system, time-range, limit, and surrounding-context filters (backed either by a bounded reverse scan of `Journal.*.log` or an optional SQLite FTS5 archive).
- **Control Bridge MCP tool registration + `relic-ctl.ps1` subcommands** (`lookup`, `journal`) so external assistants (Eve) can query the running app over `127.0.0.1:47321`.
- *(Optional, gated by Open Decision D4)* Wiring the same read-only IPC command into Nadir's in-app toolset (`src/lib/relic/tools.ts:824-842`, currently a locked 10-tool charter).

---

## 3. Brainstorm: Concrete Approaches Evaluated

### Approach A — Entity Lookup Fan-Out (`lookup_journal_entity`) Over Existing Derived Tables
- **How it works:** A single Rust query module (`src-tauri/src/db/journal_query.rs`) accepts `{ query: string, limit?: number }` and fans out case-insensitively across existing SQLite tables: `npc_encounters` (via `list_npc_encounters` / `get_npc_dossier` + Plan 58 killer incidents), `system_stations`, `system_bodies`, `managed_systems` / `ytec_systems`, `system_bgs_snapshots` (factions), `pilot_missions`, `cockpit_incidents`, `fleet_carriers` / `carrier_jump_schedule`, `npc_crew_members`, and `pilot_cost_events`. Returns a structured JSON bundle grouped by entity type with match counts.
- **Reuses:** 100% of existing SQLite tables (`db/npc_encounters.rs`, `db/incidents.rs`, `db/bgs_missions.rs`, `db/mod.rs`, `db/on_foot_crew.rs`, `db/cost_ledger.rs`, `journal/carrier_jumps.rs`) and `state.db.lock()` directly in Rust.
- **Must build:** One read-only Rust fan-out helper + Tauri IPC command + Control Bridge tool + unit tests.
- **Rough size:** **S**
- **Tradeoffs:** Fastest (<10 ms), zero schema migrations, zero DB growth, zero backfill. Immediately answers "who/what is X?" for NPCs, stations, bodies, systems, factions, carriers, crew, and missions. **Blind spot:** cannot retrieve unindexed event details like `SendText`, `ShipTargeted` shield/hull/subsystem telemetry, or `SupercruiseExit` breadcrumbs.

### Approach B — Generic Structured Journal Event Query (`query_journal_events`) via Bounded File Scan
- **How it works:** A Rust command + bridge tool accepting structured filters `{ eventTypes?: string[], text?: string, system?: string, fromTs?: string, toTs?: string, limit?: number, contextLines?: number, maxFiles?: number }`. Walks `Journal.*.log` in `resolve_journal_dir(conn)` newest-first (bounded by `maxFiles`, default 15–20, or `fromTs`), tracks `Location`/`FSDJump` system context per file, matches filters on parsed JSON, and optionally includes `±contextLines` surrounding events plus `journal_file` and `line_no`.
- **Reuses:** `resolve_journal_dir` (`src-tauri/src/journal/mod.rs:42`), existing `serde_json` line-parsing pattern from `parser.rs`.
- **Must build:** Bounded reverse-file scanner in `src-tauri/src/journal/query.rs` (filtering noisy `Music`/`Status` events by default, capping output bytes), Tauri IPC command, Control Bridge tool, unit tests.
- **Rough size:** **S–M**
- **Tradeoffs:** Zero SQLite bloat, zero backfill, **100% fidelity** on every ED journal event (immediately sees Ariel's shield/hull drop, Drive subsystem target, Dylan's `SendText`, and Evangelisti Reach drop). **Limitation:** linear scan over files — fast (~20–100 ms) for the last 15–30 journals, slower if searching years of logs without a date/file cap.

### Approach C — Bounded Raw/Summary Journal Archive Table + SQLite FTS5 (`journal_events` + `journal_events_fts`)
- **How it works:** Adds a local-only table `journal_events(id, timestamp, event_type, system_name, summary_text, raw_json, journal_file, line_no)` plus `journal_events_fts USING fts5(event_type, system_name, summary_text, raw_json, tokenize='porter unicode61')` fed from `apply_journal_event` (`parser.rs:669`) and populated once by `run_pending_backfills` (`parser.rs:90`). Bounded by `prune_bounded_tables` (`db/mod.rs:190`) to e.g. last 50,000 events or 90 days, skipping noisy events (`Music`, `Status`, `Scan` spam if desired).
- **Reuses:** SQLite FTS5 (`lore_fts` pattern at `db/mod.rs:148`), `run_pending_backfills` (`parser.rs:90`), `prune_bounded_tables` (`db/mod.rs:190`).
- **Must build:** Schema + FTS5 triggers/sync, compact event summarizer, backfill hook, prune rule, query command, tests.
- **Rough size:** **M**
- **Tradeoffs:** Millisecond full-text and structured queries across months of history without touching disk logs. **Cost:** ~20–50 MB SQLite growth for 50k raw events (plus FTS5 index), extra write work during live ingest and backfill, and another bounded table to maintain. Worth building **only if** bounded file scanning (Approach B) proves too slow for deep historical queries.

### Approach D — Control Bridge + `relic-ctl.ps1` Exposure (External AI Seam) + Optional In-App Nadir Tool
- **How it works:** Registers `lookup_journal_entity` and `query_journal_events` as release-mode MCP tools in `control_bridge.rs` (`build_tools_list` at `:561`, `handle_tool_call` at `:1001`, mirroring `get_hip88323_context` at `:1189`) and adds `relic-ctl lookup <query>` and `relic-ctl journal [filters]` subcommands to `scripts/relic-ctl.ps1`. Because `control_bridge.rs` runs in release builds over `127.0.0.1:47321` with bearer auth and direct `state.db.lock()` access, Eve (or any local MCP client) queries the running app in one call instead of shelling out to grep raw files — with **Zero-AI Mode fully respected**.
- **Reuses:** `control_bridge.rs` auth/HTTP/MCP server (`:561-1200`), `scripts/relic-ctl.ps1` (`Invoke-BridgeTool` at `:189`).
- **Must build:** 2 tool schemas + dispatch arms in `control_bridge.rs`, 2 subcommands in `scripts/relic-ctl.ps1`, bridge unit tests (mirroring `release_tool_get_hip88323_context_reads_in_memory_seeded_snapshot` at `control_bridge.rs:1544`). Optionally (only if D4 is approved): add a read-only tool to Nadir (`src/lib/relic/tools.ts:824-842`).
- **Rough size:** **S** (bridge + CLI) / **S–M** (if also wired into Nadir).
- **Tradeoffs:** Unlocks seamless app-based querying for external assistants immediately with zero UI churn and zero LLM overhead. Requires the Local Control Bridge toggle (`Settings -> Diagnostics -> Local Control Bridge`) to be enabled when the assistant queries.

### Approach E — Local Semantic Search / Embeddings *(Not Recommended Now)*
- **How it works:** Run a local embedding model (ONNX or `llama-server --embedding`) over journal summaries and store vectors in SQLite.
- **Rough size:** **L**
- **Why it is a poor fit here:**
  1. **Hardware cost on Dylan's PC (16 GB RAM / RTX 3070 8 GB VRAM):** Competes directly with Elite Dangerous and `resource_budget.rs`'s 2048 MiB free-VRAM floor (`:14`) and 1536 MiB free-RAM guard (`:16`).
  2. **Zero-AI Mode conflict:** Violates the Zero-AI guarantee (zero model downloads, zero sidecar processes) unless gated behind Nadir opt-in.
  3. **Worse accuracy on ED data:** Elite Dangerous journals are dominated by exact identifiers (`ARIEL`, `HIP 88323 A 2`, `YKE Technologies`, `81 Tea`, `979,282 CR`, `$npc_name_decorate`). Structured SQL + FTS5/substring search beats vector similarity on exact names, numbers, and timestamps, while the calling assistant (Eve or Nadir) already handles natural-language intent and synonyms before issuing the structured query.
  4. **When to revisit:** Only if Dylan later wants fuzzy thematic search over hundreds of long freeform `field_logs` or roleplay `SendText` transcripts.

---

## 4. Recommended Minimal First Slice

Ship **Approach A + Approach B + Approach D (bridge & CLI only)** as **Slice 1 (Size: S–M)** — zero new SQLite tables, zero migrations, zero backfills, zero hardware/VRAM impact:

1. **`lookup_journal_entity(query, limit)` (`src-tauri/src/db/journal_query.rs`)**: Read-only fan-out across `npc_encounters` (+ Plan 58 killer incidents), `system_stations`, `system_bodies`, `managed_systems`/`ytec_systems`, `system_bgs_snapshots`, `pilot_missions`, `cockpit_incidents`, `carrier_jump_schedule`, `npc_crew_members`, and `pilot_cost_events`.
2. **`query_journal_events(filters)` (`src-tauri/src/journal/query.rs`)**: Bounded reverse scan over the most recent `maxFiles` (default 15, max 100) `Journal.*.log` files in `resolve_journal_dir(conn)` with filters for `eventTypes`, `text`, `system`, `fromTs`, `toTs`, `limit` (default 50, max 200), and `contextLines` (0–5) so surrounding events (`ShipTargeted` shield/hull, `SendText`, `SupercruiseExit`) come back in one shot.
3. **Control Bridge + `relic-ctl.ps1` (`src-tauri/src/control_bridge.rs`, `scripts/relic-ctl.ps1`)**: Expose both as release-mode MCP tools on `127.0.0.1:47321` and add `relic-ctl lookup <query>` and `relic-ctl journal [--text ...] [--event ...] [--system ...] [--context N] [--files N]`.
4. **How "give me information on Ariel" works after Slice 1:** Eve runs one `relic-ctl lookup "Ariel"` (instant dossier from SQLite) and, if deeper play-by-play is needed, one `relic-ctl journal --text "Ariel" --context 5` (shield/hull drop, `SendText`, supercruise departure) — all through AI-Relic's own pipeline, with no manual file hunting.
5. **Defer Approach C (`journal_events` + FTS5)** to a follow-up Slice 2 only if Dylan regularly asks questions spanning months of journals where the bounded file scan is too slow.

---

## 5. Privacy & Safety Guardrails

- **Local-only:** Neither `lookup_journal_entity` nor `query_journal_events` touches Supabase or network sync; works identically in Local-Only Mode and Zero-AI Mode.
- **Player CMDR boundary:** `npc_encounters` already fails closed on player CMDRs (`classify_pilot` at `src-tauri/src/journal/npc_encounters.rs:28`). Raw `query_journal_events` stays strictly on loopback `127.0.0.1:47321` behind the bearer token, never synced.
- **Bounded payloads:** Hard caps on `limit`, `maxFiles`, `contextLines`, and response byte size prevent a broad query from stalling the bridge or blowing up an assistant's context window.

---

## 6. Open Decisions (Awaiting Dylan's Go-Ahead)

- **D1 — Slice 1 backing store:** Confirm starting with **Approach A (derived SQLite fan-out) + Approach B (bounded recent-file scan, default 15 files)** and deferring **Approach C (`journal_events` + FTS5 SQLite archive)** unless deep multi-month queries need it — or do you want FTS5 from day one?
- **D2 — Default scan window for `query_journal_events`:** Is `default maxFiles = 15` (hard cap `100`) and `default limit = 50` (hard cap `200`) with `contextLines` `0..=5` the right balance of speed and coverage?
- **D3 — `SendText` / local chat capture:** Should `SendText` stay accessible only via `query_journal_events` (zero DB storage), or should AI-Relic also capture `SendText` into a lightweight local-only journal comms log?
- **D4 — In-app Nadir charter:** Keep Slice 1 strictly on the Control Bridge (`127.0.0.1:47321`) + `relic-ctl.ps1` (leaving Nadir's 10-tool charter in `src/lib/relic/tools.ts` untouched), or also expose `lookup_journal_entity` as an 11th read-only tool for Nadir?
- **D5 — Output redaction:** Should `query_journal_events` strip or mask machine-specific paths via `sanitize_path_label` (`src-tauri/src/journal/mod.rs:53`) and omit noisy high-frequency events (`Music`, `Status`) by default unless explicitly requested in `eventTypes`?
