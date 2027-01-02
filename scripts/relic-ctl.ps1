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
    Write-Output "  relic-ctl.ps1 telemetry [--no-targets] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 filter --patch <json> [--agent <id>] [--label <name>] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 act <click|hover|move|type|wheel|key> [--text <label>] [--selector <css>] [--bridge-id <id>] [--x N] [--y N] [--value <str>] [--key <k>] [--delta-y N] [--agent <id>] [--label <name>] [--accent <tone>] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 nav <view> [--tab <id>] [--settings-tab <id>] [--system <name|address>] [--body <id>] [--scale <galaxy|system|planetary>] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 scroll <top|mid|bottom> [--ratio N] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 shot [--out <path>] [--restore] [--xray] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 tour [--views a,b,c] [--out <dir>] [--pass N] [--two-shot] [--delay-ms N] [--palette id] [--theme id|none] [--typeface id] [--hud-frame off|minimal|tactical] [--restore] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 theme-smoke [--themes a,b,c] [--views a,b,c] [--out <dir>] [--two-shot] [--delay-ms N] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 logs [--lines N] [--file app|boot|crash] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 lookup <query> [--limit N] [--json] [--port N] [--token T]"
    Write-Output "  relic-ctl.ps1 journal [--text <q>] [--event a,b] [--system <name>] [--from <iso>] [--to <iso>] [--limit N] [--context N] [--files N] [--json] [--port N] [--token T]"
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

$knownCommands = @("status", "state", "nav", "scroll", "telemetry", "filter", "act", "shot", "tour", "theme-smoke", "logs", "lookup", "journal")
if ($command -notin $knownCommands) {
    Fail-Usage -Message "Unknown command '$command'." -IncludeUsage
}

