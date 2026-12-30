@echo off
setlocal EnableExtensions

title AI-Relic Release Rebuild
cd /d "%~dp0"

set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

echo ================================================================
echo   AI-Relic // YKE Technologies (HIP 88323) Release Rebuild
echo ================================================================
echo.

:check_running
tasklist /FI "IMAGENAME eq ai-relic.exe" 2>NUL | find /I "ai-relic.exe" >NUL
if not errorlevel 1 (
    echo [WARN] ai-relic.exe is currently running.
    echo        Close AI-Relic first so Windows does not lock the output binary.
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

set "SKIP_TESTS=0"
set "LAB_BUILD=0"
:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--skip-tests" set "SKIP_TESTS=1"
if /I "%~1"=="--lab" set "LAB_BUILD=1"
shift
goto parse_args
:args_done

if "%LAB_BUILD%"=="1" (
    set "VITE_ENABLE_AI_CORE=true"
    set "VITE_ENABLE_DEV_BRIDGE=true"
    set "TAURI_FEATURES=-- --features lab"
    echo [MODE] LAB RELEASE BUILD ^(AI Core + Control Bridge compiled in^)
) else (
    set "VITE_ENABLE_AI_CORE=false"
    set "VITE_ENABLE_DEV_BRIDGE=false"
    set "TAURI_FEATURES="
    echo [MODE] MAIN SQUADRON RELEASE ^(Zero-AI, Control Bridge compiled OUT^)
)
echo.

if "%SKIP_TESTS%"=="1" goto run_build

echo [1/2] Running frontend unit tests (Vitest)...
call npm.cmd run test
if errorlevel 1 (
    echo.
    echo [FAILED] Unit tests failed. Aborting rebuild.
    pause
    exit /b 1
)
echo.

:run_build
echo [2/2] Building production bundle + standalone Windows executable (tauri build)...
call npm.cmd run tauri build %TAURI_FEATURES%
if errorlevel 1 (
    echo.
    echo [FAILED] Tauri build failed. Check the errors above.
    pause
    exit /b 1
)

echo.
echo ================================================================
echo   BUILD COMPLETE
echo ================================================================
echo   Standalone EXE: %~dp0src-tauri\target\release\ai-relic.exe
echo   Installers:     %~dp0src-tauri\target\release\bundle\
echo ================================================================
echo.
pause
endlocal
