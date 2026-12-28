---
title: "Nadir Moonshot Research Dossier: Sleep-Time Compute, Self-Play RL, Micro-LoRA Routing, Adaptive Memory & Speculative Inference"
identity: Grok
tags: [research, grok, nadir, ai-toolset, ml-research, sleep-time-compute, self-play, lora, memory, speculative-decoding, plan-34]
related_plans:
  - "[[34-nadir-moonshot-research-synthesis]]"
  - "[[33-nadir-frontier-grade-domain-intelligence]]"
  - "[[32-nadir-autonomy-charter-and-non-reductive-persona]]"
updated: 2026-12-27
---

# Nadir Moonshot Research Dossier

> **Identity:** Grok
> **Feeds:** [[34-nadir-moonshot-research-synthesis]] (Plan 34), building on [[33-nadir-frontier-grade-domain-intelligence]] and [[32-nadir-autonomy-charter-and-non-reductive-persona]]
> **Question:** Which 2024–2026 ML techniques can be **combined** on one consumer GPU (RTX 3070 8 GB, 16 GB RAM, Qwen3.5-4B on `llama-server` / `llama.cpp`) to make Nadir a genuinely unprecedented Elite Dangerous co-pilot?
> **Verification:** Every citation below was checked against its arXiv abstract page (title, authors, submission date) on 2026-12-27. Runtime facts were checked read-only against the installed sidecar and the released GGUF. No builds, training, or benchmarks were run.

---

## 1. Local Runtime Facts (read-only inspection, 2026-12-27)

| Fact | Evidence | Why it matters |
|---|---|---|
| Installed sidecar is `llama-server` **version 1.1.1-dev (build 13304, commit `2dbf557c4`)** | `%APPDATA%\YTEC\AI-Relic\relic_core\llama-server.exe --version` | Recent build; exposes current LoRA and speculative flags |
| Sidecar launch args today: `--model`, `--host 127.0.0.1`, `--port`, `--api-key`, `--n-gpu-layers` (`20` in `vulkan` mode, else `0` CPU-only), `--ctx-size 4096` | `src-tauri/src/ai_core/mod.rs:255-285` | No LoRA, speculative, or prompt-cache flags are passed yet |
| `--help` lists `--lora`, `--lora-scaled`, `--lora-init-without-apply`, `--spec-type` (`none,draft-simple,draft-eagle3,draft-mtp,draft-dflash,draft-dspark,draft-dflash2,draft-lilicorr,ngram-simple,ngram-map-k,ngram-map-k4v,ngram-mod,ngram-cache`), `--cache-ram`, `--cache-reuse`, `--slot-save-path`, `--sleep-idle-seconds` | same binary, `--help` | The building blocks for micro-LoRA routing and speculative decoding already ship in the installed binary |
| Per-request LoRA: a request may carry `"lora": [{"id": 0, "scale": 0.5}, ...]`; adapters not listed default to scale `0.0`; `POST /lora-adapters` sets global scales; `--lora-init-without-apply` loads adapters at scale 0 | llama.cpp `tools/server/README.md` (master, fetched 2026-12-27) | Journal-driven adapter blending per turn is possible without restarting the sidecar |
| Released GGUF `ai-relic-nadir-v2.1-4b-thinking-q4_k_m.gguf`: `general.architecture = qwen35`, `qwen35.block_count = 33`, `qwen35.nextn_predict_layers = 1`, but tensors exist only for `blk.0`–`blk.31` (378 tensors; no `nextn` tensors) | GGUF header parsed read-only with Python `struct` | The model was trained with multi-token prediction, but the MTP draft layer was **not exported**, so `draft-mtp` speculative decoding is unavailable without a re-export |
| Qwen3.5-4B is a hybrid: 32 layers laid out `8 × (3 × (Gated DeltaNet → FFN) → 1 × (Gated Attention → FFN))`, i.e. only 8 full-attention layers | Hugging Face `Qwen/Qwen3.5-4B` model card and `config.json` (`model_type: qwen3_5`, `full_attention_interval: 4`) | Recurrent (DeltaNet) state affects speculative decoding and KV reuse; see §7 |
| llama.cpp supports native recurrent-state rollback for `qwen35` during speculative decoding (`llm_arch_supports_rs_rollback`) | ggml-org/llama.cpp PR #28120 discussion (merged-list reference, Aug 2026) | Speculative decoding on this hybrid is supported in principle; speedup still must be measured locally |
| No LoRA adapter artifacts exist under `relic-lab/outputs/` (only v2 and v2.1 GGUFs) | directory listing | Micro-LoRAs would be new artifacts |

---

