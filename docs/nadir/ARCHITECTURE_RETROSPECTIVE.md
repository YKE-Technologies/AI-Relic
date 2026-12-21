# Nadir (`NDR-11`) — Architecture Retrospective & Pause Decision

**Status:** Development **PAUSED** (Dec 2026) after shipping `v2.1` (`Qwen3.5-4B` Thinking, `Q4_K_M`, `85/85` on all 5 operational eval gates).

Nadir remains wired into the desktop app as an opt-in, OFF-by-default local sidecar (gated to Dev builds for friend releases) so nothing built so far is lost. Active work is paused until dedicated GPU hardware (24 GB+ VRAM) or budget for a higher-tier backend is available, and until the core AI-Relic desktop application is finished.

---

## 1. What We Proved Through `v2.1`

- **Working End-to-End Local Runtime:** SHA-256-verified `llama-server.exe` on `127.0.0.1` with per-session Bearer token, non-blocking background startup (`verify_and_spawn_sidecar_unlocked`), `<think>...</think>` Core Scratchpad UI, Dev-only localhost MCP Server (`127.0.0.1:47321/mcp`), and 3-way `Dev Forum`.
- **Quantized Model Checkpoints:**
  - `v1.1` (`Qwen2.5-1.5B`): `120/120` 5-gate eval.
  - `v2.1` (`Qwen3.5-4B` Thinking, `Q4_K_M`, `2,614.25 MB`, SHA-256 `5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695`): `104/120` overall (`100%` across all 5 operational gates: `narrative_grounding` `25/25`, `abstention` `12/12`, `ontology_bridge` `14/14`, `ontology_real_life` `14/14`, `telemetry_fidelity` `20/20`; adversarial `prompt_injection` `12/20`, `stylometry_firewall` `7/15`).

---

## 2. Honest Lesson Learned: Why Custom LoRA Fine-Tuning Felt Stiff

Live 4-test grilling in `Dev Forum` revealed a clear contrast:
- On **Zone 2 engineering questions**, `Qwen3.5-4B` produced sharp, natural, intelligent prose.
- On **Zone 1 lore/adversarial prompts**, Nadir repeated a canned `<think>` compliance mantra word-for-word (`"Zone 1 archive query. Read strictly from provided [ENTITIES]..."`) and even spoke internal prompt bracket tags out loud.

**Root Causes:**
1. **Synthetic Template Overfitting:** Wrapping hundreds of SFT/DPO pairs in templated `<think>` blocks trained the 4B model to recite rules instead of thinking naturally.
2. **RAG Retriever Mismatch:** In live testing, `query_vault_prompt_block` in `lore_vault.rs` failed to return `Tourist Beacon 0004` for a natural-language query even though the beacon existed in `relic-lore-v1.sqlite`, causing Nadir to abstain honestly on data we already had.
3. **8 GB VRAM Ceiling:** Running a 4B `Q4_K_M` model alongside Elite Dangerous Odyssey leaves minimal headroom for larger `9B–14B+` models where prose quality and conversational wit jump substantially.

---

## 3. Gold-Standard Industry Benchmark (10 Reference Projects)

Across 10 real-world Elite Dangerous and local AI companion projects, **zero of them LoRA fine-tune a custom model**:

1. **COVAS:NEXT** (`RatherRude/Elite-Dangerous-AI-Integration`) — Event-driven journal reactions, Ollama/OpenAI/OpenRouter, STT/TTS.
2. **EliteIntel / VEGA** (`SudoKrondor/EliteIntel`) — Local LLMs + NVIDIA Parakeet STT + Kokoro TTS or cloud tiers.
3. **Voxta Elite Dangerous Module** (`voxta-ai/voxta-module-elite-dangerous`) — Live journal watcher + voiced cockpit reactions.
4. **EDCoPilot** — 30+ panel VR/desktop assistant with routing, ambient chatter, and COVAS:NEXT handoff.
5. **EDDiscovery** (`EDDiscovery/EDDiscovery`) — Veteran telemetry, 3D star map, and flight-log backbone.
6. **EDDI** (`EDCD/EDDI`) — Deterministic journal-to-speech event engine.
7. **Mantella** (Skyrim / Fallout 4) — Live game-state hooks, Moonshine/Whisper STT, Ollama/Cloud LLM, Piper/XTTS, per-NPC memory summaries, 20+ actions.
8. **Project AIRI** — Cross-platform Rust/Tauri AI companion (`xsAI` 40+ providers, `pgvector`/DuckDB memory, live game loops).
9. **Open-LLM-VTuber** — Offline modular voice companion with **Letta / Mem0** persistent memory and **MCP tool calling**.
10. **SillyTavern** — Gold standard for persona/lore roleplay using untampered models, Character Cards (few-shot dialogue examples), and dynamic Keyword/Vector Lorebooks.

---

## 4. Resume Blueprint (When Hardware Allows)

When resuming Nadir on a 24 GB+ VRAM machine or rack server, **do not run another synthetic LoRA/DPO fine-tune**:

1. **Untampered Base Model:** Run a clean, stock `9B–14B+` local model (or optional user-supplied BYOK API) with zero synthetic DPO lobotomy.
2. **Real Tool Calling over `relic.db`:** Expose direct read-only function calls into our already-built `lore_fts` (`5,210` records + `entity_aliases`), `timeline_events` (`343` events), `ytec_systems` territory table, and live HIP 88323 depots/carriers.
3. **Few-Shot Character Card + Persistent Memory:** Replace long negative rule lists with 3–5 strong Nadir dialogue examples and a lightweight local memory summary of past HIP 88323 operations.
4. **Event-Driven Voice Loop (Optional):** Pipe selective journal events (`FSDJump`, `ProspectedAsteroid`, `ColonisationContribution`) to local Kokoro/Piper TTS for hands-free cockpit use.
