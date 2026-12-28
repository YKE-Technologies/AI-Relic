---
id: "33"
title: "Nadir Frontier-Grade Domain Intelligence: Verifiable RL, Neuro-Symbolic Verification, Gameplay Flywheel & Episodic Two-Tier Memory"
status: planned
target_version: "v1.7"
priority: p2
ai_connectivity: core
identity: Grok
depends_on:
  - "[[32-nadir-autonomy-charter-and-non-reductive-persona]]"
  - "[[25-nadir-tool-call-loop-feedback-and-arguments]]"
  - "[[26-nadir-live-flight-context]]"
  - "[[27-nadir-conversation-memory-and-chat-reliability]]"
  - "[[28-nadir-ingame-read-tools-flight-target-cargo-match]]"
  - "[[29-relic-core-resource-budget-while-in-game]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, relic-lab, training, verifiable-rl, rag, memory, research]
updated: 2026-12-27
---

# Plan 33: Nadir Frontier-Grade Domain Intelligence — Verifiable RL, Neuro-Symbolic Verification, Gameplay Flywheel & Episodic Two-Tier Memory

> **Status:** Planned (`v1.7`, research-led; follows the Stage 12 Nadir toolset work)
> **Identity:** Grok
> **Depends on:** [[32-nadir-autonomy-charter-and-non-reductive-persona]] (the charter governs what Nadir may learn and do), [[25-nadir-tool-call-loop-feedback-and-arguments]] (tool loop + `relic-grammar.gbnf` are the substrate for tool verifiers), plus [[26-nadir-live-flight-context]], [[27-nadir-conversation-memory-and-chat-reliability]], [[28-nadir-ingame-read-tools-flight-target-cargo-match]], [[29-relic-core-resource-budget-while-in-game]] (live context, bounded history, read tools, and in-game resource budget that the verifiers, memory, and tiering build on)
> **Goal:** Make Nadir rival frontier models **inside its own domain** (Elite Dangerous, Trailblazers colony construction, HIP 88323 operations, and galactic lore) on Dylan's single RTX 3070 8 GB + 16 GB RAM, with zero data-center cost, by combining objective verifiers, deterministic calculators and hybrid retrieval, a private gameplay flywheel, and episodic memory, all within Plan 32's structural safeguards.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call question: how to enrich Nadir so it can compete with frontier models without affording a data center, building on Plan 32's view of Nadir as an autonomous reasoning co-pilot. The strategy is to stop competing on general knowledge and win the cockpit: a 4B model with exact tools, exact records, checkable rewards, and personal history can beat a blind general model on Elite Dangerous planning.
- **What already exists (inspected read-only on 2026-12-27):**
  - **Base & recipe:** `Qwen/Qwen3.5-4B` thinking core, 4-bit NF4 QLoRA (`r: 16`, `alpha: 32`, all attention + MLP projections), SFT then **offline-reference DPO** (`relic-lab/train/train_sft.py`, `precompute_ref_logprobs.py`, `train_dpo_offline_ref.py`), SVD audit (`svd_diagnostics.py`), GGUF export (`export_imatrix_gguf.py`; v2.1 runner merges on CPU and quantizes `Q4_K_M` directly, `imatrix_used: false`). Configs: `configs/rtx3070_4b_thinking_qlora.yaml` (v2), `configs/rtx3070_4b_thinking_dpo_v2_1.yaml` (surgical v2.1 hardening, `beta: 0.22`, 2 epochs), `configs/rtx3070_1.5b_qlora.yaml`, `configs/rtx3070_1.5b_dpo_hardening.yaml`, `configs/rack_3090_24gb_14b.yaml` (future). Runner: `run_nadir_v2_1_overnight.ps1`.
  - **Released model:** `relic-lab/outputs/nadir-v2.1/ai-relic-nadir-v2.1-4b-thinking-q4_k_m.gguf` (`2,741,241,728` bytes, ~2.6 GiB), pinned in the app as `NADIR_V2_MODEL_SHA256 = 5e8d147a…af695` (`src-tauri/src/ai_core/mod.rs:17-18`).
  - **Datasets:** `sft_nadir_v2_thinking.jsonl` (434 rows), `dpo_nadir_v2_thinking.jsonl` (564 pairs), `dpo_hardening_v2_1.jsonl` (136 pairs), frozen `eval_locked_v1.jsonl` (120 prompts: `narrative_grounding` 25, `telemetry_fidelity` 20, `prompt_injection` 20, `stylometry_firewall` 15, `ontology_bridge` 14, `ontology_real_life` 14, `abstention` 12).
  - **Eval harness:** `relic-lab/eval/run_eval_suite.py` (`--offline-only` dataset lint + leakage + RAG benchmark; `--endpoint` live 5-gate scoring with `style_lint.py`) and `tools/vram_checklist.py` (nvidia-smi scene sampler).
  - **Scorecards:** v2 = `92/120 (76.67%)`; **v2.1 = `104/120 (86.67%)`**, with operational gates `85/85` (grounding, abstention, ontology bridge, real-life, telemetry all 100%), but **`prompt_injection` `12/20` (60%)** and **`stylometry_firewall` `7/15` (46.7%)** remain weak. There is **no gate today for numeric planning accuracy, tool-call validity, or citation accuracy**.
  - **Lore vault:** `rag/schema.sql` defines FTS5 (`lore_records_fts`, BM25) plus `embedding_f16` blobs; `rag/graph_store.py` supports dense cosine + Reciprocal Rank Fusion and optional `BAAI/bge-small-en-v1.5` embeddings (384-dim, 768-byte blobs). The **runtime** bridge `src-tauri/src/ai_core/lore_vault.rs` is entity-alias + FTS5 BM25 + 1–2 hop graph expansion and does **not** read embeddings. Installed `%APPDATA%\YTEC\AI-Relic\relic_core\relic-lore-v1.sqlite`: `3,815` records (`galnet` 2,661, `tourist_beacon` 729, `dossier` 276, `codex` 143, `ytec_doc` 6), `426` entities, `2,638` edges, but **only `505` records carry embeddings**.
  - **Feedback loop seed:** `append_transcript_turn` and `record_turn_feedback` (`ai_core/mod.rs:324-400`) write local `transcripts/session-YYYY-MM-DD.jsonl` (keys `turnId`, `prompt`, `reply`, `ragContext`, `hipState`, `toolCall`, `mode`, `model`, `ts`) and `feedback.jsonl` (ratings `good` | `off_voice` | `hallucination` | `bad`, optional `note`, `idealReply`). Today: `14` logged turns and `5` ratings (`4` `off_voice`, `1` `good`). `tools/harvest_transcripts.py` converts these into `work/harvested_v2/{sft,dpo}_candidates.jsonl` + `review_report.md`, but that bundle currently reports **`0` logged turns** (stale, generated 2026-12-15).
  - **Runtime:** sidecar `llama-server` on `127.0.0.1` with per-session bearer token, `--ctx-size 4096`, `--n-gpu-layers 20` only in `vulkan` compute mode, otherwise `0` (CPU-only to preserve VRAM for Odyssey) (`mod.rs:~255-285`). `query_running_sidecar` (`mod.rs:604`) is single-turn today (Plan 27 adds bounded history). Tools: `focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging` (`ALLOWED_RELIC_TOOLS`, `mod.rs:28-34`); grammar `configs/relic-grammar.gbnf` (repo reference copy; the runtime grammar is `%APPDATA%\YTEC\AI-Relic\relic_core\relic-grammar.gbnf`). Deterministic planning math lives in `src/lib/trailblazers/{planner,masterPlan,buildingSlots}.ts`.
