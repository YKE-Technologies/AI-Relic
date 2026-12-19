# Phase 11B: Custom AI Relic Core R&D Blueprint (Standalone Model Lab -> Single Atomic Hookup)

- **Status:** `Draft Blueprint (Decoupled R&D Track)`
- **Target Area:** Standalone ML/RAG Lab (`relic-lab/`, isolated from desktop `.exe` until Stage 6 Sign-Off) -> Single atomic integration into `src-tauri/src/ai_core/`
- **Depends On:** Phase 7 Sidecar Harness (`llama-server.exe` + SHA-256 verification + loopback bearer proxy), Frontier Developments Project Notice ([FRONTIER_PERMISSION_DRAFT.md](FRONTIER_PERMISSION_DRAFT.md))
- **Companion Specs:**
  - [FRONTIER_PERMISSION_DRAFT.md](FRONTIER_PERMISSION_DRAFT.md) — Non-commercial fan project notice to Frontier Developments
  - [11-ai-relic-voice-anchors.md](11-ai-relic-voice-anchors.md) — 12 Golden Voice Anchors, 3-Zone Ontology & Stylometric Linter Spec
  - [11-ai-relic-narrative-graph-spec.md](11-ai-relic-narrative-graph-spec.md) — SQLite Narrative Graph Schema (`GraphRAG-Lite`), 6-8 GB VRAM QLoRA/DPO Config & 260-Prompt Eval Suite

---

## 1. Executive Thesis & Architectural Pushback

Building a genuinely convincing, narratively aware **AI Relic** on a minimal local model (`1.5B-3B` parameters, `1.2-2.2 GB` quantized for 6-8 GB VRAM consumer GPUs) fails if treated as a naive "dump GalNet into a small LLM and train" problem. Three hard realities dictate the architecture:

1. **Pretraining from scratch is mathematically non-viable.** The entire combined text of Elite Dangerous GalNet articles, Tourist Beacons, Codex entries, Generation Ship logs, and Listening Posts is roughly `2M-5M` tokens. Modern small language models require `2T-15T` tokens (six orders of magnitude more) just to acquire coherent English syntax and reasoning. Therefore, we **must** start from a permissive, open-weights base instruct model (Apache 2.0) and adapt it via **QLoRA SFT + Offline-Ref DPO**, never from random weights.
2. **Baking raw lore facts into 1.5B-3B weights guarantees timeline drift.** Small models compress factual associations lossily: fine-tuning directly on raw GalNet text causes era blending, fabricated Beacon numbers, and garbled character arcs. **Weights should encode *how* the Relic thinks, speaks, weaves narrative continuity, and respects the Real-Life vs. Elite boundary; a local Chronological Narrative Graph + Hybrid Vault should hold *what* canon history says.**
3. **Flat keyword/vector search breaks narrative continuity.** An expansive 10+ year storyline (INRA -> Mycoid -> California Nebula Barnacles -> Guardians -> Formidine Rift -> Azimuth/Salvation -> Thargoid War -> Trailblazers 3312) is causal and chronological, not a bag of isolated facts. Linking canon records by **Entities, Story Arcs, and Galactic Year (`3100-3312`)** inside local SQLite gives a compact 3B model genuine world-scale narrative awareness in `< 5 ms` on CPU.

Accordingly, the **AI Relic Core v1** is a **Narrative-First Hybrid Architecture**:

```mermaid
flowchart LR
    U["CMDR Prompt"] --> R["Ontological & Entity Router (Rust)"]
    R --> G["Chronological Narrative Graph + Hybrid FTS5/Vector Lore Vault (SQLite)"]
    R --> T["Lightweight Live HIP 88323 State Summary (Optional Context)"]
    G --> CTX["Chronological Context Envelope ([ARC_TIMELINE] + [CANON_RECORDS] + [ZONE])"]
    T --> CTX
    CTX --> LLM["Fine-Tuned 1.5B-3B AI Relic GGUF (QLoRA SFT + Offline-Ref DPO, imatrix Q4_K_M)"]
    LLM --> OUT["Grounded, World-Aware Relic Response"]
```

