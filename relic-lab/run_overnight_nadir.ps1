<#
.SYNOPSIS
    Unattended overnight training, imatrix GGUF export, live 5-gate evaluation,
    and frozen bundle builder for AI Relic Core v1 (Nadir / NDR-11).

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\relic-lab\run_overnight_nadir.ps1
    powershell -ExecutionPolicy Bypass -File .\relic-lab\run_overnight_nadir.ps1 -Profile 3b
#>

param(
    [ValidateSet("1.5b", "3b")]
    [string]$Profile = "1.5b",
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

$CacheRoot = "D:\AI-Relic-Cache"
$Py = Join-Path $CacheRoot "venv\Scripts\python.exe"
$LlamaDir = Join-Path $CacheRoot "llama_cpp"
$LlamaServer = Join-Path $LlamaDir "llama-server.exe"

if ($Profile -eq "3b") {
    $ConfigPath = "relic-lab/configs/rtx3070_8gb_qlora.yaml"
    $SftDir = "$CacheRoot/work/checkpoints/sft_nadir_v1"
    $DpoRef = "$CacheRoot/work/dpo_ref_logprobs.jsonl"
    $DpoDir = "$CacheRoot/work/checkpoints/dpo_nadir_v1"
    $OutDir = "$CacheRoot/outputs/nadir-v1-3b"
    $WorkGguf = "$CacheRoot/work/gguf_build_3b"
} else {
    $ConfigPath = "relic-lab/configs/rtx3070_1.5b_qlora.yaml"
    $SftDir = "$CacheRoot/work/checkpoints/sft_nadir_v1_1.5b"
    $DpoRef = "$CacheRoot/work/dpo_ref_logprobs_1.5b.jsonl"
    $DpoDir = "$CacheRoot/work/checkpoints/dpo_nadir_v1_1.5b"
    $OutDir = "$CacheRoot/outputs/nadir-v1"
    $WorkGguf = "$CacheRoot/work/gguf_build_1.5b"
}

$env:HF_HOME = "$CacheRoot\hf-home"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"
$env:PYTHONUNBUFFERED = "1"
$env:PYTORCH_CUDA_ALLOC_CONF = "max_split_size_mb:128"

# Guard against duplicate training processes colliding on RTX 3070 VRAM
$dup = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
    $_.CommandLine -match "train_sft\.py|train_dpo_offline_ref\.py|precompute_ref_logprobs\.py"
}
if ($dup) {
    Write-Error "Another relic-lab training process is already running (PID: $($dup.ProcessId -join ', ')). Stop it first to avoid VRAM thrashing."
    exit 1
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$LogFile = Join-Path $OutDir "overnight_run.log"
Start-Transcript -Path $LogFile -Append | Out-Null

$serverProc = $null
try {
    Write-Host "============================================================"
    Write-Host " AI-Relic Overnight Nadir (NDR-11) Pipeline | Profile: $Profile"
    Write-Host " Config: $ConfigPath | Outputs: $OutDir"
    Write-Host "============================================================"

    nvidia-smi --query-gpu=name,memory.used,memory.free,memory.total,temperature.gpu --format=csv
    Get-PSDrive C,D | Select-Object Name,@{N='FreeGB';E={[math]::Round($_.Free/1GB,2)}} | Format-Table -AutoSize

    # 1. Stage 3A: QLoRA SFT
    if ($Force -or -not (Test-Path "$SftDir/adapter_model.safetensors")) {
        Write-Host "`n[STAGE 3A] Running QLoRA SFT..."
        & $Py relic-lab/train/train_sft.py --config $ConfigPath
        if ($LASTEXITCODE -ne 0) { throw "Stage 3A SFT failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "`n[STAGE 3A] Reusing existing SFT adapter at $SftDir (use -Force to retrain)."
    }

    # 2. Stage 3B: Offline-Ref DPO Logprob Precomputation
    if ($Force -or -not (Test-Path $DpoRef)) {
        Write-Host "`n[STAGE 3B] Precomputing Offline-Ref DPO logprobs..."
        & $Py relic-lab/train/precompute_ref_logprobs.py --config $ConfigPath
        if ($LASTEXITCODE -ne 0) { throw "Stage 3B logprob precomputation failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "`n[STAGE 3B] Reusing existing DPO reference cache at $DpoRef."
    }

    # 3. Stage 3C: Single-Model-VRAM Offline-Ref DPO
    if ($Force -or -not (Test-Path "$DpoDir/adapter_model.safetensors")) {
        Write-Host "`n[STAGE 3C] Running Single-Model-VRAM Offline-Ref DPO..."
        & $Py relic-lab/train/train_dpo_offline_ref.py --config $ConfigPath
        if ($LASTEXITCODE -ne 0) { throw "Stage 3C DPO failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "`n[STAGE 3C] Reusing existing DPO adapter at $DpoDir."
    }

    # 4. Stage 3D: SVD & Frobenius Norm Audit
    Write-Host "`n[STAGE 3D] Running SVD & Frobenius norm diagnostics..."
    & $Py relic-lab/train/svd_diagnostics.py --adapter $DpoDir --report-out "$OutDir/svd_audit.json"
    if ($LASTEXITCODE -ne 0) { throw "Stage 3D SVD diagnostics failed with exit code $LASTEXITCODE" }

    # 5. Stage 3E: FP16 Merge -> GGUF -> Domain imatrix -> Q4_K_M
    $FinalGguf = Join-Path $OutDir "ai-relic-nadir-v1-q4_k_m.gguf"
    if ($Force -or -not (Test-Path $FinalGguf)) {
        Write-Host "`n[STAGE 3E] Exporting imatrix Q4_K_M GGUF..."
        & $Py relic-lab/train/export_imatrix_gguf.py `
            --config $ConfigPath `
            --adapter $DpoDir `
            --llama-dir $LlamaDir `
            --work-dir $WorkGguf `
            --out-dir $OutDir `
            --quant Q4_K_M
        if ($LASTEXITCODE -ne 0) { throw "Stage 3E GGUF export failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "`n[STAGE 3E] Reusing existing GGUF at $FinalGguf."
    }

    # 6. Stage 4: Live 120-Prompt 5-Gate Eval against llama-server.exe on 127.0.0.1
    Write-Host "`n[STAGE 4] Starting local llama-server.exe on 127.0.0.1:18823 for live 5-gate evaluation..."
    $apiKey = [Guid]::NewGuid().ToString("N")
    $serverOutLog = Join-Path $OutDir "llama_server_eval.log"
    $serverErrLog = Join-Path $OutDir "llama_server_eval.err.log"
    $serverProc = Start-Process -FilePath $LlamaServer `
        -ArgumentList @("--model", $FinalGguf, "--host", "127.0.0.1", "--port", "18823", "--api-key", $apiKey, "--n-gpu-layers", "99", "--ctx-size", "4096") `
        -RedirectStandardOutput $serverOutLog `
        -RedirectStandardError $serverErrLog `
        -NoNewWindow -PassThru

    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 2
        if ($serverProc.HasExited) {
            throw "llama-server.exe exited early (code $($serverProc.ExitCode)). Check $serverErrLog"
        }
        try {
            $resp = Invoke-WebRequest -Uri "http://127.0.0.1:18823/health" -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch { }
    }
    if (-not $ready) {
        throw "llama-server.exe did not become healthy within 120s."
    }
    Write-Host "llama-server.exe healthy (PID $($serverProc.Id)). Running 120-prompt 5-gate eval suite..."

    & $Py relic-lab/eval/run_eval_suite.py `
        --endpoint "http://127.0.0.1:18823/v1/chat/completions" `
        --api-key $apiKey `
        --vault relic-lab/work/relic_lore_v1.sqlite `
        --sft relic-lab/datasets/sft_nadir_v1.jsonl `
        --dpo relic-lab/datasets/dpo_nadir_v1.jsonl `
        --eval relic-lab/datasets/eval_locked_v1.jsonl `
        --report-out "$OutDir/eval_scorecard_v1.md"
    if ($LASTEXITCODE -ne 0) { throw "Stage 4 live eval failed with exit code $LASTEXITCODE" }

    # 7. Stage 5: Freeze Checksummed Bundle & MODEL_CARD.md
    Write-Host "`n[STAGE 5] Freezing checksummed bundle and MODEL_CARD.md..."
    & $Py relic-lab/train/freeze_bundle.py --out-dir $OutDir
    if ($LASTEXITCODE -ne 0) { throw "Stage 5 bundle freeze failed with exit code $LASTEXITCODE" }

    Write-Host "`n============================================================"
    Write-Host " OVERNIGHT RUN COMPLETE!"
    Write-Host " Bundle:    $OutDir"
    Write-Host " Scorecard: relic-lab/outputs/nadir-v1/eval_scorecard_v1.md"
    Write-Host " ModelCard: relic-lab/outputs/nadir-v1/MODEL_CARD.md"
    Write-Host "============================================================"
}
finally {
    if ($serverProc -and -not $serverProc.HasExited) {
        Write-Host "Stopping llama-server.exe (PID $($serverProc.Id))..."
        Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
    }
    Stop-Transcript | Out-Null
}
