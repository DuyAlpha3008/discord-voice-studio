$ErrorActionPreference = "Continue"

Write-Host "=== Discord Voice AI Environment Check ===" -ForegroundColor Cyan

function Test-Tool {
    param([string]$Name, [scriptblock]$Check)
    try {
        $result = & $Check
        if ($LASTEXITCODE -eq 0 -or $result) {
            Write-Host "[OK]   $Name : $result" -ForegroundColor Green
        } else {
            Write-Host "[MISS] $Name" -ForegroundColor Yellow
        }
    } catch {
        Write-Host "[MISS] $Name ($($_.Exception.Message))" -ForegroundColor Yellow
    }
}

Test-Tool "Node.js" { node --version }
Test-Tool "npm" { npm --version }
Test-Tool "Python" { python --version }
Test-Tool "FFmpeg" { (ffmpeg -version | Select-Object -First 1) }

$nvidiaSmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($nvidiaSmi) {
    $gpuCsv = nvidia-smi --query-gpu=name,memory.used,memory.total,driver_version --format=csv,noheader,nounits
    $parts = $gpuCsv -split ","
    if ($parts.Length -ge 4) {
        $gpuName = $parts[0].Trim()
        $usedGb = [math]::Round(([double]$parts[1].Trim()) / 1024, 2)
        $totalGb = [math]::Round(([double]$parts[2].Trim()) / 1024, 2)
        $freeGb = [math]::Round($totalGb - $usedGb, 2)
        $driver = $parts[3].Trim()
        Write-Host "[OK]   GPU (nvidia-smi) : $gpuName | Used: $usedGb GB / $totalGb GB (Free: $freeGb GB) | Driver: $driver" -ForegroundColor Green
    } else {
        Write-Host "[OK]   GPU (nvidia-smi) : $gpuCsv" -ForegroundColor Green
    }
} else {
    Write-Host "[MISS] nvidia-smi not found on PATH" -ForegroundColor Red
}

$espeak = Get-Command espeak-ng -ErrorAction SilentlyContinue
if ($espeak) {
    Write-Host "[OK]   eSpeak NG : $($espeak.Source)" -ForegroundColor Green
} else {
    Write-Host "[MISS] eSpeak NG not found (required by VieNeu-TTS)." -ForegroundColor Yellow
    Write-Host "       Install via: winget install eSpeak-NG.eSpeak-NG" -ForegroundColor Gray
}

$ollamaCmd = Get-Command ollama -ErrorAction SilentlyContinue
if ($ollamaCmd) {
    $ver = ollama --version
    Write-Host "[OK]   Ollama CLI : $ver" -ForegroundColor Green
} else {
    Write-Host "[MISS] Ollama CLI not found." -ForegroundColor Yellow
    Write-Host "       Install via: winget install Ollama.Ollama" -ForegroundColor Gray
}

Write-Host "[INFO] Recommended Ollama env vars for RTX 2080 Ti (11GB):" -ForegroundColor Cyan
Write-Host "       OLLAMA_NUM_PARALLEL=$($env:OLLAMA_NUM_PARALLEL) (recommended: 1)" -ForegroundColor Gray
Write-Host "       OLLAMA_FLASH_ATTENTION=$($env:OLLAMA_FLASH_ATTENTION) (recommended: 1)" -ForegroundColor Gray
Write-Host "       OLLAMA_KV_CACHE_TYPE=$($env:OLLAMA_KV_CACHE_TYPE) (recommended: q8_0)" -ForegroundColor Gray
Write-Host "       Use .\scripts\start_ollama_rtx2080ti.ps1 to launch Ollama with these settings." -ForegroundColor Gray

try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 2
    $modelNames = ($resp.models | ForEach-Object { $_.name }) -join ", "
    if (-not $modelNames) { $modelNames = "(none pulled yet)" }
    Write-Host "[OK]   Ollama API : http://127.0.0.1:11434 | Models: $modelNames" -ForegroundColor Green
} catch {
    Write-Host "[WARN] Ollama API unreachable at http://127.0.0.1:11434" -ForegroundColor Yellow
    Write-Host "       Start Ollama via .\scripts\start_ollama_rtx2080ti.ps1 and run: ollama pull qwen3:8b" -ForegroundColor Gray
}
