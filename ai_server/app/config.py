"""Configuration for the local STT and Voice-Cloned TTS FastAPI server."""

from dataclasses import dataclass
import os
from pathlib import Path


@dataclass(frozen=True)
class AIServerConfig:
    """Runtime settings loaded from environment variables."""

    stt_model: str
    stt_device: str
    stt_compute_type: str
    tts_device: str
    voices_dir: Path
    rvc_models_dir: Path
    rvc_worker_url: str
    mock_mode: bool


def load_config() -> AIServerConfig:
    """Build AIServerConfig from environment variables with safe defaults."""
    base_dir = Path(__file__).resolve().parent.parent
    voices_dir = Path(os.getenv("VOICES_DIR", str(base_dir / "voices"))).resolve()
    voices_dir.mkdir(parents=True, exist_ok=True)
    rvc_models_dir = Path(
        os.getenv("RVC_MODELS_DIR", str(base_dir / "rvc_models"))
    ).resolve()
    rvc_models_dir.mkdir(parents=True, exist_ok=True)

    return AIServerConfig(
        stt_model=os.getenv("STT_MODEL", "large-v3-turbo"),
        stt_device=os.getenv("STT_DEVICE", "cuda"),
        stt_compute_type=os.getenv("STT_COMPUTE_TYPE", "int8_float16"),
        tts_device=os.getenv("TTS_DEVICE", "cpu"),
        voices_dir=voices_dir,
        rvc_models_dir=rvc_models_dir,
        rvc_worker_url=os.getenv("RVC_WORKER_URL", "http://127.0.0.1:8001").rstrip("/"),
        mock_mode=os.getenv("AI_SERVER_MOCK_MODE", "0") == "1",
    )
