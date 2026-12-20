# Nadir Technical Deep Dive: Math, Syntax, Training Paradigms & Comparative Analysis

Comprehensive technical reference for local LLM post-training, reasoning models, quantization, and inference architecture, grounded directly in **AI-Relic / Nadir (`relic-lab/`)** on an **RTX 3070 (8 GB VRAM)** today and a **24 GB+ home server rack** later.

---

## 1. Mathematical Foundations of Adaptation & Architecture

### 1.1 Standard Forward Pass vs LoRA / QLoRA
A frozen pretrained linear projection maps input $h \in \mathbb{R}^{d_{\text{in}}}$ to output $z = W_0 h$, where $W_0 \in \mathbb{R}^{d_{\text{out}} \times d_{\text{in}}}$.

**LoRA (Low-Rank Adaptation)** freezes $W_0$ and learns two small matrices $A \in \mathbb{R}^{r \times d_{\text{in}}}$ and $B \in \mathbb{R}^{d_{\text{out}} \times r}$ with rank $r \ll \min(d_{\text{in}}, d_{\text{out}})$:

$$h_{\text{out}} = W_0 h + \frac{\alpha}{r} B A h$$

- $A$ is initialized from a random Gaussian; $B$ is initialized to **$0$** so at step 0, $\Delta W = \frac{\alpha}{r} B A = 0$ and the model starts *identical* to the base model.
- Scaling factor $\frac{\alpha}{r}$ (in Nadir v2: $r = 16, \alpha = 32 \implies \text{scale} = 2.0$) controls how strongly adapter updates move activations relative to the base weights.
- **Why QLoRA fits 4.23B parameters in 6.69 GB VRAM:**
  - $W_0$ is stored quantized in **4-bit NormalFloat (`NF4`)**, an information-theoretically optimal 4-bit quantile grid for zero-mean Gaussian weight distributions $\mathcal{N}(0, \sigma^2)$, plus **double quantization** (quantizing the quantization constants themselves, saving ~0.37 bits/param).
  - During each forward/backward matmul, $W_0$ is dequantized on the fly into Ampere native **`bf16`** (16-bit brain float: same exponent range as `fp32`, so no gradient underflow/overflow like `fp16`), while only the `0.50%` LoRA parameters (`21.2M` params) hold gradients and AdamW moments.
  - **Gradient checkpointing** discards intermediate activations during the forward pass and recomputes them during backprop, trading ~25% extra compute time for ~70% less activation VRAM.

### 1.2 SVD Adapter Diagnostics (`svd_diagnostics.py`)
After training, we audit every merged adapter update $\Delta W = \frac{\alpha}{r} B A$ using its Singular Value Decomposition $\Delta W = U \Sigma V^\top$ with singular values $\sigma_1 \ge \sigma_2 \ge \dots \ge \sigma_r \ge 0$:

- **Frobenius Drift:** $\|\Delta W\|_F = \sqrt{\sum_{i=1}^r \sigma_i^2}$ measures total weight movement. Too small ($\ll 0.05$) means underfit; huge spikes indicate instability or memorized overfitting.
- **Effective Rank (Shannon Entropy of Normalized Energy):**
  $$p_i = \frac{\sigma_i^2}{\sum_j \sigma_j^2}, \qquad r_{\text{eff}} = \exp\left(-\sum_{i=1}^r p_i \ln p_i\right)$$
  Healthy LoRA adapters spread energy across most of their rank (e.g. Nadir v1.1 measured `mean r_eff = 10.74 / 16`). If $r_{\text{eff}} \to 1\text{–}2$, the adapter collapsed onto a single brittle direction (often causing repetitive catchphrases).

### 1.3 Pure Softmax Attention vs Hybrid Gated DeltaNet (`Qwen3.5-4B`)
- **Standard Transformer Attention:** Every token attends to all $L$ prior tokens via $\text{Softmax}\left(\frac{Q K^\top}{\sqrt{d_k}}\right) V$, costing $O(L^2)$ compute and $O(L)$ KV-cache VRAM.
- **Hybrid Gated DeltaNet (`Qwen3.5-4B`):** Interleaves standard attention layers with linear-time recurrent **Gated DeltaNet** layers that maintain a fixed-size matrix state $S_t \in \mathbb{R}^{d_v \times d_k}$ updated via a gated delta rule:
  $$S_t = \alpha_t S_{t-1} + \beta_t \left(v_t - S_{t-1} k_t\right) k_t^\top$$
  The term $(v_t - S_{t-1} k_t)$ selectively erases stale key-value associations before writing new ones, giving constant $O(1)$ per-step memory on DeltaNet layers while keeping exact retrieval on the interleaved full-attention layers.

---

