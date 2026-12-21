import React, { useEffect, useState } from "react";
import { AlertTriangle, Cloud, Cpu, HardDrive, KeyRound } from "lucide-react";
import { BotSettings, LlmProvider, OllamaModelInfo, SystemStatus } from "../types";

interface Props {
  status: SystemStatus | null;
  models: OllamaModelInfo[];
  onPatchSettings: (patch: Partial<BotSettings>) => Promise<BotSettings>;
}

const RECOMMENDED_MODELS = [
  {
    name: "qwen3:8b",
    vram: "~6.0 – 6.5 GB",
    note: "Khuyên dùng #1 (think=false): tiếng Việt & từ IT nhanh, tự nhiên. Tránh qwen3.5:9b vì nặng thêm ~1.5 GB và dư phần xử lý ảnh.",
  },
  {
    name: "qwen2.5:7b",
    vram: "~5.0 – 5.6 GB",
    note: "Khuyên dùng #2: nhẹ hơn ~1 GB so với qwen3:8b, rất ổn định cho voice chat dài.",
  },
  {
    name: "gemma3:12b",
    vram: "~9.0 – 9.8 GB",
    note: "Rất sát trần 11 GB khi tính thêm Windows (~1 GB) và Whisper; dễ tràn VRAM.",
  },
];

const GEMINI_MODELS = [
  {
    name: "gemini-3.1-flash-lite-preview",
    note: "Khuyên dùng cho Voice (3.1 siêu nhanh, độ trễ thấp).",
  },
  {
    name: "gemini-3.1-pro-preview",
    note: "Gemini 3.1 Pro — suy luận sâu, thông minh nhất.",
  },
  {
    name: "gemini-3.1-pro-preview-customtools",
    note: "Gemini 3.1 Pro — tối ưu tool và tác vụ phức tạp.",
  },
];

const VRAM_BUDGET_ROWS = [
  {
    component: "Windows + các app đang mở (Chrome, Discord)",
    detail: "Màn hình, trình duyệt, Discord GPU acceleration",
    vram: "0.5 – 1.5 GB",
  },
  {
    component: "Ollama qwen3:8b (Q4_K_M, ctx 4096, parallel=1)",
    detail: "Đã gồm CUDA context + KV cache q8_0 + Flash Attention",
    vram: "~6.0 – 6.5 GB",
  },
  {
    component: "Whisper large-v3-turbo (int8_float16, CTranslate2)",
    detail: "Đã gồm CUDA context riêng của process AI Server",
    vram: "~1.5 – 2.0 GB",
  },
  {
    component: "VieNeu-TTS (CPU GGUF/ONNX)",
    detail: "Chạy CPU nhanh hơn real-time, không mở CUDA context trên GPU",
    vram: "0 GB",
  },
];

type SttModelOption = BotSettings["sttModel"];

