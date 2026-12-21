import React, { useEffect, useRef, useState } from "react";
import { AudioWaveform, Mic, Play, Square, Trash2, Upload, Volume2 } from "lucide-react";
import { BotSettings, RvcModelInfo, RvcWorkerStatus, VoiceProfile } from "../types";

interface Props {
  settings: BotSettings | null;
  voices: VoiceProfile[];
  rvcModels: RvcModelInfo[];
  rvcWorker: RvcWorkerStatus;
  voiceConnected: boolean;
  onRefresh: () => Promise<void>;
  onPatchSettings: (patch: Partial<BotSettings>) => Promise<BotSettings>;
}

export const VoiceStudioTab: React.FC<Props> = ({
  settings,
  voices,
  rvcModels,
  rvcWorker,
  voiceConnected,
  onRefresh,
  onPatchSettings,
}) => {
  const [voiceName, setVoiceName] = useState("my_voice");
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [testText, setTestText] = useState(
    "Xin chào anh em, đây là giọng nói AI nhân bản của Duy đang chạy trực tiếp trên máy local."
  );
  const [synthUrl, setSynthUrl] = useState<string | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);

  const [rvcEnabled, setRvcEnabled] = useState(false);
  const [rvcModel, setRvcModel] = useState("");
  const [rvcPitch, setRvcPitch] = useState(0);
  const [rvcIndexRate, setRvcIndexRate] = useState(0.75);
  const [rvcProtect, setRvcProtect] = useState(0.33);
  const [rvcModelName, setRvcModelName] = useState("duy_rvc");
  const [pthFile, setPthFile] = useState<File | null>(null);
  const [indexFile, setIndexFile] = useState<File | null>(null);
  const [uploadingRvc, setUploadingRvc] = useState(false);
  const [savingRvc, setSavingRvc] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!settings) return;
    setRvcEnabled(settings.rvcEnabled);
    setRvcModel(settings.rvcModel);
    setRvcPitch(settings.rvcPitch);
    setRvcIndexRate(settings.rvcIndexRate);
    setRvcProtect(settings.rvcProtect);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      if (synthUrl) URL.revokeObjectURL(synthUrl);
    };
  }, [recordedUrl, synthUrl]);

  const startRecording = async () => {
    setNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 48000,
          channelCount: 1,
        },
      });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setRecordedBlob(blob);
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(URL.createObjectURL(blob));
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `Không truy cập được microphone: ${err.message}`
          : "Không truy cập được microphone"
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const uploadSample = async (fileBlob: Blob, filename: string) => {
    const cleanName = voiceName.trim();
    if (!cleanName) {
      setNotice("Vui lòng nhập tên giọng (vd: my_voice).");
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("name", cleanName);
      form.append("max_duration_sec", "8");
      form.append("audio", fileBlob, filename);

      const res = await fetch("/api/voices/register", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        duration_sec?: number;
        detail?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.detail ?? data.error ?? "Upload voice sample failed");
      }
      await onRefresh();
      setNotice(
        `Đã chuẩn hóa & lưu mẫu giọng "${cleanName}" (${data.duration_sec ?? "?"}s) làm giọng mặc định.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lỗi lưu giọng mẫu");
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void uploadSample(file, file.name);
  };

  const handleDeleteVoice = async (name: string) => {
    const res = await fetch(`/api/voices/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await onRefresh();
      setNotice(`Đã xóa mẫu giọng "${name}".`);
    }
  };

  const handleTestSpeak = async (speakInDiscord: boolean) => {
    if (!testText.trim()) return;
    setSynthesizing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/test/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: testText,
          voiceName: settings?.activeVoice ?? "my_voice",
          speakInDiscord,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Synthesize failed");
      }
      const wavBlob = await res.blob();
      if (synthUrl) URL.revokeObjectURL(synthUrl);
      setSynthUrl(URL.createObjectURL(wavBlob));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lỗi tổng hợp giọng nói");
    } finally {
      setSynthesizing(false);
    }
  };

  const handleUploadRvc = async () => {
    const cleanName = rvcModelName.trim();
    if (!cleanName || !pthFile) {
      setNotice("Vui lòng nhập tên model RVC và chọn file .pth.");
      return;
    }
    setUploadingRvc(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("name", cleanName);
      form.append("pth_file", pthFile, pthFile.name);
      if (indexFile) {
        form.append("index_file", indexFile, indexFile.name);
      }
      const res = await fetch("/api/rvc/models/upload", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        detail?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.detail ?? data.error ?? "Upload RVC model failed");
      }
      setPthFile(null);
      setIndexFile(null);
      await onRefresh();
      setNotice(`Đã tải lên và kích hoạt model RVC v2 "${cleanName}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lỗi tải lên model RVC");
    } finally {
      setUploadingRvc(false);
    }
  };

  const handleDeleteRvc = async (name: string) => {
    const res = await fetch(`/api/rvc/models/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await onRefresh();
      setNotice(`Đã xóa model RVC "${name}".`);
    }
  };

  const handleSaveRvcSettings = async () => {
    setSavingRvc(true);
    setNotice(null);
    try {
      await onPatchSettings({
        rvcEnabled,
        rvcModel: rvcModel || rvcModels[0]?.name || "",
        rvcPitch,
        rvcIndexRate,
        rvcProtect,
      });
      setNotice("Đã lưu cấu hình RVC v2 Voice Conversion.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lưu cấu hình RVC thất bại");
    } finally {
      setSavingRvc(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {notice && (
        <div className="banner banner-info">
          <span>{notice}</span>
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Mic size={17} /> Thu âm hoặc Tải lên giọng mẫu (VieNeu Zero-Shot)
            </h2>
          </div>
          <p className="card-desc">
            VieNeu-TTS nhân bản giọng tối ưu nhất với đoạn nói sạch <strong>5 – 8 giây</strong> ở <strong>48kHz</strong> trong phòng yên tĩnh (đã tự động cắt khoảng lặng/click đầu file và tắt lọc VoIP trình duyệt).
          </p>

          <div className="field">
            <label className="field-label" htmlFor="voice-name">
              Tên hồ sơ giọng (chữ không dấu, số, _ hoặc -)
            </label>
            <input
              id="voice-name"
              type="text"
              className="input mono"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
            />
          </div>

          <div className="row">
            {!recording ? (
              <button type="button" className="btn btn-primary" onClick={() => void startRecording()}>
                <Mic size={15} /> Ghi âm bằng Mic trình duyệt
              </button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={stopRecording}>
                <Square size={15} /> Dừng ghi ({recSeconds}s)
              </button>
            )}

            <label className="btn" style={{ cursor: "pointer" }}>
              <Upload size={15} /> Chọn file WAV / MP3
              <input
                type="file"
                accept="audio/*"
                style={{ display: "none" }}
                onChange={handleFileInput}
              />
            </label>
          </div>

          {recordedUrl && recordedBlob && (
            <div className="feed-item">
              <div className="feed-meta">
                <span>Bản ghi vừa thu ({recSeconds}s)</span>
              </div>
              <audio controls src={recordedUrl} style={{ width: "100%" }} />
              <div className="row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-live"
                  disabled={uploading}
                  onClick={() => void uploadSample(recordedBlob, "mic_sample.webm")}
                >
                  {uploading ? "Đang chuẩn hóa..." : "Lưu & Dùng giọng này"}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Volume2 size={17} /> Danh sách Giọng & Nghe thử
            </h2>
          </div>

          <div className="field">
            <span className="field-label">Giọng đã lưu trên AI Server</span>
            {voices.length === 0 ? (
              <p className="card-desc">
                Chưa có mẫu giọng nào. Hãy thu âm hoặc upload file audio ở khung bên cạnh.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {voices.map((v) => {
                  const isActive = settings?.activeVoice === v.name;
                  return (
                    <div key={v.name} className="switch-row">
                      <div>
                        <strong className="mono">{v.name}</strong>{" "}
                        <span className="brand-sub">({v.duration_sec}s)</span>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className={isActive ? "btn btn-sm btn-live" : "btn btn-sm"}
                          onClick={() => void onPatchSettings({ activeVoice: v.name })}
                        >
                          {isActive ? "Đang dùng" : "Chọn"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Xóa giọng ${v.name}`}
                          onClick={() => void handleDeleteVoice(v.name)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="tts-test-text">
              Câu test giọng clone
            </label>
            <textarea
              id="tts-test-text"
              className="textarea"
              style={{ minHeight: 74 }}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
            />
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={synthesizing}
              onClick={() => void handleTestSpeak(false)}
            >
              <Play size={15} /> {synthesizing ? "Đang tạo âm thanh..." : "Nghe thử trên Web"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={synthesizing || !voiceConnected}
              onClick={() => void handleTestSpeak(true)}
            >
              Phát thử vào Discord VC
            </button>
          </div>

          {synthUrl && <audio controls autoPlay src={synthUrl} style={{ width: "100%" }} />}
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <AudioWaveform size={17} /> RVC v2 Voice Conversion (Độ giống 90 – 95%)
          </h2>
          <span className={`badge ${rvcWorker.online ? "badge-reply" : "badge-ignored"}`}>
            {rvcWorker.online
              ? "RVC ONLINE"
              : rvcWorker.applio_installed
                ? "WORKER OFFLINE"
                : "CẦN CÀI APPLIO"}
          </span>
        </div>
        <p className="card-desc">
          Kết hợp <strong>VieNeu-TTS → RVC v2 (Applio)</strong> trên RTX 2080 Ti: VieNeu tạo câu thoại tiếng Việt trôi chảy, sau đó RVC chuyển đổi toàn bộ âm sắc sang đúng giọng đã train của bạn.
        </p>

        <div className="grid-2">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label className="switch-row">
              <span>Bật RVC v2 (VieNeu-TTS → RVC)</span>
              <input
                type="checkbox"
                checked={rvcEnabled}
                onChange={(e) => setRvcEnabled(e.target.checked)}
              />
            </label>

            <div className="field">
              <label className="field-label" htmlFor="rvc-pitch">
                <span>Chỉnh cao độ (Pitch)</span>
                <span className="mono">{rvcPitch > 0 ? `+${rvcPitch}` : rvcPitch} semitones</span>
              </label>
              <input
                id="rvc-pitch"
                type="range"
                min={-12}
                max={12}
                step={1}
                value={rvcPitch}
                onChange={(e) => setRvcPitch(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="rvc-index-rate">
                <span>Độ bám âm sắc gốc (Index Rate)</span>
                <span className="mono">{rvcIndexRate.toFixed(2)}</span>
              </label>
              <input
                id="rvc-index-rate"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={rvcIndexRate}
                onChange={(e) => setRvcIndexRate(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="rvc-protect">
                <span>Bảo vệ phụ âm & hơi thở (Protect)</span>
                <span className="mono">{rvcProtect.toFixed(2)}</span>
              </label>
              <input
                id="rvc-protect"
                type="range"
                min={0}
                max={0.5}
                step={0.01}
                value={rvcProtect}
                onChange={(e) => setRvcProtect(Number(e.target.value))}
              />
            </div>

            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingRvc}
                onClick={() => void handleSaveRvcSettings()}
              >
                {savingRvc ? "Đang lưu..." : "Lưu cấu hình RVC"}
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="field">
              <span className="field-label">Model RVC đã tải lên</span>
              {rvcModels.length === 0 ? (
                <p className="card-desc">
                  Chưa có model RVC nào (.pth / .index). Hãy train trên Applio và tải lên bên dưới.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {rvcModels.map((m) => {
                    const active = rvcModel === m.name;
                    return (
                      <div key={m.name} className="switch-row">
                        <div>
                          <strong className="mono">{m.name}</strong>{" "}
                          <span className="brand-sub">
                            ({m.size_mb} MB{m.has_index ? " + .index" : ""})
                          </span>
                        </div>
                        <div className="row" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className={active ? "btn btn-sm btn-live" : "btn btn-sm"}
                            onClick={() => {
                              setRvcModel(m.name);
                              void onPatchSettings({ rvcModel: m.name, rvcEnabled: true });
                            }}
                          >
                            {active ? "Đang dùng" : "Chọn"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            aria-label={`Xóa model RVC ${m.name}`}
                            onClick={() => void handleDeleteRvc(m.name)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="rvc-upload-name">
                Tải lên Model RVC v2 (.pth và .index)
              </label>
              <input
                id="rvc-upload-name"
                type="text"
                className="input mono"
                value={rvcModelName}
                onChange={(e) => setRvcModelName(e.target.value)}
                placeholder="duy_rvc"
              />
            </div>

            <div className="row">
              <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                <Upload size={14} /> {pthFile ? pthFile.name : "Chọn file .pth"}
                <input
                  type="file"
                  accept=".pth"
                  style={{ display: "none" }}
                  onChange={(e) => setPthFile(e.target.files?.[0] ?? null)}
                />
              </label>

              <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                <Upload size={14} /> {indexFile ? indexFile.name : "Chọn file .index (nếu có)"}
                <input
                  type="file"
                  accept=".index"
                  style={{ display: "none" }}
                  onChange={(e) => setIndexFile(e.target.files?.[0] ?? null)}
                />
              </label>

              <button
                type="button"
                className="btn btn-live btn-sm"
                disabled={uploadingRvc || !pthFile}
                onClick={() => void handleUploadRvc()}
              >
                {uploadingRvc ? "Đang tải lên..." : "Tải lên Model RVC"}
              </button>
            </div>
          </div>
        </div>

        <div className="banner banner-info">
          <div>
            <strong>Hướng dẫn train giọng RVC v2 đạt 90–95% trên RTX 2080 Ti (chỉ làm 1 lần):</strong>
            <div>
              1. Thu 5–10 phút giọng nói sạch của bạn, rồi chạy{" "}
              <code className="mono">.\scripts\prep_rvc_dataset.ps1 -InputDir &quot;C:\thu_am&quot;</code> để cắt clip 48kHz.
            </div>
            <div>
              2. Chạy <code className="mono">.\scripts\install_applio_rvc.ps1</code>, mở{" "}
              <code className="mono">tools\Applio\run-applio.bat</code> và train 250–300 epochs (F0:{" "}
              <code className="mono">rmvpe</code>).
            </div>
            <div>
              3. Tải file <code className="mono">.pth</code> + <code className="mono">.index</code> vừa train lên khung trên, chạy lại{" "}
              <code className="mono">start_studio.bat</code> để bật RVC Worker cổng 8001.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
