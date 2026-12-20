# Modern Small-Model AI Research & Plain-English Guide (2025–2026)

A readable reference for building a genuinely capable homegrown AI (**Nadir**) on consumer hardware (RTX 3070 8 GB today, home server rack later) without getting trapped in outdated tutorials or buried in academic jargon.

---

## 1. Plain-English Glossary (Decoding the Jargon)

- **Base Model & Weights:** The giant grid of numbers learned by reading trillions of words of text and code. `Qwen3.5-4B` has ~4 billion of these numbers. You do not train a base model from scratch at home (that takes thousands of GPUs); you *adapt* a strong open-weight base model.
- **Quantization (`Q4_K_M`, `NF4`) & `imatrix`:** Compressing each number in the model from 16 bits down to 4 bits so a 4B model shrinks from `~8.5 GB` down to `~2.5 GB` and runs fast on a single GPU or CPU. An **importance matrix (`imatrix`)** measures which numbers matter most on *your* actual text (Elite Dangerous + HIP 88323) so compression protects those critical neurons first.
- **LoRA / QLoRA (Low-Rank Adaptation):** Instead of modifying all 4 billion numbers (which requires huge VRAM and risks erasing general intelligence), LoRA freezes the base model and trains tiny adapter sheets (~0.5% extra parameters) plugged into its layers. After training, the adapter is merged back into the base weights.
- **SFT (Supervised Fine-Tuning):** Teaching by example. You show the model `(context + question) -> ideal answer` pairs so it learns structure, habits, and tool syntax.
- **DPO (Direct Preference Optimization):** Teaching by contrast. You show the model pairs of `(good answer vs bad answer)` for the same prompt so it learns what to *avoid* (sycophancy, hallucinating dates, nagging, breaking character).
- **Single-Epoch Unified DPO:** Running DPO over **one shuffled dataset** that mixes all preference categories together (tone, lore grounding, anti-sycophancy, proactive ops) for **exactly one pass (1 epoch)**. Combining categories avoids a second DPO pass overwriting the first, and stopping at 1 epoch prevents the model from memorizing exact pairs and turning robotic or repetitive.
- **`<think>...</think>` (Chain-of-Thought Scratchpad):** Private reasoning tokens the model generates *before* speaking. Think of it as letting a person pause and check their notes before opening their mouth. Without it, small models have to guess their first word immediately and make far more mistakes.
- **RAG (Retrieval-Augmented Generation) & Embeddings:** Giving the model an external searchable library (`relic_lore_v1.sqlite`) instead of forcing it to memorize thousands of facts in its weights. **FTS5** finds exact keyword matches; **embeddings** (`bge-small-en-v1.5`) turn sentences into 384-number coordinates so the search also finds *meaning* even when exact words differ.
- **Hybrid Attention / Gated DeltaNet (`Qwen3.5-4B`):** Classic Transformers slow down and eat more memory as conversations get longer because every word attends to every previous word. Hybrid models mix standard attention with linear-memory recurrent layers (Gated DeltaNet), keeping memory usage lower on long context.

---

## 2. State-of-the-Art Small-Model Research (2025–2026)

Five major research findings from 2024–2026 directly shape how to make a 4B homegrown AI feel sharp instead of finicky:

### A. "LoRA Learns Less and Forgets Less" (Biderman et al., TMLR 2024–2025)
- **What the paper proved:** Full fine-tuning overwrites far more of a model's weights than LoRA, which can score slightly higher on narrow memorized tasks *but* causes much worse **catastrophic forgetting** of general reasoning and world knowledge. LoRA's low-rank bottleneck acts as a natural structural safeguard that preserves the base model's intelligence.
- **What this means for Nadir:** Because `Qwen3.5-4B` already starts at `79.1` MMLU-Pro and `71.0` GPQA Diamond, LoRA is not a compromise — it is the *right* tool. We want Nadir to inherit all of the base model's raw reasoning power and only add YTEC grounding, habits, and voice on top.

