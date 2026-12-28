---
id: "25"
title: "Nadir Tool-Call Loop: Result Feedback, Argument Honoring, JSON Stripping & Grammar Enforcement"
status: planned
target_version: "v1.6"
priority: p1
ai_connectivity: core
identity: Grok
depends_on:
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, relic-chat, reliability]
updated: 2026-12-27
---

# Plan 25: Nadir Tool-Call Loop — Result Feedback, Argument Honoring, JSON Stripping & Grammar Enforcement

> **Status:** Planned (`v1.6`)
> **Identity:** Grok
> **Depends on:** [[24-audit-multi-system-isolation-and-region-sync]]
> **Goal:** Make Nadir's 5 whitelisted tools actually answer the commander's question: run the tool first, give its result back to Nadir, respect the arguments Nadir emitted, and hide the raw tool JSON from the chat.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** Nadir's tool calls are fire-and-forget and only partly honored.
  1. **No result feedback.** `query_running_sidecar` (`src-tauri/src/ai_core/mod.rs:604-700`) returns `reply` + `tool_call`. `RelicChatPage.tsx:316-325` then runs `executeWhitelistedTool` and appends its output *below* Nadir's prose (`${res.reply}\n\n${toolOut}`). Nadir never sees the tool result, so its prose is written blind and can contradict the tool output shown under it.
  2. **Raw tool JSON is shown to the user.** `extract_whitelisted_tool_call` (`ai_core/mod.rs:491-524`) returns the proposal but never removes the fenced ```json block from `spoken`, so the chat bubble shows the raw `{"tool":...}` block.
  3. **Tool arguments are ignored.** The grammar (`relic-grammar.gbnf`) and `NADIR_SYSTEM_PROMPT` define `query_depot_bottleneck{system|depotName}`, `simulate_slot_plan{bodyName, facilityType}`, and `query_carrier_staging{system|commodity}`, but `executeWhitelistedTool` (`RelicChatPage.tsx:148-204`) ignores `args` for all three. Asking "what does Shore Refinery still need?" returns the system-wide top-5 commodity list.
  4. **Grammar is never applied.** `default_grammar_path()` (`ai_core/mod.rs:320`) is defined but never used, and the sidecar payload (`mod.rs:632-640`) sends no `grammar` field, so malformed tool JSON silently falls through (`from_str` error returns `Ok(None)`).
  5. **Whitelist check is bypassed in the UI.** `execute_relic_tool_check` (`commands.rs:892`) is registered in `lib.rs:265` but never invoked from `src/`; the frontend relies on its own `if` chain.
  6. **Dev Forum drops tool calls.** The forum submit path (`RelicChatPage.tsx:783-792`) posts `res.reply` and never executes `res.toolCall`.
- **Sequencing:** Runs in Stage 12 Nadir core, after Plan 35 `M35.1` (`<AiGate>` + Zero-AI Mode) and Plan 29's resource budget. **Prompt-edit sequencing:** `NADIR_SYSTEM_PROMPT` is edited by Plans 25, 26, 28, and 32; land those edits in the order `25 → 26 → 28 → 32`, and rebase onto whatever the earlier plans already changed rather than reverting it.
- **Non-Goals:** Adding new tools (see [[28-nadir-ingame-read-tools-flight-target-cargo-match]]) and multi-system carrier scoping (already tracked in [[24-audit-multi-system-isolation-and-region-sync]], item 9).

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

- **Local SQLite (`src-tauri/src/db/`):** No schema change.
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`):**
  - In `extract_whitelisted_tool_call`, return the spoken text with the fenced tool block removed; keep the block in the transcript record only.
  - Add an optional second pass: a new `query_ai_core_with_tool_result(prompt, system_context, tool_name, tool_result)` (or a `tool_result` parameter on `query_ai_core`) that appends `[TOOL_RESULT <name>]\n...` and asks Nadir for the final grounded answer. Cap at one tool round-trip per turn to bound CPU load while Elite Dangerous is running.
  - Optionally attach `"grammar"` (contents of `relic-grammar.gbnf`) to the sidecar payload behind a setting, after confirming the installed `llama-server` build accepts it.
  - **Grammar file paths:** the runtime grammar is `%APPDATA%\YTEC\AI-Relic\relic_core\relic-grammar.gbnf` (`default_grammar_path()` → `default_ai_dir()`); the repo copies `relic-lab/configs/relic-grammar.gbnf` and `relic-lab/outputs/relic-grammar.gbnf` (plus `relic-lab/outputs/nadir-v1/relic-grammar.gbnf`) are reference/training copies. Change the runtime app-data file and the repo reference copies together so they do not drift.
- **UI Surfaces (`src/components/relic/RelicChatPage.tsx`):**
  - Move `executeWhitelistedTool` into a pure module (e.g. `src/lib/relic/tools.ts`) that takes a state snapshot and returns `{ ok, text }`, so it can be unit-tested.
  - Honor args: `depotName` filters `snapshot.depots`/stations by name (case-insensitive, substring) and lists that depot's remaining resources; `commodity` filters carrier manifests; `bodyName`/`facilityType` scope `evaluateConstructionPlan` output or report "not found" with suggestions.
  - Call `executeRelicToolCheck` before executing any model-proposed tool.
  - Execute and display tool results in the Dev Forum path too.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M25.1** | Strip tool JSON from displayed reply; extract pure tool executor module | Rust unit test: reply containing a fenced tool block returns clean prose; Vitest for executor extraction. |
| **M25.2** | Honor `depotName`, `commodity`, `bodyName`, `facilityType` args | Vitest: `query_depot_bottleneck{depotName:"Shore Refinery"}` lists only that depot's remaining commodities; unknown names return a clear "not found" message. |
| **M25.3** | One-round tool-result feedback to Nadir; frontend whitelist check; forum tool execution | Manual dev check with sidecar running: Nadir's final prose matches the tool output; `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |

---

## 5. Risks & Edge Cases

- **Latency on CPU:** A second sidecar pass doubles response time on the 16 GB machine while the game runs. Make the feedback pass skippable when the tool output is a simple UI action (`focus_body`, `set_map_epoch`).
- **Grammar compatibility:** If the pinned `llama-server` build rejects or mishandles `grammar`, keep it off by default and rely on the existing parser.
- **Prompt injection via tool output:** Tool results are local app data, but still wrap them in a labeled block so Nadir treats them as data.
