# Plan 56 M56.2 — Black-box CLI tests for scripts/relic-ctl.ps1 and scripts/relic-ctl.cmd
# Stock Windows PowerShell 5.1, zero external dependencies.

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ps1Path = Join-Path $scriptDir "relic-ctl.ps1"
$cmdPath = Join-Path $scriptDir "relic-ctl.cmd"

$tmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("ai_relic_ctl_test_" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmpRoot -Force | Out-Null

# Create a tiny valid 1x1 PNG fixture for mock capture_view responses
$fixturePng = Join-Path $tmpRoot "mock-capture.png"
$pngBytes = [System.Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
[System.IO.File]::WriteAllBytes($fixturePng, $pngBytes)

function Get-FreeTcpPort {
    $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    $l.Start()
    $p = ([System.Net.IPEndPoint]$l.LocalEndpoint).Port
    $l.Stop()
    return $p
}

$mockPort = Get-FreeTcpPort
$closedPort = Get-FreeTcpPort
$mockToken = "test_token_plan56_abc123"
$sync = [hashtable]::Synchronized(@{ Listener = $null; Ready = $false })

$rs = [runspacefactory]::CreateRunspace()
$rs.Open()
$psServer = [powershell]::Create()
$psServer.Runspace = $rs

$serverScript = {
    param([int]$Port, [string]$Token, [string]$FixturePng, [hashtable]$Sync)
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://127.0.0.1:$Port/")
    $listener.Start()
    $Sync.Listener = $listener
    $Sync.Ready = $true
    try {
        while ($listener.IsListening) {
            try {
                $ctx = $listener.GetContext()
            } catch {
                break
            }
            $req = $ctx.Request
            $resp = $ctx.Response
            $resp.ContentType = "application/json"

            $auth = $req.Headers["Authorization"]
            if ($auth -ne "Bearer $Token") {
                $resp.StatusCode = 401
                $bytes = [System.Text.Encoding]::UTF8.GetBytes('{"error":"Unauthorized"}')
                $resp.OutputStream.Write($bytes, 0, $bytes.Length)
                $resp.OutputStream.Close()
                continue
            }

            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $rawBody = $reader.ReadToEnd()
            $reader.Close()
            $rpc = $rawBody | ConvertFrom-Json
            $id = $rpc.id
            $toolName = $rpc.params.name
            $toolArgs = $rpc.params.arguments

            $textPayload = ""
            switch ($toolName) {
                "get_bridge_status" {
                    $textPayload = (@{
                        bridgeVersion = "1.0"
                        appVersion    = "1.2.1"
                        buildMode     = "test"
                        port          = $Port
                        uptimeSecs    = 42
                        pid           = 12345
                    } | ConvertTo-Json -Compress)
                }
                "get_ui_state" {
                    $textPayload = (@{
                        activeView    = "dashboard"
                        activeSubTab  = $null
                        settingsOpen  = $false
                        settingsTab   = "appearance"
                        mapScale      = "system"
                        systemName    = "HIP 88323"
                        uiScale       = 1.0
                        zeroAiMode    = $true
                        localOnlyMode = $false
                    } | ConvertTo-Json -Compress)
                }
                "navigate_view" {
                    $textPayload = (@{
                        requested  = $toolArgs.view
                        activeView = $toolArgs.view
                        subTab     = $toolArgs.subTab
                        bodyId     = $toolArgs.bodyId
                        redirected = $false
                        settled    = $true
                    } | ConvertTo-Json -Compress)
                }
                "capture_view" {
                    $textPayload = (@{
                        path       = $FixturePng
                        width      = 1920
                        height     = 1080
                        view       = "dashboard"
                        method     = "mock"
                        capturedAt = "2026-12-28T12:00:00Z"
                    } | ConvertTo-Json -Compress)
                }
                "read_diagnostics" {
                    $textPayload = (@{
                        file  = $toolArgs.file
                        count = 2
                        lines = @("[INFO] line-1", "[INFO] line-2")
                    } | ConvertTo-Json -Compress)
                }
                default {
                    $errObj = @{
                        jsonrpc = "2.0"
                        id      = $id
                        result  = @{
                            isError = $true
                            content = @(@{ type = "text"; text = "Unknown tool: $toolName" })
                        }
                    }
                    $bytes = [System.Text.Encoding]::UTF8.GetBytes(($errObj | ConvertTo-Json -Depth 6 -Compress))
                    $resp.StatusCode = 200
                    $resp.OutputStream.Write($bytes, 0, $bytes.Length)
                    $resp.OutputStream.Close()
                    continue
                }
            }

            $okObj = @{
                jsonrpc = "2.0"
                id      = $id
                result  = @{
                    content = @(@{ type = "text"; text = $textPayload })
                }
            }
            $bytes = [System.Text.Encoding]::UTF8.GetBytes(($okObj | ConvertTo-Json -Depth 8 -Compress))
            $resp.StatusCode = 200
            $resp.OutputStream.Write($bytes, 0, $bytes.Length)
            $resp.OutputStream.Close()
        }
    } finally {
        try { $listener.Stop() } catch {}
        try { $listener.Close() } catch {}
    }
}

[void]$psServer.AddScript($serverScript).AddArgument($mockPort).AddArgument($mockToken).AddArgument($fixturePng).AddArgument($sync)
$serverAsync = $psServer.BeginInvoke()
$waitMs = 0
while (-not $sync.Ready -and $waitMs -lt 5000) { Start-Sleep -Milliseconds 50; $waitMs += 50 }

$passed = 0
$failed = 0
$failures = New-Object System.Collections.Generic.List[string]

function Invoke-CliProc {
    param([string]$Exe, [string]$Arguments)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = $Arguments
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.StandardInput.Close()
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(15000)) {
        try { $p.Kill() } catch {}
        return [pscustomobject]@{ ExitCode = -1; Stdout = ""; Stderr = "Timed out after 15s" }
    }
    return [pscustomobject]@{
        ExitCode = $p.ExitCode
        Stdout   = $outTask.Result
        Stderr   = $errTask.Result
    }
}

function Assert-Cli {
    param(
        [string]$Name,
        [string]$Mode,
        [string]$ArgsStr,
        [int]$ExpectedExit,
        [string]$StdoutMatch = $null,
        [string]$StderrMatch = $null
    )
    $q = [char]34
    if ($Mode -eq "cmd") {
        $res = Invoke-CliProc -Exe "cmd.exe" -Arguments ("/c " + $q + $q + $cmdPath + $q + " " + $ArgsStr + $q)
    } else {
        $res = Invoke-CliProc -Exe "powershell.exe" -Arguments ("-NoProfile -ExecutionPolicy Bypass -File " + $q + $ps1Path + $q + " " + $ArgsStr)
    }

    $ok = $true
    $reasons = @()
    if ($res.ExitCode -ne $ExpectedExit) {
        $ok = $false
        $reasons += "expected exit $ExpectedExit, got $($res.ExitCode)"
    }
    if ($StdoutMatch -and ($res.Stdout -notmatch $StdoutMatch)) {
        $ok = $false
        $reasons += "stdout did not match /$StdoutMatch/ (stdout: $($res.Stdout.Trim()))"
    }
    if ($StderrMatch -and ($res.Stderr -notmatch $StderrMatch)) {
        $ok = $false
        $reasons += "stderr did not match /$StderrMatch/ (stderr: $($res.Stderr.Trim()))"
    }

    if ($ok) {
        $script:passed++
        Write-Output "  PASS  $Name"
    } else {
        $script:failed++
        $msg = "FAIL  $Name -> $($reasons -join '; ') | stderr=$($res.Stderr.Trim())"
        $script:failures.Add($msg)
        Write-Output "  $msg"
    }
    return $res
}

try {
    Write-Output "=== Plan 56 relic-ctl CLI Test Suite ==="
    $q = [char]34

    # 1. Help flags via both .cmd and .ps1
    foreach ($hf in @("-Help", "--help", "-h", "help")) {
        Assert-Cli -Name "cmd $hf" -Mode "cmd" -ArgsStr $hf -ExpectedExit 0 -StdoutMatch "AI-Relic Local Control Bridge CLI" | Out-Null
        Assert-Cli -Name "ps1 $hf" -Mode "ps1" -ArgsStr $hf -ExpectedExit 0 -StdoutMatch "AI-Relic Local Control Bridge CLI" | Out-Null
    }

    # 2. Usage / invalid arg errors -> must exit 4 (never 1, never masked as 2)
    Assert-Cli -Name "cmd unknown command" -Mode "cmd" -ArgsStr "bogus" -ExpectedExit 4 -StderrMatch "Unknown command" | Out-Null
    Assert-Cli -Name "ps1 unknown command" -Mode "ps1" -ArgsStr "bogus" -ExpectedExit 4 -StderrMatch "Unknown command" | Out-Null
    Assert-Cli -Name "cmd unknown flag" -Mode "cmd" -ArgsStr "status --bogusflag" -ExpectedExit 4 -StderrMatch "Unknown flag" | Out-Null
    Assert-Cli -Name "cmd nav missing view" -Mode "cmd" -ArgsStr "nav" -ExpectedExit 4 -StderrMatch "Usage:" | Out-Null
    Assert-Cli -Name "cmd bad --body alpha" -Mode "cmd" -ArgsStr "nav map3d --body abc" -ExpectedExit 4 -StderrMatch "Invalid value for --body" | Out-Null
    Assert-Cli -Name "cmd bad --body overflow" -Mode "cmd" -ArgsStr "nav map3d --body 99999999999" -ExpectedExit 4 -StderrMatch "Invalid value for --body" | Out-Null
    Assert-Cli -Name "cmd bad --lines alpha" -Mode "cmd" -ArgsStr "logs --lines abc" -ExpectedExit 4 -StderrMatch "Invalid value for --lines" | Out-Null
    Assert-Cli -Name "cmd bad --port alpha" -Mode "cmd" -ArgsStr "status --port abc" -ExpectedExit 4 -StderrMatch "Invalid value for --port" | Out-Null
    Assert-Cli -Name "cmd missing --out value" -Mode "cmd" -ArgsStr "shot --out" -ExpectedExit 4 -StderrMatch "Missing value for --out" | Out-Null
    Assert-Cli -Name "cmd missing --out= value" -Mode "cmd" -ArgsStr "shot --out=" -ExpectedExit 4 -StderrMatch "Missing value for --out" | Out-Null

    # 3. --out through relic-ctl.cmd against closed port -> exit 2 (not PowerShell exit 1)
    $closedShotOut = Join-Path $tmpRoot "closed.png"
    Assert-Cli -Name "cmd shot --out unreachable exits 2" -Mode "cmd" -ArgsStr ("shot --out " + $q + $closedShotOut + $q + " --port $closedPort --token $mockToken") -ExpectedExit 2 -StderrMatch "OFF or unreachable" | Out-Null

    # 4. Unauthorized token -> exit 3
    Assert-Cli -Name "cmd status wrong token exits 3" -Mode "cmd" -ArgsStr "status --port $mockPort --token wrong_tok" -ExpectedExit 3 -StderrMatch "Unauthorized" | Out-Null

    # 5. All 6 subcommands against mock server (via .cmd and .ps1)
    Assert-Cli -Name "cmd status ok" -Mode "cmd" -ArgsStr "status --port $mockPort --token $mockToken" -ExpectedExit 0 -StdoutMatch "OK  AI-Relic v1\.2\.1" | Out-Null
    Assert-Cli -Name "ps1 state ok" -Mode "ps1" -ArgsStr "state --port $mockPort --token $mockToken" -ExpectedExit 0 -StdoutMatch "View: dashboard" | Out-Null
    Assert-Cli -Name "cmd nav ok with --tab and --body" -Mode "cmd" -ArgsStr "nav mining --tab=engineering --body=5 --port=$mockPort --token=$mockToken" -ExpectedExit 0 -StdoutMatch '"activeView":\s*"mining"' | Out-Null

    $shotOut1 = Join-Path $tmpRoot "shot1.png"
    Assert-Cli -Name "cmd shot --out <path>" -Mode "cmd" -ArgsStr ("shot --out " + $q + $shotOut1 + $q + " --port $mockPort --token $mockToken") -ExpectedExit 0 -StdoutMatch "shot1\.png" | Out-Null
    if (-not (Test-Path -LiteralPath $shotOut1)) {
        $failed++; $failures.Add("FAIL  shot1.png was not created")
    }

    $shotOut2 = Join-Path $tmpRoot "shot2.png"
    Assert-Cli -Name "cmd shot --out=<path>" -Mode "cmd" -ArgsStr ("shot --out=" + $q + $shotOut2 + $q + " --port=$mockPort --token=$mockToken") -ExpectedExit 0 -StdoutMatch "shot2\.png" | Out-Null
    if (-not (Test-Path -LiteralPath $shotOut2)) {
        $failed++; $failures.Add("FAIL  shot2.png was not created")
    }

    $tourDir = Join-Path $tmpRoot "tour_out"
    Assert-Cli -Name "cmd tour --views --out <dir>" -Mode "cmd" -ArgsStr ("tour --views dashboard,galaxy --out " + $q + $tourDir + $q + " --port $mockPort --token $mockToken") -ExpectedExit 0 -StdoutMatch "tour\.json" | Out-Null
    foreach ($expectedFile in @("dashboard.png", "galaxy.png", "tour.json")) {
        if (-not (Test-Path -LiteralPath (Join-Path $tourDir $expectedFile))) {
            $failed++; $failures.Add("FAIL  tour missing $expectedFile")
        }
    }

    Assert-Cli -Name "cmd logs --lines 20 --file app" -Mode "cmd" -ArgsStr "logs --lines 20 --file app --port $mockPort --token $mockToken" -ExpectedExit 0 -StdoutMatch "line-1" | Out-Null
    Assert-Cli -Name "ps1 logs --lines=10 --json" -Mode "ps1" -ArgsStr "logs --lines=10 --json --port=$mockPort --token=$mockToken" -ExpectedExit 0 -StdoutMatch '"count":\s*2' | Out-Null

    # 6. Plan 85 M85.5: theme-smoke validation + execution against mock server
    Assert-Cli -Name "ps1 theme-smoke unknown theme exits 4" -Mode "ps1" -ArgsStr "theme-smoke --themes not-a-theme --port $mockPort --token $mockToken" -ExpectedExit 4 -StderrMatch "Unknown theme/palette" | Out-Null
    $smokeDir = Join-Path $tmpRoot "theme_smoke_out"
    Assert-Cli -Name "ps1 theme-smoke ok with new Plan 85 themes" -Mode "ps1" -ArgsStr ("theme-smoke --themes california-salvage,astral-observatory,zaonce-exchange --views dashboard --delay-ms 0 --out " + $q + $smokeDir + $q + " --port $mockPort --token $mockToken") -ExpectedExit 0 -StdoutMatch "THEME_SMOKE count=3 failures=0" | Out-Null
    foreach ($expectedFile in @("theme-smoke.json", "california-salvage\dashboard.png", "astral-observatory\dashboard.png", "zaonce-exchange\dashboard.png")) {
        if (-not (Test-Path -LiteralPath (Join-Path $smokeDir $expectedFile))) {
            $failed++; $failures.Add("FAIL  theme-smoke missing $expectedFile")
        }
    }
} finally {
    if ($sync.Listener) { try { $sync.Listener.Stop() } catch {}; try { $sync.Listener.Close() } catch {} }
    try { $psServer.Stop() } catch {}
    try { $psServer.Dispose() } catch {}
    try { $rs.Close() } catch {}
    try { Remove-Item -LiteralPath $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue } catch {}
}

Write-Output ""
foreach ($f in $failures) { Write-Output $f }
Write-Output ("Summary: {0} passed, {1} failed" -f $passed, $failed)
if ($failed -gt 0) {
    exit 1
}
exit 0
