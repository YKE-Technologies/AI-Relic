<#
.SYNOPSIS
  Reclaims stale disk bloat inside src-tauri\target\ (Plan 114).
.DESCRIPTION
  By default sweeps obsolete legacy `ai-relic*` binaries/PDBs and old incremental
  debug caches without wiping release deps. Pass -Full to run `cargo clean`
  (recommended once after applying Plan 114's lean PDB profile to reclaim ~45+ GB).
#>
[CmdletBinding()]
param(
    [switch]$Full
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$targetDir = Join-Path $repoRoot "src-tauri\target"

$running = Get-Process -Name "yke-network","ai-relic","cargo","rustc" -ErrorAction SilentlyContinue
if ($running) {
    Write-Warning "Close running YKE Network / cargo / tauri dev processes first so target files are not locked."
    exit 1
}

if (-not (Test-Path -LiteralPath $targetDir)) {
    Write-Host "src-tauri\target does not exist. Nothing to clean."
    exit 0
}

function Get-DirSizeGb([string]$dir) {
    $sum = (Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    if (-not $sum) { return 0.0 }
    return [Math]::Round($sum / 1GB, 2)
}

$beforeGb = Get-DirSizeGb $targetDir
Write-Host "src-tauri\target size before: $beforeGb GB"

if ($Full) {
    $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
    & cargo clean --manifest-path (Join-Path $repoRoot "src-tauri\Cargo.toml")
} else {
    # Sweep legacy ai-relic* artifacts and stale incremental folders
    Get-ChildItem -LiteralPath $targetDir -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^ai[-_]relic' } |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
    $incDebug = Join-Path $targetDir "debug\incremental"
    if (Test-Path -LiteralPath $incDebug) {
        Remove-Item -LiteralPath $incDebug -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$afterGb = if (Test-Path -LiteralPath $targetDir) { Get-DirSizeGb $targetDir } else { 0.0 }
Write-Host ("src-tauri\target size after:  {0} GB (freed {1:N2} GB)" -f $afterGb, ($beforeGb - $afterGb))
Write-Host ""
Write-Host "Optional Windows Defender speedup (run once in an elevated Admin PowerShell):"
Write-Host "  Add-MpPreference -ExclusionPath `"$targetDir`""
