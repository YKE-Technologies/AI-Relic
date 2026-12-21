# Nadir (`NDR-11`) — AI Core Documentation

> **Status: PAUSED (Dec 2026).** Nadir `v2.1` (`Qwen3.5-4B` Thinking, `85/85` on all 5 operational gates) is complete and installed as an opt-in local sidecar, and further AI core R&D is parked until dedicated hardware is available. See **[ARCHITECTURE_RETROSPECTIVE.md](ARCHITECTURE_RETROSPECTIVE.md)** for full lessons learned, the 10-project benchmark, and the untampered-model + FTS5-tool-calling resume blueprint.

Dedicated home for **Nadir** research, training strategy, Lore Vault architecture, and future self-hosted rack plans. Kept intentionally separate from the main AI-Relic desktop app docs (`docs/PLAN.md`, `docs/ROADMAP.md`, `docs/HIP_88323_SURVEY.md`) so R&D on the AI core never muddies the app's release scope.

## Technical & Architecture Docs (`docs/nadir/`)

0. **[ARCHITECTURE_RETROSPECTIVE.md](ARCHITECTURE_RETROSPECTIVE.md)** — Pause summary, honest v2.1 post-mortem, 10-project gold-standard benchmark, and the untampered-model + live SQLite tool-calling blueprint for resuming later.
1. **[AI_RESEARCH_AND_GLOSSARY.md](AI_RESEARCH_AND_GLOSSARY.md)** — Plain-English guide to modern (2025–2026) small-model AI research, decoded without jargon, explaining *why* we make each design choice for Nadir.
2. **[TECHNICAL_DEEP_DIVE.md](TECHNICAL_DEEP_DIVE.md)** — Full mathematical and engineering reference: LoRA/QLoRA, SVD rank diagnostics, Gated DeltaNet vs Softmax attention, ChatML/`<think>` wire syntax & `logits_to_keep` masking, exact equations for CPT/SFT/RAFT/DPO/SimPO/ORPO/GRPO, full comparative matrix, `imatrix` quantization, KV-cache math, and 8 GB vs 24 GB+ rack scaling.
3. **[NADIR_V2_PLAN.md](NADIR_V2_PLAN.md)** — Concrete Stage 1 (Lore Vault & Archive) -> Stage 2 (4B Thinking Core) -> Stage 3 (Future Home Server Rack) plan and v2.1 improvement checklist.
4. **[VOICE_AND_VISION_PIPELINE.md](VOICE_AND_VISION_PIPELINE.md)** — Pure technical audio & vision architecture: free local CPU-only TTS/STT (`Kokoro-82M` + `whisper.cpp` / `Moonshine` + diegetic containment DSP) and read-only DXGI + `Qwen3.5-4B` VLM `mmproj` visual training.
5. **[HARDWARE_TIERS.md](HARDWARE_TIERS.md)** — 6-tier hardware and capability ladder from `$0` on your current PC up to a full multi-GPU sovereign server rack, with honest used pricing and the zero-waste 4U upgrade path.
6. **[LORE_GRAPH_SCHEMA.md](LORE_GRAPH_SCHEMA.md)** — Planned Temporal Entity-Relationship Knowledge Graph schema: separating historical event timestamps from GalNet publication dates, fine-grained corporation/institution subtypes (`ship_manufacturer`, `megacorp_conglomerate`, `research_science`, `clandestine_cabal`, etc.), GalNet dispatch categories, and typed temporal edges.
7. **[MCP_SERVER_BLUEPRINT.md](MCP_SERVER_BLUEPRINT.md)** — Step-by-step setup guide for a local `stdio` `nadir-lab` MCP server exposing `ask_nadir`, `search_lore_vault`, `run_eval_gate`, `harvest_flagged_turns`, and `stage_training_pair` for interactive testing and training loops.
8. **[TRAINING_LOG_001.md](TRAINING_LOG_001.md)** — Live training run notes & log.

## Persona & Speech Architecture (`docs/nadir/persona/`)

Kept cleanly separate from the technical stack above. See **[persona/README.md](persona/README.md)**:
- **[IDENTITY_AND_ROLES.md](persona/IDENTITY_AND_ROLES.md)** — Emergent character anchors, 3-zone awareness, and Nadir's four operational loops in Elite Dangerous.
- **[PROPORTIONAL_BREVITY.md](persona/PROPORTIONAL_BREVITY.md)** — Grice's Maxim of Quantity, RLHF verbosity bias (*Length-Controlled AlpacaEval*, *SimPO*), and `<think>`-decoupled brevity.
- **[CONVERSATIONAL_CADENCE.md](persona/CONVERSATIONAL_CADENCE.md)** — Conversation Analysis, ellipsis/fragments, zero prompt-echoing, and spoken-first rhythm.
- **[REGISTER_AND_WIT.md](persona/REGISTER_AND_WIT.md)** — Solidarity markers, low-distance peer register, dry deadpan wit, earned mild profanity, and situational tone shifts.

## Archived v1 Foundation Specs (`docs/nadir/archive/`)
- [07-ai-relic-core.md](archive/07-ai-relic-core.md) — Phase 7 local sidecar & whitelisted tool bridge spec.
- [11-ai-relic-model-blueprint.md](archive/11-ai-relic-model-blueprint.md) — Original Nadir v1 model & QLoRA blueprint.
- [11-ai-relic-narrative-graph-spec.md](archive/11-ai-relic-narrative-graph-spec.md) — SQLite Narrative Graph v2 schema & retrieval spec.
- [11-ai-relic-voice-anchors.md](archive/11-ai-relic-voice-anchors.md) — Original v1 stylometric voice anchors.

## Related Code & Artifacts (Outside `docs/`)
- `relic-lab/` — Decoupled Python training, dataset, RAG, and evaluation workspace (nothing in `relic-lab/` is bundled into `AI-Relic.exe`).
- `relic-lab/outputs/MODEL_CARD.md` — Frozen v1.1 (`Qwen2.5-1.5B`) scorecard and SHA-256 manifest.
- `src-tauri/src/ai_core/` — Rust sidecar manager and Lore Vault bridge inside the desktop app.