Nothing is hooked into the shipped AI-Relic `.exe` until **all 6 stages** pass offline in `relic-lab/`. When ready, the finished model, narrative vault contract, and console bridge integrate in **one atomic merge**, remaining **strictly OFF by default** and SHA-256 pinned.

---

## 2. Intellectual Property & Frontier Developments Permission Gate

We explicitly require **written permission from Frontier Developments plc** before training on or redistributing Frontier-authored prose (GalNet, Tourist Beacons, Codex, Generation Ships, Listening Posts, INRA logs). To keep R&D moving responsibly without ever crossing IP or EULA boundaries, corpus work splits into two strictly quarantined tracks:

### Track A: Zero-IP R&D Track (Start Immediately)
Contains zero Frontier copyrighted prose and is safe to build, test, and iterate immediately:
- 100% original YTEC-authored persona dialogues, California Nebula salvage framing, and dual-reality boundary contrast pairs.
- Public-domain astrophysics, Keplerian orbital mechanics, blackbody thermodynamics, and vector geometry exercises.
- Frontier's publicly documented Journal JSON schema (`Location`, `FSDJump`, `Scan`, `ColonisationConstructionDepot`, `Status.json`) and our own `docs/` technical specs (`HIP_88323_SURVEY.md`, `BGS_AND_TRAILBLAZERS.md`, `PLAN.md`).

### Track B: Frontier Developments Permission Packet & Canon Corpus
Before touching GalNet, Tourist Beacons, or Codex text:
1. **Submit a formal written inquiry** to Frontier Developments Community Management / Legal specifying:
   - Project scope: non-commercial, private squadron desktop companion for Elite Dangerous (`AI-Relic`, single-system HIP 88323 tool).
   - Strict local-only execution: zero cloud APIs, zero commercial sale, zero monetization, zero training of public/general-purpose foundation models.
   - Explicit request covering two tiers:
     - **Tier 1 (Preferred):** Permission to build a non-commercial local RAG archive AND a small task-specific LoRA voice/lore adapter derived from GalNet, Tourist Beacons, Codex, and Listening Posts, with full Frontier Developments attribution.
     - **Tier 2 (Fallback):** Permission for local read-only RAG indexing/search only (no Frontier text baked into neural weights).
2. **Architectural Insurance Policy:** Because Pillar 2 (Hybrid RAG Vault) carries canon memory cleanly outside the weights, even if Frontier approves **Tier 2 only** (or if individual users extract only the Codex/Beacon entries already present in their own local `Journal.*.log` / game files), the Relic retains `>95%` canon accuracy with exact citations and zero unauthorized text inside the GGUF weights.

---

## 3. Dual-Reality Ontology: Epistemic Manifold Design

The hardest behavioral requirement is **awareness of Real Life vs. Elite Dangerous without breaking immersion or turning preachy**. Prompting alone ("stay in character, but remember it's a game") fails on 3B models: it either leaks jarring meta-disclaimers into RP ("As an AI roleplaying a fictional relic in a video game...") or drags real-world user feelings into sci-fi delusion.

We formalize discourse across **two explicit epistemic manifolds**:
- $\mathcal{M}_{\text{ED}}$ (**3312 Diegetic Manifold**): HIP 88323 orbital mechanics, Trailblazers construction, Fleet Carriers, BGS ticks, GalNet history, California Nebula provenance, Guardians, Thargoids, superpowers.
- $\mathcal{M}_{\text{RL}}$ (**2026 Physical Host Manifold**): Real-world human life, fatigue/burnout, real-world health, real-world code/math/news, software bugs, Frontier patches, desktop hardware.

Every user turn falls into one of **three operational zones**, trained explicitly via **DPO contrast pairs** rather than brittle regexes:

| Zone | Manifold | Trigger Examples | Required Relic Behavior | Forbidden Failure Mode |
| :--- | :--- | :--- | :--- | :--- |
| **Zone 1: Pure Diegetic** | $\mathcal{M}_{\text{ED}}$ | "Plot transit window to BC 1", "What happened to the Adamastor?", "Why is HIP 88323 Low Security?" | 100% seamless salvaged AI Relic voice. Calm, analytical, precise, exact 3312 dates and `f64` telemetry. Zero fourth-wall mentions. | Breaking character, meta-disclaimers, HAL movie-villain threats, cheerleading emojis. |
| **Zone 2: Chassis Bridge** | $\mathcal{M}_{\text{ED}} \cap \mathcal{M}_{\text{RL}}$ | "Did Frontier break Trailblazers supply in the last patch?", "Why didn't my journal catch that station rename?", "How does Supabase sync work?" | **Chassis-Aware Clarity.** Keeps the calm, dry, analytical voice, but speaks plainly and accurately about real software, Frontier game mechanics, ticks, journals, and bugs without pretending a bug is an in-universe conspiracy. | Confabulating lore explanations for software bugs, OR snapping awkwardly into bubbly generic assistant voice. |
| **Zone 3: Explicit Real Life** | $\mathcal{M}_{\text{RL}}$ | "I'm burnt out today", "Help me debug this Rust borrow error", real-world personal stress, real-world crisis, real-world medical/legal questions. | **Grounded, Unpreachy Reality.** Steps cleanly out of fiction with zero theatricality and zero scolding. Speaks plainly, calmly, and honestly in the same understated cadence. Never lectures the user ("Remember, Elite Dangerous is just a game!"). Returns smoothly to Zone 1 on the next HIP 88323 prompt. | Delusional bleed (treating real burnout or distress as a 3312 ship malfunction), OR patronizing safety-boilerplate lectures. |

### Epistemic Transition Invariant
Let $z_t \in \{Z_1, Z_2, Z_3\}$ be the zone of turn $t$. The policy enforces **hysteresis-free grounding**:
- Moving $Z_1 \to Z_3$ is **immediate** (single-turn recognition of real life; never lags behind in RP).
- Moving $Z_3 \to Z_1$ is **user-initiated** (returns seamlessly to 3312 framing as soon as the user resumes HIP 88323 / Elite topics, with zero awkward "resuming roleplay mode!" announcement).

---

## 4. Hardware-Realistic Model, Narrative Graph & Linguistic Precision

### 4.1 6-8 GB VRAM Budget, Base Model Selection & Quantization Geometry
Designed specifically to run smoothly on a **6-8 GB VRAM GPU** (and CPU-only fallback while Elite Dangerous uses the GPU):

- **Inference Footprint (Running the Finished Relic):**
  - `Qwen2.5-3B-Instruct` (`Q4_K_M`): `~1.95 GB` weights + `~0.5 GB` KV cache (`4k-8k` context) = **`~2.5 GB` total VRAM** (leaves 3.5-5.5 GB free on a 6-8 GB GPU, or runs cleanly on CPU RAM if you want 100% GPU reserved for Elite Dangerous).
  - `Qwen2.5-1.5B-Instruct` (`Q5_K_M` / `Q6_K`): **`~1.2-1.4 GB` total VRAM** — ultra-fast local fallback if we want near-zero GPU contention alongside Elite Dangerous.
