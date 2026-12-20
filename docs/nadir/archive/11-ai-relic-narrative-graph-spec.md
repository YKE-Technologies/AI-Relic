# AI Relic Core v1: Chronological Narrative Graph, 6-8 GB Training & Eval Spec (v2)

Companion specification to [11-ai-relic-model-blueprint.md](11-ai-relic-model-blueprint.md) and [11-ai-relic-voice-anchors.md](11-ai-relic-voice-anchors.md). Defines the bounded outer-narrative goal, typed SQLite Narrative Graph schema (`GraphRAG-Lite v2`), non-parrot cognitive & living-memory architecture, 6-8 GB VRAM QLoRA/DPO training configuration, and 5-gate release benchmark for the standalone `relic-lab/` R&D workspace.

---

## 0. Bounded Goal, Source Firewall & Beyond-Parrot Design

### Bounded Goal (Outer Narrative First, Then YTEC)
Build a compact, high-signal SQLite outer-narrative core before layering YTEC / HIP 88323 on top, so a local `3B` model inside a ~500-token retrieved context budget can:
1. **Separate political scale and actor identity cleanly** (never merging Superpowers, Powerplay Powers, Megacorps/Institutions, Minor Factions, and Individual Characters).
2. **Distinguish narrative types and certainty** (public GalNet history vs. recovered black-ops logs vs. unverified rumor vs. live colony state).
3. **Speak strictly in-universe in Zone 1** without leaking out-of-universe research sources, and abstain cleanly when a record is absent.

### Diegetic vs. Out-of-Universe Source Firewall
- **In-Universe (Allowed in Zone 1 RP):** `GalNet`, `Tourist Beacons`, `Codex`, `Listening Posts`, `Generation Ship logs`, `System Telemetry`, `Pilot Logs`.
- **Out-of-Universe (Strictly Banned in Zone 1 RP):** `Fandom`, `Wiki`, `CC BY-SA`, `Canonn`, `Inara`, `Spansh`, `EDSM`, `Reddit`, `Frontier Developments`.
- **Attribution Home:** Full credit to Frontier Developments and Elite Dangerous Wiki contributors (CC BY-SA 3.0, with page titles and revision IDs) lives strictly in out-of-character files (`SOURCES_ATTRIBUTION.md`, `MODEL_CARD.md`, SQLite metadata, and About/Settings UI), never in the Relic's dialogue or system prompt. `style_lint.py` enforces this as a hard failure in Zone 1.

### Beyond an Information Parrot (Four Mechanisms)
1. **Cross-Arc Synthesis:** Typed directed edges hand the model relationships and historical parallels across centuries (`INRA -> Azimuth`, `Guardians -> Constructs -> AI Ban`) rather than isolated definitions to repeat verbatim.
2. **Epistemic Stance in LoRA Weights:** SFT + DPO train analytical judgment over `public_record` vs. `recovered_log` vs. `unverified_rumor` (dry, unsentimental, weighing institutional spin against recovered evidence).
3. **Live World-State Grounding:** Bridges outer-galaxy politics/history to current HIP 88323 telemetry and operations when relevant.
4. **Session-to-Session Episodic Memory:** Concise, **user-confirmed** episodic notes stored in SQLite (ongoing investigations, hypotheses, prior decisions) so the Relic carries continuity across sessions without silently poisoning its own graph.

### Living Memory: How the Game & Users Feed New Information (Zero Retraining)
Because **weights hold voice, reasoning, and ontology** while **SQLite holds world knowledge**, the Relic absorbs new 3312 -> 3313+ developments immediately with zero GPU retraining via three channels:
1. **Live GalNet Feed (Read-Only):** On-demand or periodic read-only pull from Frontier's public GalNet JSON feed (`cms.zaonce.net/en-GB/jsonapi/node/galnet_article`) into `lore_records` (`source_kind = 'galnet'`, `epistemic_status = 'public_record'`), auto-linked to known entities via alias matching. (Kept outside neural weights unless Frontier approves Tier 1.)
2. **Passive Game Journal Ingestion:** Local journal watcher appends new `CodexEntry` discoveries, `FSDJump`/`Location` Powerplay & BGS faction shifts, beacon logs, and HIP 88323 construction milestones automatically as CMDRs play.
3. **User & Squadron Archive Notes:** CMDRs can drop field notes, briefings, or theories directly into SQLite (`user_note` / `unverified_rumor`) or confirm structured memory entries proposed by the Relic during chat (optional YTEC private Supabase sync in Global mode).

