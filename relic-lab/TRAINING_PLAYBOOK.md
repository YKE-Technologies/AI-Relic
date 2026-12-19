# Nadir (`NDR-11`) Portable Training & Scaling Playbook

How to iterate on Nadir right now on your RTX 3070 (`8 GB`) so **every hour of work transfers 1:1** onto your future 20U rack (`24 GB` / `48 GB` VRAM) as you scale from `1.5B -> 3B -> 14B -> 32B/70B`.

---

## Core Principle: Weights Are Disposable; Data, Vault & Eval Are Permanent

LoRA adapters never transfer between different base model sizes (`1.5B` adapters cannot load on `3B` or `14B`). What transfers intact across every hardware tier is:

1. **The Versioned Datasets (`relic-lab/datasets/`):** `sft_nadir_vN.jsonl`, `dpo_nadir_vN.jsonl`, and the strictly disjoint `eval_locked_v1.jsonl` (`120` prompts).
2. **The Narrative Graph Vault (`relic-lab/rag/` + `relic_lore_v1.sqlite`):** Model-agnostic SQLite knowledge layer refreshed anytime via `ingest_galnet.py`, `ingest_ytec_chronicle.py`, and `ingest_user_journals.py`.
3. **The Exact 5-Stage Recipe (`relic-lab/train/` + `relic-lab/eval/`):** Only the `--config <yaml>` file changes when moving from an RTX 3070 to a 24 GB / 48 GB rack node.

---

## Locked Training Discipline (Avoid Regression Across Every Size)

1. **Never chain sequential DPO passes.** Multiple back-to-back DPO runs cause small models to latch onto repetitive refusal phrases (such as the `"my clean slate"` tic seen in v1.1). Always merge base DPO + injection hardening + harvested human fixes into **one single `dpo_nadir_vN.jsonl`** and train **1 clean epoch** (`beta = 0.20`, `lr = 1.0e-5`).
2. **Audit every new row before training.** Run `run_eval_suite.py --offline-only` to verify `0` linter failures, `0%` train/eval leakage, and `25/25` RAG recall before spending GPU time.
3. **Keep `eval_locked_v1.jsonl` frozen.** Never train on its prompts, and compare every new checkpoint (`3B`, `14B`, `32B`) on the exact same 120 prompts plus 5 manual live voice inspections.
4. **Keep live GalNet strictly out of weights.** `ingest_galnet.py` writes `license_origin = 'frontier_galnet_rag_only'`, which stays exclusively in local SQLite RAG.

---

## Phase A: What to Do Now on Your RTX 3070 (1.5B -> 3B)

### 1. Collect 20-30 Real Human Feedback Turns
Chat with Nadir inside AI-Relic (`Ctrl+K`) or via terminal:
```powershell
D:\AI-Relic-Cache\venv\Scripts\python.exe relic-lab/tools/chat_nadir.py --show-rag
```
Mark good turns (`Good` / `/good`) and flag weak/off-voice/inaccurate replies (`Flag` / `/fix <how Nadir should have replied>`).

### 2. Harvest & Merge Into v2 Datasets
```powershell
D:\AI-Relic-Cache\venv\Scripts\python.exe relic-lab/tools/harvest_transcripts.py
```
Review `relic-lab/work/harvested_v2/review_report.md`, then append verified lines into:
- `relic-lab/datasets/sft_nadir_v2.jsonl` = `sft_nadir_v1.jsonl` + `harvested_v2/sft_candidates.jsonl`
- `relic-lab/datasets/dpo_nadir_v2.jsonl` = `dpo_nadir_v1.jsonl` + injection pairs from `dpo_hardening_v1_1.jsonl` + `harvested_v2/dpo_candidates.jsonl`

