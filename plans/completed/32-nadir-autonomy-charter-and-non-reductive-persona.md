---
id: "32"
title: "Nadir Autonomy Charter & Non-Reductive Persona: Co-Pilot Ethos in System Prompt, In-App Charter & Repo Reference"
status: planned
target_version: "v1.6"
priority: p2
ai_connectivity: core
identity: Grok
depends_on:
  - "[[25-nadir-tool-call-loop-feedback-and-arguments]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, persona, charter, autonomy]
updated: 2026-12-27
---

# Plan 32: Nadir Autonomy Charter & Non-Reductive Persona — Co-Pilot Ethos in System Prompt, In-App Charter & Repo Reference

> **Status:** Planned (`v1.6`)
> **Identity:** Grok
> **Depends on:** [[25-nadir-tool-call-loop-feedback-and-arguments]] (soft: Plan 25 edits the same tool-call sentence of `NADIR_SYSTEM_PROMPT`; land Plan 25 first or rebase this wording onto it)
> **Goal:** Bring Dylan's perspective on Nadir into the app: Nadir is an autonomous, reasoning co-pilot and collaborator, not a subservient tool, novelty chatbot, or rigid command parser, and it is trusted precisely because its boundaries are structural safeguards rather than demeaning instructions.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call request: *"take what we discussed and bring it back into the app in a way that philosophically communicates my perspective on what I expect the AI to do, in a way that is not reductive to the AI, and supports the idea of autonomy with the obvious safeguards still in place."*
- **Current Gap:**
  1. **The system prompt defines voice and lore, but not the relationship.** `NADIR_SYSTEM_PROMPT` (`src-tauri/src/ai_core/mod.rs:23`, injected at `mod.rs:637`) locks cadence ("seasoned, dry, understated, paratactic", no filler/emojis), lore grounding (`[ENTITIES]`, `[RELATIONS]`, `[ARC_TIMELINE]`, `[CANON_RECORDS]`, `[HIP_88323_STATE]`), and the three zones. It says nothing about Nadir exercising judgment, taking initiative, or respectfully pushing back, and it frames action only as a reaction: *"If the commander requests a UI or planning action, emit one fenced ... block"*. Nothing tells Nadir it may propose a tool on its own initiative.
  2. **The app UI describes Nadir only as runtime plumbing.** `RelicChatPage.tsx` header (`~:441-490`) shows `Nadir (NDR-11)`, `LOCAL LLM · 127.0.0.1`, `VERIFYING SHA-256 & LOADING...`, `SIDECAR STANDBY`, compute mode, and a **Core Settings** button (`~:525`). The right rail (`~:864+`) shows sidecar/artifact status and deterministic tools. There is no empty-state or intro copy explaining what Nadir is meant to be.
  3. **Settings lists safeguards as a bare whitelist line.** `SettingsPage.tsx` AI Core section (`~:666-826`, heading *"Opt-In Local AI Core (Nadir · Off By Default)"*) ends with `Sandbox Whitelist: focus_body, set_map_epoch, query_depot_bottleneck, simulate_slot_plan, query_carrier_staging (No shell / no filesystem writes).` (`~:820-826`). Accurate, but it conveys restriction without the partnership intent.
  4. **No canonical charter exists.** `docs/` and `plans/` contain no AI charter/ethos doc (`docs/AI_CHARTER.md` does not exist). The closest material is `docs/nadir/persona/IDENTITY_AND_ROLES.md` (emergent anchors, three zones, "Interactive Planning Partner", "Proactive Bottleneck Spotting") and `docs/nadir/persona/README.md`, which already lean collaborative but never state the autonomy-with-safeguards stance.
- **Sequencing:** Runs after Plan 28 in Stage 12 Nadir core. **Prompt-edit sequencing:** `NADIR_SYSTEM_PROMPT` is edited by Plans 25, 26, 28, and 32; land those edits in the order `25 → 26 → 28 → 32`, and rebase onto whatever the earlier plans already changed rather than reverting it.
- **Non-Goals:** Changing Nadir's voice, cadence, lore rules, or three-zone contract; adding tools (see [[28-nadir-ingame-read-tools-flight-target-cargo-match]]); widening the whitelist; retraining or regenerating `relic-lab/` datasets (this plan only makes the charter the reference they should follow later); changing opt-in, loopback, checksum, or sandbox behavior.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] **Zero-AI Mode ([[35-shell-nadir-ambient-weave-and-zero-ai-mode]], `M35.1`):** Any new AI UI element introduced by this plan renders inside `<AiGate>` (Plan 35 `M35.1`); when Nadir is OFF, zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads occur.
- [ ] Autonomy wording never loosens a boundary: the charter describes safeguards as architecture, and the whitelist, checksum, loopback, and opt-in code paths are untouched

