<#
.SYNOPSIS
  Synchronizes the YKE Network version across package.json, src-tauri/Cargo.toml,
  and src-tauri/tauri.conf.json, with optional git commit + annotated tag.

.EXAMPLE
  .\scripts\bump-version.ps1 -Version 1.9.1

.EXAMPLE
  .\scripts\bump-version.ps1 -Version 1.9.1 -Tag
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Version,

    [switch]$Tag
)

$ErrorActionPreference = "Stop"

$cleanVer = $Version.Trim().TrimStart("v")
if ($cleanVer -notmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$') {
    Write-Error "Invalid semantic version '$Version'. Expected format like 1.9.1 or 2.0.0-rc.1."
    exit 1
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)

    # 1. package.json
    $pkgPath = Join-Path $repoRoot "package.json"
    $pkgRaw = [System.IO.File]::ReadAllText($pkgPath)
    $pkgNext = [regex]::Replace(
        $pkgRaw,
        '("version"\s*:\s*")([^"]+)(")',
        { param($m) $m.Groups[1].Value + $cleanVer + $m.Groups[3].Value },
        1
    )
    [System.IO.File]::WriteAllText($pkgPath, $pkgNext, $utf8NoBom)

    # 2. src-tauri/tauri.conf.json
    $tauriPath = Join-Path $repoRoot "src-tauri\tauri.conf.json"
    $tauriRaw = [System.IO.File]::ReadAllText($tauriPath)
    $tauriNext = [regex]::Replace(
        $tauriRaw,
        '("version"\s*:\s*")([^"]+)(")',
        { param($m) $m.Groups[1].Value + $cleanVer + $m.Groups[3].Value },
        1
    )
    [System.IO.File]::WriteAllText($tauriPath, $tauriNext, $utf8NoBom)

    # 3. src-tauri/Cargo.toml (package version only)
    $cargoPath = Join-Path $repoRoot "src-tauri\Cargo.toml"
    $cargoRaw = [System.IO.File]::ReadAllText($cargoPath)
    $cargoNext = [regex]::Replace(
        $cargoRaw,
        '(?m)(^version\s*=\s*")([^"]+)(")',
        { param($m) $m.Groups[1].Value + $cleanVer + $m.Groups[3].Value },
        1
    )
    [System.IO.File]::WriteAllText($cargoPath, $cargoNext, $utf8NoBom)

    # Refresh Cargo.lock package entry if cargo is available
    $cargoExe = Get-Command cargo.exe -ErrorAction SilentlyContinue
    if (-not $cargoExe) {
        $candidate = Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe"
        if (Test-Path $candidate) { $cargoExe = $candidate }
    }
    if ($cargoExe) {
        & $cargoExe update --manifest-path (Join-Path $repoRoot "src-tauri\Cargo.toml") --package yke-network --offline 2>$null | Out-Null
    }

    Write-Host "Updated manifests to v${cleanVer}:"
    Write-Host "  - package.json"
    Write-Host "  - src-tauri/tauri.conf.json"
    Write-Host "  - src-tauri/Cargo.toml"

    if ($Tag) {
        $tagName = "v$cleanVer"
        $existingTag = git tag -l $tagName
        if ($existingTag) {
            Write-Error "Git tag '$tagName' already exists."
            exit 1
        }
        git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
        git commit -m "chore(release): $tagName"
        git tag -a $tagName -m "YKE Network $tagName"
        Write-Host ""
        Write-Host "Created commit and annotated tag '$tagName'."
        Write-Host "Push when ready to trigger the GitHub Release build:"
        Write-Host "  git push origin master; git push origin $tagName"
    } else {
        Write-Host ""
        Write-Host "Next steps:"
        Write-Host "  1. Update CHANGELOG.md for v$cleanVer"
        Write-Host "  2. Commit and tag: git tag -a v$cleanVer -m `"YKE Network v$cleanVer`""
        Write-Host "  3. Push tag to build & draft release on GitHub: git push origin v$cleanVer"
    }
} finally {
    Pop-Location
}