## 2. Syntax, Tokenization, Loss Masking & Constrained Decoding

Most fine-tuning failures come from **template or masking bugs**, not optimizer hyperparameters.

### 2.1 Wire-Level ChatML + Thinking Syntax
A single Qwen3 / Qwen3.5 training sequence looks like this at the token level:

```text
<|im_start|>system
You are Nadir (casing designation NDR-11)...<|im_end|>
<|im_start|>user
[UI CONTEXT] View=construction/planning | SelectedBody=HIP 88323 BC 2 d (#58)
[HIP_88323_STATE] ...

CMDR: I'm looking at BC 2 d for the next slot. Anything to watch out for?<|im_end|>
<|im_start|>assistant
<think>
Commander is on construction/planning with BC 2 d selected. Active Refinery Hub is short 4,820 t Steel...
</think>
BC 2 d already has an active Refinery Hub depot short 4,820 t Steel...<|im_end|>
```

### 2.2 Assistant-Only Loss Masking & `logits_to_keep`
In `train_sft.py`, tokens belonging to `system` and `user` (length $L_p$) are masked out of the loss (`label = -100`), so gradients flow **strictly** through the assistant's `<think>...</think>` + spoken reply + `<|im_end|>`:

$$\mathcal{L}_{\text{SFT}}(\theta) = -\frac{1}{L - L_p} \sum_{t = L_p}^{L - 1} \log P_\theta\left(x_{t+1} \mid x_{\le t}\right)$$

- **Why `logits_to_keep = n_asst + 1` is a huge VRAM win:** The final LM head projects hidden states to vocabulary size $V \approx 151{,}936$. Computing `[L, 151936]` in `fp32` for a 1,536-token prompt alone takes `~933 MB` of VRAM! Slicing the hidden states to only the assistant tokens (`~150` tokens) cuts LM-head VRAM by **~10x** with mathematically identical gradients.
- **Exact Prefix Alignment for `<think>`:** Qwen3/3.5 tokenizers can auto-inject `<think>\n\n</think>\n\n` when `enable_thinking=False`. `train_sft.py`, `precompute_ref_logprobs.py`, and `train_dpo_offline_ref.py` strip that empty stub and encode `f"{prompt_text}{asst_content}{eos}"` directly so `prompt_ids` is guaranteed to be an exact prefix of `full_ids` and `<think>` is never double-wrapped.

### 2.3 Structured Tool Syntax & GBNF Grammars
At inference time, `llama-server` can enforce a **GBNF (GGML Backus-Naur Form)** grammar (`relic-grammar.gbnf`) by masking the logits of every token that would violate valid syntax to $-\infty$ before sampling. For a thinking model:
- Inside `<think>...</think>`, the model must remain **unconstrained** so it can reason freely.
- Tool-call extraction in Rust (`src-tauri/src/ai_core/mod.rs`) must **slice strictly after `</think>`** so any JSON mentioned hypothetically inside Nadir's scratchpad is never executed as a real tool call.

---

## 3. Training Paradigms — Exact Equations & Mechanics

### 3.1 CPT (Continued Pretraining)
$$\mathcal{L}_{\text{CPT}}(\theta) = -\frac{1}{T} \sum_{t=1}^T \log P_\theta(x_t \mid x_{<t})$$
Trains on raw unstructured text (books, logs, articles) without chat roles.
- **Verdict for Nadir:** **Avoid.** High forgetting of instruction-following, bakes static/copyrighted text into weights, and still hallucinates dates. SQLite RAG beats CPT for living lore.

### 3.2 SFT (Supervised Fine-Tuning)
Masked assistant-only cross-entropy (Section 2.2) over curated `(context, user, <think> + reply)` tuples.
- **Strength:** Fast, stable, teaches output structure, `<think>` habits, and tool-call JSON syntax.
- **Weakness:** Imitation-only ("behavior cloning") — cannot explicitly teach *what not to do*, and if `<think>` traces are templated, the model mimics the template rather than inventing fresh deductions.

### 3.3 Rejection Sampling / RAFT (`Best-of-N` Verified SFT)
1. For each prompt $x$, sample $N$ diverse rollouts $\{y^{(1)}, \dots, y^{(N)}\} \sim \pi_\theta(\cdot \mid x)$ at temperature $T \in [0.6, 0.9]$.
2. Score each rollout with a deterministic verifier $V(x, y^{(i)}) \in \{0, 1\}$ (exact depot math, valid JSON tool call, zero wiki leaks, `<think>` token count $\le 150$).
3. Keep only prompts with **mixed** results (some pass, some fail — discarding trivial 100%-pass and impossible 0%-pass prompts per *Reinforce-Rej*, 2025).
4. Run standard SFT on the verified winning `<think> + reply` rollouts.
- **Verdict for Nadir (v2.1):** **Highest ROI upgrade on a single RTX 3070.** Produces authentic, non-boilerplate `<think>` traces with zero RL instability.