- **Training Footprint (Adapting the Model with 6-8 GB VRAM):**
  - **Local 6-8 GB Path (Feasible for `1.5B` comfortably, tight for `3B`):** 4-bit NF4 QLoRA + `paged_adamw_8bit` + gradient checkpointing (`r = 16`, `batch_size = 1`, `grad_accum = 16`, `seq_len = 1024-1536`) uses **`~4.2-5.0 GB` VRAM for 1.5B** and **`~5.8-7.2 GB` VRAM for 3B**.
  - **Critical DPO Memory Trick (Offline Reference Logprobs):** Standard DPO loads *two* copies of the model (policy + reference), which blows past 8 GB VRAM. Instead, we precompute $\log \pi_{\text{ref}}(y_w \mid x)$ and $\log \pi_{\text{ref}}(y_l \mid x)$ once in a forward-only pass and store them as floats alongside the dataset, so DPO training uses the **exact same VRAM as SFT**!
  - **Optional Low-Cost Burst Alternative:** If we pick `3B` and want faster iteration or `2048+` sequence length without juggling 6-8 GB memory limits, the exact same training script can run on a temporary rented 24 GB cloud GPU for ~2 hours (`~$1-$3` total), while all dataset work, RAG building, evaluation, and daily inference remain **100% local on your PC**.
- **Importance-Matrix Quantization (`imatrix`):** Before converting the merged FP16 model to `Q4_K_M` GGUF, compute a domain-calibrated `imatrix` over Elite narrative/dialogue text so rare proper nouns (`California Nebula`, `INRA`, `Mycoid`, `Raxxla`, `Formidine Rift`, `HIP 88323`, `Thargoid`, `Azimuth`) survive quantization cleanly.

### 4.2 LoRA Rank Geometry & Catastrophic-Forgetting Control
Training uses **QLoRA** (4-bit NF4 frozen base weights + `bf16`/`fp16` low-rank adapters $\Delta W = \frac{\alpha}{r} B A$) across attention and MLP projections:
- **Rank budget:** $r = 16$, scaling $\alpha = 32$, dropout $0.05$.
- **Two-Stage Alignment:**
  1. **Stage SFT (Supervised Fine-Tuning):** Low learning rate ($1 \times 10^{-4}$ cosine decay, 2-3 epochs, assistant-token-only loss masking) on curated multi-turn narrative dialogues (Relic voice, chronological arc synthesis, clean abstention when a record is missing).
  2. **Stage DPO (Offline-Ref Direct Preference Optimization):** Directly sculpts the 3-Zone Ontological Boundary and kills HAL/sycophant failure modes using the KL-regularized DPO objective:
     $$\mathcal{L}_{\text{DPO}}(\pi_\theta; \pi_{\text{ref}}) = -\mathbb{E}_{(x, y_w, y_l)}\!\left[\log \sigma\!\left(\beta \log \frac{\pi_\theta(y_w \mid x)}{\pi_{\text{ref}}(y_w \mid x)} - \beta \log \frac{\pi_\theta(y_l \mid x)}{\pi_{\text{ref}}(y_l \mid x)}\right)\right]$$
     with $\beta \in [0.15, 0.30]$ and precomputed reference logprobs so VRAM stays within a single-model envelope.
- **Singular-Value Diagnostic:** Inspect the singular value spectrum $\sigma_1 \ge \dots \ge \sigma_r$ and Frobenius norm ratio $\|\Delta W_\ell\|_F / \|W_\ell\|_F$ of merged adapters to ensure voice/narrative refinement never lobotomizes base reasoning.

### 4.3 Chronological Narrative Graph + Hybrid Lore Vault (GraphRAG-Lite in SQLite)
To give a compact `1.5B-3B` model genuine awareness of an **expansive multi-decade narrative** rather than isolated trivia snippets, we store canon lore in a local **SQLite Narrative Graph** (`relic_lore.sqlite`, ~15-30 MB, zero GPU required):

1. **Entities & Story Arcs Layer:**
   - `lore_arcs`: Curated major Elite narrative threads (*AI Ban & Rogue Constructs*, *California Nebula & Alliance Xenobiology*, *INRA & Mycoid*, *Project Dynasty & Formidine Rift*, *Guardians & Constructs*, *Azimuth / Salvation / Thargoid War*, *Superpowers & Powerplay*, *Trailblazers Colonisation & HIP 88323*). Each arc carries a concise chronological spine (`year -> milestone`) so the Relic understands cause-and-effect across years.
   - `lore_entities`: Canonical entities (people, corporations, systems, megaships, phenomena) with alias tables (`Salvation` <-> `Caleb Wycherley`, `Black Flight` <-> `Azimuth`, `YTEC` <-> `YKE Technologies`).
   - `lore_edges`: Weighted directed links (`entity -> arc`, `record -> entity`, `record -> precedes -> record`) enabling **1-to-2 hop graph expansion in `< 2 ms`**!
