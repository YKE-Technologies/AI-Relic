@echo off
setlocal EnableExtensions

title AI-Relic Dev Server (Hot Reload)
cd /d "%~dp0"

set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

echo ================================================================
echo   AI-Relic // YKE Technologies Dev Server (Tauri + Vite HMR)
echo ================================================================
echo   - Frontend edits (TSX/CSS) hot-reload live without restarting.
echo   - Rust edits (src-tauri) auto-rebuild and relaunch the app.
echo   - Press Ctrl+C in this window to stop the dev server.
echo ================================================================
echo.

:check_running
tasklist /FI "IMAGENAME eq ai-relic.exe" 2>NUL | find /I "ai-relic.exe" >NUL
if not errorlevel 1 (
    echo [WARN] ai-relic.exe is currently running.
    echo        Close the running AI-Relic window first so dev mode does not conflict with it.
    echo.
    pause
    goto check_running
)

where npm.cmd >NUL 2>&1
if errorlevel 1 (
    echo [ERROR] npm.cmd not found on PATH. Install Node.js and retry.
    pause
    exit /b 1
)

where cargo.exe >NUL 2>&1
if errorlevel 1 (
    echo [ERROR] cargo.exe not found on PATH or in %USERPROFILE%\.cargo\bin.
    pause
    exit /b 1
)

if /I "%~1"=="--lab" (
    set "VITE_ENABLE_AI_CORE=true"
    set "VITE_ENABLE_DEV_BRIDGE=true"
    echo Starting Tauri dev server in LAB mode ^(AI Core + Bridge v2 enabled^)...
    echo.
    call npm.cmd run tauri dev -- --features lab
) else (
    set "VITE_ENABLE_AI_CORE=false"
    set "VITE_ENABLE_DEV_BRIDGE=true"
    echo Starting Tauri dev server ^(Bridge v2 enabled, AI Core compiled out^)...
    echo.
    call npm.cmd run tauri dev
)
if errorlevel 1 (
    echo.
    echo [FAILED] Dev server exited with an error. Check the output above.
    pause
    exit /b 1
)

endlocal
