---
id: "27"
title: "Nadir Conversation Memory & Relic Chat Reliability: Multi-Turn History, Offline Router Precision & Checksum Fallback"
status: planned
target_version: "v1.6"
priority: p2
ai_connectivity: high
identity: Grok
depends_on:
  - "[[25-nadir-tool-call-loop-feedback-and-arguments]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, relic-chat, reliability]
updated: 2026-12-27
---

# Plan 27: Nadir Conversation Memory & Relic Chat Reliability — Multi-Turn History, Offline Router Precision & Checksum Fallback

> **Status:** Planned (`v1.6`)
> **Identity:** Grok
> **Depends on:** [[25-nadir-tool-call-loop-feedback-and-arguments]]
> **Goal:** Let commanders hold a natural back-and-forth with Nadir, and remove small reliability traps in the Relic chat page.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:**
  1. **Single-turn only.** `query_running_sidecar` (`src-tauri/src/ai_core/mod.rs:632-640`) sends exactly two messages: the system prompt and the current prompt. Follow-ups like "and which carrier has it?" or "focus that one" have no memory of the previous turn.
  2. **Chat history is volatile.** `relicChatEntries` lives only in Zustand (`src/store/appStore.ts:83, 223`) and resets on reload, although every turn is already written to local `transcripts/session-YYYY-MM-DD.jsonl`.
  3. **Offline keyword router is too greedy.** When the sidecar is stopped, `handleSubmit` (`RelicChatPage.tsx`, deterministic router) routes any message containing `plan`, `point`, `t2`, `t3`, or `slot` to `simulate_slot_plan`, and anything containing `need` to `query_depot_bottleneck`, so unrelated questions (e.g. lore questions containing "plan") get a construction ledger instead of the standby message.
  4. **Stale checksum fallback.** `handleStartSidecar` (`RelicChatPage.tsx:400`) falls back to model SHA `ce3fd0c0…70fc6cf` when `pinnedModelSha256` is missing, while `ai_core/mod.rs:18`, `ipc.ts:480`, and `SettingsPage.tsx:82` pin Nadir v2.1 as `5e8d147a…af695`. If the fallback is ever used, verification fails with a confusing checksum mismatch.
- **Non-Goals:** Long-term semantic memory across days, or cloud sync of chats.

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
- **Tauri Commands (`commands.rs` / `ipc.ts`):** Extend `query_ai_core` with an optional `history: Vec<{role, content}>` (bounded, e.g. last 6 turns), inserted between the system prompt and the current user message. Strip tool JSON blocks from history entries. Add a token-budget trim so history + lore block + state fit in `--ctx-size 4096`.
- **UI Surfaces (`src/components/relic/RelicChatPage.tsx`):**
  - Pass recent `relicChatEntries` as history for both direct chat and the Dev Forum.
  - Replace substring keyword routing with explicit command prefixes (`bottleneck`, `carriers`, `plan`, `focus …`, `epoch …`) or whole-word matches, and show the standby hint otherwise.
  - Replace the fallback model SHA with the pinned Nadir v2.1 digest (ideally import one shared constant).

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M27.1** | Bounded multi-turn history through `query_ai_core` | Rust unit test: history trimming keeps the newest turns within budget and drops tool JSON. |
| **M27.2** | Offline router precision + checksum fallback fix | Vitest: "what is the plan for the Thargoid war?" no longer triggers `simulate_slot_plan` while offline; fallback SHA equals `NADIR_V2_MODEL_SHA256`. |
| **M27.3** | Verify conversational follow-ups | Manual dev check: "which depot needs steel most?" then "how many runs is that?" resolves "that". `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |

---

## 5. Risks & Edge Cases

- **Context overflow:** Lore RAG (budget 900) + state + history can exceed 4096 tokens; trim history first, then lore.
- **CPU cost:** Longer prompts slow prompt processing on CPU while the game runs; keep the history cap small.
- **Persona drift:** Older replies in history may carry off-voice phrasing; consider including only the last few turns.
