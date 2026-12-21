# Nadir v2.1 Overnight Surgical Hardening Runner (Stages 3B -> 3C -> 3D -> GGUF -> 120-Prompt Eval)
# Run from repo root after closing Elite Dangerous & AI-Relic so 7+ GB VRAM is free:
#   powershell -ExecutionPolicy Bypass -File relic-lab\run_nadir_v2_1_overnight.ps1

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$VenvPy = "D:\AI-Relic-Cache\venv\Scripts\python.exe"
$Cfg    = "relic-lab\configs\rtx3070_4b_thinking_dpo_v2_1.yaml"
$OutDir = "relic-lab\outputs\nadir-v2.1"
$WorkDir = "relic-lab\work\gguf_build_v2_1"
$F16Gguf = "$WorkDir\ai-relic-nadir-v2.1-4b-thinking-f16.gguf"
$Q4Gguf  = "$OutDir\ai-relic-nadir-v2.1-4b-thinking-q4_k_m.gguf"
$QuantExe = "D:\AI-Relic-Cache\llama_cpp\llama-quantize.exe"
$ServerExe = "$env:APPDATA\YTEC\AI-Relic\relic_core\llama-server.exe"
$VaultPath = "$env:APPDATA\YTEC\AI-Relic\relic_core\relic-lore-v1.sqlite"

New-Item -ItemType Directory -Force -Path $OutDir, $WorkDir | Out-Null

# Reuse existing HF cache on D: so Qwen3.5-4B does not re-download
$env:HF_HOME = "D:\AI-Relic-Cache\hf-home"
$env:PYTHONUNBUFFERED = "1"
$env:PYTORCH_CUDA_ALLOC_CONF = "expandable_segments:True"

Write-Host "`n=== [1/5] Stage 3B: Precompute Offline DPO Reference Logprobs (v2.1) ===" -ForegroundColor Cyan
& $VenvPy relic-lab\train\precompute_ref_logprobs.py --config $Cfg
if ($LASTEXITCODE -ne 0) { throw "Stage 3B failed (exit $LASTEXITCODE)" }

Write-Host "`n=== [2/5] Stage 3C: Surgical 2-Epoch DPO Hardening (v2.1) ===" -ForegroundColor Cyan
& $VenvPy relic-lab\train\train_dpo_offline_ref.py --config $Cfg
if ($LASTEXITCODE -ne 0) { throw "Stage 3C failed (exit $LASTEXITCODE)" }

Write-Host "`n=== [3/5] Stage 3D: SVD Weight-Delta Audit ===" -ForegroundColor Cyan
& $VenvPy relic-lab\train\svd_diagnostics.py --adapter relic-lab\work\checkpoints\dpo_nadir_v2_1_4b_thinking --report-out "$OutDir\svd_audit_v2_1.json"

Write-Host "`n=== [4/5] Merge LoRA -> FP16 GGUF -> Q4_K_M (Bypassing imatrix for Qwen3.5) ===" -ForegroundColor Cyan
# Merge + convert to FP16 GGUF using export script's merge & convert helpers, then quantize directly
$MergeDir = "$WorkDir\merged_hf"
$mergePy = @"
import torch
from pathlib import Path
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

base = "Qwen/Qwen3.5-4B"
adapter = "relic-lab/work/checkpoints/dpo_nadir_v2_1_4b_thinking"
out = Path(r"$MergeDir")
out.mkdir(parents=True, exist_ok=True)
print("Loading base model in fp16 on CPU for clean lossless merge...")
tok = AutoTokenizer.from_pretrained(base, use_fast=True)
model = AutoModelForCausalLM.from_pretrained(base, torch_dtype=torch.float16, device_map="cpu", low_cpu_mem_usage=True)
model = PeftModel.from_pretrained(model, adapter)
model = model.merge_and_unload()
model.save_pretrained(out, safe_serialization=True)
tok.save_pretrained(out)
print("Merged HF saved ->", out)
"@
$mergePy | & $VenvPy -
if ($LASTEXITCODE -ne 0) { throw "LoRA merge failed" }

$ConvertPy = "D:\AI-Relic-Cache\llama_cpp\convert_hf_to_gguf.py"
if (-not (Test-Path $ConvertPy)) {
    $ConvertPy = "relic-lab\work\llama_cpp_src\convert_hf_to_gguf.py"
}
& $VenvPy $ConvertPy $MergeDir --outfile $F16Gguf --outtype f16
if ($LASTEXITCODE -ne 0) { throw "convert_hf_to_gguf.py failed" }

& $QuantExe $F16Gguf $Q4Gguf Q4_K_M
if ($LASTEXITCODE -ne 0) { throw "llama-quantize failed" }

$sha = (Get-FileHash $Q4Gguf -Algorithm SHA256).Hash.ToLower()
Write-Host "Nadir v2.1 Q4_K_M ready: $Q4Gguf" -ForegroundColor Green
Write-Host "SHA-256: $sha" -ForegroundColor Green

# Clean up bulky 8 GB temp FP16 GGUF and merged HF weights
Remove-Item -Force -ErrorAction SilentlyContinue $F16Gguf
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $MergeDir

Write-Host "`n=== [5/5] Live 120-Prompt 5-Gate Eval Scorecard (v2.1) ===" -ForegroundColor Cyan
$srv = Start-Process -FilePath $ServerExe -ArgumentList "--model",$Q4Gguf,"--host","127.0.0.1","--port","48124","--n-gpu-layers","20","--ctx-size","4096" -PassThru -WindowStyle Hidden
try {
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        try {
            $r = Invoke-RestMethod -Uri "http://127.0.0.1:48124/health" -TimeoutSec 2
            if ($r.status -eq "ok") { $ready = $true; break }
        } catch {}
    }
    if (-not $ready) { throw "Eval llama-server did not start on 48124" }
    & $VenvPy -u relic-lab\eval\run_eval_suite.py --endpoint "http://127.0.0.1:48124/v1/chat/completions" --vault $VaultPath --eval "relic-lab\datasets\eval_locked_v1.jsonl" --report-out "$OutDir\eval_scorecard_v2_1.md"
} finally {
    if ($srv -and -not $srv.HasExited) { Stop-Process -Id $srv.Id -Force -ErrorAction SilentlyContinue }
}

Write-Host "`n=== COMPLETE! Check $OutDir\eval_scorecard_v2_1.md and SHA-256 above ===" -ForegroundColor Green