## 2. Sleep-Time Compute (background thinking while docked / AFK / supercruising)

- **Paper:** *Sleep-time Compute: Beyond Inference Scaling at Test-time* — Kevin Lin, Charlie Snell, Yu Wang, Charles Packer, Sarah Wooders, Ion Stoica, Joseph E. Gonzalez (2025). https://arxiv.org/abs/2504.13171
- **What it shows:** Letting a model "think" offline about a context before queries arrive, by anticipating likely questions and pre-computing useful quantities, cut the test-time compute needed for the same accuracy by about **5×** on Stateful GSM-Symbolic and Stateful AIME, and scaling sleep-time compute raised accuracy by up to **13%** / **18%**. Amortizing across related queries (Multi-Query GSM-Symbolic) cut average cost per query by **2.5×**. Effectiveness correlates with how predictable the user's query is.
- **Fit for Nadir:** Colony state changes slowly (depot deliveries, BGS ticks, construction completions), and commander questions are highly predictable ("what's the bottleneck?", "what should I haul next?", "which slot next?"). Idle windows — docked, AFK, long supercruise, game closed — are natural sleep windows. Pre-computed briefs are stored locally and injected as a compact block, so in-game answers get faster *and* better.
- **Feasibility on 8 GB / llama.cpp:** High. It is plain inference on the existing `llama-server`; no training. Must respect Plan 29's in-game resource budget (run at low priority, only when idle, pause on commander input) and Plan 33's rule that heavy synthesis runs when the game is closed where possible.

## 3. Self-Play with Verifiable Rewards (Absolute Zero, GRPO / Dr. GRPO)

- **Paper:** *Absolute Zero: Reinforced Self-play Reasoning with Zero Data* — Andrew Zhao et al. (2025). https://arxiv.org/abs/2505.03335
  - One model proposes tasks that maximize its own learning progress and learns by solving them, with **no external data**; a code executor validates proposed tasks and verifies answers as the unified reward source.
- **Paper:** *Understanding R1-Zero-Like Training: A Critical Perspective* (introduces **Dr. GRPO**) — Zichen Liu et al. (2025). https://arxiv.org/abs/2503.20783
  - Identifies an optimization bias in GRPO that inflates response length (especially for wrong answers) and proposes Dr. GRPO, an unbiased variant that improves token efficiency while keeping reasoning performance.
- **Fit for Nadir:** AI-Relic already has deterministic ground truth: Trailblazers slot/tier math, depot deficits, carrier staging, BGS state logic, and the whitelist/grammar for tool calls. Plan 33 builds programmatic verifiers and a parameterized task generator. AZR's twist is to let **Nadir propose** the puzzles (e.g. "a depot needs 412 t of steel, the hold has 190 t, the carrier holds 300 t — how many runs?") while the Rust/Python verifier checks that each proposed task is well-posed and scores the solution. This yields an endless, self-curriculum of domain puzzles with zero human labels.
- **Feasibility:** Medium. AZR's published runs used 7B–14B coder models on multi-GPU setups; on an RTX 3070, online RL (GRPO) for 4B is experimental (Plan 33 already flags this). The practical 8 GB form is **self-play + rejection sampling**: propose → verify well-posedness → sample solutions → verify → keep verified traces for SFT / offline-reference DPO. If GRPO is attempted, prefer Dr. GRPO-style length-bias removal and never reward length.

## 4. Dynamic Multi-LoRA Routing (micro-LoRA mixture driven by journal state)

- **Paper:** *LoraHub: Efficient Cross-Task Generalization via Dynamic LoRA Composition* — Chengsong Huang, Qian Liu, Bill Yuchen Lin, Tianyu Pang, Chao Du, Min Lin (arXiv 2023; COLM 2024). https://arxiv.org/abs/2307.13269
  - Composes multiple trained LoRA modules with learned coefficients for unseen tasks, using a few examples and **no gradient updates or extra parameters**.
- **Paper:** *Towards Modular LLMs by Building and Reusing a Library of LoRAs* (introduces **Arrow** zero-shot routing) — Oleksiy Ostapenko et al. (2024). https://arxiv.org/abs/2405.11157
  - Builds a library of LoRA adapters and routes new inputs to the most relevant adapters **zero-shot**, without retraining; Arrow selects adapters per input from the library.
