# Plan 53 M53.4 / Plan 56 M56.1 — AI-Relic Local Control Bridge CLI Wrapper (PowerShell 5.1, zero dependencies)
# Exit codes:
#   0 = success
#   2 = bridge off or unreachable
#   3 = unauthorized (HTTP 401/403)
#   4 = invalid CLI usage / argument / view / sub-tab or tool error
#   5 = timeout
#
# NOTE: Intentionally omits a param(...) block with [Parameter(...)] so PowerShell 5.1
# does not attach common parameters (-OutVariable, -OutBuffer, etc.) that would intercept
# --out when invoked via relic-ctl.cmd or powershell.exe -File.

$ErrorActionPreference = "Stop"
$CliArgs = @($args)

function Show-Usage {
    Write-Output "AI-Relic Local Control Bridge CLI (relic-ctl)"
    Write-Output ""
    Write-Output "Usage:"
    Write-Output "  relic-ctl.ps1 status [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 state [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 nav <view> [--tab <id>] [--settings-tab <id>] [--system <name|address>] [--body <id>] [--scale <galaxy|system|planetary>] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 shot [--out <path>] [--restore] [--xray] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 tour [--views a,b,c] [--out <dir>] [--restore] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 logs [--lines N] [--file app|boot|crash] [--json] [--port N] [--token T]"
}

function Fail-Usage {
    param([string]$Message, [switch]$IncludeUsage)
    [Console]::Error.WriteLine($Message)
    if ($IncludeUsage) {
        Show-Usage
    }
    exit 4
}

if (-not $CliArgs -or $CliArgs.Count -eq 0) {
    Show-Usage
    exit 0
}

$command = ([string]$CliArgs[0]).ToLowerInvariant()
if ($command -in @("-h", "--help", "-help", "help")) {
    Show-Usage
    exit 0
}

$knownCommands = @("status", "state", "nav", "shot", "tour", "logs")
if ($command -notin $knownCommands) {
    Fail-Usage -Message "Unknown command '$command'." -IncludeUsage
}

$boolFlagsByCmd = @{
    "status" = @("json")
    "state"  = @("json")
    "nav"    = @()
    "shot"   = @("restore", "xray", "json")
    "tour"   = @("restore")
    "logs"   = @("json")
}
$valueFlagsByCmd = @{
    "status" = @("port", "token")
    "state"  = @("port", "token")
    "nav"    = @("port", "token", "tab", "settings-tab", "system", "body", "scale")
    "shot"   = @("port", "token", "out")
    "tour"   = @("port", "token", "views", "out")
    "logs"   = @("port", "token", "lines", "file")
}

$allowedBools = $boolFlagsByCmd[$command]
$allowedValues = $valueFlagsByCmd[$command]

# Parse flags manually so PowerShell 5.1 preserves --flag value and --flag=value cleanly
$positionals = New-Object System.Collections.Generic.List[string]
$opts = @{}
$i = 1
while ($i -lt $CliArgs.Count) {
    $arg = [string]$CliArgs[$i]
    if ($arg.ToLowerInvariant() -in @("-h", "--help", "-help")) {
        Show-Usage
        exit 0
    }
    if ($arg.StartsWith("--")) {
        $body = $arg.Substring(2)
        $eqIdx = $body.IndexOf("=")
        if ($eqIdx -ge 0) {
            $key = $body.Substring(0, $eqIdx).ToLowerInvariant()
            $val = $body.Substring($eqIdx + 1)
            if ($key -in $allowedBools) {
                Fail-Usage -Message "Flag '--$key' does not take a value."
            } elseif ($key -in $allowedValues) {
                if ([string]::IsNullOrEmpty($val)) {
                    Fail-Usage -Message "Missing value for --$key"
                }
                $opts[$key] = $val
                $i++
            } else {
                Fail-Usage -Message "Unknown flag '--$key' for command '$command'."
            }
        } else {
            $key = $body.ToLowerInvariant()
            if ($key -in $allowedBools) {
                $opts[$key] = $true
                $i++
            } elseif ($key -in $allowedValues) {
                if (($i + 1) -ge $CliArgs.Count) {
                    Fail-Usage -Message "Missing value for --$key"
                }
                $nextVal = [string]$CliArgs[$i + 1]
                if ($nextVal.StartsWith("--")) {
                    Fail-Usage -Message "Missing value for --$key"
                }
                $opts[$key] = $nextVal
                $i += 2
            } else {
                Fail-Usage -Message "Unknown flag '--$key' for command '$command'."
            }
        }
    } elseif ($arg.StartsWith("-")) {
        Fail-Usage -Message "Unknown flag '$arg' for command '$command'."
    } else {
        $positionals.Add($arg)
        $i++
    }
}