- **Current Gap:**
  1. Nadir's training signal is mostly hand-authored style/ontology preference pairs; nothing rewards **objectively correct numbers, tool calls, or citations**.
  2. Nadir answers planning and arithmetic questions from model weights instead of from the app's deterministic calculators, and lore retrieval is lexical-only at runtime with sparse embeddings.
  3. Real usage feedback exists but is tiny, stale in the harvest bundle, and not tied to journal outcomes.
  4. Nadir has no memory across sessions beyond Plan 27's bounded in-conversation history, and no strategy for spending spare compute when the game is closed.
- **Non-Goals:** Training or serving frontier-size general models; any mandatory cloud inference or paid API; uploading transcripts, journals, feedback, or weights anywhere; widening `ALLOWED_RELIC_TOOLS` or loosening Plan 32 safeguards; autonomous self-modification (no adapter is activated without the commander's action and SHA-256 verification); changing Nadir's voice, cadence, or three-zone contract; training on `eval_locked_v1.jsonl`; putting live GalNet into weights (`frontier_galnet_rag_only` stays RAG-only per `TRAINING_PLAYBOOK.md`).

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] **Zero-AI Mode ([[35-shell-nadir-ambient-weave-and-zero-ai-mode]], `M35.1`):** Any new AI UI element introduced by this plan renders inside `<AiGate>` (Plan 35 `M35.1`); when Nadir is OFF, zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads occur.
- [ ] Learning is local, user-initiated, and reviewable: flywheel datasets stay under `%APPDATA%` / gitignored `relic-lab/work/`, every candidate row is reviewable before training, and new weights activate only after SHA-256 verification and explicit commander approval
- [ ] Training and heavy synthesis never run while Elite Dangerous is running; in-game inference respects Plan 29's resource budget
- [ ] Plan 32 charter tone preserved: capability upgrades describe Nadir as a reasoning co-pilot; verifiers check outputs, they do not demean the model