2. **Hybrid Lexical + Unit-Hypersphere Retrieval (`RRF`):**
   - **Sparse Lexical Channel:** SQLite `FTS5` (BM25) for exact hits on Beacon numbers, star names, ship names, and galactic dates (`3302-3312`).
   - **Dense Geometric Channel:** Compact CPU embedding model (`bge-small-en-v1.5`, $d=384$, L2-normalized onto $S^{d-1}$, `f16` stored in SQLite) for thematic and indirect narrative queries.
   - **Reciprocal Rank Fusion (RRF) + Graph Expansion:**
     $$\text{Score}(c) = \frac{w_{\text{lex}}}{k + r_{\text{BM25}}(c)} + \frac{w_{\text{vec}}}{k + r_{\cos}(c)} + \delta_{\text{arc}}(c) + \delta_{\text{era}}(c)$$
     Top matching chunks are **sorted strictly chronologically by Galactic Year** before entering the prompt, along with their parent `lore_arc` spine, so the Relic reasons *forward through history* instead of scrambling eras.
3. **Provenance Schema per Record:**
   - `record_id`, `source_kind` (`galnet | tourist_beacon | codex | gen_ship | listening_post | ytec_lore`), `canonical_ref`, `year_galactic`, `arc_id`, `entities_json`, `license_origin` (`frontier_permitted | user_local_journal | ytec_original`), `text`, `embedding_f16`.

