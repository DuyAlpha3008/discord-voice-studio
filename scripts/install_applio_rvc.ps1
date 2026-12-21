$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$toolsDir = Join-Path $repoRoot "tools"
$applioDir = Join-Path $toolsDir "Applio"

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitCmd) {
    Write-Error "git is required to install Applio. Install via: winget install Git.Git"
    exit 1
}

if (-not (Test-Path $toolsDir)) {
    New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
}

if (-not (Test-Path $applioDir)) {
    Write-Host "Cloning Applio RVC v2 into $applioDir..." -ForegroundColor Cyan
    & git clone --depth 1 https://github.com/IAHispano/Applio.git $applioDir
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "Applio folder already exists at $applioDir" -ForegroundColor Green
}

$installer = Join-Path $applioDir "run-install.bat"
if (Test-Path $installer) {
    Write-Host "Running Applio run-install.bat..." -ForegroundColor Cyan
    Push-Location $applioDir
    try {
        & cmd /c "run-install.bat"
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}

$applioPython = $null
foreach ($candidate in @(
    (Join-Path $applioDir "env\python.exe"),
    (Join-Path $applioDir ".venv\Scripts\python.exe")
)) {
    if (Test-Path $candidate) {
        $applioPython = $candidate
        break
    }
}

if ($applioPython) {
    Write-Host "Installing FastAPI worker packages into Applio Python ($applioPython)..." -ForegroundColor Cyan
    & $applioPython -m pip install fastapi uvicorn python-multipart
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "Applio RVC v2 + Worker setup complete!" -ForegroundColor Green
    Write-Host "To train your voice model (5-10 min dataset): run $applioDir\run-applio.bat" -ForegroundColor Yellow
} else {
    Write-Warning "Could not locate Applio Python runtime in $applioDir\env or .venv. Check run-install.bat output."
}
