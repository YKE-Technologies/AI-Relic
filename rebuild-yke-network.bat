@echo off
setlocal EnableExtensions

title YKE Network Release Rebuild
cd /d "%~dp0"

set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

echo ================================================================
echo   YKE Network // YKE Technologies (HIP 88323) Release Rebuild
echo ================================================================
echo.

:check_running
tasklist /FI "IMAGENAME eq yke-network.exe" 2>NUL | find /I "yke-network.exe" >NUL
if not errorlevel 1 (
    echo [WARN] yke-network.exe is currently running.
    echo        Close YKE Network first so Windows does not lock the output binary.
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
set "PUBLISH_MODE=prompt"
set "TAURI_BUNDLES="
:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--skip-tests" set "SKIP_TESTS=1"
if /I "%~1"=="--lab" set "LAB_BUILD=1"
if /I "%~1"=="--publish" set "PUBLISH_MODE=auto"
if /I "%~1"=="--no-publish" set "PUBLISH_MODE=skip"
if /I "%~1"=="--nsis-only" set "TAURI_BUNDLES=--bundles nsis"
shift
goto parse_args
:args_done

if "%LAB_BUILD%"=="1" (
    if /I "%PUBLISH_MODE%"=="auto" (
        echo [BLOCKED] Refusing to publish a --lab build ^(AI Core / Control Bridge^) to public GitHub Releases.
        pause
        exit /b 1
    )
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
if "%TAURI_SIGNING_PRIVATE_KEY%"=="" if exist "%USERPROFILE%\.tauri\yke-network.key" (
    set "TAURI_SIGNING_PRIVATE_KEY=%USERPROFILE%\.tauri\yke-network.key"
    echo [SIGN] Using local Ed25519 signing key: %USERPROFILE%\.tauri\yke-network.key
)
echo [2/2] Building production bundle + standalone Windows executable (tauri build)...
set "CI=true"
call npm.cmd run tauri build %TAURI_BUNDLES% %TAURI_FEATURES%
set "BUILD_RC=%ERRORLEVEL%"
set "CI="
if not "%BUILD_RC%"=="0" (
    echo.
    echo [FAILED] Tauri build failed. Check the errors above.
    pause
    exit /b 1
)

echo.
echo ================================================================
echo   BUILD COMPLETE
echo ================================================================
echo   Standalone EXE: %~dp0src-tauri\target\release\yke-network.exe
echo   Installers:     %~dp0src-tauri\target\release\bundle\
echo ================================================================
echo.

if "%LAB_BUILD%"=="1" (
    echo [SKIP] Lab builds are never published to GitHub Releases.
    goto done
)

if /I "%PUBLISH_MODE%"=="skip" goto done

if /I "%PUBLISH_MODE%"=="auto" (
    echo [3/3] Publishing NSIS ^& MSI installers to GitHub 'nightly' prerelease...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-local-release.ps1" -Tag nightly -NonInteractive
    if errorlevel 1 (
        echo.
        echo [WARN] GitHub nightly publish failed. Local installers are still ready above.
    )
    goto done
)

set "DO_PUBLISH="
set /p "DO_PUBLISH=Publish NSIS & MSI installers to GitHub 'nightly' prerelease? [y/N]: "
if /I "%DO_PUBLISH%"=="y" (
    echo.
    echo [3/3] Publishing NSIS ^& MSI installers to GitHub 'nightly' prerelease...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-local-release.ps1" -Tag nightly
    if errorlevel 1 (
        echo.
        echo [WARN] GitHub nightly publish failed. Local installers are still ready above.
    )
) else if /I "%DO_PUBLISH%"=="yes" (
    echo.
    echo [3/3] Publishing NSIS ^& MSI installers to GitHub 'nightly' prerelease...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-local-release.ps1" -Tag nightly
    if errorlevel 1 (
        echo.
        echo [WARN] GitHub nightly publish failed. Local installers are still ready above.
    )
)

:done
echo.
pause
endlocal
