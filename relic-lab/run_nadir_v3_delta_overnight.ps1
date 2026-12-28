# Plan 33 M33.3 — Nadir v3 periodic overnight delta update (user-initiated only).
# Run from repo root ONLY with Elite Dangerous and AI-Relic closed and >= 7 GB free VRAM:
#   powershell -ExecutionPolicy Bypass -File relic-lab\run_nadir_v3_delta_overnight.ps1
# Pipeline: flywheel harvest -> offline audit -> merged single SFT/DPO pass -> SVD audit ->
# GGUF export -> locked + domain eval scorecards -> SHA-256. The candidate is STAGED beside
# the installed model; the app activates it only after commander approval and SHA-256 check.

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$elite = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "EliteDangerous*" }
if ($elite) { throw "Elite Dangerous is running. Close the game before training." }
$app = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq "ai-relic" }
if ($app) { throw "AI-Relic is running. Close it before training." }

$smi = & nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits 2>$null
if ($smi) {
    $freeMib = [int](($smi | Select-Object -First 1).Trim())
    if ($freeMib -lt 7168) { throw "Only $freeMib MiB VRAM free; need at least 7168 MiB." }
}

$VenvPy = "D:\AI-Relic-Cache\venv\Scripts\python.exe"
$StageDir = "$env:APPDATA\YTEC\AI-Relic\relic_core\nadir_staged"
New-Item -ItemType Directory -Force -Path $StageDir, "relic-lab\outputs\nadir-v3" | Out-Null

Write-Host "`n=== [1/7] Flywheel v3 harvest (local, review bundle) ===" -ForegroundColor Cyan
& $VenvPy relic-lab\tools\harvest_flywheel_v3.py
if ($LASTEXITCODE -ne 0) { throw "Flywheel harvest failed" }

Write-Host "`n=== [2/7] Offline dataset audit + domain integrity ===" -ForegroundColor Cyan
& $VenvPy relic-lab\eval\run_eval_suite.py --offline-only
if ($LASTEXITCODE -ne 0) { throw "Offline audit failed" }
& $VenvPy relic-lab\eval\run_domain_eval.py --offline-only
if ($LASTEXITCODE -ne 0) { throw "Domain integrity check failed" }

Write-Host "`n=== [3/7] Merge verified pairs with base + hardening pairs (single pass) ===" -ForegroundColor Cyan
& $VenvPy relic-lab\tools\merge_v3_datasets.py
if ($LASTEXITCODE -ne 0) { throw "Dataset merge failed" }

Write-Host "`n=== [4/7] Offline-reference DPO on the merged file ===" -ForegroundColor Cyan
Write-Host "Configure relic-lab/configs for v3 (dpo file = datasets/dpo_nadir_v3_merged.jsonl) before this stage." -ForegroundColor Yellow
& $VenvPy relic-lab\train\precompute_ref_logprobs.py --config relic-lab\configs\rtx3070_4b_thinking_dpo_v2_1.yaml
if ($LASTEXITCODE -ne 0) { throw "Reference logprobs failed" }
& $VenvPy relic-lab\train\train_dpo_offline_ref.py --config relic-lab\configs\rtx3070_4b_thinking_dpo_v2_1.yaml
if ($LASTEXITCODE -ne 0) { throw "DPO failed" }

Write-Host "`n=== [5/7] SVD drift audit ===" -ForegroundColor Cyan
& $VenvPy relic-lab\train\svd_diagnostics.py --adapter relic-lab\work\checkpoints\dpo_nadir_v2_1_4b_thinking --report-out relic-lab\outputs\nadir-v3\svd_audit_v3.json

Write-Host "`n=== [6/7] GGUF export -> stage candidate (see run_nadir_v2_1_overnight.ps1 step 4) ===" -ForegroundColor Cyan
Write-Host "Export the merged Q4_K_M to relic-lab\outputs\nadir-v3\ then copy it into $StageDir." -ForegroundColor Yellow

Write-Host "`n=== [7/7] Scorecards + SHA-256 ===" -ForegroundColor Cyan
Get-ChildItem $StageDir -Filter *.gguf | ForEach-Object {
    $sha = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    Write-Host "$($_.Name) SHA-256: $sha" -ForegroundColor Green
}
Write-Host "Review relic-lab\work\flywheel_v3\review_report.md and the scorecards, then approve in Settings." -ForegroundColor Green