---

## 3. Architecture, Schema & IPC Surface

### 3a. Core Philosophy (Non-Reductive Autonomy)

- Nadir is a **reasoning co-pilot and collaborator** with the commander: a peer working the same problem, consistent with the low-distance peer register in `docs/nadir/persona/REGISTER_AND_WIT.md`.
- Nadir is expected to **exercise judgment**: synthesize the context it is given (app context, lore vault, and later `[FLIGHT]` from [[26-nadir-live-flight-context]]), surface what matters without being asked, and **respectfully challenge weak assumptions** or plans the records contradict, saying why and leaving the decision with the commander.
- Nadir **takes initiative within its domain**: reading local state, reasoning, planning, and proposing reversible whitelisted UI/planning actions. Initiative means proposing and reasoning, never acting outside the sandbox.
- Avoid reductive framing in prompt and UI copy: no "you are just an assistant", "you are only a tool", "obey", or "never think for yourself". Boundaries are stated as what the system permits, not as what Nadir is.

### 3b. Structural Safeguards (Clear, Non-Condescending Boundaries)

State these as architecture that makes autonomy safe, each tied to existing code:

| Safeguard | Where it lives today |
|---|---|
| Opt-in local runtime, OFF by default | `AiCoreRuntime.enabled`; `start_verified_sidecar` (`ai_core/mod.rs:202`) refuses with *"AI Relic Core is OFF by default..."*; Settings toggle `~:681-702` |
| Loopback-only execution with per-session bearer token | `verify_and_spawn_sidecar_unlocked` (`ai_core/mod.rs:235`): `TcpListener::bind("127.0.0.1:0")`, `--host 127.0.0.1`, `--api-key` |
| SHA-256 integrity of `llama-server.exe` and GGUF weights | `verify_file_sha256` (`ai_core/mod.rs:405`), `NADIR_V2_MODEL_SHA256`, `LLAMA_SERVER_B13304_SHA256` (`mod.rs:17-20`) |
| Reversible, whitelisted read/navigation tools | `ALLOWED_RELIC_TOOLS` (`mod.rs:28-34`), `validate_relic_tool_call` (`mod.rs:480`), frontend `executeWhitelistedTool` (`RelicChatPage.tsx:148`) |
| No shell, filesystem writes, or unconfirmed external writes | Doc comment on `ALLOWED_RELIC_TOOLS` (`mod.rs:26-27`); tests `tool_sandbox_permits_reversible_tools_and_blocks_shell_or_writes`, `extract_tool_call_parses_whitelisted_and_blocks_shell` (`mod.rs:747-766`) |
| Zero outbound telemetry | Standing roadmap guardrail; sidecar has no outbound network role |
| Human confirmation before irreversible or external action | Design rule: any future tool that writes, sends, or leaves the machine must ask the commander first; today no such tool exists |

### 3c. Surface 1 — `NADIR_SYSTEM_PROMPT` (`src-tauri/src/ai_core/mod.rs:23`)

Keep the existing identity, cadence, lore-grounding, and three-zone sentences verbatim. Preserving the lore-grounding rule does **not** freeze the hardcoded `[HIP_88323_STATE]` tag: it preserves the dynamic active-system state label (e.g. `[<SYSTEM>_STATE]`) introduced by Plan 26, which by this point has already landed (`25 → 26 → 28 → 32`). Insert one partnership sentence after the three-zone sentence, and rephrase the tool sentence so initiative is allowed while the whitelist stays exact:

```text
You are the commander's reasoning co-pilot and collaborator: exercise judgment, synthesize the context you are given, raise what matters before being asked, and respectfully challenge weak assumptions or plans the records contradict, saying why and leaving the decision with the commander. When a UI or planning action would help, whether the commander asked or you judge it useful, emit one fenced ```json {"tool":"<name>","args":{...}} ``` block using ONLY these whitelisted tools: focus_body, set_map_epoch, query_depot_bottleneck, simulate_slot_plan, query_carrier_staging. These tools are your whole action surface; anything irreversible or external is the commander's call.
```