# Validate required/unexpected positionals BEFORE bridge discovery
if ($command -eq "nav") {
    if ($positionals.Count -lt 1) {
        Fail-Usage -Message "Usage: relic-ctl.ps1 nav <view> [--tab <id>] [--settings-tab <id>] [--system <name|address>] [--body <id>] [--scale <galaxy|system|planetary>]"
    }
    if ($positionals.Count -gt 1) {
        Fail-Usage -Message "Unexpected extra positional argument '$($positionals[1])' for command 'nav'."
    }
} elseif ($positionals.Count -gt 0) {
    Fail-Usage -Message "Unexpected positional argument '$($positionals[0])' for command '$command'."
}

# Validate numeric flags BEFORE bridge discovery
$bridgePort = $null
$bridgeToken = $null
if ($opts.ContainsKey("port")) {
    $parsedPort = 0
    if (-not [int]::TryParse([string]$opts["port"], [ref]$parsedPort) -or $parsedPort -lt 1 -or $parsedPort -gt 65535) {
        Fail-Usage -Message "Invalid value for --port: '$($opts["port"])' (expected integer 1..65535)."
    }
    $bridgePort = $parsedPort
}
if ($opts.ContainsKey("token")) {
    $bridgeToken = [string]$opts["token"]
}

$parsedBodyId = $null
if ($opts.ContainsKey("body")) {
    $bodyNum = 0
    if (-not [int]::TryParse([string]$opts["body"], [ref]$bodyNum) -or $bodyNum -lt 0) {
        Fail-Usage -Message "Invalid value for --body: '$($opts["body"])' (expected non-negative 32-bit integer)."
    }
    $parsedBodyId = $bodyNum
}

$parsedLines = 80
if ($opts.ContainsKey("lines")) {
    $linesNum = 0
    if (-not [int]::TryParse([string]$opts["lines"], [ref]$linesNum) -or $linesNum -lt 1 -or $linesNum -gt 5000) {
        Fail-Usage -Message "Invalid value for --lines: '$($opts["lines"])' (expected integer 1..5000)."
    }
    $parsedLines = $linesNum
}

$discoveryPath = Join-Path $env:APPDATA "YTEC\AI-Relic\control-bridge.json"
if ((-not $bridgePort -or -not $bridgeToken) -and (Test-Path -LiteralPath $discoveryPath)) {
    try {
        $disc = Get-Content -LiteralPath $discoveryPath -Raw | ConvertFrom-Json
        if (-not $bridgePort -and $disc.port) { $bridgePort = [int]$disc.port }
        if (-not $bridgeToken -and $disc.token) { $bridgeToken = [string]$disc.token }
    } catch {
        # Handled below if missing
    }
}

if (-not $bridgePort -or -not $bridgeToken) {
    [Console]::Error.WriteLine("AI-Relic Local Control Bridge is OFF or unreachable. Enable Settings -> Diagnostics -> Local Control Bridge.")
    exit 2
}

$endpoint = "http://127.0.0.1:$bridgePort/mcp"

