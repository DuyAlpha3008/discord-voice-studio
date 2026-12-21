"""Voice-Cloned Text-to-Speech service powered by VieNeu-TTS."""

import inspect
import io
import math
import os
from pathlib import Path
import struct
import sys
import threading
import wave
from typing import Any

from .audio_prep import get_wav_duration_sec, validate_voice_name
from .config import AIServerConfig


def generate_tone_wav(duration_sec: float = 0.25, sample_rate: int = 24000) -> bytes:
    """Create a valid 16-bit mono PCM WAV buffer for mock mode verification."""
    total_samples = max(1, int(sample_rate * duration_sec))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(total_samples):
            val = int(4000 * math.sin(2.0 * math.pi * 440.0 * i / sample_rate))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _configure_espeak_windows() -> None:
    """Ensure eSpeak NG DLL and PATH are discoverable on Windows."""
    if os.name != "nt":
        return
    candidates = [
        Path(r"C:\Program Files\eSpeak NG"),
        Path(r"C:\Program Files (x86)\eSpeak NG"),
    ]
    for root in candidates:
        if root.exists():
            current_path = os.environ.get("PATH", "")
            root_str = str(root)
            if root_str.lower() not in current_path.lower():
                os.environ["PATH"] = f"{root_str};{current_path}"
            dll = root / "libespeak-ng.dll"
            if dll.exists() and not os.environ.get("PHONEMIZER_ESPEAK_LIBRARY"):
                os.environ["PHONEMIZER_ESPEAK_LIBRARY"] = str(dll)
            break


class TTSUnavailableError(RuntimeError):
    """Raised when VieNeu-TTS or eSpeak NG is missing on the host."""


class TTSService:
    """Manages reference voice profiles and synthesizes cloned speech WAV audio."""

    def __init__(self, config: AIServerConfig) -> None:
        self._config = config
        self._engine: Any = None
        self._active_device = config.tts_device
        self._lock = threading.Lock()

    @property
    def is_loaded(self) -> bool:
        """Return whether the VieNeu-TTS model has been initialized."""
        return self._engine is not None

    @property
    def active_device(self) -> str:
        """Return active TTS execution device ('cpu' or 'cuda')."""
        return self._active_device

    def list_voices(self) -> list[dict[str, Any]]:
        """List saved reference voice WAV files."""
        voices: list[dict[str, Any]] = []
        for wav_file in sorted(self._config.voices_dir.glob("*.wav")):
            try:
                duration_sec = get_wav_duration_sec(wav_file)
            except Exception:
                duration_sec = 0.0
            voices.append(
                {
                    "name": wav_file.stem,
                    "filename": wav_file.name,
                    "duration_sec": duration_sec,
                    "size_bytes": wav_file.stat().st_size,
                }
            )
        return voices

    def resolve_voice_path(self, voice_name: str) -> Path | None:
        """Return WAV path for a registered voice name, or None if missing."""
        safe_name = validate_voice_name(voice_name)
        candidate = (self._config.voices_dir / f"{safe_name}.wav").resolve()
        if candidate.parent != self._config.voices_dir:
            raise ValueError("Invalid voice path")
        return candidate if candidate.exists() else None

    def delete_voice(self, voice_name: str) -> bool:
        """Delete a stored voice profile WAV file."""
        target = self.resolve_voice_path(voice_name)
        if target is None:
            return False
        target.unlink()
        return True

    def _ensure_engine(self, device: str | None = None) -> Any:
        desired = device or self._config.tts_device
        with self._lock:
            if self._engine is not None and self._active_device == desired:
                return self._engine
            _configure_espeak_windows()
            try:
                from vieneu import Vieneu
            except ImportError as exc:
                print(f"[TTS] Import failed: {exc}", file=sys.stderr, flush=True)
                raise TTSUnavailableError(
                    "VieNeu-TTS is not installed. Run scripts/setup_local_ai.ps1 and install eSpeak NG."
                ) from exc

            try:
                backend = "onnx" if desired == "cpu" else "pytorch"
                self._engine = Vieneu(
                    mode="v3turbo",
                    device=desired,
                    backend=backend,
                )
            except TypeError:
                self._engine = Vieneu()
            except Exception as exc:
                print(f"[TTS] Init failed: {exc}", file=sys.stderr, flush=True)
                raise TTSUnavailableError(
                    f"Failed to initialize VieNeu-TTS ({exc}). Verify eSpeak NG is installed."
                ) from exc

            self._active_device = desired
            return self._engine

    def synthesize_wav(
        self,
        text: str,
        voice_name: str = "my_voice",
        speed: float = 1.0,
        tts_device: str | None = None,
    ) -> bytes:
        """Synthesize text into WAV bytes using the requested voice sample."""
        cleaned = text.strip()
        if not cleaned:
            raise ValueError("Text cannot be empty")

        if self._config.mock_mode:
            return generate_tone_wav()

        engine = self._ensure_engine(tts_device)
        ref_path = self.resolve_voice_path(voice_name)

        infer_params = inspect.signature(engine.infer).parameters
        kwargs: dict[str, Any] = {"text": cleaned}
        if ref_path is not None:
            kwargs["ref_audio"] = str(ref_path)
            if "denoise" in infer_params:
                kwargs["denoise"] = True
            if "use_ref_codes" in infer_params:
                kwargs["use_ref_codes"] = True
            if "temperature" in infer_params:
                kwargs["temperature"] = 0.55
            if "top_p" in infer_params:
                kwargs["top_p"] = 0.9
            if "ref_text" in infer_params:
                txt_path = ref_path.with_suffix(".txt")
                if txt_path.exists():
                    kwargs["ref_text"] = txt_path.read_text(encoding="utf-8").strip()

        with self._lock:
            audio = engine.infer(**kwargs)

        return self._audio_to_wav_bytes(engine, audio, speed)

    @staticmethod
    def _audio_to_wav_bytes(engine: Any, audio: Any, speed: float) -> bytes:
        import numpy as np

        sample_rate = getattr(engine, "sample_rate", 24000) or 24000
        arr = np.asarray(audio, dtype=np.float32).squeeze()
        if arr.ndim > 1:
            arr = arr.mean(axis=0)

        if abs(speed - 1.0) > 0.05 and len(arr) > 10:
            new_len = max(1, int(len(arr) / max(0.5, min(2.0, speed))))
            indices = np.linspace(0, len(arr) - 1, new_len)
            arr = np.interp(indices, np.arange(len(arr)), arr).astype(np.float32)

        arr = np.clip(arr, -1.0, 1.0)
        pcm = (arr * 32767.0).astype(np.int16).tobytes()

        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(int(sample_rate))
            wf.writeframes(pcm)
        return buf.getvalue()