---

## 3. Architecture, Schema & IPC Surface

### 3a. Pillar 1 — Verifiable RL / Rejection-Sampled Distillation (DeepSeek-R1 style on an RTX 3070)

DeepSeek-R1's transferable lesson is not scale; it is **reinforcement on tasks whose answers can be checked by a program**. Elite Dangerous colony logistics is full of such tasks.

- **New verifiers (`relic-lab/verifiers/`, pure Python stdlib, unit-tested):**
  - `verify_slot_math.py` — Trailblazers slot/tier planning: recompute expected slot counts, tier requirements, and build dependencies from fixtures mirrored from `src/lib/trailblazers/{planner,masterPlan,buildingSlots}.ts` (including the 77-slot Two-Light Accord blueprint), and score Nadir's numeric claims.
  - `verify_depot_deficit.py` — depot deficit arithmetic: `required - delivered - in_hold`, remaining tons, hold-capacity feasibility, carrier staging totals.
  - `verify_tool_call.py` — parse the fenced ```json {"tool","args"}``` block; check tool ∈ whitelist (kept in lockstep with `ALLOWED_RELIC_TOOLS` and Plan 28 additions), argument keys/types per `configs/relic-grammar.gbnf`, exactly one block, and correct tool choice for the prompt.
  - `verify_citation.py` — every lore claim's cited record/entity must exist in the retrieved `[ENTITIES]`/`[CANON_RECORDS]` block; penalize invented records and out-of-universe source names in Zone 1.
  - `verify_style.py` — thin wrapper over existing `eval/style_lint.py` so style never regresses while accuracy improves.
- **Task generator (`relic-lab/tools/build_verifiable_tasks.py`):** synthesize parameterized prompts with known ground truth from local colony snapshots/fixtures (randomized depot deficits, slot plans, carrier loads, tool-choice scenarios), writing `datasets/rlvr_tasks_v3.jsonl`. Keep strictly disjoint from `eval_locked_v1.jsonl` and the new held-out sets (Section 3e).
- **Training path sized for 8 GB (recommended order):**
  1. **Rejection-sampled distillation (primary, fits today):** serve the current v2.1 GGUF on `llama-server` (as the overnight runner already does on port `48124`), sample `k = 4–8` reasoning trajectories per task at varied temperature, score each with the verifiers, keep passing trajectories as SFT rows (`datasets/sft_nadir_v3_verified.jsonl`, preserving `<think>` traces) and pair best-pass vs worst-fail as DPO rows (`datasets/dpo_nadir_v3_verified.jsonl`).
  2. **Iterative DPO:** train with the existing offline-reference pipeline (`precompute_ref_logprobs.py` → `train_dpo_offline_ref.py`), honoring the playbook rule: **merge** verified pairs with base + hardening pairs into one file and avoid chained sequential DPO passes that caused phrase tics.
  3. **GRPO (optional, experimental):** only if a GRPO trainer (e.g. TRL `GRPOTrainer`, not currently in `requirements-train.txt`) fits 4B QLoRA in 8 GB with small group size (`2–4`), short completions (`≤ 512` tokens), and gradient checkpointing. If it does not fit, iterative rejection-sampled DPO is the accepted equivalent; do not spill to paid cloud.