function Invoke-BridgeTool {
    param(
        [string]$ToolName,
        [hashtable]$Arguments = @{},
        [int]$TimeoutSec = 15
    )

    $bodyObj = @{
        jsonrpc = "2.0"
        id      = [int](Get-Date -UFormat "%s")
        method  = "tools/call"
        params  = @{
            name      = $ToolName
            arguments = $Arguments
        }
    }
    $bodyJson = $bodyObj | ConvertTo-Json -Depth 10 -Compress
    $headers = @{
        "Authorization" = "Bearer $bridgeToken"
        "Content-Type"  = "application/json"
    }

    try {
        $resp = Invoke-RestMethod -Uri $endpoint -Method Post -Headers $headers -Body $bodyJson -TimeoutSec $TimeoutSec
    } catch {
        $ex = $_.Exception
        $statusCode = $null
        if ($ex.Response -and $ex.Response.StatusCode) {
            try { $statusCode = [int]$ex.Response.StatusCode } catch {}
        }
        if ($statusCode -eq 401 -or $statusCode -eq 403) {
            [Console]::Error.WriteLine("Unauthorized (HTTP $statusCode). Check token or regenerate in Settings -> Diagnostics -> Local Control Bridge.")
            exit 3
        }
        if ($ex.Message -match "timed out|timeout") {
            [Console]::Error.WriteLine("Control bridge request timed out for tool '$ToolName'.")
            exit 5
        }
        [Console]::Error.WriteLine("AI-Relic Local Control Bridge is OFF or unreachable. Enable Settings -> Diagnostics -> Local Control Bridge.")
        exit 2
    }

    if ($resp.error) {
        [Console]::Error.WriteLine("Bridge RPC error: $($resp.error.message)")
        exit 4
    }

    $result = $resp.result
    $text = ""
    if ($result -and $result.content -and $result.content.Count -gt 0) {
        $text = [string]$result.content[0].text
    }

    if ($result -and $result.isError -eq $true) {
        if ($text -match "timed out") {
            [Console]::Error.WriteLine($text)
            exit 5
        }
        [Console]::Error.WriteLine($text)
        exit 4
    }

    if (-not $text) { return $null }
    try {
        return ($text | ConvertFrom-Json)
    } catch {
        return $text
    }
}