$boolFlagsByCmd = @{
    "status"      = @("json")
    "state"       = @("json")
    "nav"         = @()
    "scroll"      = @("json")
    "telemetry"   = @("json", "no-targets")
    "filter"      = @("json")
    "act"         = @("json")
    "shot"        = @("restore", "xray", "json", "no-context")
    "tour"        = @("restore", "no-context", "two-shot")
    "theme-smoke" = @("two-shot", "no-context", "json")
    "logs"        = @("json")
    "lookup"      = @("json")
    "journal"     = @("json")
}
$valueFlagsByCmd = @{
    "status"      = @("port", "token")
    "state"       = @("port", "token")
    "nav"         = @("port", "token", "tab", "settings-tab", "system", "body", "scale")
    "scroll"      = @("port", "token", "ratio")
    "telemetry"   = @("port", "token")
    "filter"      = @("port", "token", "patch", "agent", "label")
    "act"         = @("port", "token", "text", "selector", "bridge-id", "x", "y", "value", "key", "delta-y", "agent", "label", "accent")
    "shot"        = @("port", "token", "out")
    "tour"        = @("port", "token", "views", "out", "pass", "delay-ms", "palette", "theme", "typeface", "hud-frame")
    "theme-smoke" = @("port", "token", "themes", "views", "out", "delay-ms")
    "logs"        = @("port", "token", "lines", "file")
    "lookup"      = @("port", "token", "limit")
    "journal"     = @("port", "token", "text", "event", "system", "from", "to", "limit", "context", "files")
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
} elseif ($command -eq "scroll") {
    if ($positionals.Count -gt 1) {
        Fail-Usage -Message "Usage: relic-ctl.ps1 scroll <top|mid|bottom> [--ratio N] [--json]"
    }
    if ($positionals.Count -eq 1) {
        $pNorm = ([string]$positionals[0]).ToLowerInvariant()
        if ($pNorm -notin @("top", "mid", "middle", "bottom")) {
            Fail-Usage -Message "Invalid scroll position '$($positionals[0])' (expected top, mid, or bottom)."
        }
    }
} elseif ($command -eq "act") {
    if ($positionals.Count -ne 1) {
        Fail-Usage -Message "Usage: relic-ctl.ps1 act <click|hover|move|type|wheel|key> [--text <label>] [--selector <css>] [--bridge-id <id>] [--x N] [--y N]"
    }
    $aNorm = ([string]$positionals[0]).ToLowerInvariant()
    if ($aNorm -notin @("click", "hover", "move", "type", "wheel", "key")) {
        Fail-Usage -Message "Invalid action '$($positionals[0])' (expected click, hover, move, type, wheel, or key)."
    }
} elseif ($command -eq "lookup") {
    if ($positionals.Count -lt 1) {
        Fail-Usage -Message "Usage: relic-ctl.ps1 lookup <query> [--limit N] [--json]"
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

$discoveryPath = Join-Path $env:APPDATA "YTEC\YKE-Network\control-bridge.json"
if (-not (Test-Path -LiteralPath $discoveryPath)) {
    $discoveryPath = Join-Path $env:APPDATA "YTEC\AI-Relic\control-bridge.json"
}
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

    "scroll" {
        $scrollArgs = @{}
        if ($opts.ContainsKey("ratio")) {
            $rVal = 0.0
            if (-not [double]::TryParse([string]$opts["ratio"], [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$rVal) -or $rVal -lt 0.0 -or $rVal -gt 1.0) {
                Fail-Usage -Message "Invalid value for --ratio: '$($opts["ratio"])' (expected number 0..1)."
            }
            $scrollArgs["ratio"] = $rVal
        } else {
            $pos = if ($positionals.Count -eq 1) { ([string]$positionals[0]).ToLowerInvariant() } else { "top" }
            $scrollArgs["position"] = $pos
        }
        $res = Invoke-BridgeTool -ToolName "scroll_view" -Arguments $scrollArgs -TimeoutSec 10
        if ($opts.ContainsKey("json")) {
            $res | ConvertTo-Json -Depth 6
        } else {
            Write-Output ("scrolled=" + $res.scrolled + " scrollTop=" + $res.scrollTop + "/" + $res.maxScrollTop + " ratio=" + $res.scrollRatio)
        }
        exit 0
    }

    "telemetry" {
        $telArgs = @{ includeTargets = (-not $opts.ContainsKey("no-targets")) }
        $res = Invoke-BridgeTool -ToolName "get_view_telemetry" -Arguments $telArgs -TimeoutSec 10
        $res | ConvertTo-Json -Depth 10
        exit 0
    }

    "filter" {
        if (-not $opts.ContainsKey("patch")) {
            Fail-Usage -Message "'filter' requires --patch <json>."
        }
        try {
            $patchObj = [string]$opts["patch"] | ConvertFrom-Json
        } catch {
            Fail-Usage -Message "Invalid JSON passed to --patch."
        }
        $filterArgs = @{ patch = $patchObj }
        if ($opts.ContainsKey("agent")) { $filterArgs["agentId"] = [string]$opts["agent"] }
        if ($opts.ContainsKey("label")) { $filterArgs["agentLabel"] = [string]$opts["label"] }
        $res = Invoke-BridgeTool -ToolName "set_view_filter" -Arguments $filterArgs -TimeoutSec 10
        $res | ConvertTo-Json -Depth 10
        exit 0
    }

    "act" {
        if ($positionals.Count -ne 1) {
            Fail-Usage -Message "'act' requires one action positional: click, hover, move, type, wheel, or key."
        }
        $actArgs = @{ action = ([string]$positionals[0]).ToLowerInvariant() }
        if ($opts.ContainsKey("text")) { $actArgs["text"] = [string]$opts["text"] }
        if ($opts.ContainsKey("selector")) { $actArgs["selector"] = [string]$opts["selector"] }
        if ($opts.ContainsKey("bridge-id")) { $actArgs["bridgeId"] = [string]$opts["bridge-id"] }
        if ($opts.ContainsKey("value")) { $actArgs["value"] = [string]$opts["value"] }
        if ($opts.ContainsKey("key")) { $actArgs["key"] = [string]$opts["key"] }
        if ($opts.ContainsKey("agent")) { $actArgs["agentId"] = [string]$opts["agent"] }
        if ($opts.ContainsKey("label")) { $actArgs["agentLabel"] = [string]$opts["label"] }
        if ($opts.ContainsKey("accent")) { $actArgs["agentAccent"] = [string]$opts["accent"] }
        if ($opts.ContainsKey("x")) { $actArgs["x"] = [double]$opts["x"] }
        if ($opts.ContainsKey("y")) { $actArgs["y"] = [double]$opts["y"] }
        if ($opts.ContainsKey("delta-y")) { $actArgs["deltaY"] = [double]$opts["delta-y"] }
        $res = Invoke-BridgeTool -ToolName "dispatch_ui_action" -Arguments $actArgs -TimeoutSec 10
        $res | ConvertTo-Json -Depth 8
        exit 0
    }

    "shot" {
        $capArgs = @{}
        if ($opts.ContainsKey("restore")) { $capArgs["restore"] = $true }
        if ($opts.ContainsKey("xray")) { $capArgs["includeXray"] = $true }
        $uiSnap = $null
        $statusSnap = $null
        if (-not $opts.ContainsKey("no-context")) {
            try { $uiSnap = Invoke-BridgeTool -ToolName "get_ui_state" -TimeoutSec 10 } catch {}
            try { $statusSnap = Invoke-BridgeTool -ToolName "get_bridge_status" -TimeoutSec 10 } catch {}
        }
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
        $contextPath = $null
        if (-not $opts.ContainsKey("no-context") -and $savedPath) {
            $contextPath = [System.IO.Path]::ChangeExtension($savedPath, ".context.json")
            $sidecar = [pscustomobject]@{
                schemaVersion = 1
                screenshot    = $savedPath
                capture       = [pscustomobject]@{
                    width      = $res.width
                    height     = $res.height
                    method     = $res.method
                    capturedAt = $res.capturedAt
                }
                uiState       = $uiSnap
                bridgeStatus  = $statusSnap
            }
            $sidecar | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $contextPath -Encoding UTF8
        }
        if ($opts.ContainsKey("json")) {
            $res | Add-Member -NotePropertyName "outputPath" -NotePropertyValue $savedPath -Force
            if ($contextPath) {
                $res | Add-Member -NotePropertyName "contextPath" -NotePropertyValue $contextPath -Force
            }
            $res | ConvertTo-Json -Depth 6
        } else {
            Write-Output $savedPath
        }
        exit 0
    }

    "tour" {
        $ui = Invoke-BridgeTool -ToolName "get_ui_state"
        $statusSnap = $null
        try { $statusSnap = Invoke-BridgeTool -ToolName "get_bridge_status" -TimeoutSec 10 } catch {}
        $views = @()
        if ($opts.ContainsKey("views")) {
            $views = ([string]$opts["views"]).Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        } else {
            $views = @(
                "dashboard", "galaxy", "map3d", "orrery2d", "planetary",
                "planning", "hauling:depots", "hauling:timeline", "carriers",
                "missions:active", "missions:history", "missions:bgs", "passengers",
                "trade:desk", "trade:book", "trade:treasury", "trade:macro",
                "mining", "engineering",
                "economy:sliders", "economy:matrix", "economy:markets", "economy:finance",
                "factions", "territory",
                "archive", "commodities",
                "comms", "gallery", "squadron", "roster", "profile"
            )
            if (-not $ui.zeroAiMode) {
                $views += "relic"
            }
        }

        $baseOutDir = if ($opts.ContainsKey("out")) { [string]$opts["out"] } else { $null }
        $passNum = $null
        if ($opts.ContainsKey("pass")) {
            $pN = 0
            if (-not [int]::TryParse([string]$opts["pass"], [ref]$pN) -or $pN -lt 1 -or $pN -gt 99) {
                Fail-Usage -Message "Invalid value for --pass: '$($opts["pass"])' (expected integer 1..99)."
            }
            $passNum = $pN
        }
        $twoShot = $opts.ContainsKey("two-shot")
        $delayMs = if ($twoShot) { 650 } else { 260 }
        if ($opts.ContainsKey("delay-ms")) {
            $dN = 0
            if (-not [int]::TryParse([string]$opts["delay-ms"], [ref]$dN) -or $dN -lt 50 -or $dN -gt 10000) {
                Fail-Usage -Message "Invalid value for --delay-ms: '$($opts["delay-ms"])' (expected integer 50..10000)."
            }
            $delayMs = $dN
        }

        $outDir = $baseOutDir
        if ($baseOutDir -and $null -ne $passNum) {
            $outDir = Join-Path $baseOutDir ("pass-{0:D2}" -f $passNum)
        }
        if ($outDir -and -not (Test-Path -LiteralPath $outDir)) {
            New-Item -ItemType Directory -Path $outDir -Force | Out-Null
        }

        $entries = New-Object System.Collections.Generic.List[object]
        $appliedAppearance = $false
        foreach ($spec in $views) {
            $v = $spec
            $sub = $null
            if ($spec.Contains(":")) {
                $parts = $spec.Split(":", 2)
                $v = $parts[0].Trim()
                $sub = $parts[1].Trim()
            }
            $navArgs = @{ view = $v }
            if ($sub) {
                if ($v -eq "settings") {
                    $navArgs["settingsTab"] = $sub
                } else {
                    $navArgs["subTab"] = $sub
                }
            }
            if (-not $appliedAppearance) {
                if ($opts.ContainsKey("palette")) { $navArgs["palette"] = [string]$opts["palette"] }
                if ($opts.ContainsKey("theme")) {
                    $tStr = [string]$opts["theme"]
                    if ($tStr.ToLowerInvariant() -eq "none") { $navArgs["experimentalTheme"] = $null }
                    else { $navArgs["experimentalTheme"] = $tStr }
                }
                if ($opts.ContainsKey("typeface")) { $navArgs["typeface"] = [string]$opts["typeface"] }
                if ($opts.ContainsKey("hud-frame")) { $navArgs["hudFrame"] = [string]$opts["hud-frame"] }
                $appliedAppearance = $true
            }
            $navRes = Invoke-BridgeTool -ToolName "navigate_view" -Arguments $navArgs -TimeoutSec 20
            Start-Sleep -Milliseconds $delayMs

            $shotsPlan = if ($twoShot) {
                @(
                    @{ tag = "01_top"; position = "top"; ratio = $null },
                    @{ tag = "02_scrolled"; position = $null; ratio = 0.72 }
                )
            } else {
                @(
                    @{ tag = $null; position = $null; ratio = $null }
                )
            }

            foreach ($sp in $shotsPlan) {
                $scrollRes = $null
                if ($sp.position -or $null -ne $sp.ratio) {
                    $sArgs = @{}
                    if ($null -ne $sp.ratio) { $sArgs["ratio"] = $sp.ratio } else { $sArgs["position"] = $sp.position }
                    try {
                        $scrollRes = Invoke-BridgeTool -ToolName "scroll_view" -Arguments $sArgs -TimeoutSec 10
                    } catch {
                        $scrollRes = [pscustomobject]@{ scrolled = $false; error = $_.Exception.Message }
                    }
                    Start-Sleep -Milliseconds ([Math]::Max(300, [int]($delayMs * 0.75)))
                }

                $uiNow = $null
                if (-not $opts.ContainsKey("no-context")) {
                    try { $uiNow = Invoke-BridgeTool -ToolName "get_ui_state" -TimeoutSec 10 } catch {}
                }
                $capArgs = @{}
                if ($opts.ContainsKey("restore")) { $capArgs["restore"] = $true }
                $capRes = Invoke-BridgeTool -ToolName "capture_view" -Arguments $capArgs -TimeoutSec 20
                $finalPath = [string]$capRes.path
                $baseSlug = if ($sub) { "{0}__{1}" -f $v, $sub } else { $v }
                $slug = if ($sp.tag) { "{0}__{1}" -f $baseSlug, $sp.tag } else { $baseSlug }
                if ($outDir) {
                    $destPng = Join-Path $outDir ("{0}.png" -f $slug)
                    Copy-Item -LiteralPath $finalPath -Destination $destPng -Force
                    $finalPath = (Resolve-Path -LiteralPath $destPng).Path
                }
                $contextPath = $null
                if (-not $opts.ContainsKey("no-context") -and $finalPath) {
                    $contextPath = [System.IO.Path]::ChangeExtension($finalPath, ".context.json")
                    $sidecar = [pscustomobject]@{
                        schemaVersion = 1
                        pass          = $passNum
                        shotTag       = $sp.tag
                        requested     = [pscustomobject]@{ view = $v; subTab = $sub }
                        screenshot    = $finalPath
                        capture       = [pscustomobject]@{
                            width      = $capRes.width
                            height     = $capRes.height
                            method     = $capRes.method
                            capturedAt = $capRes.capturedAt
                        }
                        navigation    = $navRes
                        scroll        = $scrollRes
                        uiState       = $uiNow
                        bridgeStatus  = $statusSnap
                    }
                    $sidecar | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $contextPath -Encoding UTF8
                }
                $entries.Add([pscustomobject]@{
                    spec                 = $spec
                    view                 = $v
                    subTab               = $sub
                    pass                 = $passNum
                    shotTag              = $sp.tag
                    activeView           = $navRes.activeView
                    activeSubTab         = if ($uiNow) { $uiNow.activeSubTab } else { $null }
                    redirected           = $navRes.redirected
                    settled              = $navRes.settled
                    scrolled             = if ($scrollRes) { $scrollRes.scrolled } else { $null }
                    scrollTop            = if ($scrollRes) { $scrollRes.scrollTop } else { $null }
                    maxScrollTop         = if ($scrollRes) { $scrollRes.maxScrollTop } else { $null }
                    horizontalOverflowPx = if ($uiNow -and $uiNow.viewport) { $uiNow.viewport.horizontalOverflowPx } else { $null }
                    lastError            = if ($uiNow -and $uiNow.runtime) { $uiNow.runtime.lastError } else { $null }
                    path                 = $finalPath
                    contextPath          = $contextPath
                    width                = $capRes.width
                    height               = $capRes.height
                    method               = $capRes.method
                    capturedAt           = $capRes.capturedAt
                })
            }
        }

        $indexDir = if ($outDir) { $outDir } else { Split-Path -Parent $entries[0].path }
        $tourIndexPath = Join-Path $indexDir "tour.json"
        $tourDoc = [pscustomobject]@{
            generatedAt  = (Get-Date).ToUniversalTime().ToString("o")
            pass         = $passNum
            twoShot      = $twoShot
            delayMs      = $delayMs
            count        = $entries.Count
            bridgeStatus = $statusSnap
            captures     = $entries
        }
        $tourDoc | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $tourIndexPath -Encoding UTF8
        Write-Output $tourIndexPath
        exit 0
    }

    "theme-smoke" {
        $corePalettes = @("fusion", "amber", "contrast", "crimson", "emerald")
        $validThemes = @(
            "obsidian-glass", "ion-wake", "ember-flight-deck", "graphite-horizon",
            "verdant-survey", "neon-overdrive", "synth-horizon",
            "california-salvage", "astral-observatory", "zaonce-exchange"
        )
        $themeSpecs = if ($opts.ContainsKey("themes")) {
            @(([string]$opts["themes"]).Split(",") | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ })
        } else {
            @("fusion", "ion-wake", "ember-flight-deck", "california-salvage", "astral-observatory", "zaonce-exchange")
        }
        foreach ($ts in $themeSpecs) {
            if (($ts -notin $corePalettes) -and ($ts -notin $validThemes)) {
                Fail-Usage -Message "Unknown theme/palette in --themes: '$ts'."
            }
        }
        $viewSpecs = if ($opts.ContainsKey("views")) {
            @(([string]$opts["views"]).Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        } else {
            @("dashboard", "missions:active", "trade:desk", "galaxy")
        }
        $delayMs = 350
        if ($opts.ContainsKey("delay-ms")) {
            $parsedDelay = 0
            if (-not [int]::TryParse([string]$opts["delay-ms"], [ref]$parsedDelay) -or $parsedDelay -lt 0 -or $parsedDelay -gt 10000) {
                Fail-Usage -Message "Invalid value for --delay-ms: '$($opts["delay-ms"])' (expected integer 0..10000)."
            }
            $delayMs = $parsedDelay
        }
        $outRoot = if ($opts.ContainsKey("out")) {
            [string]$opts["out"]
        } else {
            Join-Path ([System.IO.Path]::GetTempPath()) ("ai-relic-theme-smoke-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
        }
        New-Item -ItemType Directory -Path $outRoot -Force | Out-Null

        $twoShot = $opts.ContainsKey("two-shot")
        $statusSnap = $null
        try { $statusSnap = Invoke-BridgeTool -ToolName "get_bridge_status" -TimeoutSec 10 } catch {}
        $initialUi = $null
        try { $initialUi = Invoke-BridgeTool -ToolName "get_ui_state" -TimeoutSec 10 } catch {}

        $allResults = New-Object System.Collections.Generic.List[object]
        $failures = New-Object System.Collections.Generic.List[string]

        try {
            foreach ($ts in $themeSpecs) {
                $themeDir = Join-Path $outRoot $ts
                New-Item -ItemType Directory -Path $themeDir -Force | Out-Null
                $appliedTheme = $false

                foreach ($spec in $viewSpecs) {
                    $v = $spec
                    $sub = $null
                    if ($spec.Contains(":")) {
                        $parts = $spec.Split(":", 2)
                        $v = $parts[0].Trim()
                        $sub = $parts[1].Trim()
                    }
                    $navArgs = @{ view = $v }
                    if ($sub) {
                        if ($v -eq "settings") { $navArgs["settingsTab"] = $sub } else { $navArgs["subTab"] = $sub }
                    }
                    if (-not $appliedTheme) {
                        if ($ts -in $corePalettes) {
                            $navArgs["palette"] = $ts
                            $navArgs["experimentalTheme"] = $null
                        } else {
                            $navArgs["experimentalTheme"] = $ts
                        }
                        $appliedTheme = $true
                    }
                    $navRes = Invoke-BridgeTool -ToolName "navigate_view" -Arguments $navArgs -TimeoutSec 20
                    Start-Sleep -Milliseconds $delayMs

                    $shotsPlan = if ($twoShot) {
                        @(
                            @{ tag = "01_top"; position = "top"; ratio = $null },
                            @{ tag = "02_scrolled"; position = $null; ratio = 0.72 }
                        )
                    } else {
                        @( @{ tag = $null; position = $null; ratio = $null } )
                    }

                    foreach ($sp in $shotsPlan) {
                        $scrollRes = $null
                        if ($sp.position -or $null -ne $sp.ratio) {
                            $sArgs = @{}
                            if ($null -ne $sp.ratio) { $sArgs["ratio"] = $sp.ratio } else { $sArgs["position"] = $sp.position }
                            try { $scrollRes = Invoke-BridgeTool -ToolName "scroll_view" -Arguments $sArgs -TimeoutSec 10 } catch {}
                            Start-Sleep -Milliseconds ([Math]::Max(200, [int]($delayMs * 0.6)))
                        }
                        $uiNow = $null
                        try { $uiNow = Invoke-BridgeTool -ToolName "get_ui_state" -TimeoutSec 10 } catch {}
                        $capRes = Invoke-BridgeTool -ToolName "capture_view" -Arguments @{} -TimeoutSec 20
                        $baseSlug = if ($sub) { "{0}__{1}" -f $v, $sub } else { $v }
                        $slug = if ($sp.tag) { "{0}__{1}" -f $baseSlug, $sp.tag } else { $baseSlug }
                        $destPng = Join-Path $themeDir ("{0}.png" -f $slug)
                        Copy-Item -LiteralPath ([string]$capRes.path) -Destination $destPng -Force
                        $ovPx = if ($uiNow -and $uiNow.viewport) { [int]$uiNow.viewport.horizontalOverflowPx } else { 0 }
                        $errStr = if ($uiNow -and $uiNow.runtime) { $uiNow.runtime.lastError } else { $null }
                        $settledFlag = [bool]$navRes.settled
                        if ($ovPx -gt 0) { $failures.Add("$ts/$slug horizontalOverflowPx=$ovPx") }
                        if ($errStr) { $failures.Add("$ts/$slug lastError=$errStr") }
                        if (-not $settledFlag) { $failures.Add("$ts/$slug settled=false") }

                        $allResults.Add([pscustomobject]@{
                            theme                = $ts
                            spec                 = $spec
                            shotTag              = $sp.tag
                            settled              = $settledFlag
                            horizontalOverflowPx = $ovPx
                            lastError            = $errStr
                            path                 = (Resolve-Path -LiteralPath $destPng).Path
                        })
                    }
                }
            }
        } finally {
            # Restore original user view & appearance cleanly
            if ($initialUi -and $initialUi.activeView) {
                $restoreArgs = @{ view = [string]$initialUi.activeView }
                if ($initialUi.activeSubTab) { $restoreArgs["subTab"] = [string]$initialUi.activeSubTab }
                if ($initialUi.appearance) {
                    if ($initialUi.appearance.palette) { $restoreArgs["palette"] = [string]$initialUi.appearance.palette }
                    $restoreArgs["experimentalTheme"] = $initialUi.appearance.experimentalTheme
                    if ($initialUi.appearance.typeface) { $restoreArgs["typeface"] = [string]$initialUi.appearance.typeface }
                    if ($initialUi.appearance.hudFrame) { $restoreArgs["hudFrame"] = [string]$initialUi.appearance.hudFrame }
                }
                try { Invoke-BridgeTool -ToolName "navigate_view" -Arguments $restoreArgs -TimeoutSec 15 | Out-Null } catch {}
            }
        }

        $summaryPath = Join-Path $outRoot "theme-smoke.json"
        $summaryDoc = [pscustomobject]@{
            generatedAt  = (Get-Date).ToUniversalTime().ToString("o")
            themes       = $themeSpecs
            views        = $viewSpecs
            twoShot      = $twoShot
            count        = $allResults.Count
            failureCount = $failures.Count
            failures     = $failures.ToArray()
            bridgeStatus = $statusSnap
            captures     = $allResults.ToArray()
        }
        $summaryDoc | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $summaryPath -Encoding UTF8
        if ($opts.ContainsKey("json")) {
            $summaryDoc | ConvertTo-Json -Depth 8
        } else {
            Write-Output ("THEME_SMOKE count={0} failures={1} out={2}" -f $allResults.Count, $failures.Count, $summaryPath)
        }
        if ($failures.Count -gt 0) {
            foreach ($f in $failures) { [Console]::Error.WriteLine("FAIL: $f") }
            exit 1
        }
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

    "lookup" {
        $q = ($positionals -join " ").Trim()
        $lookupArgs = @{ query = $q }
        if ($opts.ContainsKey("limit")) {
            $n = 0
            if (-not [int]::TryParse([string]$opts["limit"], [ref]$n) -or $n -lt 1 -or $n -gt 50) {
                Fail-Usage -Message "Invalid value for --limit: '$($opts["limit"])' (expected integer 1..50)."
            }
            $lookupArgs["limit"] = $n
        }
        $res = Invoke-BridgeTool -ToolName "lookup_journal_entity" -Arguments $lookupArgs -TimeoutSec 15
        $res | ConvertTo-Json -Depth 10
        exit 0
    }

    "journal" {
        $jArgs = @{}
        if ($opts.ContainsKey("text")) { $jArgs["text"] = [string]$opts["text"] }
        if ($opts.ContainsKey("system")) { $jArgs["system"] = [string]$opts["system"] }
        if ($opts.ContainsKey("from")) { $jArgs["fromTs"] = [string]$opts["from"] }
        if ($opts.ContainsKey("to")) { $jArgs["toTs"] = [string]$opts["to"] }
        if ($opts.ContainsKey("event")) {
            $evList = @(([string]$opts["event"]).Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ })
            if ($evList.Count -gt 0) { $jArgs["eventTypes"] = $evList }
        }
        foreach ($pair in @(
            @("limit", "limit", 1, 200),
            @("context", "contextLines", 0, 5),
            @("files", "maxFiles", 1, 100)
        )) {
            $flag = $pair[0]; $field = $pair[1]; $min = $pair[2]; $max = $pair[3]
            if ($opts.ContainsKey($flag)) {
                $n = 0
                if (-not [int]::TryParse([string]$opts[$flag], [ref]$n) -or $n -lt $min -or $n -gt $max) {
                    Fail-Usage -Message "Invalid value for --${flag}: '$($opts[$flag])' (expected integer $min..$max)."
                }
                $jArgs[$field] = $n
            }
        }
        $res = Invoke-BridgeTool -ToolName "query_journal_events" -Arguments $jArgs -TimeoutSec 20
        $res | ConvertTo-Json -Depth 10
        exit 0
    }
}