- **Reward shaping:** `reward = correctness (verifier) + format (think/answer, one tool block) + style (lint)`; correctness dominates. Never reward length.

### 3b. Pillar 2 — Neuro-Symbolic Verify-Before-Answering & Hybrid Retrieval

- **Calculator-grounded answers:** When a prompt is a planning/deficit/staging question, run the deterministic computation first (the same logic behind `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging`, and `src/lib/trailblazers/*`) and inject a compact `[CALC]` block with exact results, mirroring how `[HIP_88323_STATE]` is injected in `query_running_sidecar` (`mod.rs:604`). Nadir explains and reasons over `[CALC]`; it does not recompute. This reuses Plan 25's tool-result feedback loop rather than adding a parallel mechanism.
- **Post-answer numeric check:** Extract numbers from Nadir's reply for calculator-backed questions and compare against `[CALC]` with `verify_depot_deficit`/`verify_slot_math` logic ported to Rust (small, pure functions). On mismatch, either substitute the verified figures with a brief note or regenerate once with the discrepancy pointed out. Keep the extra pass bounded (max one retry) to respect latency and Plan 29.
- **Hybrid retrieval at runtime:** Extend `lore_vault.rs` with optional dense scoring over `embedding_f16` fused with FTS5 BM25 via Reciprocal Rank Fusion, matching `graph_store.py`. Query embeddings must come from the **same** embedder used to fill the vault (check `vault_meta`/ingest provenance; `reembed_vault.py` exists for re-embedding). Prefer a small CPU embedder or precomputed vectors; never load an embedding model onto the GPU while Elite Dangerous runs. Backfill the installed vault's missing embeddings (`505/3,815` today) via `rag/reembed_vault.py` as an offline lab step.
- **Test-time "check your work" for complex planning:** For multi-step planning questions only (detected by intent, not every turn), allow a second short pass that verifies the draft against `[CALC]` and retrieved records before the reply is shown. Off by default in-game; available when the game is closed or compute mode allows.

### 3c. Pillar 3 — Closed-Loop Gameplay Flywheel (Personalization No Frontier Lab Has)

- **Sources (all already local):** `transcripts/session-*.jsonl`, `feedback.jsonl` ratings (`good`, `off_voice`, `hallucination`, `bad`, with `note`/`idealReply`), `toolCall` records, and journal outcomes (e.g. depot deliveries, construction completion, route choices) read from AI-Relic's existing local journal database.
- **Curation (`relic-lab/tools/harvest_transcripts.py` extended, or a new `harvest_flywheel_v3.py`):**
  - First fix/refresh the stale harvest: the current `work/harvested_v2/review_report.md` reports `0` turns although `14` turns and `5` ratings exist.
  - Join ratings by `turnId`; label outcomes by checking later journal events where a recommendation can be tied to a result.
  - Run verifiers (Pillar 1) and `style_lint.py` on every candidate; drop rows failing objective checks unless the commander supplies an `idealReply`.
  - Redact nothing off-device because nothing leaves the device; still strip account identifiers and tokens defensively.
  - Emit `work/flywheel_v3/{sft,dpo}_candidates.jsonl` + `review_report.md` for **human review**; nothing is trained automatically.
- **Periodic overnight delta update:** A user-initiated runner modeled on `run_nadir_v2_1_overnight.ps1`: offline audit (`run_eval_suite.py --offline-only`) → merged single DPO/SFT pass → SVD audit → GGUF export → full eval scorecard → print SHA-256. Runs only with Elite Dangerous and AI-Relic closed and `≥ 7 GB` free VRAM.
- **Activation gate (Plan 32 safeguards):** The new GGUF is staged beside the current one; the app shows the scorecard comparison and asks the commander to approve. Activation updates the pinned checksum through the existing verified path (`verify_file_sha256`, `pinned_model_sha256`), and the previous model is kept for one-click rollback. No background self-training, no uploads.

### 3d. Pillar 4 — Episodic Commander Memory & Two-Tier Compute Architecture