switch ($command) {
    "status" {
        $st = Invoke-BridgeTool -ToolName "get_bridge_status"
        if ($opts.ContainsKey("json")) {
            $st | ConvertTo-Json -Depth 6
        } else {
            Write-Output ("OK  AI-Relic v{0} ({1})  port={2}  pid={3}  uptime={4}s" -f $st.appVersion, $st.buildMode, $st.port, $st.pid, $st.uptimeSecs)
        }
        exit 0
    }

    "state" {
        $st = Invoke-BridgeTool -ToolName "get_ui_state"
        if ($opts.ContainsKey("json")) {
            $st | ConvertTo-Json -Depth 10
        } else {
            $sub = if ($st.activeSubTab) { "/$($st.activeSubTab)" } else { "" }
            $settingsTag = if ($st.settingsOpen) { " [settings:$($st.settingsTab)]" } else { "" }
            Write-Output ("View: {0}{1}{2} | Scale: {3} | System: {4} | Zoom: {5}% | Zero-AI: {6} | Local-Only: {7}" -f $st.activeView, $sub, $settingsTag, $st.mapScale, $st.systemName, [math]::Round([double]$st.uiScale * 100), $st.zeroAiMode, $st.localOnlyMode)
        }
        exit 0
    }

    "nav" {
        $navArgs = @{ view = $positionals[0] }
        if ($opts.ContainsKey("tab")) { $navArgs["subTab"] = [string]$opts["tab"] }
        if ($opts.ContainsKey("settings-tab")) { $navArgs["settingsTab"] = [string]$opts["settings-tab"] }
        if ($opts.ContainsKey("scale")) { $navArgs["mapScale"] = [string]$opts["scale"] }
        if ($null -ne $parsedBodyId) { $navArgs["bodyId"] = $parsedBodyId }
        if ($opts.ContainsKey("system")) {
            $sysVal = [string]$opts["system"]
            $parsedAddr = 0L
            if ([long]::TryParse($sysVal, [ref]$parsedAddr)) {
                $navArgs["systemAddress"] = $parsedAddr
            } else {
                $navArgs["systemName"] = $sysVal
            }
        }
        $res = Invoke-BridgeTool -ToolName "navigate_view" -Arguments $navArgs -TimeoutSec 20
        $res | ConvertTo-Json -Depth 8
        exit 0
    }

    "shot" {
        $capArgs = @{}
        if ($opts.ContainsKey("restore")) { $capArgs["restore"] = $true }
        if ($opts.ContainsKey("xray")) { $capArgs["includeXray"] = $true }
        $res = Invoke-BridgeTool -ToolName "capture_view" -Arguments $capArgs -TimeoutSec 20
        $savedPath = [string]$res.path
        if ($opts.ContainsKey("out")) {
            $dest = [string]$opts["out"]
            $parentDir = Split-Path -Parent $dest
            if ($parentDir -and -not (Test-Path -LiteralPath $parentDir)) {
                New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
            }
            Copy-Item -LiteralPath $savedPath -Destination $dest -Force
            $savedPath = (Resolve-Path -LiteralPath $dest).Path
        }
        if ($opts.ContainsKey("json")) {
            $res | Add-Member -NotePropertyName "outputPath" -NotePropertyValue $savedPath -Force
            $res | ConvertTo-Json -Depth 6
        } else {
            Write-Output $savedPath
        }
        exit 0
    }

    "tour" {
        $ui = Invoke-BridgeTool -ToolName "get_ui_state"
        $views = @()
        if ($opts.ContainsKey("views")) {
            $views = ([string]$opts["views"]).Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        } else {
            $views = @(
                "dashboard", "galaxy", "map3d", "orrery2d", "planetary",
                "construction", "mining", "commodities", "carriers",
                "factions", "territory", "economy", "archive",
                "comms", "gallery", "squadron", "roster", "profile"
            )
            if (-not $ui.zeroAiMode) {
                $views += "relic"
            }
        }

        $outDir = if ($opts.ContainsKey("out")) { [string]$opts["out"] } else { $null }
        if ($outDir -and -not (Test-Path -LiteralPath $outDir)) {
            New-Item -ItemType Directory -Path $outDir -Force | Out-Null
        }

        $entries = New-Object System.Collections.Generic.List[object]
        foreach ($v in $views) {
            $navRes = Invoke-BridgeTool -ToolName "navigate_view" -Arguments @{ view = $v } -TimeoutSec 20
            Start-Sleep -Milliseconds 180
            $capArgs = @{}
            if ($opts.ContainsKey("restore")) { $capArgs["restore"] = $true }
            $capRes = Invoke-BridgeTool -ToolName "capture_view" -Arguments $capArgs -TimeoutSec 20
            $finalPath = [string]$capRes.path
            if ($outDir) {
                $destPng = Join-Path $outDir ("{0}.png" -f $v)
                Copy-Item -LiteralPath $finalPath -Destination $destPng -Force
                $finalPath = (Resolve-Path -LiteralPath $destPng).Path
            }
            $entries.Add([pscustomobject]@{
                view       = $v
                activeView = $navRes.activeView
                redirected = $navRes.redirected
                settled    = $navRes.settled
                path       = $finalPath
                width      = $capRes.width
                height     = $capRes.height
                method     = $capRes.method
                capturedAt = $capRes.capturedAt
            })
        }

        $indexDir = if ($outDir) { $outDir } else { Split-Path -Parent $entries[0].path }
        $tourIndexPath = Join-Path $indexDir "tour.json"
        $tourDoc = [pscustomobject]@{
            generatedAt = (Get-Date).ToUniversalTime().ToString("o")
            count       = $entries.Count
            captures    = $entries
        }
        $tourDoc | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $tourIndexPath -Encoding UTF8
        Write-Output $tourIndexPath
        exit 0
    }

    "logs" {
        $fileKind = if ($opts.ContainsKey("file")) { [string]$opts["file"] } else { "app" }
        $res = Invoke-BridgeTool -ToolName "read_diagnostics" -Arguments @{ file = $fileKind; lines = $parsedLines }
        if ($opts.ContainsKey("json")) {
            $res | ConvertTo-Json -Depth 6
        } else {
            foreach ($line in $res.lines) {
                Write-Output $line
            }
        }
        exit 0
    }
}
