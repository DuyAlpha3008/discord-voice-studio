"""RVC v2 model registry and persistent Applio worker client."""

from pathlib import Path
import shutil
from typing import Any

import httpx

from .audio_prep import validate_voice_name
from .config import AIServerConfig


class RVCUnavailableError(RuntimeError):
    """Raised when RVC worker is offline or requested RVC model is missing."""


class RVCService:
    """Manages uploaded RVC v2 (.pth + .index) models and voice conversion calls."""

    def __init__(self, config: AIServerConfig) -> None:
        self._config = config
        self._repo_root = Path(__file__).resolve().parent.parent.parent

    def _model_dir(self, name: str) -> Path:
        safe_name = validate_voice_name(name)
        target = (self._config.rvc_models_dir / safe_name).resolve()
        if target.parent != self._config.rvc_models_dir:
            raise ValueError("Invalid RVC model path")
        return target

    def list_models(self) -> list[dict[str, Any]]:
        """List stored RVC models containing a .pth weight file."""
        models: list[dict[str, Any]] = []
        if not self._config.rvc_models_dir.exists():
            return models

        for sub in sorted(self._config.rvc_models_dir.iterdir()):
            if not sub.is_dir():
                continue
            pth_files = sorted(sub.glob("*.pth"))
            if not pth_files:
                continue
            pth_file = pth_files[0]
            index_files = sorted(sub.glob("*.index"))
            index_file = index_files[0] if index_files else None
            models.append(
                {
                    "name": sub.name,
                    "pth_path": str(pth_file),
                    "index_path": str(index_file) if index_file else "",
                    "has_index": index_file is not None,
                    "size_mb": round(pth_file.stat().st_size / (1024 * 1024), 2),
                }
            )
        return models

    def save_model(
        self,
        name: str,
        pth_filename: str,
        pth_bytes: bytes,
        index_filename: str | None = None,
        index_bytes: bytes | None = None,
    ) -> dict[str, Any]:
        """Validate and store .pth and optional .index files under rvc_models/<name>/."""
        safe_name = validate_voice_name(name)
        if not pth_filename.lower().endswith(".pth"):
            raise ValueError("Weight file must have .pth extension")
        if not pth_bytes:
            raise ValueError("Weight .pth file is empty")

        if index_bytes is not None and index_filename:
            if not index_filename.lower().endswith(".index"):
                raise ValueError("Index file must have .index extension")

        target_dir = self._model_dir(safe_name)
        target_dir.mkdir(parents=True, exist_ok=True)

        for old in target_dir.glob("*"):
            if old.is_file():
                old.unlink()

        pth_dest = target_dir / f"{safe_name}.pth"
        pth_dest.write_bytes(pth_bytes)

        index_dest: Path | None = None
        if index_bytes:
            index_dest = target_dir / f"{safe_name}.index"
            index_dest.write_bytes(index_bytes)

        return {
            "ok": True,
            "name": safe_name,
            "pth_path": str(pth_dest),
            "index_path": str(index_dest) if index_dest else "",
            "has_index": index_dest is not None,
            "size_mb": round(len(pth_bytes) / (1024 * 1024), 2),
        }

    def delete_model(self, name: str) -> bool:
        """Delete an RVC model directory."""
        target_dir = self._model_dir(name)
        if not target_dir.exists():
            return False
        shutil.rmtree(target_dir)
        return True

    def check_worker_health(self) -> dict[str, Any]:
        """Check whether Applio is installed and the persistent RVC worker is online."""
        applio_dir = self._repo_root / "tools" / "Applio"
        applio_installed = (
            (applio_dir / "env" / "python.exe").exists()
            or (applio_dir / ".venv" / "Scripts" / "python.exe").exists()
        )
        if self._config.mock_mode:
            return {
                "online": True,
                "applio_installed": True,
                "mock": True,
                "url": self._config.rvc_worker_url,
            }

        try:
            resp = httpx.get(f"{self._config.rvc_worker_url}/health", timeout=1.5)
            if resp.status_code == 200:
                payload = resp.json()
                return {
                    "online": True,
                    "applio_installed": True,
                    "url": self._config.rvc_worker_url,
                    **payload,
                }
        except Exception:
            pass

        return {
            "online": False,
            "applio_installed": applio_installed,
            "url": self._config.rvc_worker_url,
        }

    def convert_wav(
        self,
        wav_bytes: bytes,
        model_name: str,
        pitch: int = 0,
        index_rate: float = 0.75,
        protect: float = 0.33,
    ) -> bytes:
        """Convert synthesized WAV audio into the target RVC v2 voice timbre."""
        safe_name = validate_voice_name(model_name)
        if self._config.mock_mode:
            return wav_bytes

        target_dir = self._model_dir(safe_name)
        pth_files = sorted(target_dir.glob("*.pth")) if target_dir.exists() else []
        if not pth_files:
            raise RVCUnavailableError(
                f"RVC model '{safe_name}' not found. Upload .pth/.index in Voice Studio."
            )

        pth_path = pth_files[0]
        index_files = sorted(target_dir.glob("*.index"))
        index_path = str(index_files[0]) if index_files else ""

        try:
            resp = httpx.post(
                f"{self._config.rvc_worker_url}/convert",
                data={
                    "pth_path": str(pth_path),
                    "index_path": index_path,
                    "pitch": str(int(pitch)),
                    "index_rate": str(float(index_rate)),
                    "protect": str(float(protect)),
                    "f0_method": "rmvpe",
                },
                files={"audio": ("tts.wav", wav_bytes, "audio/wav")},
                timeout=30.0,
            )
        except httpx.HTTPError as exc:
            raise RVCUnavailableError(
                "RVC worker (port 8001) is offline. Run scripts/install_applio_rvc.ps1 and restart start_studio.bat."
            ) from exc

        if resp.status_code != 200:
            detail = resp.text.strip() or f"HTTP {resp.status_code}"
            raise RVCUnavailableError(f"RVC conversion failed: {detail}")

        return resp.content
