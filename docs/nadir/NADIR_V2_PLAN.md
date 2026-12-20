# Phase 13 Plan: Lore Archive Enrichment, Nadir v2 Thinking Core & Future Rack Hosting

Status: **Draft / Planning (Decoupled from AI-Relic `v1.0.0`)**  
Target Sequence: **Stage 1 (Lore Vault & Archive) -> Stage 2 (Nadir v2 Training) -> Stage 3 (Future Self-Hosted Rack)**

---

## 1. Goal & Philosophy

Build a rich, verifiable local Elite Dangerous lore archive (GalNet, Tourist Beacons, Codex entries, and YTEC HIP 88323 chronicles) that serves **two purposes at once**:
1. **User-facing Galactic Archive inside AI-Relic:** Pilots can read, search, and filter GalNet dispatches, scanned Tourist Beacons, Codex discoveries, and YTEC colony chronicles directly in the app.
2. **Nadir v2 Grounding & Reasoning Data:** The exact same SQLite Lore Vault feeds Nadir's RAG retrieval and grounds Nadir v2's `<think>...</think>` reasoning traces, while keeping copyrighted verbatim Frontier text cleanly in RAG rather than memorized inside model weights.

---

## 2. Guardrails Check

- **HIP 88323 Focus:** Live operational telemetry stays hard-scoped to HIP 88323 (`560182888811`). Outer-galaxy lore (GalNet, Beacons, Codex) provides universe context and historical depth.
- **Zero Outbound Public Telemetry:** All GalNet pulls (`cms.zaonce.net`) are strictly one-way read-only. Never upload personal journals or YTEC data to public third-party sites.
- **IP & Weight Hygiene:** Frontier GalNet dispatches and verbatim in-game beacon/codex logs are tagged `frontier_galnet_rag_only` / `ed_journal_rag_only` in SQLite RAG and are **not** baked verbatim into neural weights. Training data teaches Nadir *how to reason over retrieved records*, not to memorize copyrighted text.
- **Off by Default:** Local or remote Nadir stays strictly opt-in; fresh installs spawn zero sidecar processes and make zero model network calls.

---

## 3. Stage 1 — Lore Vault Enrichment & In-App Archive (Start Here)

### Current Baseline (`relic-lab/work/relic_lore_v1.sqlite`, `2.01 MB`)
| Source Kind | License Origin | Count | Notes |
| :--- | :--- | ---: | :--- |
| `dossier` | `fandom_cc_by_sa` | 272 | Outer-galaxy entity dossiers (CC BY-SA 3.0) |
| `codex` | `fandom_cc_by_sa` | 143 | Compiled codex/canon records |
| `galnet` | `frontier_galnet_rag_only` | 80 | Recent read-only GalNet dispatches (`cms.zaonce.net`) |
| `ytec_doc` / `dossier` | `ytec_original` | 10 | YTEC, Nadir (`NDR-11`), and HIP 88323 records |
| `tourist_beacon` / journal logs | `ed_journal_rag_only` | 0 | **Not yet ingested** |

### Stage 1 Work Items
1. **Expand GalNet Archive (`relic-lab/rag/ingest_galnet.py`):** Pull a deeper historical window of read-only GalNet dispatches from `cms.zaonce.net` (covering major arcs: Thargoid War, Trailblazers colonization, Azimuth/Salvation, Guardian ruins, Superpower politics) into SQLite RAG with FTS5 + `bge-small-en-v1.5` embeddings.
2. **Ingest Local Tourist Beacons & Codex Scans (`relic-lab/rag/ingest_user_journals.py`):** Parse local Elite Dangerous journals (`CodexEntry`, `ReceiveText` / Tourist Beacon scans, `DatalinkScan` logs) into structured `lore_records` rows linked to entities and narrative arcs.
3. **Syncable Squadron Lore (Optional v1.1+):** Allow YTEC pilots to share newly discovered Tourist Beacons and YTEC Chronicle entries via lightweight Supabase text rows so every pilot's local SQLite Lore Vault grows together.
4. **In-App Galactic Archive View (Future UI Surface):** A clean read/search browser over `relic_lore.sqlite` (tabs for `GalNet`, `Tourist Beacons`, `Codex`, `YTEC Chronicle`) using the exact same database Nadir queries.

