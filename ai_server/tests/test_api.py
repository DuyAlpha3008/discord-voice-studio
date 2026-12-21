"""Automated tests for the local AI server endpoints (mocked inference + real FFmpeg)."""

from pathlib import Path
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.stt_service import decode_audio_to_16k_float32
from app.tts_service import generate_tone_wav


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("AI_SERVER_MOCK_MODE", "1")
    monkeypatch.setenv("VOICES_DIR", str(tmp_path / "voices"))
    monkeypatch.setenv("RVC_MODELS_DIR", str(tmp_path / "rvc_models"))
    app = create_app()
    return TestClient(app)


def test_health_endpoint(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert data["mock_mode"] is True
    assert isinstance(data["voices"], list)


def test_stt_endpoint(client: TestClient) -> None:
    sample = generate_tone_wav(duration_sec=0.3)
    resp = client.post(
        "/stt",
        data={"initial_prompt": "này duy, Docker", "language": "vi"},
        files={"audio": ("utterance.wav", sample, "audio/wav")},
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert "này duy" in payload["text"]
    assert payload["language"] == "vi"


def test_voice_register_list_delete_and_traversal_block(client: TestClient) -> None:
    bad_resp = client.post(
        "/voices/register",
        data={"name": "../evil"},
        files={"audio": ("sample.wav", generate_tone_wav(0.5), "audio/wav")},
    )
    assert bad_resp.status_code == 400

    good_resp = client.post(
        "/voices/register",
        data={"name": "duy_test", "max_duration_sec": "5"},
        files={"audio": ("sample.wav", generate_tone_wav(1.0), "audio/wav")},
    )
    assert good_resp.status_code == 200
    reg_data = good_resp.json()
    assert reg_data["ok"] is True
    assert reg_data["name"] == "duy_test"
    assert reg_data["duration_sec"] > 0.5

    list_resp = client.get("/voices")
    assert list_resp.status_code == 200
    names = [v["name"] for v in list_resp.json()["voices"]]
    assert "duy_test" in names

    del_resp = client.delete("/voices/duy_test")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] == "duy_test"


def test_tts_stream_returns_valid_wav(client: TestClient) -> None:
    resp = client.post(
        "/tts/stream",
        json={"text": "Xin chào, đây là giọng clone test.", "voice_name": "my_voice"},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("audio/wav")
    body = resp.content
    assert body[:4] == b"RIFF"
    assert body[8:12] == b"WAVE"
    assert len(body) > 44


def test_decode_audio_to_16k_float32() -> None:
    wav_16k = generate_tone_wav(duration_sec=0.5, sample_rate=16000)
    arr_16k = decode_audio_to_16k_float32(wav_16k)
    assert arr_16k.dtype == np.float32
    assert arr_16k.ndim == 1
    assert len(arr_16k) == 8000
    assert float(np.max(np.abs(arr_16k))) <= 1.0

    wav_24k = generate_tone_wav(duration_sec=0.5, sample_rate=24000)
    arr_resampled = decode_audio_to_16k_float32(wav_24k)
    assert arr_resampled.dtype == np.float32
    assert arr_resampled.ndim == 1
    assert abs(len(arr_resampled) - 8000) <= 2


def test_rvc_upload_list_delete_and_security(client: TestClient) -> None:
    bad_ext = client.post(
        "/rvc/models/upload",
        data={"name": "duy_rvc"},
        files={"pth_file": ("payload.exe", b"not-a-model", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    bad_name = client.post(
        "/rvc/models/upload",
        data={"name": "../evil"},
        files={"pth_file": ("duy.pth", b"fake-pth", "application/octet-stream")},
    )
    assert bad_name.status_code == 400

    good = client.post(
        "/rvc/models/upload",
        data={"name": "duy_rvc"},
        files={
            "pth_file": ("duy.pth", b"fake-pth-bytes", "application/octet-stream"),
            "index_file": ("duy.index", b"fake-index-bytes", "application/octet-stream"),
        },
    )
    assert good.status_code == 200
    assert good.json()["has_index"] is True

    listing = client.get("/rvc/models")
    assert listing.status_code == 200
    assert [m["name"] for m in listing.json()["models"]] == ["duy_rvc"]

    tts_rvc = client.post(
        "/tts/stream",
        json={
            "text": "Test RVC mock pipeline",
            "voice_name": "my_voice",
            "rvc_enabled": True,
            "rvc_model": "duy_rvc",
            "rvc_pitch": 0,
            "rvc_index_rate": 0.75,
            "rvc_protect": 0.33,
        },
    )
    assert tts_rvc.status_code == 200
    assert tts_rvc.content[:4] == b"RIFF"

    deleted = client.delete("/rvc/models/duy_rvc")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] == "duy_rvc"
