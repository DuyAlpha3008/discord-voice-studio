"""FastAPI server exposing local STT, Voice-Cloned TTS, and GPU telemetry."""

import asyncio
from pathlib import Path
import subprocess
import tempfile
import threading
import time
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .audio_prep import normalize_voice_sample, validate_voice_name
from .config import load_config
from .rvc_service import RVCService, RVCUnavailableError
from .stt_service import STTService
from .tts_service import TTSService, TTSUnavailableError


class TTSRequest(BaseModel):
    """Payload for synthesizing speech."""

    text: str = Field(..., min_length=1, max_length=2000)
    voice_name: str = Field(default="my_voice")
    speed: float = Field(default=1.0, ge=0.6, le=1.6)
    tts_device: str | None = Field(default=None)
    rvc_enabled: bool = Field(default=False)
    rvc_model: str = Field(default="")
    rvc_pitch: int = Field(default=0, ge=-12, le=12)
    rvc_index_rate: float = Field(default=0.75, ge=0.0, le=1.0)
    rvc_protect: float = Field(default=0.33, ge=0.0, le=0.5)


_GPU_CACHE_LOCK = threading.Lock()
_GPU_CACHE_TS = 0.0
_GPU_CACHE_VAL: dict[str, Any] | None = None


def query_gpu_stats(ttl_sec: float = 3.0) -> dict[str, Any]:
    """Query GPU name and VRAM usage via nvidia-smi with a short TTL cache."""
    global _GPU_CACHE_TS, _GPU_CACHE_VAL
    now = time.monotonic()
    with _GPU_CACHE_LOCK:
        if _GPU_CACHE_VAL is not None and (now - _GPU_CACHE_TS) < ttl_sec:
            return dict(_GPU_CACHE_VAL)

    result = {"gpu_name": None, "vram_used_gb": None, "vram_total_gb": None}
    try:
        proc = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.used,memory.total",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            shell=False,
            timeout=2,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            first_line = proc.stdout.strip().splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            if len(parts) >= 3:
                used_mb = float(parts[1])
                total_mb = float(parts[2])
                result = {
                    "gpu_name": parts[0],
                    "vram_used_gb": round(used_mb / 1024.0, 2),
                    "vram_total_gb": round(total_mb / 1024.0, 2),
                }
    except Exception:
        pass

    with _GPU_CACHE_LOCK:
        _GPU_CACHE_TS = time.monotonic()
        _GPU_CACHE_VAL = dict(result)
    return result


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    config = load_config()
    stt = STTService(config)
    tts = TTSService(config)
    rvc = RVCService(config)

    app = FastAPI(title="Discord Personal Voice AI Server", version="1.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3001",
            "http://127.0.0.1:3001",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health() -> dict[str, Any]:
        gpu = query_gpu_stats()
        return {
            "ok": True,
            "mock_mode": config.mock_mode,
            "stt_loaded": stt.is_loaded,
            "stt_model": stt.active_model,
            "tts_loaded": tts.is_loaded,
            "tts_device": tts.active_device,
            "voices": tts.list_voices(),
            "rvc_worker": rvc.check_worker_health(),
            **gpu,
        }

    @app.post("/stt")
    async def transcribe_audio(
        audio: UploadFile = File(...),
        initial_prompt: str = Form(default=""),
        language: str = Form(default="vi"),
        model: str | None = Form(default=None),
    ) -> dict[str, Any]:
        raw = await audio.read()
        if not raw:
            raise HTTPException(status_code=400, detail="Empty audio payload")
        try:
            return await asyncio.to_thread(
                stt.transcribe,
                audio_bytes=raw,
                initial_prompt=initial_prompt,
                language=language,
                model_name=model,
            )
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"STT failed: {exc}") from exc

    @app.get("/voices")
    def get_voices() -> dict[str, Any]:
        return {"voices": tts.list_voices()}

    @app.post("/voices/register")
    async def register_voice(
        name: str = Form(...),
        audio: UploadFile = File(...),
        max_duration_sec: float = Form(default=8.0),
    ) -> dict[str, Any]:
        try:
            safe_name = validate_voice_name(name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        raw = await audio.read()
        if not raw:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty")

        suffix = Path(audio.filename or "sample.webm").suffix or ".webm"
        temp_in: Path | None = None
        output_wav = (config.voices_dir / f"{safe_name}.wav").resolve()
        if output_wav.parent != config.voices_dir:
            raise HTTPException(status_code=400, detail="Invalid voice output path")

        try:
            with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
                tmp.write(raw)
                temp_in = Path(tmp.name)

            bounded_duration = max(2.0, min(15.0, float(max_duration_sec)))
            duration_sec = normalize_voice_sample(
                input_path=temp_in,
                output_path=output_wav,
                max_duration_sec=bounded_duration,
            )
            return {
                "ok": True,
                "name": safe_name,
                "filename": output_wav.name,
                "duration_sec": duration_sec,
            }
        except RuntimeError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        finally:
            if temp_in and temp_in.exists():
                temp_in.unlink(missing_ok=True)

    @app.delete("/voices/{name}")
    def remove_voice(name: str) -> dict[str, Any]:
        try:
            safe_name = validate_voice_name(name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if not tts.delete_voice(safe_name):
            raise HTTPException(status_code=404, detail=f"Voice '{safe_name}' not found")
        return {"ok": True, "deleted": safe_name}

    @app.get("/rvc/models")
    def get_rvc_models() -> dict[str, Any]:
        return {
            "models": rvc.list_models(),
            "worker": rvc.check_worker_health(),
        }

    @app.post("/rvc/models/upload")
    async def upload_rvc_model(
        name: str = Form(...),
        pth_file: UploadFile = File(...),
        index_file: UploadFile | None = File(default=None),
    ) -> dict[str, Any]:
        try:
            pth_bytes = await pth_file.read()
            index_bytes = await index_file.read() if index_file else None
            return rvc.save_model(
                name=name,
                pth_filename=pth_file.filename or "",
                pth_bytes=pth_bytes,
                index_filename=index_file.filename if index_file else None,
                index_bytes=index_bytes,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/rvc/models/{name}")
    def remove_rvc_model(name: str) -> dict[str, Any]:
        try:
            safe_name = validate_voice_name(name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if not rvc.delete_model(safe_name):
            raise HTTPException(status_code=404, detail=f"RVC model '{safe_name}' not found")
        return {"ok": True, "deleted": safe_name}

    @app.post("/tts/stream")
    def synthesize_speech(req: TTSRequest) -> Response:
        try:
            wav_bytes = tts.synthesize_wav(
                text=req.text,
                voice_name=req.voice_name,
                speed=req.speed,
                tts_device=req.tts_device,
            )
            if req.rvc_enabled and req.rvc_model.strip():
                wav_bytes = rvc.convert_wav(
                    wav_bytes=wav_bytes,
                    model_name=req.rvc_model,
                    pitch=req.rvc_pitch,
                    index_rate=req.rvc_index_rate,
                    protect=req.rvc_protect,
                )
            return Response(content=wav_bytes, media_type="audio/wav")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except (TTSUnavailableError, RVCUnavailableError) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"TTS failed: {exc}") from exc

    return app


app = create_app()
