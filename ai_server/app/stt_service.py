"""Speech-to-Text service backed by faster-whisper (with CUDA INT8 and mock support)."""

import io
import os
from pathlib import Path
import site
import subprocess
import sys
import threading
import time
from typing import Any
import wave

import numpy as np

from .config import AIServerConfig

_DLL_DIR_HANDLES: list[Any] = []
_CUDA_DLLS_CONFIGURED = False


def _configure_cuda_dlls_windows() -> None:
    """Register CUDA/cuDNN DLL folders on Windows, preferring torch/lib to avoid cuDNN mismatch."""
    global _CUDA_DLLS_CONFIGURED
    if _CUDA_DLLS_CONFIGURED or os.name != "nt":
        return
    _CUDA_DLLS_CONFIGURED = True

    roots: list[Path] = []
    for sp in site.getsitepackages():
        roots.append(Path(sp))
    roots.append(Path(sys.prefix) / "Lib" / "site-packages")

    torch_lib_dirs: list[Path] = []
    nvidia_bin_dirs: list[Path] = []
    has_torch_cudnn = False

    for root in roots:
        torch_lib = root / "torch" / "lib"
        if torch_lib.is_dir():
            torch_lib_dirs.append(torch_lib)
            if (torch_lib / "cudnn64_9.dll").is_file():
                has_torch_cudnn = True
        nvidia_dir = root / "nvidia"
        if nvidia_dir.exists():
            for bin_dir in nvidia_dir.glob("*/bin"):
                if not bin_dir.is_dir():
                    continue
                if has_torch_cudnn and bin_dir.parent.name.lower() == "cudnn":
                    continue
                nvidia_bin_dirs.append(bin_dir)

    if has_torch_cudnn:
        # Filter out nvidia/cudnn/bin even if discovered before torch/lib in an earlier root.
        nvidia_bin_dirs = [
            d for d in nvidia_bin_dirs if d.parent.name.lower() != "cudnn"
        ]

    dll_dirs = [*torch_lib_dirs, *nvidia_bin_dirs]
    current_path = os.environ.get("PATH", "")
    seen: set[str] = set()
    ordered_additions: list[str] = []
    for d in dll_dirs:
        resolved = str(d.resolve())
        if resolved in seen:
            continue
        seen.add(resolved)
        if resolved.lower() not in current_path.lower():
            ordered_additions.append(resolved)
        if hasattr(os, "add_dll_directory"):
            try:
                _DLL_DIR_HANDLES.append(os.add_dll_directory(resolved))
            except OSError:
                pass
    if ordered_additions:
        os.environ["PATH"] = f"{';'.join(ordered_additions)};{current_path}"

    if has_torch_cudnn:
        # Preload PyTorch's cuDNN symbols before CTranslate2 initializes its own DLLs.
        try:
            import torch

            if torch.cuda.is_available():
                x = torch.zeros(1, 1, 16, device="cuda")
                w = torch.zeros(1, 1, 3, device="cuda")
                _ = torch.nn.functional.conv1d(x, w).sum().item()
        except Exception:
            pass


def decode_audio_to_16k_float32(audio_bytes: bytes) -> np.ndarray:
    """Decode WAV or generic audio bytes into 16kHz mono float32 PCM for Whisper."""
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sample_rate = wf.getframerate()
            frames = wf.readframes(wf.getnframes())

        if sample_width == 2 and channels >= 1 and sample_rate > 0:
            pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
            if channels > 1:
                pcm = pcm.reshape(-1, channels).mean(axis=1)
            if sample_rate != 16000 and len(pcm) > 1:
                new_len = max(1, int(round(len(pcm) * (16000.0 / float(sample_rate)))))
                indices = np.linspace(0, len(pcm) - 1, new_len)
                pcm = np.interp(indices, np.arange(len(pcm)), pcm).astype(np.float32)
            return np.ascontiguousarray(pcm, dtype=np.float32)
    except Exception:
        pass

    proc = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            "pipe:0",
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            "16000",
            "pipe:1",
        ],
        input=audio_bytes,
        capture_output=True,
        shell=False,
        check=False,
    )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Audio decode failed: {detail or proc.returncode}")

    return np.ascontiguousarray(
        np.frombuffer(proc.stdout, dtype=np.float32), dtype=np.float32
    )


