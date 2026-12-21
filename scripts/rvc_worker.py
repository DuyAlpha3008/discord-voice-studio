"""Persistent RVC v2 FastAPI worker powered by Applio (runs on port 8001)."""

import os
from pathlib import Path
import sys
import tempfile
import threading
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Response, UploadFile
import uvicorn

REPO_ROOT = Path(__file__).resolve().parent.parent
APPLIO_DIR = Path(os.getenv("APPLIO_DIR", str(REPO_ROOT / "tools" / "Applio"))).resolve()
if str(APPLIO_DIR) not in sys.path:
    sys.path.insert(0, str(APPLIO_DIR))

app = FastAPI(title="Duy Voice - Applio RVC v2 Worker", version="1.0.0")
_converter: Any = None
_lock = threading.Lock()


def _get_converter() -> Any:
    global _converter
    if _converter is None:
        from rvc.infer.infer import VoiceConverter

        _converter = VoiceConverter()
    return _converter


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "applio_dir": str(APPLIO_DIR),
        "converter_loaded": _converter is not None,
    }


@app.post("/convert")
async def convert_audio(
    audio: UploadFile = File(...),
    pth_path: str = Form(...),
    index_path: str = Form(default=""),
    pitch: int = Form(default=0),
    index_rate: float = Form(default=0.75),
    protect: float = Form(default=0.33),
    f0_method: str = Form(default="rmvpe"),
) -> Response:
    pth_file = Path(pth_path)
    if not pth_file.is_file():
        raise HTTPException(status_code=404, detail=f"Model not found: {pth_path}")

    raw = await audio.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio payload")

    in_path: Path | None = None
    out_path: Path | None = None

    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_in:
            tmp_in.write(raw)
            in_path = Path(tmp_in.name)

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_out:
            out_path = Path(tmp_out.name)

        with _lock:
            converter = _get_converter()
            converter.convert_audio(
                audio_input_path=str(in_path),
                audio_output_path=str(out_path),
                model_path=str(pth_file),
                index_path=index_path if index_path and Path(index_path).is_file() else "",
                pitch=int(pitch),
                f0_method=f0_method,
                index_rate=float(index_rate),
                volume_envelope=1.0,
                protect=float(protect),
                hop_length=128,
                split_audio=False,
                f0_autotune=False,
                filter_radius=3,
                embedder_model="contentvec",
                clean_audio=False,
                export_format="WAV",
            )

        return Response(content=out_path.read_bytes(), media_type="audio/wav")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"RVC worker error: {exc}") from exc
    finally:
        if in_path and in_path.exists():
            in_path.unlink(missing_ok=True)
        if out_path and out_path.exists():
            out_path.unlink(missing_ok=True)


if __name__ == "__main__":
    os.chdir(str(APPLIO_DIR))
    uvicorn.run(app, host="127.0.0.1", port=8001)
