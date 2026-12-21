param(
    [Parameter(Mandatory = $true)]
    [string]$InputPath,

    [string]$OutputPath = "ai_server/voices/my_voice.wav",

    [double]$StartSec = 0,

    [double]$DurationSec = 7
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $InputPath)) {
    Write-Error "Input audio file not found: $InputPath"
    exit 1
}

$outDir = Split-Path -Parent $OutputPath
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

$filter = "highpass=f=60"

Write-Host "Normalizing voice sample..." -ForegroundColor Cyan
Write-Host "  Input : $InputPath"
Write-Host "  Output: $OutputPath (48kHz mono PCM, max ${DurationSec}s)"

& ffmpeg -y -ss $StartSec -t $DurationSec -i $InputPath -ac 1 -ar 48000 -c:a pcm_s16le -af $filter $OutputPath
if ($LASTEXITCODE -ne 0) {
    Write-Error "FFmpeg failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}

Write-Host "Done! Saved clean reference sample to $OutputPath" -ForegroundColor Green