### 3.4 DPO (Direct Preference Optimization) & Offline-Ref DPO
Given a prompt $x$, preferred response $y_w$, and rejected response $y_l$, DPO directly optimizes the policy $\pi_\theta$ against a frozen reference policy $\pi_{\text{ref}}$ (the SFT checkpoint) without training a separate reward model:

$$\mathcal{L}_{\text{DPO}}(\theta) = -\log \sigma\!\left(\beta \left[ \left(\log \pi_\theta(y_w \mid x) - \log \pi_{\text{ref}}(y_w \mid x)\right) - \left(\log \pi_\theta(y_l \mid x) - \log \pi_{\text{ref}}(y_l \mid x)\right) \right]\right)$$

- **$\beta$ (`0.18` in Nadir v2):** Controls the KL-divergence tether to $\pi_{\text{ref}}$. Smaller $\beta$ allows larger behavioral shifts; larger $\beta$ keeps weights closer to SFT.
- **Offline-Ref Trick (`precompute_ref_logprobs.py`):** Normally DPO holds **two** models in VRAM ($\pi_\theta$ and $\pi_{\text{ref}}$). Because $\log \pi_{\text{ref}}(y_w \mid x)$ and $\log \pi_{\text{ref}}(y_l \mid x)$ are static scalars, precomputing them once to JSONL cuts DPO VRAM in half so a 4B model trains comfortably on 8 GB!
- **Single-Epoch Discipline:** Running multiple sequential DPO passes pushes $\log \pi_\theta(y_w)$ down *alongside* $\log \pi_\theta(y_l)$ ("likelihood displacement") and narrows phrasing into repetitive stock lines. One unified DPO pass avoids this cleanly.

### 3.5 SimPO / ORPO (Reference-Free Alternatives)
- **SimPO** replaces $\log \pi_{\text{ref}}$ with length-normalized average log-probability $\frac{\beta}{|y|}\log \pi_\theta(y|x)$ minus a target margin $\gamma$. Saves the ref-precompute pass and naturally discourages verbosity, though it lacks an explicit KL tether to prevent drift.
- **ORPO** fuses SFT cross-entropy and an odds-ratio preference penalty into a single training stage: $\mathcal{L}_{\text{ORPO}} = \mathcal{L}_{\text{SFT}} + \lambda \mathcal{L}_{\text{OR}}$. Useful for rapid single-pass experiments, though separate SFT -> Offline-Ref DPO gives cleaner observability (exact margin win-rate and SVD audit per stage).

### 3.6 GRPO / RLVR (Group Relative Policy Optimization with Verifiable Rewards)
Used by DeepSeek-R1 to train reasoning without a critic network:
1. Sample a group of $G$ rollouts $\{o_1, \dots, o_G\} \sim \pi_{\theta_{\text{old}}}(\cdot \mid x)$.
2. Compute deterministic rewards $r_1, \dots, r_G$ (e.g., `+1` exact tonnage arithmetic, `+0.5` valid tool JSON, `-0.5` overthinking >200 `<think>` tokens per **S-GRPO / LCPO**).
3. Normalize advantages within the group:
   $$A_i = \frac{r_i - \text{mean}(r_1, \dots, r_G)}{\text{std}(r_1, \dots, r_G) + \varepsilon}$$
4. Optimize the PPO-style clipped objective with explicit KL penalty $\beta D_{\text{KL}}(\pi_\theta \,\|\, \pi_{\text{ref}})$:
   $$\mathcal{J}_{\text{GRPO}}(\theta) = \frac{1}{G} \sum_{i=1}^G \left[\min\!\left(\rho_i A_i, \;\text{clip}(\rho_i, 1-\epsilon, 1+\epsilon) A_i\right) - \beta D_{\text{KL}}(\pi_\theta \,\|\, \pi_{\text{ref}})\right]$$
- **Verdict:** Powerful for pure math/code/tool-call accuracy on **24 GB+ GPUs** (where $G=4\text{–}8$ online rollouts run fast). On an 8 GB RTX 3070, online rollout generation is slow and tight on VRAM; **RAFT (Rejection Sampling) + Offline-Ref DPO** captures ~90% of GRPO's value at a fraction of the time and memory.

---

## 4. Full Comparative Analysis Matrix

