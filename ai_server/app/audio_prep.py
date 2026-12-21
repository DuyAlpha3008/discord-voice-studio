"""Audio normalization and validation helpers using FFmpeg."""

from pathlib import Path
import re
import subprocess
import wave

VOICE_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,40}$")
# Keep vocal harmonics intact and trim leading dead air/clicks before sampling.
FILTER_CHAIN = "highpass=f=60,silenceremove=start_periods=1:start_duration=0.05:start_threshold=-35dB"


def validate_voice_name(name: str) -> str:
    """Validate voice profile name to prevent path traversal and invalid filenames."""
    cleaned = name.strip()
    if not VOICE_NAME_PATTERN.fullmatch(cleaned):
        raise ValueError(
            "Voice name must be 1-40 characters of letters, numbers, '-' or '_'."
        )
    return cleaned


def get_wav_duration_sec(wav_path: Path) -> float:
    """Return WAV duration in seconds."""
    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
        if rate <= 0:
            return 0.0
        return round(frames / float(rate), 3)


def normalize_voice_sample(
    input_path: Path,
    output_path: Path,
    max_duration_sec: float = 8.0,
) -> float:
    """Convert uploaded audio into a clean 48kHz mono 16-bit PCM WAV sample."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(input_path),
        "-t",
        str(max_duration_sec),
        "-ac",
        "1",
        "-ar",
        "48000",
        "-c:a",
        "pcm_s16le",
        "-af",
        FILTER_CHAIN,
        str(output_path),
    ]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        shell=False,
        check=False,
    )
    if proc.returncode != 0:
        detail = proc.stderr.strip() or f"ffmpeg exited with code {proc.returncode}"
        raise RuntimeError(f"Audio normalization failed: {detail}")

    return get_wav_duration_sec(output_path)