---

## 4. Stage 2 — Nadir v2 Thinking Core (4B Local Base)

### Why Upgrade From Nadir v1.1 (`Qwen2.5-1.5B-Instruct`)
- Nadir v1.1 passed `120/120` on the 5-gate eval and ran at `15.9–24.0 tok/s` CPU-only, but at `1.5B` without native `<think>` reasoning, it commits immediately to spoken tokens, reacts literally rather than spotting colony bottlenecks proactively, and showed minor phrase repetition after two sequential DPO passes.

### Sourced Base Model Benchmarks (Sub-4B Thinking Class)
| Model | Quant Size (`Q4_K_M`) | MMLU-Pro | GPQA Diamond | LiveCodeBench | Tool Calling (BFCL) | Notes |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| **`Qwen/Qwen3-4B-Thinking-2507`** | `~2.5 GB` | `78.5` | `65.8` | `55.2` (v6) | `71.2` (v3) | Pure text Transformer; zero-friction drop-in for `relic-lab/` + `llama-server.exe` |
| **`Qwen/Qwen3.5-4B`** | `~2.6–3.3 GB` | `79.1` | `71.0` | Strong | `50.3` (v4) | Highest reasoning score; hybrid Gated DeltaNet + VLM (verify `transformers` + `llama.cpp` support first) |
| **`microsoft/Phi-4-mini-reasoning`** | `~2.4 GB` | `~50–53` | `52.0` | Low | Lower | Math-only specialist; loses ~25 pts general knowledge (not recommended for Nadir) |

### Key Training Principles for Nadir v2
- **Preserve Native `<think>...</think>`:** Never SFT a thinking base on plain non-thinking pairs (causes catastrophic forgetting). Every v2 SFT and DPO assistant turn includes a concise `<think>` scratchpad (`60–120` tokens) before Nadir's spoken reply so CPU inference stays responsive (`~8–12 tok/s`) while reasoning jumps dramatically.
- **Emergent Persona, Not Handcuffs:** Avoid heavy multi-pass stylometric DPO that produces robotic catchphrases. Ground SFT in Nadir's actual history and live HIP 88323 telemetry, and use **one unified, gentle DPO pass** only to reject real failure modes (sycophancy, hallucinating absent records, wiki leaks in Zone 1, prompt injection).
- **Proactive Colony Ops Slice:** Add ~80 SFT rows + ~60 DPO pairs where Nadir reads `[UI CONTEXT]` + `[HIP_88323_STATE]` inside `<think>`, spots real bottlenecks (depot shortages, carrier backfill gaps, narrowing BGS lead), and offers one concise operational observation or reversible tool call.
- **UI Scratchpad Support:** Parse `<think>...</think>` in `RelicChatPage.tsx` into an optional collapsed **Core Scratchpad** block while displaying Nadir's spoken reply cleanly.

---

## 5. Stage 3 — Future Home Server Rack Hosting (Zero-Stress Networking Blueprint)

You do **not** need to redesign AI-Relic today to support a future self-hosted server rack.

### Why the Existing Architecture Is Already Rack-Ready
AI-Relic (`src-tauri/src/ai_core/mod.rs`) already communicates with Nadir over standard **OpenAI-compatible HTTP JSON (`POST /v1/chat/completions`)** with a **Bearer token**. Today that URL points to `http://127.0.0.1:<ephemeral-port>`.