- **Runtime support:** `llama-server` loads several adapters (`--lora` comma-separated), can start them inactive (`--lora-init-without-apply`), and accepts a per-request `"lora"` scale list. Adapters are converted from PEFT format with llama.cpp's `convert_lora_to_gguf.py`.
- **Fit for Nadir:** Train tiny rank-8/16 micro-LoRAs on top of Nadir v2.1 for specialties — **Colony Architect** (slot planning), **BGS Tactician**, **Lore Archivist**, **Flight Reflex** (short in-cockpit answers), **Tool Caller**. A deterministic router maps live journal state (`Docked`, `Supercruise`, combat flags, construction/depot events, prompt intent) to adapter scales per request. Unlike Arrow, routing here can be **rule-based from telemetry**, which is cheaper and auditable; LoraHub-style coefficient search can tune blend weights offline on held-out domain evals.
- **Feasibility:** Medium-high, with caveats. Each rank-16 adapter on a 4B model is small (tens of MB), so VRAM overhead is modest, but exact size must be measured. Open questions: whether LoRA conversion and application work cleanly on the `qwen35` hybrid (DeltaNet projections) in the installed build; whether changing adapter scales invalidates cached prompts (server metrics note disk prompt-cache skips for differing `lora` configurations); and whether blends preserve Nadir's voice. All must be tested before adoption.

## 5. Test-Time Adaptation & Long-Term Memory (SEAL, Titans, MemGPT, HippoRAG)

- **Paper:** *Self-Adapting Language Models* (SEAL) — Adam Zweiger, Jyothish Pari, Han Guo, Ekin Akyürek, Yoon Kim, Pulkit Agrawal (MIT, 2025). https://arxiv.org/abs/2506.10943
  - The model generates its own "self-edits" (restructured data, hyperparameters, tool calls) that become persistent weight updates via SFT; an RL loop rewards self-edits by the downstream performance of the updated model.
  - **Fit:** A sleep-time Nadir could write self-edits about the commander's colony and preferences, turned into a candidate LoRA. **Feasibility:** Low-medium on 8 GB. SEAL's inner loop trains weights and its outer loop is RL; the safe adaptation is "self-edit → reviewed candidate adapter → eval → commander approval", never autonomous weight changes (Plan 32/33 safeguard).
- **Paper:** *Titans: Learning to Memorize at Test Time* — Ali Behrouz, Peilin Zhong, Vahab Mirrokni (Google Research; arXiv Dec 2024, NeurIPS 2025). https://arxiv.org/abs/2501.00663
  - A neural long-term memory module that learns to memorize at test time. **Feasibility for Nadir:** Low as an architecture change — it requires a Titans-style model, not a drop-in for Qwen3.5 on llama.cpp. Treat as inspiration for "memory that updates with surprise", not an implementation target.
- **Paper:** *MemGPT: Towards LLMs as Operating Systems* — Charles Packer et al. (2023). https://arxiv.org/abs/2310.08560
  - Virtual context management: the model pages information between a small in-context working set and external storage. **Fit:** High conceptually; Plan 27 bounded history and Plan 33 `[MEMORY]` blocks are this pattern. Sleep-time consolidation (§2) is the natural writer of that external store.
- **Paper:** *HippoRAG: Neurobiologically Inspired Long-Term Memory for Large Language Models* — Bernal Jiménez Gutiérrez, Yiheng Shu, Yu Gu, Michihiro Yasunaga, Yu Su (2024). https://arxiv.org/abs/2405.14831
  - Orchestrates an LLM, a knowledge graph, and **Personalized PageRank** to mimic hippocampal indexing; up to 20% better on multi-hop QA, and single-step retrieval comparable to iterative IRCoT while 10–30× cheaper and 6–13× faster.
- **Paper:** *From RAG to Memory: Non-Parametric Continual Learning for Large Language Models* (HippoRAG 2) — Bernal Jiménez Gutiérrez et al. (2025). https://arxiv.org/abs/2502.14802
  - Improves HippoRAG with deeper passage integration so it beats standard RAG on factual, sense-making, and associative memory tasks (7% gain on associative memory over the strongest embedding model).
- **Fit for Nadir:** The lore vault already has a graph (`426` entities, `2,638` edges) and the runtime does 1–2 hop expansion. Personalized PageRank seeded from entities in the prompt, `[FLIGHT]`, and Plan 33 episodic memory would let Nadir connect "this depot → this faction → this BGS state → last week's delivery" in one retrieval. PPR over a few thousand nodes is cheap on CPU.
- **Feasibility:** High for HippoRAG-style graph retrieval (no training, CPU). Low for Titans. Medium for SEAL-style self-edits, only as a reviewed, offline, approval-gated candidate.

## 6. Speculative Decoding & KV / Prompt Reuse in llama.cpp

