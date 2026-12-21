@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

echo ===================================================
echo   Duy Voice Studio - Local AI ^& Discord Launcher
echo ===================================================

if not exist "web\dist\index.html" (
    echo [BUILD] Building Web Studio bundle...
    pushd web
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to build web bundle.
        pause
        exit /b 1
    )
    popd
)

if not exist "bot\dist\index.js" (
    echo [BUILD] Building Discord Bot bundle...
    pushd bot
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Failed to build bot bundle.
        pause
        exit /b 1
    )
    popd
)

if exist "ai_server\.venv\Scripts\python.exe" (
    echo [1/3] Starting Local AI Voice Server on http://127.0.0.1:8000 ...
    start "Duy Voice - AI Server" /D "%~dp0ai_server" cmd /k ".venv\Scripts\python.exe run_server.py"
) else (
    echo [WARN] ai_server\.venv not found. Run scripts\setup_local_ai.ps1 to enable local STT/TTS.
)

if exist "tools\Applio\env\python.exe" (
    echo [2/3] Starting Applio RVC v2 Worker on http://127.0.0.1:8001 ...
    start "Duy Voice - RVC Worker" /D "%~dp0tools\Applio" cmd /k env\python.exe "%~dp0scripts\rvc_worker.py"
) else if exist "tools\Applio\.venv\Scripts\python.exe" (
    echo [2/3] Starting Applio RVC v2 Worker on http://127.0.0.1:8001 ...
    start "Duy Voice - RVC Worker" /D "%~dp0tools\Applio" cmd /k .venv\Scripts\python.exe "%~dp0scripts\rvc_worker.py"
) else (
    echo [INFO] RVC Worker skipped - Applio not installed yet.
)

echo [3/3] Starting Discord Bot ^& Web Studio on http://127.0.0.1:3001 ...
start "Duy Voice - Bot and Web Studio" /D "%~dp0bot" cmd /k "node dist\index.js"

echo Waiting for Web Studio server...
ping -n 5 127.0.0.1 >nul
start "" "http://127.0.0.1:3001"

echo.
echo Web Studio opened at http://127.0.0.1:3001
echo Close the service windows when you want to stop the bot.
endlocal