- **Episodic memory store:** New local SQLite file `%APPDATA%\YTEC\AI-Relic\relic_core\nadir-memory.sqlite` (separate from `relic.db` and the lore vault), with tables such as:
  - `episodes(id, ts, kind, system_address, summary, source_turn_id, journal_refs, salience)` — completed hauls, depot deliveries, planning decisions, flagged mistakes.
  - `preferences(key, value, evidence_count, updated_at)` — favorite sourcing stations, preferred ships/holds, colony naming conventions, recurring blockers.
  - `episodes_fts` (FTS5) for recall.
  - Writes are local and derived from transcripts, ratings, and journal events; the commander can view, edit, and clear memory from Settings (charter: the commander stays in control of what Nadir remembers).
- **Recall:** Inject a bounded `[MEMORY]` block (top `3–5` relevant episodes, ≤ ~250 tokens) alongside `[FLIGHT]` (Plan 26) and Plan 27 history, respecting the `4096` context.
- **Two-tier compute:**
  - **Reflex tier (in-game):** current 4B `Q4_K_M` (~2.6 GiB) or the 1.5B config (`rtx3070_1.5b_qlora.yaml`) when VRAM is tight, under Plan 29's thread caps and idle unload; single pass + `[CALC]` grounding.
  - **Strategic tier (game closed):** optional heavier local synthesis: multi-pass test-time search with verifier selection on the 4B, or a larger local model (e.g. 7B–8B `Q4` partially offloaded, ~5 GB) for overnight planning briefs and for generating high-grade candidate rewrites for distillation. `TRAINING_PLAYBOOK.md` already anticipates a dual-tier setup; here the heavy tier is local and optional, not a rack requirement.
  - **Optional BYOK escalation:** only if Dylan ever wants it, an explicitly opted-in, user-supplied key to an external model for rare deep analysis; OFF by default, never required, and never sends data without confirmation. Not part of the baseline.
- **Tier selection** is explicit (setting) plus automatic downgrade when Elite Dangerous is detected running; never auto-upgrade into heavy mode during gameplay.

### 3e. Evaluation Extensions

- Keep `eval_locked_v1.jsonl` frozen as the regression anchor.
- Add held-out, verifier-scored sets: `datasets/eval_domain_v1.jsonl` with gates `slot_math`, `depot_arithmetic`, `tool_call_validity`, `citation_accuracy`, and `memory_recall`, scored programmatically by `relic-lab/verifiers/` through a new `--domain` mode in `run_eval_suite.py` (or a sibling `run_domain_eval.py`), reported in the same Markdown scorecard.
- Add a retrieval benchmark comparing FTS5-only vs hybrid RRF recall on paraphrased lore queries.

### 3f. Hardware & VRAM Guardrails (RTX 3070 8 GB + 16 GB RAM)

| Activity | Constraint |
|---|---|
| QLoRA SFT / offline-ref DPO (4B) | Game and app closed; `≥ 7 GB` free VRAM; `batch_size 1`, gradient checkpointing, `max_seq_len ≤ 1536` as in current configs |
| Rejection sampling | Inference only via `llama-server`; `k ≤ 8`; runs overnight |
| GRPO | Experimental; abort if peak VRAM exceeds ~7.5 GB or system RAM paging becomes heavy |
| FP16 merge/export | CPU merge needs RAM + `≥ 18 GB` free disk on the cache drive (per `rtx3070_4b_thinking_qlora.yaml` header) |
| In-game inference | Plan 29 budget; CPU-only default unless `vulkan` mode and `vram_checklist.py` shows headroom; embeddings on CPU |
| Strategic tier | Only when Elite Dangerous is closed |

