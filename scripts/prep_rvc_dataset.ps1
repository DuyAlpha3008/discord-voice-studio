param(
    [Parameter(Mandatory = $true)]
    [string]$InputDir,

    [string]$OutputDir = "h:\Discord Voice\rvc_dataset\duy",

    [int]$SegmentSec = 10
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $InputDir)) {
    Write-Error "Input folder not found: $InputDir"
    exit 1
}

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

$extensions = @("*.wav", "*.mp3", "*.m4a", "*.ogg", "*.flac", "*.mp4", "*.mkv", "*.webm")
$files = Get-ChildItem -Path $InputDir -Include $extensions -Recurse -File

if (-not $files -or $files.Count -eq 0) {
    Write-Error "No audio/video files found inside $InputDir"
    exit 1
}

Write-Host "Preparing RVC v2 training dataset from $($files.Count) file(s)..." -ForegroundColor Cyan

$idx = 1
foreach ($file in $files) {
    $pattern = Join-Path $OutputDir ("clip_{0:D3}_%03d.wav" -f $idx)
    Write-Host "  Processing $($file.Name) -> $pattern"
    & ffmpeg -y -i $file.FullName -ac 1 -ar 48000 -c:a pcm_s16le -af "highpass=f=60" -f segment -segment_time $SegmentSec $pattern
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Failed on $($file.Name), skipping..."
    }
    $idx += 1
}

$totalClips = (Get-ChildItem -Path $OutputDir -Filter "*.wav" -File).Count
Write-Host "Done! Created $totalClips clean 48kHz WAV clips in: $OutputDir" -ForegroundColor Green
Write-Host "Next: Open Applio (tools\Applio\run-applio.bat), select folder '$OutputDir', F0: rmvpe, epochs: 250-300." -ForegroundColor Yellow