class STTService:
    """Lazy-loading Whisper transcription wrapper."""

    _MODEL_ALIAS_MAP = {
        "PhoWhisper-medium": "vinai/PhoWhisper-medium",
    }

    def __init__(self, config: AIServerConfig) -> None:
        self._config = config
        self._model: Any = None
        self._active_model_name = config.stt_model
        self._active_device = config.stt_device
        self._lock = threading.Lock()

    @property
    def is_loaded(self) -> bool:
        """Return whether the Whisper model is currently loaded in memory."""
        return self._model is not None

    @property
    def active_model(self) -> str:
        """Return currently configured STT model name."""
        return self._active_model_name

    def _ensure_model(self, model_name: str | None = None, force_cpu: bool = False) -> Any:
        raw_target = model_name or self._config.stt_model
        target = self._MODEL_ALIAS_MAP.get(raw_target, raw_target)
        with self._lock:
            if (
                self._model is not None
                and self._active_model_name == raw_target
                and (not force_cpu or self._active_device == "cpu")
            ):
                return self._model

            _configure_cuda_dlls_windows()
            from faster_whisper import WhisperModel

            if not force_cpu:
                try:
                    self._model = WhisperModel(
                        target,
                        device=self._config.stt_device,
                        compute_type=self._config.stt_compute_type,
                    )
                    self._active_device = self._config.stt_device
                    self._active_model_name = raw_target
                    return self._model
                except Exception:
                    pass

            self._model = WhisperModel(target, device="cpu", compute_type="int8")
            self._active_device = "cpu"
            self._active_model_name = raw_target
            return self._model

    def _run_transcribe(
        self,
        model: Any,
        audio_array: np.ndarray,
        initial_prompt: str,
        language: str,
    ) -> tuple[str, str]:
        segments, info = model.transcribe(
            audio_array,
            language=language or None,
            initial_prompt=initial_prompt or None,
            vad_filter=True,
            beam_size=1,
        )
        text = " ".join(seg.text.strip() for seg in segments if seg.text).strip()
        detected_lang = getattr(info, "language", language) or language
        return text, detected_lang

    def transcribe(
        self,
        audio_bytes: bytes,
        initial_prompt: str = "",
        language: str = "vi",
        model_name: str | None = None,
    ) -> dict[str, Any]:
        """Transcribe WAV audio bytes into text with latency telemetry."""
        started = time.perf_counter()

        if self._config.mock_mode:
            elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
            return {
                "text": "này duy test hệ thống giọng nói local",
                "language": language,
                "duration_ms": elapsed_ms,
                "device": "mock",
            }

        audio_array = decode_audio_to_16k_float32(audio_bytes)
        model = self._ensure_model(model_name)

        try:
            text, detected_lang = self._run_transcribe(
                model, audio_array, initial_prompt, language
            )
        except RuntimeError as exc:
            err_lower = str(exc).lower()
            if self._active_device == "cuda" and (
                "cublas" in err_lower or "cudnn" in err_lower or "cuda" in err_lower
            ):
                print(
                    f"[STT] CUDA runtime failed ({exc}); falling back to CPU int8.",
                    file=sys.stderr,
                    flush=True,
                )
                model = self._ensure_model(model_name, force_cpu=True)
                text, detected_lang = self._run_transcribe(
                    model, audio_array, initial_prompt, language
                )
            else:
                raise

        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        return {
            "text": text,
            "language": detected_lang,
            "duration_ms": elapsed_ms,
            "device": self._active_device,
        }