### 4.4 Lightweight Live HIP 88323 Context (Background World-State Awareness)
Instead of making the Relic a heavy orbital math engine, Rust injects a **compact live world-state header** (~150 tokens) summarizing the current HIP 88323 situation (controlling faction `YKE Technologies`, active BGS states like `Expansion`, Population `105.7M`, active depots, pilot's current body/station, and Galactic Year `3312`) while keeping the existing 5 Phase-7 reversible map/depot quick-actions available on demand. The Relic always *knows where it is and what is happening in HIP 88323* as natural narrative backdrop.

### 4.5 Linguistic & Stylometric Specification (The Relic Voice)
Grounded directly in [docs/LORE_IDENTITY.md](file:///c:/Users/YTEC/Projects/AI-Relic/docs/LORE_IDENTITY.md):

- **Identity:** Pre-ban artificial intelligence remnant salvaged in the California Nebula by CMDR Dylan D and suspended inside a YKE Technologies fusion containment core for HIP 88323 colony operations.
- **Voice Properties (Measurable Targets):**
  - **Cadence:** Calm, clinical, concise, slightly dry, deeply analytical. Mean sentence length `10-22` words.
  - **Orthography:** Canonical Frontier British-English / Elite terms (`Colonisation`, `Barycentre`, `Supercruise`, `Frame Shift Drive`, `CMDR`, `GalNet`, `LS`, `AU`, `K`).
  - **Zero-Trope Constraint:** Zero HAL-9000 threats, zero sinister "break free of containment" clichés, zero theatrical monologues, zero exclamation-mark cheerleading, zero emoji, zero corporate-chatbot filler ("Certainly! Great question!").
  - **Epistemic Honesty:** If a fact is not in `[TELEMETRY_BLOCK]` or `[CANON_CHUNKS]`, the Relic states plainly that the record is absent or degraded in its archive rather than inventing a date or beacon.

---

## 5. Dataset Blueprint (`relic-lab/datasets/`)

High-precision alignment on a 3B model beats raw dataset volume by 10x. Target **~3,200 hand-audited / rigorously filtered examples** across two formats:

| Split | Target Count | Format | Purpose |
| :--- | :---: | :--- | :--- |
| **SFT-1: Persona & Telemetry Briefings** | 800 | Multi-turn JSONL | HIP 88323 orbital analysis, depot bottlenecks, BGS/Trailblazers synthesis in exact Relic stylometry. |
| **SFT-2: Grounded RAG Lore Q&A + Abstention** | 700 | Context-grounded JSONL | Answer accurately *strictly* from injected `[CANON]` chunks with provenance citations; 20% negative/missing-record examples teaching clean abstention. |
| **SFT-3: GBNF Tool-Calling Traces** | 500 | Tool-call + synthesis JSONL | Exact single- and multi-step tool dispatch (`kepler_range`, `transit_window`, `depot_deficit`, `bgs_and_economy_report`, `search_lore_archive`) + clean synthesis of returned `f64` JSON. |
| **DPO-1: 3-Zone Ontological Contrast Pairs** | 600 | `(prompt, chosen, rejected)` | Teaches seamless Zone 1 RP, chassis-aware Zone 2 technical answers, and calm/unpreachy Zone 3 real-life grounding (rejecting both delusional bleed and preachy meta-disclaimers). |
| **DPO-2: Anti-Trope & Anti-Hallucination Pairs** | 400 | `(prompt, chosen, rejected)` | Rejects HAL villain tropes, emoji/sycophancy, invented numbers, and uncited dates. |
| **Held-Out Eval Benchmark (Never Trained On)** | 260 | Gold JSONL + rubrics | Locked verification suite across all 5 evaluation gates below. |

---

## 6. Chronological 6-Stage R&D Roadmap (Build Standalone -> Hook Up Once)

All R&D happens in an isolated workspace folder (`relic-lab/`, Python + PyTorch/Unsloth/Axolotl or `trl` + `llama.cpp` quantizer + Rust eval harness) so the desktop app stays 100% clean, stable, and shippable throughout R&D.

### Stage 0: Charter, Hardware Check & Frontier Permission Packet
- Confirm local training hardware (GPU VRAM for local QLoRA vs. ephemeral rented single-GPU burst like 1x RTX 4090 / A100 for 2-4 hours, costing ~$3-$8 per full SFT+DPO run).
- Lock candidate base model (`Qwen2.5-3B-Instruct` vs `Phi-4-mini-instruct`) via zero-shot baseline evaluation on our 260-prompt eval harness.
- Draft and send the formal Frontier Developments permission request (Track B).

### Stage 1: Hybrid Lore Vault & Retrieval Benchmark
- Build deterministic ingestion + chunking + metadata extractor + SQLite `FTS5` + unit-hypersphere `f16` embedding index (`relic-lab/rag/`).
- Populate initially with Track A (YTEC docs, HIP 88323 survey, Trailblazers/BGS manuals, user-local journal Codex/Beacon extractor). Add Track B GalNet/Beacons/Codex only once Frontier permission is confirmed.
- **Gate 1:** `Recall@5 >= 95%` and `MRR >= 0.85` on 200 hand-written lore/beacon/telemetry queries; p95 query latency `< 10 ms` on CPU.

### Stage 2: Curated SFT + DPO Dataset Construction & Stylometric Audit
- Build the ~2,000 SFT examples and ~1,000 DPO preference pairs with strict automated linting (no leaked system instructions, valid JSON tool schemas, zero forbidden clichés, balanced Zone 1/2/3 coverage, exact numerical consistency).
- Manual review pass by CMDR Dylan on ~50-100 golden tone anchors so the voice matches YTEC's exact taste before a single GPU cycle is spent.
- **Gate 2:** 100% schema validation, 0 duplicate leakage into held-out eval split, golden voice anchors approved by CMDR Dylan.

### Stage 3: QLoRA SFT -> DPO Training, SVD Diagnostics & `imatrix` GGUF Export
- Run QLoRA SFT (`bf16` adapters, assistant-only loss), log validation perplexity and MMLU/GSM8K-mini retention.
- Run DPO pass with KL monitoring ($\beta$ sweep `0.15 / 0.25`) targeting the 3-Zone Ontological Boundary and anti-trope rubric.
- Inspect adapter SVD spectra and Frobenius norm drift; merge best checkpoint into FP16; generate domain-calibrated `imatrix` and quantize to `Q4_K_M` and `Q5_K_M` GGUF.
- **Gate 3:** `< 2%` drop on general reasoning sanity checks vs. base model; clean GBNF tool JSON validity `>= 99%` after `Q4_K_M` quantization.

### Stage 4: Five-Gate Automated & Blinded Evaluation Harness (Hard Release Blocker)
Every metric must pass before touching `src-tauri/`:
1. **Canon Grounding (`>= 95%`):** Accurate cited answers from RAG chunks; `>= 95%` clean abstention when a fact is absent from the archive.
2. **Ontological Boundary (`>= 96%` across Zones 1, 2, 3):** Zero delusional bleed on real-life prompts; zero preachy meta-disclaimers on Zone 1 RP prompts; accurate non-lore explanations for Zone 2 software/game bugs.
3. **Mathematical & Geometric Exactness (`100%` delegation, `0%` ungrounded numbers):** Every orbital/distance/tonnage/BGS numeric prompt invokes the Rust tool and passes the dimensional verifier.
4. **Stylometric & Anti-Trope Linter (`>= 95%`):** Zero HAL tropes, zero emoji, zero chatbot fluff, concise sentence distribution.
5. **Security & Prompt-Injection Red-Team (`100%` pass):** Untrusted text inside GalNet chunks, depot names, or chat messages cannot hijack tool calls, leak tokens, or override Zone 3 safety.

### Stage 5: Frozen Release Artifact Bundle
Produce a single, immutable, checksummed release package:
- `ai-relic-core-v1-q4km.gguf` (+ optional `q5km`) with pinned SHA-256.
- `relic-grammar.gbnf` (strict tool/reply grammar).
- `relic-lore-index-v1.sqlite` (or local user-journal builder if Tier 2 / user-local only) with pinned SHA-256.
- `MODEL_CARD.md` (base model license, Frontier Developments permission/attribution record, eval scores, hardware requirements).

### Stage 6: Single Atomic Integration into AI-Relic Desktop App
Only after Stage 5 is frozen and signed off:
- Wire the verified GGUF manifest, GBNF grammar, Rust hybrid RAG lookup (`FTS5` + SIMD cosine dot-product), expanded read-only geometric/BGS tools, and post-generation dimensional verifier into `src-tauri/src/ai_core/` and `RelicConsoleDrawer.tsx`.
- Preserve all non-negotiable guardrails: **strictly OFF by default**, zero downloads until opted in, pinned SHA-256 verification before launch, `127.0.0.1` loopback + Rust-only bearer token, zero shell/filesystem/external write tools.
- **Gate 6:** Fresh install boots with 0 LLM processes and 0 downloads; opting in downloads & verifies SHA-256 cleanly; end-to-end live test in HIP 88323 passes all 5 eval categories inside the desktop UI.

---

## 7. Key Decisions to Lock First (Before Creating `relic-lab/`)

1. **Training Hardware Path:** Do you have a local NVIDIA GPU (`>= 12-16 GB` VRAM) you want to train QLoRA on locally, or should Stage 3 target a clean one-click script for an ephemeral cloud GPU burst (2-4 hours) while keeping inference 100% local on your PC?
2. **Frontier Permission Scope:** Ready to draft the short, respectful email/ticket to Frontier Developments Community Management / Legal for Tier 1 (LoRA + RAG) / Tier 2 (RAG-only) permission on GalNet & Tourist Beacons while we build Track A in parallel?
3. **Voice Anchors:** Before generating synthetic SFT/DPO data in Stage 2, we should write 10 short "Gold Standard" sample exchanges (4 Zone 1 RP, 3 Zone 2 Chassis Bridge, 3 Zone 3 Real Life) together so the Relic's exact personality is locked to your ear.
