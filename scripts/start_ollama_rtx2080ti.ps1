$ErrorActionPreference = "Stop"

Write-Host "Starting Ollama with RTX 2080 Ti (11GB) VRAM-safe configuration..." -ForegroundColor Cyan

$env:OLLAMA_NUM_PARALLEL = "1"
$env:OLLAMA_FLASH_ATTENTION = "1"
$env:OLLAMA_KV_CACHE_TYPE = "q8_0"

Write-Host "  OLLAMA_NUM_PARALLEL    = $env:OLLAMA_NUM_PARALLEL"
Write-Host "  OLLAMA_FLASH_ATTENTION = $env:OLLAMA_FLASH_ATTENTION"
Write-Host "  OLLAMA_KV_CACHE_TYPE   = $env:OLLAMA_KV_CACHE_TYPE"

$ollamaCmd = Get-Command ollama -ErrorAction SilentlyContinue
if (-not $ollamaCmd) {
    Write-Error "Ollama CLI not found on PATH. Install via: winget install Ollama.Ollama"
    exit 1
}

& ollama serve