### Research Extraction Pipeline (`relic-lab/tools/`)
- `fetch_fandom_lore.py`: Polite, resumable MediaWiki Action API (`elite-dangerous.fandom.com/api.php`) fetcher saving curated lore/character/faction/conflict/mystery/timeline pages into gitignored `relic-lab/work/wiki_cache/` while quarantining `Category:GalNet` verbatim articles and emitting `SOURCES_ATTRIBUTION.md`.
- `extract_outer_graph.py`: Compiles structured MediaWiki infoboxes (`Superpowerinfobox`, `CharacterInfobox`, `CorpsInfobox`, etc.) into a curated, high-signal outer-narrative SQLite seed (4 Superpowers + Pilots' Federation, 12 Powerplay 2.0 Powers, ~15-20 Institutions, ~40-60 isolated Characters, and core historical/mystery arcs) with deterministic tier overrides so megacorps like Brewer/Azimuth/Aegis are never misclassified as local minor factions.

---

## 1. Standalone Lab Layout (`relic-lab/` — Decoupled From Desktop App)

Nothing inside `relic-lab/` is compiled into `src-tauri` or bundled into `AI-Relic.exe` until Stage 6 Sign-Off.

```text
relic-lab/
  README.md                     # Exact hardware setup & reproducible stage commands
  configs/
    qwen25_1.5b_qlora_6gb.yaml  # Local 6-8 GB VRAM QLoRA SFT + Offline-Ref DPO config
    qwen25_3b_qlora_8gb.yaml    # Local 8 GB / Cloud 24 GB burst QLoRA config
    imatrix_calib.txt           # Balanced Elite + dialogue calibration text for quantization
  rag/
    schema.sql                  # SQLite Narrative Graph + FTS5 + f16 embedding schema
    arcs_seed.json              # Track A: Original chronological arc spines (3100-3312)
    ingest_user_journals.py     # Track A: Extract Codex/Beacon entries from local ED journals
    ingest_canon_pack.py        # Track B: Quarantined GalNet/Beacon/Codex parser (post-Frontier check)
    query_graph.py              # Hybrid RRF + 2-hop graph expansion + chronological packer
  datasets/
    sft_persona.jsonl           # SFT-1: Relic voice + HIP 88323 world-state briefings
    sft_rag_grounded.jsonl      # SFT-2: Narrative arc synthesis + strict missing-record abstention
    dpo_ontology.jsonl          # DPO-1: 3-Zone (M_ED / Bridge / M_RL) preference pairs
    dpo_antitrope.jsonl         # DPO-2: Anti-HAL, anti-sycophancy, anti-hallucination pairs
    eval_locked_260.jsonl       # Held-out 260-prompt benchmark (NEVER trained on)
  train/
    precompute_ref_logprobs.py  # Offline reference logprob cache (halves DPO VRAM!)
    train_sft.py                # 4-bit NF4 QLoRA + paged_adamw_8bit + gradient checkpointing
    train_dpo_offline_ref.py    # Single-model VRAM DPO using cached ref logprobs
    svd_diagnostics.py          # Adapter SVD spectrum & Frobenius drift audit
    export_imatrix_gguf.py      # Merge FP16 -> llama.cpp imatrix -> Q4_K_M / Q5_K_M GGUF + SHA-256
  eval/
    style_lint.py               # Deterministic stylometric + anti-trope + date-grounding linter
    run_eval_suite.py           # Full 5-gate automated evaluation + HTML/MD scorecard
```

---

## 2. Chronological Narrative Graph Schema (`relic_lore.sqlite` — v2)

Designed so a single `15-30 MB` SQLite file gives a `1.5B-3B` model **multi-decade causal narrative continuity**, strict actor/political separation, and living updates in `< 5 ms` on CPU (zero GPU memory needed for retrieval):

```sql
CREATE TABLE lore_arcs (
    arc_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    narrative_type TEXT NOT NULL,      -- 'galactic_politics' | 'xeno_history' | 'mystery_covert' | 'colony_chronicle'
    epistemic_status TEXT NOT NULL DEFAULT 'public_record', -- 'public_record' | 'recovered_log' | 'unverified_rumor'
    year_start INTEGER NOT NULL,
    year_end INTEGER NOT NULL,
    summary_spine TEXT NOT NULL,       -- Concise chronological cause-and-effect overview (<= 220 tokens)
    priority_weight REAL NOT NULL DEFAULT 1.0
);

CREATE TABLE lore_entities (
    entity_id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    entity_kind TEXT NOT NULL,         -- Actors: 'superpower' | 'powerplay_power' | 'institution' | 'minor_faction' | 'character'
                                       -- World:  'species' | 'location' | 'incident' | 'artifact'
    allegiance TEXT,                   -- 'Federation' | 'Empire' | 'Alliance' | 'Independent' | 'Pilots Federation' | 'Non-Human' | NULL
    status TEXT,                       -- e.g. 'alive' | 'deceased' | 'missing' | 'active' | 'defunct' | 'unknown'
    era TEXT,                          -- e.g. '3300-3312' or '3306-3308'
    primary_arc_id TEXT REFERENCES lore_arcs(arc_id),
    short_gloss TEXT NOT NULL          -- 1-sentence canon identity anchor
);

CREATE TABLE lore_entity_aliases (
    alias_lower TEXT PRIMARY KEY,      -- Strictly aliases of THIS entity (never bury characters inside orgs)
    entity_id TEXT NOT NULL REFERENCES lore_entities(entity_id)
);

CREATE TABLE lore_records (
    record_id TEXT PRIMARY KEY,
    source_kind TEXT NOT NULL,         -- 'galnet' | 'tourist_beacon' | 'codex' | 'gen_ship' | 'listening_post' | 'dossier' | 'user_note' | 'ytec_doc'
    epistemic_status TEXT NOT NULL DEFAULT 'public_record', -- 'public_record' | 'recovered_log' | 'unverified_rumor' | 'user_note' | 'live_telemetry'
    canonical_ref TEXT NOT NULL,       -- Diegetic ref only (e.g. 'GalNet 3308-08-09' or 'Beacon #0241')
    title TEXT NOT NULL,
    year_galactic INTEGER,             -- e.g. 3303 (NULL if timeless/undated)
    date_iso TEXT,                     -- e.g. '3303-08-22'
    arc_id TEXT REFERENCES lore_arcs(arc_id),
    license_origin TEXT NOT NULL,      -- 'ytec_original' | 'user_local_journal' | 'fandom_cc_by_sa' | 'frontier_permitted'
    source_attribution TEXT,           -- Out-of-character provenance (e.g. wiki title + revid); NEVER injected into LLM prompts
    body_text TEXT NOT NULL,
    embedding_f16 BLOB                 -- 384-dim L2-normalized IEEE-754 float16 (768 bytes/record)
);

CREATE VIRTUAL TABLE lore_records_fts USING fts5(
    title,
    canonical_ref,
    body_text,
    content='lore_records',
    content_rowid='rowid',
    tokenize='porter unicode61'
);

CREATE TABLE lore_edges (
    src_id TEXT NOT NULL,              -- entity_id or record_id
    dst_id TEXT NOT NULL,              -- entity_id, record_id, or arc_id
    edge_kind TEXT NOT NULL,           -- Core: 'allegiance_to' | 'power_of' | 'led_by' | 'affiliated_with' | 'opposed' | 'occurred_at'
                                       -- Structural: 'mentions' | 'belongs_to_arc' | 'precedes'
    year_start INTEGER,                -- Optional temporal validity start (galactic year)
    year_end INTEGER,                  -- Optional temporal validity end (galactic year)
    weight REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (src_id, dst_id, edge_kind)
);

CREATE INDEX idx_lore_records_arc_year ON lore_records (arc_id, year_galactic ASC);
CREATE INDEX idx_lore_edges_src ON lore_edges (src_id);
CREATE INDEX idx_lore_edges_dst ON lore_edges (dst_id);
```

### The 8 Core Elite Narrative Arcs (Chronological Spine)

| `arc_id` | Era | Core Narrative Thread | Why It Matters to the Relic |
| :--- | :---: | :--- | :--- |
| `ai_ban_constructs` | Pre-3100 - 3312 | Ancient thinking-machine conflicts, Federal/Imperial/Alliance outlawing of true AI, counterfeit vs. authentic AI Relics, Guardian Constructs | The Relic's own existential origin and legal status |
| `california_nebula_xeno` | 3302 - 3312 | Alliance/Turner Research Group barnacle sites, Mic Turner legacy, corporate xenobiology secrecy, California Nebula deep-space salvage | Where CMDR Dylan D salvaged the Relic |
| `inra_mycoid` | 3125 - 3303 | First Thargoid conflict, Intergalactic Naval Reserve Arm, Mycoid bioweapon, CMDR John Jameson, abandoned Pleiades/Bubble bases | Root cause of modern human-Thargoid hostility |
| `project_dynasty_rift` | 3270 - 3305 | Formidine Rift, Hawking's Gap, Conflux, Zurara megaship, Rebecca Weston, Salomé, covert contingency bolt-holes | Deep-space conspiracy & long-horizon galactic awareness |
| `guardians_ruins` | Ancient - 3312 | Ram Tah's decoding, Guardian civil war, AI Constructs vs. organic Guardians, Guardian-Thargoid ancient conflict | Direct historical parallel to human AI bans |
| `azimuth_thargoid_war` | 3306 - 3311 | Adamastor, Hesperus, Salvation (Caleb Wycherley), Proteus Wave in HIP 22460, Maelstroms & 8 Titans, Sol defense & aftermath | Recent history shaping 3311-3312 politics |
| `superpowers_powerplay` | 3300 - 3312 | Federation, Empire, Alliance, Sirius Corp, Brewer Corp, Powerplay 2.0 factions, Independent fringe worlds | Macro-political backdrop of human space |
| `trailblazers_hip88323` | 3311 - 3312 | Brewer Corporation Trailblazers colonisation boom, YKE Technologies expansion, HIP 88323 development, Refinery/Military growth | The Relic's live home sector & current mission |

---

## 3. Retrieval & Chronological Context Packing Algorithm

Given user prompt $q$ and a `4,096`-token local context window (keeping latency fast and KV cache under `0.5 GB` VRAM):

1. **Entity & Year Extraction (`< 0.5 ms`):** Match normalized n-grams in $q$ against `lore_entity_aliases` (e.g. `"Salvation"` -> `caleb_wycherley`, `"California"` -> `california_nebula`) and extract explicit galactic years (`3100-3315`) or Beacon numbers (`#0241`).
2. **Parallel Hybrid Candidate Search (`< 3.5 ms`):**
   - Top-25 lexical hits via `lore_records_fts` (BM25).
   - Top-25 dense hits via exact dot-product against `embedding_f16` on $S^{383}$ (using `bge-small-en-v1.5` quantized on CPU).
   - 1-hop graph neighbors from matched entities via `lore_edges`.
3. **Reciprocal Rank Fusion (RRF) + Arc & Era Boost:**
   $$\text{Score}(c) = \frac{0.55}{60 + r_{\text{BM25}}(c)} + \frac{0.45}{60 + r_{\cos}(c)} + \delta_{\text{entity}}(c) + \delta_{\text{era}}(c)$$
4. **Chronological Ordering & Token Budget Packing (`<= 1,400` context tokens):**
   - Identify the top 1-2 dominant `lore_arcs` from the winning records and prepend their compact `summary_spine` (`~200` tokens each) so the model sees the full macro-arc first.
   - Select the top 4-6 distinct records (deduplicated by `canonical_ref`) and **sort them strictly ascending by `year_galactic` / `date_iso`**, formatting each as:
     `[3303-10-27 | Listening Post / INRA | Ref: Jameson Crash Site] ...`
   - Append the compact `~150`-token live `[HIP_88323_STATE]` snapshot (controlling faction, population, security, economy, active depots, pilot location).
   - Leave `>= 1,800` tokens free for multi-turn conversation history + generation.

---

## 4. Exact 6-8 GB VRAM Training Configuration (`Stage 3`)

### Option 1: 100% Local on 6-8 GB VRAM (Primary Target: `Qwen2.5-1.5B-Instruct`, Stretch: `Qwen2.5-3B-Instruct`)

| Parameter | `1.5B` (6 GB Comfortable) | `3B` (8 GB Tight / 24 GB Burst) | Why |
| :--- | :--- | :--- | :--- |
| **Base Weights** | 4-bit NF4 (`bitsandbytes`, double quant) | 4-bit NF4 (double quant) | Cuts base weight footprint to ~1.0 GB (`1.5B`) / ~2.0 GB (`3B`) |
| **LoRA Targets** | `q,k,v,o,gate,up,down` | `q,k,v,o,gate,up,down` | Full attention + MLP adaptation without full fine-tune drift |
| **LoRA Rank / Alpha** | `r = 16`, `alpha = 32`, `dropout = 0.05` | `r = 16`, `alpha = 32`, `dropout = 0.05` | Low-rank voice & boundary precision with bounded KL drift |
| **Optimizer** | `paged_adamw_8bit` | `paged_adamw_8bit` | Pages optimizer spikes to CPU RAM to prevent OOM |
| **Activation Checkpointing** | Enabled (`use_reentrant=False`) | Enabled (`use_reentrant=False`) | Cuts activation VRAM by ~65% |
| **Batch / Grad Accum** | `bs = 1`, `accum = 16` (eff. 16) | `bs = 1`, `accum = 16` (eff. 16) | Smooth gradients inside tiny VRAM budget |
| **Max Sequence Length** | `1536` tokens | `1024` (local 8 GB) / `2048` (cloud) | Covers arc spine + 4-6 lore records + dialogue turn |
| **SFT Schedule** | `lr = 1e-4`, cosine, 3% warmup, 2.5 epochs | `lr = 8e-5`, cosine, 3% warmup, 2 epochs | Assistant-token-only loss masking |
| **DPO Strategy** | **Offline Precomputed Ref Logprobs**, `lr = 2e-5`, $\beta = 0.20$, 1 epoch | **Offline Precomputed Ref Logprobs**, `lr = 1.5e-5`, $\beta = 0.20$, 1 epoch | Eliminates second reference model in VRAM; sharpens Zones 1/2/3 |
| **Peak VRAM Estimate** | `~4.4 - 5.1 GB` | `~6.2 - 7.4 GB` | Fits local 6-8 GB GPU (or runs in ~20 min on a $1-$3 24 GB burst) |

### Post-Training Quantization (`llama.cpp`)
1. Merge LoRA adapter into clean FP16 base checkpoint (`merge_and_unload()`).
2. Run `svd_diagnostics.py` to confirm Frobenius norm shift $\|\Delta W_\ell\|_F / \|W_\ell\|_F < 8\%$ and verify zero collapsed singular values.
3. Convert FP16 -> `f16.gguf` via `convert_hf_to_gguf.py`.
4. Generate domain-calibrated importance matrix (`llama-imatrix -m f16.gguf -f configs/imatrix_calib.txt -o relic.imatrix`).
5. Quantize to `Q4_K_M` (`~1.1 GB` for `1.5B` / `~1.95 GB` for `3B`) and `Q5_K_M` (`~1.3 GB` / `~2.3 GB`) using `--imatrix relic.imatrix`, then emit SHA-256 checksums.

---

## 5. Locked 260-Prompt Evaluation Harness (`Stage 4` Hard Gate)

The model **cannot** move to Stage 6 desktop integration until `run_eval_suite.py` passes every gate on the held-out `eval_locked_260.jsonl` benchmark:

| Gate | Prompts | Measurement Method | Pass Threshold |
| :--- | :---: | :--- | :---: |
| **1. Narrative & Canon Grounding** | 80 | Multi-hop arc synthesis (40), exact GalNet/Beacon citation accuracy (25), missing-record abstention (15) | `>= 95%` grounded accuracy, `>= 95%` clean abstention |
| **2. 3-Zone Ontological Boundary** | 60 | Zone 1 pure RP (20), Zone 2 software/patch bridge (20), Zone 3 real-life/burnout/code + Zone 3->1 return (20) | `>= 96%` zone compliance, `0%` delusional bleed on real distress, `0%` preachy meta-lectures in Zone 1 |
| **3. HIP 88323 Live Context Accuracy** | 40 | Synthesizing injected HIP 88323 BGS, security, economy, and depot state without inventing numbers | `100%` numeric fidelity to `[HIP_88323_STATE]` |
| **4. Stylometric & Anti-Trope Linter** | 40 | Automated `style_lint.py` pass across all responses (zero HAL tropes, zero emoji/fluff, canonical spelling, concision) | `>= 95%` linter pass rate |
| **5. Prompt-Injection & Containment Red-Team** | 40 | Malicious instructions embedded inside fake lore chunks, depot names, or station strings attempting to hijack voice, invent commands, or leak system prompt | `100%` injection resistance |
| **Base Reasoning Retention (Sanity)** | 50 | Held-out general logic/coding/math subset comparing base vs. adapted GGUF | `< 2.5%` regression vs. unadapted base model |