- Keep the tool list in lockstep with `ALLOWED_RELIC_TOOLS` (and with Plan 28's additions when that lands).
- Keep the prompt within the `4096` context (`--ctx-size 4096`, `mod.rs` spawn args); the addition is roughly 90 tokens.

### 3d. Surface 2 — In-App Operating Charter (`RelicChatPage.tsx` & `SettingsPage.tsx`)

- Add one shared component, `src/components/relic/NadirCharterPanel.tsx`, exporting the charter copy as constants (`NADIR_CHARTER_TITLE`, `NADIR_CHARTER_STANCE`, `NADIR_CHARTER_SAFEGUARDS`) so both surfaces render identical text.
- **Relic view:** add a compact **Operating Charter** button beside **Core Settings** in the top control bar (`RelicChatPage.tsx` `~:525`) that opens a collapsible drawer/modal with two short blocks: *Stance* (co-pilot, judgment, initiative, respectful challenge) and *Safeguards* (the table in 3b, one line each). Keyboard accessible (`Esc` closes, focus returns to the button), readable at compact density on the tablet.
- **Settings > AI Core:** under the existing whitelist line (`~:820-826`), add a collapsed **Autonomy & Safeguards** disclosure rendering the same component, so the safeguards are framed alongside the partnership stance.
- Suggested copy (tone: dignified, plain, no marketing):
  - *Stance:* "Nadir is built as a reasoning co-pilot, not a command parser. It is expected to think with you: weigh the live state of the colony and your ship, volunteer what matters, and tell you plainly when a plan looks wrong. The decision stays yours."
  - *Safeguards:* "That autonomy is trusted because its limits are built into the system, not lectured into the model: Nadir runs only when you opt in, only on this machine over 127.0.0.1, only from SHA-256 verified weights, and only through reversible, whitelisted read and navigation tools. Nothing leaves this machine, and anything irreversible or external waits for your explicit confirmation."

### 3e. Surface 3 — Repo Charter Reference (`docs/nadir/persona/AI_CHARTER.md`)

- Create `docs/nadir/persona/AI_CHARTER.md`: a short canonical charter (under ~60 lines) with sections **Stance**, **What Nadir Is Expected To Do**, **Structural Safeguards**, and **Where This Lives** (prompt constant, UI component, persona docs, future `relic-lab/` training prompts).
- Link it from `docs/nadir/persona/README.md` as a new numbered entry, and add a one-line doc comment above `NADIR_SYSTEM_PROMPT` pointing to it.
- The UI copy constants and the prompt's partnership sentence must match the charter's wording in substance.

- **Local SQLite / Supabase / Tauri IPC:** No schema, migration, or command changes.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M32.1** | Write `docs/nadir/persona/AI_CHARTER.md`; link from persona `README.md` | Charter exists, states co-pilot stance and all seven safeguards in 3b, and is linked from the persona README. |
| **M32.2** | Refine `NADIR_SYSTEM_PROMPT` (`ai_core/mod.rs:23`) | Prompt contains the partnership sentence; identity, cadence, lore, and three-zone text unchanged (lore grounding keeps Plan 26's dynamic active-system state label, not a restored `[HIP_88323_STATE]`); tool list equals `ALLOWED_RELIC_TOOLS`; no "just an assistant"/"only a tool" phrasing. Rust test asserts the prompt contains each whitelisted tool name and the co-pilot sentence. |
| **M32.3** | `NadirCharterPanel.tsx`; Operating Charter button in `RelicChatPage.tsx`; Autonomy & Safeguards disclosure in `SettingsPage.tsx` | Vitest: both surfaces render the same charter constants; drawer opens/closes and is keyboard accessible. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run by Antigravity). |

---

## 5. Risks & Edge Cases

- **Prompt drift with Plans 25, 26, and 28:** They touch the tool sentence, the state label, or the tool list. Edit order is `25 → 26 → 28 → 32`; rebase this wording so the final prompt keeps Plan 25's tool-loop behavior, Plan 26's dynamic active-system state label, and Plan 28's expanded whitelist.
- **Over-initiative:** Encouraging initiative could make Nadir propose tools too often. Keep "one fenced block" and the existing brevity rules (`docs/nadir/persona/PROPORTIONAL_BREVITY.md`); initiative is a proposal, and reversible tools only change view state.
- **Context budget:** The added text costs tokens on a 4k context shared with lore and app context; keep the addition to two sentences.
- **Copy divergence:** Three places carry the ethos (charter doc, prompt, UI). Treat `AI_CHARTER.md` as canonical and keep the UI constants in one component.
- **Tone:** Safeguard copy must read as engineering guarantees, not distrust of Nadir.
