<#
.SYNOPSIS
  Uploads the locally built Windows NSIS (.exe), MSI (.msi), and SHA256SUMS.txt
  installers to a rolling GitHub prerelease (default: 'nightly').

.DESCRIPTION
  Designed to be called at the end of rebuild-yke-network.bat for quick local-to-GitHub
  squadron test drops without mutating immutable versioned releases (vX.Y.Z).
  - Hard-blocks --lab builds (VITE_ENABLE_AI_CORE / VITE_ENABLE_DEV_BRIDGE).
  - Refuses immutable semver tags (vX.Y.Z) so formal releases stay clean.
  - Uses GitHub CLI (gh) if installed and logged in, or falls back to your existing
    Git Credential Manager token in memory via the GitHub Releases REST API.

.EXAMPLE
  .\scripts\publish-local-release.ps1

.EXAMPLE
  .\scripts\publish-local-release.ps1 -Tag nightly -NonInteractive
#>
[CmdletBinding()]
param(
    [string]$Tag = "nightly",
    [string]$Repo = "",
    [switch]$ForceDirty,
    [switch]$NonInteractive
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if ($env:VITE_ENABLE_AI_CORE -eq "true" -or $env:VITE_ENABLE_DEV_BRIDGE -eq "true") {
    Write-Error "BLOCKED: Refusing to publish a Lab build (AI Core or Control Bridge enabled) to public GitHub Releases."
    exit 1
}

if ($Tag -match '^v?\d+\.\d+\.\d+$') {
    Write-Error "BLOCKED: Tag '$Tag' looks like an immutable versioned release. Use scripts/bump-version.ps1 -Version X.Y.Z -Tag for stable releases, and keep local uploads on a rolling prerelease tag such as 'nightly'."
    exit 1
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
$tempDir = $null
$token = $null

try {
    $pkg = Get-Content (Join-Path $repoRoot "package.json") -Raw | ConvertFrom-Json
    $version = [string]$pkg.version

    if ([string]::IsNullOrWhiteSpace($Repo)) {
        $remoteUrl = (git remote get-url origin 2>$null | Select-Object -First 1)
        if ($remoteUrl -match 'github\.com[:/]([^/]+/[^/.]+?)(?:\.git)?$') {
            $Repo = $Matches[1]
        } else {
            Write-Error "Could not detect GitHub owner/repo from git remote 'origin' ($remoteUrl). Pass -Repo owner/name."
            exit 1
        }
    }

    $branch = (git rev-parse --abbrev-ref HEAD 2>$null | Select-Object -First 1)
    if ([string]::IsNullOrWhiteSpace($branch)) { $branch = "master" }
    $shortSha = (git rev-parse --short HEAD 2>$null | Select-Object -First 1)
    $fullSha = (git rev-parse HEAD 2>$null | Select-Object -First 1)

    $dirtyLines = @(git status --porcelain --untracked-files=no 2>$null)
    $isDirty = $dirtyLines.Count -gt 0
    $unpushedCount = 0
    try {
        $ahead = (git rev-list --count "@{u}..HEAD" 2>$null | Select-Object -First 1)
        if ($ahead -match '^\d+$') { $unpushedCount = [int]$ahead }
    } catch {
        $unpushedCount = 0
    }

    if ($isDirty -or $unpushedCount -gt 0) {
        Write-Host ""
        if ($isDirty) {
            Write-Warning "Working tree has $($dirtyLines.Count) modified tracked file(s) not yet committed."
        }
        if ($unpushedCount -gt 0) {
            Write-Warning "Local branch '$branch' has $unpushedCount unpushed commit(s)."
        }
        if (-not $ForceDirty -and -not $NonInteractive) {
            $answer = Read-Host "Continue uploading local installers to '$Tag' anyway? [y/N]"
            if ($answer -notmatch '^(y|yes)$') {
                Write-Host "Upload cancelled."
                exit 0
            }
        }
    }

    $nsisDir = Join-Path $repoRoot "src-tauri\target\release\bundle\nsis"
    $msiDir = Join-Path $repoRoot "src-tauri\target\release\bundle\msi"

    $nsisFile = Get-ChildItem -Path $nsisDir -Filter "*$version*.exe" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if (-not $nsisFile) {
        $nsisFile = Get-ChildItem -Path $nsisDir -Filter "*.exe" -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    }

    $msiFile = Get-ChildItem -Path $msiDir -Filter "*$version*.msi" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if (-not $msiFile) {
        $msiFile = Get-ChildItem -Path $msiDir -Filter "*.msi" -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    }

    $artifacts = @()
    $nsisSigFile = $null
    if ($nsisFile) {
        $artifacts += $nsisFile
        $sigCandidate = "$($nsisFile.FullName).sig"
        if (Test-Path -LiteralPath $sigCandidate) {
            $nsisSigFile = Get-Item -LiteralPath $sigCandidate
            $artifacts += $nsisSigFile
        }
    }
    if ($msiFile) { $artifacts += $msiFile }

    if ($artifacts.Count -eq 0) {
        Write-Error "No NSIS (.exe) or MSI (.msi) installers found under src-tauri\target\release\bundle\. Run a release build first."
        exit 1
    }

    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("yke-network-release-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

    $bt = [char]96
    $checksumLines = New-Object System.Collections.Generic.List[string]
    $markdownRows = New-Object System.Collections.Generic.List[string]
    foreach ($file in $artifacts) {
        $hash = (Get-FileHash -Algorithm SHA256 -Path $file.FullName).Hash.ToLowerInvariant()
        $sizeMb = [Math]::Round($file.Length / 1MB, 2)
        $checksumLines.Add("$hash  $($file.Name)")
        $markdownRows.Add("| ${bt}$($file.Name)${bt} | ${sizeMb} MB | ${bt}${hash}${bt} |")
    }

    $checksumPath = Join-Path $tempDir "SHA256SUMS.txt"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($checksumPath, $checksumLines, $utf8NoBom)
    $checksumFile = Get-Item $checksumPath

    $builtUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm 'UTC'")
    $treeStatus = if ($isDirty) { "local modified working tree" } else { "clean working tree" }
    $releaseTitle = "YKE Network Nightly (v$version / $shortSha)"
    $releaseBody = @(
        "Rolling local Windows Zero-AI build published from ${bt}rebuild-yke-network.bat${bt} for squadron testing."
        ""
        "- **Version:** ${bt}v$version${bt}"
        "- **Commit:** ${bt}$shortSha${bt} (${bt}$fullSha${bt} on ${bt}$branch${bt}, $treeStatus)"
        "- **Built:** $builtUtc"
        "- **Build Flags:** ${bt}VITE_ENABLE_AI_CORE=false${bt}, ${bt}VITE_ENABLE_DEV_BRIDGE=false${bt}"
        ""
        "| Installer | Size | SHA-256 |"
        "| --- | --- | --- |"
        ($markdownRows -join "`n")
        ""
        "Formal numbered releases remain immutable under their ${bt}vX.Y.Z${bt} tags."
    ) -join "`n"

    $uploadFiles = @($artifacts) + @($checksumFile)
    if ($nsisFile -and $nsisSigFile) {
        $sigText = (Get-Content -LiteralPath $nsisSigFile.FullName -Raw).Trim()
        $encodedName = [System.Uri]::EscapeDataString($nsisFile.Name)
        $latestManifest = [ordered]@{
            version   = $version
            notes     = "YKE Network Nightly (v$version / $shortSha) built $builtUtc."
            pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
            platforms = [ordered]@{
                "windows-x86_64" = [ordered]@{
                    signature = $sigText
                    url       = "https://github.com/$Repo/releases/download/$Tag/$encodedName"
                }
            }
        }
        $latestJsonPath = Join-Path $tempDir "latest.json"
        [System.IO.File]::WriteAllText($latestJsonPath, ($latestManifest | ConvertTo-Json -Depth 6), $utf8NoBom)
        $uploadFiles += (Get-Item $latestJsonPath)
    }
    Write-Host ""
    Write-Host "Publishing $($uploadFiles.Count) artifact(s) to https://github.com/$Repo/releases/tag/$Tag ..."
    foreach ($u in $uploadFiles) {
        Write-Host ("  - {0} ({1:N2} MB)" -f $u.Name, ($u.Length / 1MB))
    }

    # Path A: GitHub CLI (gh) if installed and authenticated
    $ghCmd = Get-Command gh -ErrorAction SilentlyContinue
    $useGh = $false
    if ($ghCmd) {
        & gh auth status *> $null
        if ($LASTEXITCODE -eq 0) { $useGh = $true }
    }

    if ($useGh) {
        $notesPath = Join-Path $tempDir "RELEASE_NOTES.md"
        [System.IO.File]::WriteAllText($notesPath, $releaseBody, $utf8NoBom)

        & gh release view $Tag --repo $Repo *> $null
        if ($LASTEXITCODE -ne 0) {
            & gh release create $Tag `
                --repo $Repo `
                --target $branch `
                --title $releaseTitle `
                --notes-file $notesPath `
                --prerelease
            if ($LASTEXITCODE -ne 0) { throw "gh release create failed." }
        } else {
            # Prune stale .exe/.msi assets from prior version strings so testers see only current installers
            $existingJson = & gh release view $Tag --repo $Repo --json assets | ConvertFrom-Json
            $wantedNames = @($uploadFiles | ForEach-Object { $_.Name })
            foreach ($asset in $existingJson.assets) {
                if (($asset.name -like "*.exe" -or $asset.name -like "*.msi") -and ($wantedNames -notcontains $asset.name)) {
                    & gh release delete-asset $Tag $asset.name --repo $Repo --yes *> $null
                }
            }
            & gh release edit $Tag `
                --repo $Repo `
                --target $branch `
                --title $releaseTitle `
                --notes-file $notesPath `
                --prerelease
            if ($LASTEXITCODE -ne 0) { throw "gh release edit failed." }
        }

        $filePaths = @($uploadFiles | ForEach-Object { $_.FullName })
        & gh release upload $Tag @filePaths --repo $Repo --clobber
        if ($LASTEXITCODE -ne 0) { throw "gh release upload failed." }
    } else {
        # Path B: Reuse Windows Git Credential Manager token in memory via GitHub Releases REST API
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = "git"
        $psi.Arguments = "credential fill"
        $psi.RedirectStandardInput = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true

        $proc = [System.Diagnostics.Process]::Start($psi)
        $proc.StandardInput.Write("protocol=https`nhost=github.com`n`n")
        $proc.StandardInput.Close()
        $credOut = $proc.StandardOutput.ReadToEnd()
        $proc.WaitForExit()

        foreach ($line in ($credOut -split "`r?`n")) {
            if ($line -match '^password=(.+)$') {
                $token = $Matches[1].Trim()
                break
            }
        }

        if ([string]::IsNullOrWhiteSpace($token)) {
            Write-Error "No GitHub CLI session or Git Credential Manager token found for github.com. Run 'gh auth login' or push once with Git Credential Manager."
            exit 1
        }

        $headers = @{
            Authorization = "Bearer $token"
            Accept = "application/vnd.github+json"
            "X-GitHub-Api-Version" = "2022-11-28"
            "User-Agent" = "YKE-Network-Local-Release/$version"
        }

        $apiBase = "https://api.github.com/repos/$Repo"
        $release = $null
        try {
            $release = Invoke-RestMethod -Method Get -Uri "$apiBase/releases/tags/$Tag" -Headers $headers
        } catch {
            $statusCode = $null
            if ($_.Exception.Response) {
                $statusCode = [int]$_.Exception.Response.StatusCode
            }
            if ($statusCode -ne 404) {
                throw
            }
        }

        $payload = @{
            tag_name = $Tag
            target_commitish = $branch
            name = $releaseTitle
            body = $releaseBody
            draft = $false
            prerelease = $true
        } | ConvertTo-Json -Depth 4

        if ($null -eq $release) {
            $release = Invoke-RestMethod -Method Post -Uri "$apiBase/releases" -Headers $headers -Body $payload -ContentType "application/json; charset=utf-8"
        } else {
            # Ensure the rolling tag points at the current HEAD commit if it is already pushed
            $release = Invoke-RestMethod -Method Patch -Uri "$apiBase/releases/$($release.id)" -Headers $headers -Body $payload -ContentType "application/json; charset=utf-8"
        }

        # Delete matching filenames and stale .exe/.msi assets before uploading fresh binaries
        $wantedNames = @($uploadFiles | ForEach-Object { $_.Name })
        if ($release.assets) {
            foreach ($asset in $release.assets) {
                $shouldReplace = ($wantedNames -contains $asset.name) -or ($asset.name -like "*.exe") -or ($asset.name -like "*.msi")
                if ($shouldReplace) {
                    Invoke-RestMethod -Method Delete -Uri "$apiBase/releases/assets/$($asset.id)" -Headers $headers | Out-Null
                }
            }
        }

        $uploadBase = ($release.upload_url -replace '\{\?name,label\}$', '')
        foreach ($file in $uploadFiles) {
            $encodedName = [System.Uri]::EscapeDataString($file.Name)
            $contentType = if ($file.Extension -eq ".txt") { "text/plain; charset=utf-8" } else { "application/octet-stream" }
            $uploadUri = "${uploadBase}?name=${encodedName}"
            Write-Host "  Uploading $($file.Name)..."
            Invoke-RestMethod -Method Post -Uri $uploadUri -Headers $headers -InFile $file.FullName -ContentType $contentType | Out-Null
        }
    }

    Write-Host ""
    Write-Host "Published successfully:"
    Write-Host "  https://github.com/$Repo/releases/tag/$Tag"
} finally {
    $token = $null
    if ($tempDir -and (Test-Path $tempDir)) {
        Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue
    }
    Pop-Location
}