### B. Minimalist Rejection Sampling (RAFT / Reinforce-Rej, Salesforce & UIUC, 2025)
- **What the paper proved:** Complex reinforcement learning (PPO / GRPO) gets most of its benefit simply by generating multiple candidate answers per prompt, checking them with a strict automated verifier, throwing away the bad ones, and training **only on the verified winners** (Rejection Sampling / RAFT). Filtering out prompts that are already 100% easy or 100% impossible makes training dramatically cleaner and cheaper.
- **What this means for Nadir (v2.1):** Instead of feeding Nadir hand-written boilerplate `<think>` templates, we can have `Qwen3.5-4B` generate 4–8 `<think>...</think>` reasoning attempts on each HIP 88323 / lore / tool prompt, keep only the concise traces that arrive at the exact verified answer, and train on those. That produces genuine, organic reasoning without needing an enterprise RL cluster.

### C. RLVR & GRPO Dynamics on Small Models (DeepSeek-R1 2025; Small-Model GRPO Studies 2025–2026)
- **What the research proved:** **RLVR** (Reinforcement Learning with Verifiable Rewards) using **GRPO** (Group Relative Policy Optimization) works best when answers have a **deterministic, automatic check** (math equations, passing code tests, valid JSON tool calls, exact tonnage arithmetic). However, naive GRPO on 1.5B–4B models often causes instability, weird language drift, and runaway "overthinking" unless KL-divergence (how far the model is allowed to drift from its base) is tightly controlled.
- **What this means for Nadir:** Use rule-based verifiers where truth is objective (depot tonnage math, valid tool JSON, zero uncited dates, zero wiki leaks), and keep KL/drift conservative (`beta ~ 0.18–0.20`, single-epoch DPO) so Nadir never drifts into repetitive catchphrases.

### D. Controlling "Overthinking" (S-GRPO, NeurIPS 2025; ThinkPO & LCPO, 2025–2026)
- **What the research proved:** Small reasoning models left unconstrained often burn 600–1,500 thinking tokens on simple questions, hurting both latency and accuracy ("overthinking"). **S-GRPO** (Early Exit) and **LCPO** (Length-Controlled Policy Optimization) showed that rewarding clean early exits cuts reasoning length by **40%–60%** while actually *improving* answer accuracy.
- **What this means for Nadir:** Because Nadir runs on CPU (`~8–12 tok/s`) while Elite Dangerous uses your GPU, keeping `<think>` traces crisp (`60–120` tokens on routine queries, longer only on genuinely multi-step colony math) gives you the full reasoning jump without 60-second waits.

### E. Separation of "Brain" (Weights) vs "Memory" (RAG + Live Telemetry)
- **What modern companion & agent architectures agree on:** Never try to memorize rapidly changing facts (live BGS states, carrier cargo, weekly GalNet dispatches, newly scanned Tourist Beacons) inside neural weights. Store living facts in a fast local database (`relic_lore_v1.sqlite` + live SQLite/Supabase telemetry), and train the weights strictly on **how to think, verify, connect dots, and speak cleanly** over whatever records are retrieved.

---

## 3. Practical Design Principles for Nadir

1. **Pick the strongest reasoning base that fits your hardware envelope** (`Qwen3.5-4B` at `71.0` GPQA Diamond on 8 GB VRAM today; 14B–32B on a future home rack).
2. **Never strip `<think>` during SFT** on a thinking model — train on concise, genuine reasoning traces so the scratchpad stays sharp and fast.
3. **Let persona emerge from grounding and contrast, not heavy handcuffs:** Avoid stacked multi-pass stylometric DPO that causes repetitive stock phrases. Use one gentle, unified DPO pass to fence off real failure modes (sycophancy, fabrication, rambling) while letting Nadir's voice grow naturally out of its history and reasoning.
4. **Keep facts in SQLite RAG (`93 ms` CPU retrieval):** Expanding GalNet, Codex, Tourist Beacons, or YTEC Chronicle updates Nadir's knowledge immediately with zero retraining.