export const ModelsVramTab: React.FC<Props> = ({ status, models, onPatchSettings }) => {
  const settings = status?.settings;
  const [llmProvider, setLlmProvider] = useState<LlmProvider>("ollama");
  const [ollamaModel, setOllamaModel] = useState("qwen3:8b");
  const [geminiModel, setGeminiModel] = useState("gemini-3.1-flash-lite-preview");
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [ollamaThink, setOllamaThink] = useState(false);
  const [ollamaNumCtx, setOllamaNumCtx] = useState(4096);
  const [sttModel, setSttModel] = useState<SttModelOption>("large-v3-turbo");
  const [ttsDevice, setTtsDevice] = useState<"cpu" | "cuda">("cpu");
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [vadSilenceMs, setVadSilenceMs] = useState(600);
  const [minSpeechMs, setMinSpeechMs] = useState(350);
  const [saving, setSaving] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setLlmProvider(settings.llmProvider);
    setOllamaModel(settings.ollamaModel);
    setGeminiModel(settings.geminiModel);
    setOllamaThink(settings.ollamaThink);
    setOllamaNumCtx(settings.ollamaNumCtx);
    setSttModel(settings.sttModel);
    setTtsDevice(settings.ttsDevice);
    setTtsSpeed(settings.ttsSpeed);
    setVadSilenceMs(settings.vadSilenceMs);
    setMinSpeechMs(settings.minSpeechMs);
  }, [settings]);

  const vramUsed = status?.aiServer?.vram_used_gb ?? 0;
  const vramTotal = status?.aiServer?.vram_total_gb ?? 11;
  const vramPct = Math.min(100, Math.round((vramUsed / Math.max(1, vramTotal)) * 100));

  const availableModelNames = Array.from(
    new Set([
      ...models.map((m) => m.name),
      ...RECOMMENDED_MODELS.map((r) => r.name),
      ollamaModel,
    ])
  ).filter(Boolean);

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onPatchSettings({
        llmProvider,
        ollamaModel,
        geminiModel: geminiModel.trim() || "gemini-3.1-flash-lite-preview",
        ollamaThink,
        ollamaNumCtx,
        sttModel,
        ttsDevice,
        ttsSpeed,
        vadSilenceMs,
        minSpeechMs,
      });
      setNotice("Đã lưu cấu hình Model & Audio Pipeline.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lưu cấu hình thất bại");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGeminiKey = async (apiKey: string) => {
    setSavingKey(true);
    setNotice(null);
    try {
      const res = await fetch("/api/secrets/gemini-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        configured?: boolean;
        maskedKey?: string | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Lưu Gemini API Key thất bại");
      }
      setGeminiKeyInput("");
      setNotice(
        data.configured
          ? `Đã lưu Gemini API Key (${data.maskedKey ?? "đã mã hóa hiển thị"}).`
          : "Đã xóa Gemini API Key đã lưu."
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Lỗi lưu Gemini API Key");
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {notice && (
        <div className="banner banner-info">
          <span>{notice}</span>
        </div>
      )}

      {llmProvider === "gemini" ? (
        <div className="banner banner-info">
          <Cloud size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Chế độ Hybrid Cloud (Gemini API + Local Voice):</strong> Não LLM chạy trên{" "}
            <code className="mono">Google Gemini API</code> (0 GB VRAM), giải phóng khoảng{" "}
            <strong>6.0 – 6.5 GB VRAM</strong> trên RTX 2080 Ti — dư thoải mái cho Whisper{" "}
            <code className="mono">large-v3-turbo</code> và thậm chí có thể bật{" "}
            <code className="mono">VieNeu-TTS</code> trên GPU CUDA nếu muốn.
          </div>
        </div>
      ) : (
        <div className="banner">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Quy tắc chống OOM trên RTX 2080 Ti (11 GB):</strong> Chạy Ollama bằng script{" "}
            <code className="mono">scripts/start_ollama_rtx2080ti.ps1</code> để khóa{" "}
            <code className="mono">OLLAMA_NUM_PARALLEL=1</code>,{" "}
            <code className="mono">OLLAMA_FLASH_ATTENTION=1</code>,{" "}
            <code className="mono">OLLAMA_KV_CACHE_TYPE=q8_0</code>. Sau khi chạy đủ 3 thành phần, kiểm tra{" "}
            <code className="mono">nvidia-smi</code>: nếu VRAM trống dưới <strong>1 GB</strong>, hãy hạ Whisper từ{" "}
            <code className="mono">large-v3-turbo</code> xuống <code className="mono">medium</code> trước,{" "}
            <strong>đừng cắt</strong> <code className="mono">num_ctx</code>.
          </div>
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <HardDrive size={17} /> Giám sát & Ngân sách VRAM ({status?.aiServer?.gpu_name ?? "RTX 2080 Ti 11GB"})
          </h2>
          <span className="pill pill-mono">
            {status?.aiServer?.vram_used_gb != null
              ? `${vramUsed} / ${vramTotal} GB (${vramPct}%)`
              : "AI Server chưa kết nối"}
          </span>
        </div>
        <div
          className="vram-bar-track"
          role="progressbar"
          aria-valuenow={vramPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`vram-bar-fill ${vramPct > 84 ? "high" : ""}`}
            style={{ width: `${vramPct}%` }}
          />
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Thành phần (Local Full - TTS CPU)</th>
                <th>Chi tiết kỹ thuật</th>
                <th>VRAM ước tính</th>
              </tr>
            </thead>
            <tbody>
              {VRAM_BUDGET_ROWS.map((row) => (
                <tr key={row.component}>
                  <td>
                    <strong>{row.component}</strong>
                  </td>
                  <td>{row.detail}</td>
                  <td className="mono">{row.vram}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>Tổng thực tế trên card</strong>
                </td>
                <td>An toàn dưới trần 11 GB (còn dư ~1 – 3 GB)</td>
                <td className="mono">
                  <strong>~8.0 – 10.0 GB</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Model Ollama đề xuất</th>
                <th>VRAM (gồm CUDA context)</th>
                <th>Đánh giá cho Voice Assistant</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {RECOMMENDED_MODELS.map((item) => {
                const isPulled = models.some((m) => m.name === item.name);
                return (
                  <tr key={item.name}>
                    <td className="mono">
                      <strong>{item.name}</strong>{" "}
                      {isPulled && <span className="badge badge-reply">PULLED</span>}
                    </td>
                    <td className="mono">{item.vram}</td>
                    <td>{item.note}</td>
                    <td>
                      <button
                        type="button"
                        className={
                          llmProvider === "ollama" && ollamaModel === item.name
                            ? "btn btn-sm btn-live"
                            : "btn btn-sm"
                        }
                        onClick={() => {
                          setLlmProvider("ollama");
                          setOllamaModel(item.name);
                        }}
                      >
                        {llmProvider === "ollama" && ollamaModel === item.name
                          ? "Đang chọn"
                          : "Chọn"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              {llmProvider === "gemini" ? <Cloud size={17} /> : <Cpu size={17} />} Nguồn Não AI (LLM Provider)
            </h2>
            <span className="badge">
              {llmProvider === "gemini"
                ? status?.gemini.configured
                  ? "GEMINI READY"
                  : "NEED API KEY"
                : status?.ollama.reachable
                  ? `${models.length} MODELS`
                  : "OFFLINE"}
            </span>
          </div>

          <div className="row">
            <button
              type="button"
              className={`btn ${llmProvider === "ollama" ? "btn-live" : ""}`}
              onClick={() => setLlmProvider("ollama")}
            >
              <Cpu size={15} /> Local Ollama (RTX 2080 Ti)
            </button>
            <button
              type="button"
              className={`btn ${llmProvider === "gemini" ? "btn-primary" : ""}`}
              onClick={() => setLlmProvider("gemini")}
            >
              <Cloud size={15} /> Google Gemini API
            </button>
          </div>

          {llmProvider === "ollama" ? (
            <>
              <div className="field">
                <label className="field-label" htmlFor="ollama-model">
                  Model Ollama đang dùng
                </label>
                <select
                  id="ollama-model"
                  className="select mono"
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                >
                  {availableModelNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="num-ctx">
                  Context Window (num_ctx) — giữ 4096 kèm OLLAMA_NUM_PARALLEL=1
                </label>
                <select
                  id="num-ctx"
                  className="select mono"
                  value={ollamaNumCtx}
                  onChange={(e) => setOllamaNumCtx(Number(e.target.value))}
                >
                  <option value={2048}>2048 tokens</option>
                  <option value={4096}>4096 tokens (Khuyên dùng)</option>
                  <option value={8192}>8192 tokens (Tốn thêm VRAM KV cache)</option>
                </select>
              </div>

              <label className="switch-row">
                <span>Bật Thinking cho Qwen3 (nên TẮT để voice phản hồi nhanh)</span>
                <input
                  type="checkbox"
                  checked={ollamaThink}
                  onChange={(e) => setOllamaThink(e.target.checked)}
                />
              </label>
            </>
          ) : (
            <>
              <div className="field">
                <label className="field-label" htmlFor="gemini-model-preset">
                  Chọn Gemini Model
                </label>
                <select
                  id="gemini-model-preset"
                  className="select mono"
                  value={
                    GEMINI_MODELS.some((m) => m.name === geminiModel)
                      ? geminiModel
                      : "__custom__"
                  }
                  onChange={(e) => {
                    if (e.target.value !== "__custom__") {
                      setGeminiModel(e.target.value);
                    }
                  }}
                >
                  {GEMINI_MODELS.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} — {m.note}
                    </option>
                  ))}
                  <option value="__custom__">Nhập mã model khác...</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="gemini-model-id">
                  Mã Model Gemini (có thể sửa trực tiếp)
                </label>
                <input
                  id="gemini-model-id"
                  type="text"
                  className="input mono"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  placeholder="gemini-3.1-flash-lite-preview"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="gemini-api-key">
                  <span className="row" style={{ gap: 6 }}>
                    <KeyRound size={13} /> Gemini API Key (lưu bảo mật trong data/secrets.json)
                  </span>
                  <span className="mono">
                    {status?.gemini.configured
                      ? `Đã có: ${status.gemini.maskedKey}`
                      : "Chưa cấu hình"}
                  </span>
                </label>
                <div className="row">
                  <input
                    id="gemini-api-key"
                    type="password"
                    className="input mono"
                    style={{ flex: 1 }}
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder="Dán AQ... (Vertex Express) hoặc AIza... (AI Studio)"
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={savingKey || !geminiKeyInput.trim()}
                    onClick={() => void handleSaveGeminiKey(geminiKeyInput)}
                  >
                    {savingKey ? "Đang lưu..." : "Lưu API Key"}
                  </button>
                  {status?.gemini.configured && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={savingKey}
                      onClick={() => void handleSaveGeminiKey("")}
                    >
                      Xóa Key
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Cấu hình STT, TTS & Ngắt câu (VAD)</h2>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="stt-model">
              Whisper STT Model (CTranslate2 int8_float16)
            </label>
            <select
              id="stt-model"
              className="select mono"
              value={sttModel}
              onChange={(e) => setSttModel(e.target.value as SttModelOption)}
            >
              <option value="large-v3-turbo">
                large-v3-turbo (~1.5–2.0 GB VRAM — Nghe tiếng Việt chuẩn, khuyên dùng)
              </option>
              <option value="PhoWhisper-medium">
                PhoWhisper-medium (~1.5–2.0 GB VRAM — VinAI fine-tune tiếng Việt)
              </option>
              <option value="medium">
                medium (~1.2–1.6 GB VRAM — Hạ về mức này nếu VRAM trống &lt; 1 GB)
              </option>
              <option value="small">small (~1.0 GB VRAM — Nghe tiếng Việt kém hơn)</option>
              <option value="base">base (Nhẹ)</option>
              <option value="tiny">tiny (Chỉ dùng để test nhanh)</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="tts-device">
              Thiết bị chạy VieNeu-TTS
            </label>
            <select
              id="tts-device"
              className="select"
              value={ttsDevice}
              onChange={(e) => setTtsDevice(e.target.value as "cpu" | "cuda")}
            >
              <option value="cpu">
                CPU GGUF/ONNX (0 GB VRAM — Khuyên dùng khi chạy Ollama Local)
              </option>
              <option value="cuda">
                GPU CUDA (Tốn thêm CUDA context + model VRAM; phù hợp khi dùng Gemini API)
              </option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="tts-speed">
              <span>Tốc độ đọc giọng clone</span>
              <span className="mono">{ttsSpeed.toFixed(1)}x</span>
            </label>
            <input
              id="tts-speed"
              type="range"
              min={0.7}
              max={1.4}
              step={0.1}
              value={ttsSpeed}
              onChange={(e) => setTtsSpeed(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="vad-silence">
              <span>Khoảng lặng kết thúc câu (VAD Silence)</span>
              <span className="mono">{vadSilenceMs}ms</span>
            </label>
            <input
              id="vad-silence"
              type="range"
              min={350}
              max={1400}
              step={50}
              value={vadSilenceMs}
              onChange={(e) => setVadSilenceMs(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="min-speech">
              <span>Độ dài âm thanh tối thiểu (lọc tiếng click)</span>
              <span className="mono">{minSpeechMs}ms</span>
            </label>
            <input
              id="min-speech"
              type="range"
              min={200}
              max={800}
              step={50}
              value={minSpeechMs}
              onChange={(e) => setMinSpeechMs(Number(e.target.value))}
            />
          </div>
        </section>
      </div>

      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? "Đang lưu..." : "Lưu cấu hình Model & VRAM"}
        </button>
      </div>
    </div>
  );
};
