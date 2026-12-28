# Nadir (`NDR-11`) Persona & Speech Architecture

Dedicated home for Nadir's character, linguistic theory, conversational cadence, and register. Kept strictly separate from the technical model, training, and audio/vision pipeline docs in [`docs/nadir/`](../README.md) so personality decisions never get tangled with infrastructure or math.

## Documents in This Sub-Category

1. **[IDENTITY_AND_ROLES.md](IDENTITY_AND_ROLES.md)** — Core emergent character anchors (age, continuity, loyalty through craft), the three-zone awareness contract, and Nadir's four operational loops in Elite Dangerous.
2. **[PROPORTIONAL_BREVITY.md](PROPORTIONAL_BREVITY.md)** — Grice's Maxim of Quantity, RLHF verbosity bias (*Length-Controlled AlpacaEval*, *SimPO*), and how `<think>...</think>` decouples thorough internal reasoning from blunt, proportional spoken output.
3. **[CONVERSATIONAL_CADENCE.md](CONVERSATIONAL_CADENCE.md)** — Conversation Analysis (Sacks, Schegloff, Jefferson): ellipsis, sentence fragments, shared cockpit context, and stripping out stock-AI throat-clearing and prompt echoing.
4. **[REGISTER_AND_WIT.md](REGISTER_AND_WIT.md)** — Linguistic solidarity markers, low-distance peer register, dry deadpan sarcasm, earned mild profanity vs forced edge, and tone calibration across Zones 1, 2, and 3.
5. **[AI_CHARTER.md](AI_CHARTER.md)** — Plan 32 Nadir Autonomy Charter: the reasoning co-pilot stance (judgment, initiative, respectful challenge, decision left with the commander) and the seven structural safeguards that make that autonomy trustworthy.

## Related Technical Docs
- **[VOICE_AND_VISION_PIPELINE.md](../VOICE_AND_VISION_PIPELINE.md)** — Local CPU TTS (`Kokoro-82M`), PTT STT (`whisper.cpp` / `Moonshine`), containment DSP, and VLM screen capture.
- **[NADIR_V2_PLAN.md](../NADIR_V2_PLAN.md)** — Training stages and `v2.1` DPO dataset targets that operationalize these persona rules.
- **[11-ai-relic-voice-anchors.md](../archive/11-ai-relic-voice-anchors.md)** — Archived v1 stylometric anchors (kept for historical reference).