| Method | Fits RTX 3070 8 GB (4B)? | Data Required | Typical Runtime (8 GB) | Forgetting / Drift Risk | Best Role in Nadir |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RAG + Graph (SQLite)** | Yes (CPU, `93 ms`) | Structured records (`1,338+`) | Seconds to index | **Zero** | All living facts: GalNet, Beacons, Codex, live HIP 88323 state |
| **CPT (Raw Pretraining)** | Tight (QLoRA) | Millions of tokens | Hours–Days | **Very High** | Not recommended for Nadir |
| **QLoRA SFT** | **Yes (`6.7 GB`)** | `300–1,000` clean rows | `~25–30 min` | Low (LoRA regularizes) | Teach `<think>` structure, 3-zone clarity, tool JSON syntax |
| **RAFT (Rejection Sampling)** | **Yes (offline rollouts)** | `300–600` prompts + verifier | `~30–45 min` | Very Low | **v2.1 upgrade:** organic per-row `<think>` traces + proactive ops |
| **Offline-Ref DPO** | **Yes (`~6.5 GB`)** | `400–600` contrast pairs | `~25–30 min` | Low (1 epoch) / High (2+ passes) | Fence off sycophancy, fabrication, wiki leaks, prompt injection |
| **SimPO / ORPO** | Yes (`~6.5 GB`) | `400–600` contrast pairs | `~20–25 min` | Moderate (no KL ref) | Optional fast experiment alternative to DPO |
| **GRPO / RLVR (+ S-GRPO)** | Slow on 8 GB / **Great on 24 GB+** | `500+` verifiable prompts | Hours on 8 GB / Fast on 24 GB | Moderate (watch KL & length) | **Future Rack (24 GB+):** verifiable colony math & early-exit `<think>` |

---

## 5. Quantization, `imatrix`, & KV-Cache Inference Math (`llama.cpp`)

### 5.1 Importance-Matrix Quantization (`Q4_K_M` + `llama-imatrix`)
Naively rounding weights to 4 bits treats every weight equally, which degrades rare domain vocabulary (like `"Thargoid"`, `"HIP 88323"`, `"CMDR"`, `"Trailblazers"`).

`llama-imatrix` runs a calibration pass over domain text and accumulates per-column activation energy:

$$I_j = \sum_{k} x_{k,j}^2$$

During `llama-quantize`, block scales and rounding errors are weighted by $I_j$ so minimizing $\sum_j I_j (W_{ij} - \hat{W}_{ij})^2$ preserves the exact weights activated most heavily during Elite Dangerous & HIP 88323 prompts. `Q4_K_M` mixes 4-bit and 6-bit super-blocks (`~5.08 bits/weight`), retaining ~98–99% of `fp16` quality at ~30% of the size (`~2.5 GB` for 4B).

### 5.2 Exact KV-Cache Memory Formula
For standard attention layers, the KV cache grows linearly with context length $L$:

$$\text{KV Bytes} = 2 \cdot n_{\text{attn\_layers}} \cdot n_{\text{kv\_heads}} \cdot d_{\text{head}} \cdot L \cdot b_{\text{type}}$$

- $b_{\text{type}} = 2$ bytes for `fp16`, **$1$ byte for `q8_0`** (50% VRAM savings with near-zero perplexity change), and `0.5` bytes for `q4_0`.
- Hybrid models (`Qwen3.5-4B`, `Granite 4`) replace a majority of full-attention layers with constant-memory recurrent layers, reducing $n_{\text{attn\_layers}}$ and keeping long-context memory flat.

---

## 6. Hardware Scaling: RTX 3070 (8 GB) vs Future Home Server Rack (24 GB+)

| Dimension | Today: RTX 3070 (8 GB) + 16 GB RAM | Future: Home Rack (e.g. 24 GB 3090/4090 + 64 GB RAM) |
| :--- | :--- | :--- |
| **Max Local Training Size (QLoRA)** | `4B` (`Qwen3.5-4B` / `Qwen3-4B`, `1536` ctx) | `14B–32B` (`Qwen3-14B` / `Qwen3.5-27B`, `4096+` ctx) |
| **RLVR / GRPO Feasibility** | Offline RAFT + 1-epoch Offline-Ref DPO | Full online **GRPO + S-GRPO** with $G=8$ rollouts |
| **Serving Precision** | `Q4_K_M` (`~2.5 GB`, CPU `~8–12 tok/s` while gaming) | `Q6_K` / `Q8_0` on dedicated GPU (`60–110 tok/s`, concurrent YTEC users) |
| **Inference Server** | Local `llama-server.exe` (`127.0.0.1`) | Dedicated `llama-server` or `vLLM` over Tailscale / Cloudflare Tunnel |
| **App Architecture Changes Needed** | None (already OpenAI-compatible HTTP + Bearer token) | Add endpoint URL + keyring token toggle in AI-Relic Settings |
