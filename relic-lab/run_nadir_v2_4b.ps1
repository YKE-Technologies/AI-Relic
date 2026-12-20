# Standalone Nadir v2 (Qwen3.5-4B Thinking) Training Pipeline for RTX 3070 8 GB
# Run from project root: .\relic-lab\run_nadir_v2_4b.ps1
# Keep Elite Dangerous, AI-Relic, and Ollama idle while this runs (~50-60 min total).

$ErrorActionPreference = "Stop"

$env:HF_HOME = "D:\AI-Relic-Cache\hf-home"
$env:PYTHONUNBUFFERED = "1"

$py = "D:\AI-Relic-Cache\venv\Scripts\python.exe"
$cfg = "relic-lab\configs\rtx3070_4b_thinking_qlora.yaml"

Write-Host "=== STAGE 3A: SFT (Qwen3.5-4B Thinking, 2 epochs) ===" -ForegroundColor Cyan
& $py -u relic-lab\train\train_sft.py --config $cfg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== STAGE 3B: OFFLINE DPO REFERENCE LOGPROBS ===" -ForegroundColor Cyan
& $py -u relic-lab\train\precompute_ref_logprobs.py --config $cfg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== STAGE 3C: SINGLE-EPOCH UNIFIED DPO ===" -ForegroundColor Cyan
& $py -u relic-lab\train\train_dpo_offline_ref.py --config $cfg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== STAGE 3D: SVD ADAPTER AUDIT ===" -ForegroundColor Cyan
& $py -u relic-lab\train\svd_diagnostics.py --adapter relic-lab\work\checkpoints\dpo_nadir_v2_4b_thinking
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nNadir v2 4B Thinking training complete!" -ForegroundColor Green
