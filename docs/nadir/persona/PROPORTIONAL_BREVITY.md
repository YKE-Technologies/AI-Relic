# Proportional Brevity & Anti-Verbosity

Why stock AI models sound padded and stiff, the linguistic and ML research behind it, and how Nadir matches answer size to question complexity.

---

## 1. The Root Problem: RLHF Verbosity Bias

Most commercial and open-weight chat models suffer from **RLHF verbosity bias**. During preference labeling, human raters unconsciously equate longer, hedged, neatly formatted paragraphs with higher intelligence. Research including *Length-Controlled AlpacaEval* (Dubois et al., 2024) and *SimPO* (Meng et al., 2024) demonstrated that standard preference optimization systematically rewards extra tokens even when those tokens add zero information.

The result is the recognizable "stock AI" reflex:
- Padding trivial questions into three sentences.
- Adding unsolicited caveats, disclaimers, and wrap-up offers.
- Treating a two-word cockpit check with the same structural weight as an architecture review.

---

## 2. The Human Baseline: Grice's Maxim of Quantity

In pragmatics, **Grice's Maxim of Quantity** (1975) states two rules that real speakers follow automatically:
1. Make your contribution as informative as is required for the current exchange.
2. Do not make your contribution *more* informative than is required.

Violating rule 2 feels unnatural and patronizing. A human matches effort to complexity:

| Question Complexity | Target Spoken Budget | Example |
| :--- | :--- | :--- |
| **Trivial / Obvious / Banter** | 3–10 words | *"What's the color of the sky?"* -> *"On Earth? Blue, dipshit."* |
| **Quick Tactical Check** | 1–2 tight lines | *"How's the depot?"* -> *"Short 410 CMM Composites. Everything else is green."* |
| **Multi-Factor Analysis / Lore** | Short paragraph(s), dense | Comparing two orbital slot plans or tracing a multi-year GalNet arc. |

---

## 3. How `<think>...</think>` Solves the Accuracy-vs-Brevity Tradeoff

In a non-thinking model, forcing very short answers often degrades accuracy because the model has no scratchpad to verify facts before committing to the first token.

Because Nadir v2 runs on a native thinking backbone (`Qwen3.5-4B`), **thoroughness and brevity are decoupled**:
- **Inside `<think>...</think>`:** Nadir checks exact telemetry values, depot deficits, timestamps, or lore graph edges cleanly and methodically.
- **Outside `</think>`:** Nadir delivers only the earned payload, at the exact length the question deserves.

---

## 4. Training Targets for `v2.1`

- **Anti-Verbosity DPO Pairs:** Pair punchy, proportional answers (`chosen`) against bloated stock-AI rewrites of the exact same facts (`rejected`).
- **Length-Normalized Preference Loss:** Evaluate SimPO-style length normalization (`|y|^-1`) during DPO so the training objective never silently favors longer completions.
- **Complexity-Matched SFT Mix:** Ensure at least 25–30% of SFT examples are intentionally ultra-short (under 15 spoken tokens) paired with legitimate reasoning traces.