Point `sft.dataset_path` and `dpo.dataset_path` in `relic-lab/configs/rtx3070_8gb_qlora.yaml` to the `v2` files, then verify offline:
```powershell
D:\AI-Relic-Cache\venv\Scripts\python.exe relic-lab/eval/run_eval_suite.py --offline-only `
  --vault relic-lab/work/relic_lore_v1.sqlite `
  --sft relic-lab/datasets/sft_nadir_v2.jsonl `
  --dpo relic-lab/datasets/dpo_nadir_v2.jsonl `
  --eval relic-lab/datasets/eval_locked_v1.jsonl
```

### 3. Train & Export `Qwen/Qwen2.5-3B-Instruct` on RTX 3070
Close Elite Dangerous (confirm `nvidia-smi` shows `>= 6.5 GB` free VRAM; `Qwen2.5-3B-Instruct` is already cached in `D:\AI-Relic-Cache\hf-home` and `C:` now has ample commit space for the FP16 merge):

```powershell
$env:HF_HOME = 'D:\AI-Relic-Cache\hf-home'
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'
$env:PYTHONUNBUFFERED = '1'
$py  = 'D:\AI-Relic-Cache\venv\Scripts\python.exe'
$cfg = 'relic-lab/configs/rtx3070_8gb_qlora.yaml'

& $py relic-lab/train/train_sft.py --config $cfg
& $py relic-lab/train/precompute_ref_logprobs.py --config $cfg
& $py relic-lab/train/train_dpo_offline_ref.py --config $cfg
& $py relic-lab/train/svd_diagnostics.py --adapter D:/AI-Relic-Cache/work/checkpoints/dpo_nadir_v2_3b --report-out D:/AI-Relic-Cache/outputs/nadir-v2-3b/svd_audit.json
& $py relic-lab/train/export_imatrix_gguf.py --config $cfg --llama-dir D:/AI-Relic-Cache/llama_cpp --work-dir D:/AI-Relic-Cache/work/gguf_build_3b --out-dir D:/AI-Relic-Cache/outputs/nadir-v2-3b --quant Q4_K_M --imatrix-chunks 24
```

### 4. Gate & Promote
Run `run_eval_suite.py --endpoint ...` against `llama-server.exe` serving the new `3B` `Q4_K_M` GGUF (`~1.9 GB`), inspect 5 live CPU replies for naturalness (confirm zero stock-phrase loops), then update `NADIR_V1_MODEL_SHA256` in `src-tauri/src/ai_core/mod.rs` and `SettingsPage.tsx` and copy the GGUF into `%APPDATA%\YTEC\AI-Relic\relic_core\`.

---

## Phase B: Moving Nadir Cleanly to the 20U Rack (14B -> 32B/70B)

When your 4U GPU node (`1x` or `2x RTX 3090`, Linux) comes online:

1. **Move ONLY the portable `relic-lab/` folder** (do not copy old `1.5B`/`3B` LoRA checkpoints or Windows `.venv`).
2. Create a clean Python 3.12 CUDA venv on Linux (`pip install -r relic-lab/requirements-train.txt gguf sentencepiece protobuf`) and compile `llama.cpp` with CUDA (`-DGGML_CUDA=ON`).
3. Run the **exact same 5 commands** pointing to `relic-lab/configs/rack_3090_24gb_14b.yaml` (for `1x 3090`, `Qwen2.5-14B-Instruct`) or swap `base_model` to `Qwen2.5-32B-Instruct` when `2x 3090` (`48 GB`) is installed.
4. **Dual-Tier Deployment (Best of Both Worlds):**
   - **Rack Heavy Nadir (`14B`/`32B`):** Runs on `llama-server` over private Tailscale for deep multi-turn synthesis AND can generate high-grade candidate SFT/DPO rewrites for your smaller offline model.
   - **Desktop Offline Nadir (`3B` `Q4_K_M`):** Trained from the exact same upgraded `vN` datasets on the rack in ~6 minutes and shipped to `%APPDATA%\YTEC\AI-Relic\relic_core\` for zero-network, zero-VRAM flight sessions.