- **Paper:** *Fast Inference from Transformers via Speculative Decoding* — Yaniv Leviathan, Matan Kalman, Yossi Matias (Google Research; arXiv 2022, ICML 2023). https://arxiv.org/abs/2211.17192
  - Draft several tokens cheaply, verify them in one parallel pass of the target model, and keep the output distribution unchanged.
- **llama.cpp implementations (installed build):** draft-model types (`draft-simple`, `draft-eagle3`, `draft-mtp`, …) and **n-gram / prompt-lookup** types (`ngram-simple`, `ngram-map-k`, `ngram-map-k4v`, `ngram-mod`, `ngram-cache`) that draft by matching recent tokens against earlier context — no second model, negligible extra memory (llama.cpp `docs/speculative.md`).
- **Prompt/KV reuse:** `--cache-prompt` (default on), `--cache-reuse N` (KV shifting), `--cache-ram`, `--slot-save-path` (persist a slot's cache to disk), `-sps` slot prompt similarity.
- **Fit for Nadir:** Nadir's outputs are full of repeated strings — commodity names, station and system names, depot manifest lines, tool-call JSON shaped by `relic-grammar.gbnf`, and the fixed system prompt. N-gram drafting should find many matches there, which helps most on CPU, where in-game inference runs by default. Caching the long static prefix (system prompt + charter + lore scaffolding) avoids re-processing it every turn.
- **Feasibility:** Medium-high, must be measured. Speculative decoding is lossless for the output but **not guaranteed faster**: acceptance depends on repetition, and verification adds batch cost. Claims like "2–3× faster" are hypotheses to benchmark, not expectations. `draft-mtp` is not usable with the current GGUF (§1). A separate draft model would compete for RAM/VRAM and is not recommended in-game.

## 7. Cross-Cutting Risks

- **Hybrid architecture:** Qwen3.5's DeltaNet layers carry recurrent state; speculative decoding needs rollback (supported for `qwen35` per llama.cpp PR discussion), and KV shifting for `--cache-reuse` may be limited on recurrent layers. Benchmark rather than assume.
- **Adapter compatibility:** LoRA on `qwen35` DeltaNet projections via `convert_lora_to_gguf.py` and runtime application must be proven with one adapter first.
- **Cache vs adapters:** Different per-request LoRA configurations are not batched together and can skip disk prompt-cache reuse; frequent adapter switching may offset speculative gains.
- **Self-play collapse / reward hacking:** Proposed tasks can drift trivial or malformed; require verifier well-posedness checks, difficulty bands, and frozen evals.
- **Resource contention:** 16 GB RAM and a GPU shared with Elite Dangerous Odyssey; sleep-time, self-play, and training must yield to the game (Plan 29).
- **Autonomy boundaries:** No adapter or weight is activated without SHA-256 verification and commander approval; all learning stays local.

## 8. Source List

| # | Title | Year | Link |
|---|---|---|---|
| 1 | Sleep-time Compute: Beyond Inference Scaling at Test-time | 2025 | https://arxiv.org/abs/2504.13171 |
| 2 | Absolute Zero: Reinforced Self-play Reasoning with Zero Data | 2025 | https://arxiv.org/abs/2505.03335 |
| 3 | Understanding R1-Zero-Like Training: A Critical Perspective (Dr. GRPO) | 2025 | https://arxiv.org/abs/2503.20783 |
| 4 | LoraHub: Efficient Cross-Task Generalization via Dynamic LoRA Composition | 2023 (COLM 2024) | https://arxiv.org/abs/2307.13269 |
| 5 | Towards Modular LLMs by Building and Reusing a Library of LoRAs (Arrow) | 2024 | https://arxiv.org/abs/2405.11157 |
| 6 | Self-Adapting Language Models (SEAL) | 2025 | https://arxiv.org/abs/2506.10943 |
| 7 | Titans: Learning to Memorize at Test Time | 2024 (NeurIPS 2025) | https://arxiv.org/abs/2501.00663 |
| 8 | MemGPT: Towards LLMs as Operating Systems | 2023 | https://arxiv.org/abs/2310.08560 |
| 9 | HippoRAG: Neurobiologically Inspired Long-Term Memory for Large Language Models | 2024 | https://arxiv.org/abs/2405.14831 |
| 10 | From RAG to Memory: Non-Parametric Continual Learning for Large Language Models (HippoRAG 2) | 2025 | https://arxiv.org/abs/2502.14802 |
| 11 | Fast Inference from Transformers via Speculative Decoding | 2022 (ICML 2023) | https://arxiv.org/abs/2211.17192 |
| — | llama.cpp server README & speculative decoding docs | current | https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md · https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md |
| — | Qwen3.5-4B model card | current | https://huggingface.co/Qwen/Qwen3.5-4B |
