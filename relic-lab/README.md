# AI Relic Core Lab (`relic-lab/`)

Standalone, decoupled R&D workspace for building and evaluating the custom **AI Relic Core v1** before hooking it into the desktop application in one atomic release (Stage 6).

Nothing in this directory is bundled into `AI-Relic.exe`. Trained weights, compiled SQLite lore vaults, checkpoints, and local journal exports are gitignored via `.gitignore`.

## Verified Host Hardware Target
- **GPU:** NVIDIA GeForce RTX 3070 (8,192 MiB VRAM, Ampere SM 8.6 with native `bf16` Tensor Cores).
- **Stage 1 / Stage 2 / Eval / Tests:** Pure Python 3 stdlib (runs immediately on your installed Python 3.15 with zero packages).
- **Stage 3 (PyTorch CUDA QLoRA + Offline-Ref DPO):** Requires a dedicated Python `3.12` virtual environment (PyTorch CUDA wheels target Python 3.10-3.12) inside `relic-lab/.venv/`.

## Quick Commands (Zero Dependencies Needed Right Now)

```powershell
# 1. Run full Narrative Graph, Stylometric Linter & Dataset Integrity tests
python -m unittest discover -s relic-lab/tests -v

# 2. Build local Track A SQLite Narrative Graph (seeds 8 arcs + extracts your local ED journal Codex/Beacons)
python relic-lab/rag/ingest_user_journals.py

# 3. Validate all SFT/DPO datasets + run offline RAG retrieval benchmark
python relic-lab/eval/run_eval_suite.py --offline-only
```

## Stage 3 Training Setup (When Ready to Train on RTX 3070 8 GB)

```powershell
# Create Python 3.12 venv (e.g. via uv or python.org 3.12 installer)
uv venv relic-lab/.venv --python 3.12
relic-lab\.venv\Scripts\Activate.ps1
pip install -r relic-lab/requirements-train.txt

# 1. QLoRA SFT (4-bit NF4 + bf16 + paged_adamw_8bit + gradient checkpointing)
python relic-lab/train/train_sft.py --config relic-lab/configs/rtx3070_8gb_qlora.yaml

# 2. Precompute DPO reference logprobs offline (keeps DPO VRAM identical to SFT!)
python relic-lab/train/precompute_ref_logprobs.py --config relic-lab/configs/rtx3070_8gb_qlora.yaml

# 3. Single-model-VRAM Offline-Ref DPO (sculpts 3-Zone Ontology & kills HAL/preachy modes)
python relic-lab/train/train_dpo_offline_ref.py --config relic-lab/configs/rtx3070_8gb_qlora.yaml

# 4. Audit adapter SVD spectra & Frobenius norm drift before merging
python relic-lab/train/svd_diagnostics.py --adapter relic-lab/checkpoints/dpo_final

# 5. Live evaluation against local llama-server.exe (must pass all 5 gates before Stage 6 hookup)
python relic-lab/eval/run_eval_suite.py --endpoint http://127.0.0.1:8080/v1/chat/completions
```