When you build your server rack (for example running a 14B–32B Nadir on a 24 GB GPU via `llama-server` or `vLLM`, using `relic-lab/configs/rack_3090_24gb_14b.yaml` as a starting point), AI-Relic simply adds a **Nadir Endpoint Mode** setting:
- **Local Mode (default):** `http://127.0.0.1:<port>` (private local `llama-server.exe`, works offline, zero server dependency).
- **YTEC Rack Mode (opt-in):** `https://<your-private-endpoint>/v1/chat/completions` + per-member Bearer token stored in Windows Credential Manager.

### Simple, Safe Networking (No Router Port-Forwarding Required)
When the rack is ready, two beginner-friendly options let YTEC colleagues reach it safely without exposing your home IP or opening router ports:
1. **Tailscale (Private Mesh VPN — simplest for a small squadron):** Install Tailscale on the rack server and each approved colleague's PC. Traffic is WireGuard-encrypted end-to-end and invisible to the public internet. Zero firewall ports opened.
2. **Cloudflare Tunnel (`cloudflared` — zero client install for colleagues):** Outbound-only tunnel from your rack to a private hostname (e.g. `nadir.yke-tech.example`) protected by Bearer token auth + rate limiting. Colleagues just paste the token in AI-Relic Settings.

### What Stays Identical Between Local & Rack
- Live HIP 88323 telemetry, `[UI CONTEXT]`, and local SQLite Lore Vault RAG retrieval still happen cleanly inside the desktop app (or on the rack if shared), so switching from a local 4B Nadir to a rack-hosted 14B/32B Nadir requires **zero changes** to the Lore Vault, UI tools, or prompt contracts.

---

## 6. Post-Launch Audit & Concrete v2.1 Improvements

Review of the first Nadir v2 (`Qwen/Qwen3.5-4B`) run after kicking off Stage 3A–3D:

1. **Template `<think>` Traces -> Rejection-Sampled Per-Row Reasoning (Biggest Quality Lever):**
   - `build_v2_thinking_datasets.py` currently wraps the `428` v1 SFT rows with bucket-level template `<think>` traces. That protects `<think>` special tokens from catastrophic forgetting and keeps scratchpads short, but repeated boilerplate inside `<think>` caps how deeply the model reasons per question.
   - **v2.1 Upgrade:** Generate unique, question-specific `<think>` traces using `Qwen3.5-4B` (or a stronger teacher) with rejection sampling, keeping only traces that stay concise (`60–120` tokens) and arrive at the exact grounded answer.
2. **Expand the `proactive_ops` Slice (`1.4%` -> `~15%` of SFT):**
   - Current v2.0 has `6` `proactive_ops` SFT rows (`1.4%` of `434`) and `2` DPO pairs (`0.35%` of `564`). That teaches the `[UI CONTEXT]` format, but is too small to make proactive colony spotting a strong reflex on its own.
   - **v2.1 Upgrade:** Expand to `60–80` diverse `proactive_ops` SFT rows + `40` DPO pairs covering hauling bottlenecks, carrier backfill gaps, BGS war/lead risks, security drops, planetary mining/refinery synergies, and explicit "all nominal, do not invent urgency" cases.
3. **Runtime & Eval `<think>...</think>` Separation (Required Before App Hookup):**
   - `relic-lab/eval/run_eval_suite.py` & `style_lint.py`: strip `<think>...</think>` before linting the spoken reply and log mean scratchpad token length.
   - `src-tauri/src/ai_core/mod.rs`: split `<think>...</think>` into an optional `thinking` field on `RelicQueryReply`, and ensure JSON tool-call extraction scans only text *after* `</think>`.
   - `src/components/relic/RelicChatPage.tsx`: render Nadir's spoken reply cleanly with a collapsed **Core Scratchpad** toggle for inspecting `thinking`.
4. **GGUF Export Check for `Qwen3.5-4B` Vision Weights:**
   - Because `Qwen/Qwen3.5-4B` includes multimodal vision tensors, verify `export_imatrix_gguf.py` cleanly merges the text LoRA and exports the text-only `Q4_K_M` GGUF without pulling unnecessary vision weights into the CPU runtime.