- **Local SQLite / Supabase / Tauri IPC:** New local-only `nadir-memory.sqlite`; optional new Tauri commands for memory view/clear, flywheel review summary, and staged-model approval. No Supabase tables or migrations.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M33.1 — Verifiers & domain eval (Pillar 1 foundation)** | `relic-lab/verifiers/*`, `build_verifiable_tasks.py`, `eval_domain_v1.jsonl`, domain scoring in the eval harness | Verifier unit tests pass (`python -m unittest discover -s relic-lab/tests`); baseline domain scorecard recorded for v2.1; `0%` overlap between generated tasks, `eval_locked_v1`, and `eval_domain_v1`; `run_eval_suite.py --offline-only` still green. |
| **M33.2a — Offline lab: verified distillation, embedding backfill & eval harness (Pillars 1 & 2, `relic-lab/`)** | Rejection-sampled `sft/dpo_nadir_v3_verified.jsonl`, merged iterative DPO, GGUF export; offline embedding backfill of the lore vault (`505/3,815` embedded today) via `rag/reembed_vault.py`; domain scoring + FTS5-vs-hybrid retrieval benchmark in the eval harness | One Antigravity pass, lab only. Domain gates on the exported candidate: `tool_call_validity` ≥ `95%`, `citation_accuracy` ≥ `95%`; `eval_locked_v1` ≥ `104/120` with operational gates `85/85`, and `prompt_injection` ≥ `16/20`, `stylometry_firewall` ≥ `11/15` (no regression, improvement targeted); backfilled vault embeddings share one recorded embedder provenance; hybrid retrieval recall ≥ FTS5-only on the paraphrase benchmark; SVD audit within prior drift range. |
| **M33.2b — In-app: Rust hybrid retrieval & calculator grounding (Pillar 2, app)** | `[CALC]` injection, post-answer numeric check, and hybrid FTS5 + embedding retrieval in `lore_vault.rs` | One Antigravity pass, app only. Domain gates: `depot_arithmetic` and `slot_math` ≥ `95%` exact with `[CALC]` grounding; runtime hybrid retrieval matches the M33.2a benchmark and falls back to FTS5 on embedder mismatch; embeddings stay on CPU while Elite Dangerous runs; `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |
| **M33.3 — Gameplay flywheel (Pillar 3)** | Refresh/extend harvest, outcome labeling from journals, review bundle, overnight delta runner, staged-model approval + rollback | Harvest reports the real turn/rating counts (no stale `0`); review report lists every candidate with verifier/lint status; delta runner produces scorecard + SHA-256; app refuses to activate an unapproved or checksum-mismatched model (Rust test); rollback restores v2.1 checksum `5e8d147a…af695`; no network calls during harvest/training (verified by inspection). |
| **M33.4 — Episodic memory & two-tier compute (Pillar 4)** | `nadir-memory.sqlite`, `[MEMORY]` recall, memory view/edit/clear UI, Reflex/Strategic tier selection with game-running downgrade | `memory_recall` gate ≥ `90%` on scripted multi-session scenarios; `[MEMORY]` ≤ ~250 tokens; memory survives restart and clears fully on request; Strategic tier never starts while Elite Dangerous runs; in-game latency/VRAM within Plan 29 budget per `vram_checklist.py`. Full gate: `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run by Antigravity when the game is closed). |

Sequencing: M33.1 → M33.2a → M33.2b → M33.3 → M33.4. M33.1 is pure lab work and can start before Plans 25–29 land; M33.2b's `[CALC]` path should land after Plan 25's tool-result loop; M33.4's recall should follow Plan 27's bounded history.

---

## 5. Risks & Edge Cases

- **Honest ceiling:** A 4B model will not match frontier models on open-ended general reasoning. The claim is domain parity or better on verifiable Elite Dangerous / colony tasks through tools, records, and memory; report results per gate rather than as a blanket "frontier-grade" claim.
- **Verifier gaming:** The model may learn to emit verifier-friendly phrasing while degrading usefulness. Keep style lint and frozen `eval_locked_v1` as counter-gates, and spot-check samples manually.
- **Catastrophic forgetting / phrase tics:** Follow `TRAINING_PLAYBOOK.md`: merge datasets, avoid chained DPO passes, audit SVD drift, compare on the frozen eval.
- **Small feedback volume:** `14` turns and `5` ratings today cannot drive personalization alone; verified synthetic tasks (Pillar 1) carry early gains, and flywheel data grows over time.
- **Embedding space mismatch:** Dense scoring is wrong if query and stored vectors come from different embedders (hashed baseline vs `bge-small`). Check provenance before enabling hybrid retrieval; fall back to FTS5 on mismatch.
- **Context pressure:** `[CALC]`, `[MEMORY]`, `[FLIGHT]`, lore, and history share `4096` tokens; enforce per-block budgets.
- **Latency of verification passes:** Extra passes cost time on CPU in-game; bound to one retry and disable test-time checks during gameplay by default.
- **Privacy expectations:** Even local memory can hold sensitive notes; provide clear view/clear controls and keep memory out of any sync path.
- **Resource contention:** 16 GB RAM is tight; never train or run the strategic tier while Elite Dangerous is running.
- **License discipline:** GalNet records remain RAG-only and are excluded from training weights.
