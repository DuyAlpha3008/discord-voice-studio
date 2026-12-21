$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$aiDir = Join-Path $repoRoot "ai_server"
$venvDir = Join-Path $aiDir ".venv"
$pythonExe = Join-Path $venvDir "Scripts\python.exe"

if (-not (Test-Path $venvDir)) {
    Write-Host "Creating Python virtual environment at $venvDir..." -ForegroundColor Cyan
    python -m venv $venvDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Upgrading pip..." -ForegroundColor Cyan
& $pythonExe -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Installing PyTorch with CUDA 12.4 support (RTX 2080 Ti)..." -ForegroundColor Cyan
& $pythonExe -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu124
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Installing AI server dependencies (faster-whisper, vieneu, FastAPI)..." -ForegroundColor Cyan
& $pythonExe -m pip install -r (Join-Path $aiDir "requirements.txt") --extra-index-url https://pnnbao97.github.io/llama-cpp-python-v0.3.16/cpu/
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "AI Server setup complete." -ForegroundColor Green
