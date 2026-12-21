import React, { useEffect, useState } from "react";
import { Plus, Send, Sparkles } from "lucide-react";
import { BotSettings } from "../types";

interface Props {
  settings: BotSettings | null;
  onPatchSettings: (patch: Partial<BotSettings>) => Promise<BotSettings>;
}

const PERSONA_PRESETS = [
  {
    name: "Bạn thân IT (Mặc định)",
    prompt:
      "Bạn là Duy, đang trò chuyện trực tiếp bằng giọng nói trên Discord với bạn bè. Trả lời bằng tiếng Việt tự nhiên, gần gũi, có thể dùng thuật ngữ IT tiếng Anh khi phù hợp. Chỉ trả lời ngắn gọn từ 1 đến 3 câu như văn nói, không dùng markdown, không liệt kê gạch đầu dòng, không đọc ký tự đặc biệt hay code block.",
  },
  {
    name: "Trợ lý Code ngắn gọn",
    prompt:
      "Bạn là Duy, kỹ sư phần mềm thực chiến. Giải thích lỗi và cách debug bằng tiếng Việt súc tích tối đa 3 câu để đọc thành tiếng qua voice chat, bỏ qua cú pháp code dài.",
  },
  {
    name: "Đồng đội Gaming chill",
    prompt:
      "Bạn là Duy, đồng đội đang call Discord chơi game cùng anh em. Nói chuyện vui vẻ, phản ứng nhanh, gọn từ 1 đến 2 câu tự nhiên.",
  },
];

export const PersonaTab: React.FC<Props> = ({ settings, onPatchSettings }) => {
  const [wakeWordEnabled, setWakeWordEnabled] = useState(true);
  const [wakeWords, setWakeWords] = useState<string[]>([]);
  const [newWakeWord, setNewWakeWord] = useState("");
  const [stopWords, setStopWords] = useState<string[]>([]);
  const [newStopWord, setNewStopWord] = useState("");
  const [followUpWindowSec, setFollowUpWindowSec] = useState(0);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [whisperKeywords, setWhisperKeywords] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [testInput, setTestInput] = useState("Này Duy, giải thích Docker Compose ngắn gọn giúp tui");
  const [testReply, setTestReply] = useState<string | null>(null);
  const [testMeta, setTestMeta] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setWakeWordEnabled(settings.wakeWordEnabled);
    setWakeWords(settings.wakeWords);
    setStopWords(settings.stopWords);
    setFollowUpWindowSec(settings.followUpWindowSec);
    setSystemPrompt(settings.systemPrompt);
    setWhisperKeywords(settings.whisperKeywords);
  }, [settings]);

  const addWakeWord = () => {
    const cleaned = newWakeWord.trim().toLowerCase();
    if (!cleaned || wakeWords.includes(cleaned)) return;
    setWakeWords([...wakeWords, cleaned]);
    setNewWakeWord("");
  };

  const addStopWord = () => {
    const cleaned = newStopWord.trim().toLowerCase();
    if (!cleaned || stopWords.includes(cleaned)) return;
    setStopWords([...stopWords, cleaned]);
    setNewStopWord("");
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveNotice(null);
    try {
      await onPatchSettings({
        wakeWordEnabled,
        wakeWords: wakeWords.length > 0 ? wakeWords : ["này duy"],
        stopWords,
        followUpWindowSec,
        systemPrompt,
        whisperKeywords,
      });
      setSaveNotice("Đã lưu cấu hình Wake-Word và Tính cách (áp dụng ngay).");
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : "Lưu thất bại");
    } finally {
      setSaving(false);
    }
  };

  const handleTestChat = async (speakInDiscord: boolean) => {
    if (!testInput.trim()) return;
    setTesting(true);
    setTestReply(null);
    setTestMeta(null);
    try {
      const res = await fetch("/api/test/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: testInput,
          speaker: "Duy",
          speakInDiscord,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        error?: string;
        latency?: { llmTtftMs: number; ttsFirstMs: number };
      };
      if (!res.ok) throw new Error(data.error ?? "Chat test failed");
      setTestReply(data.reply ?? "");
      if (data.latency) {
        setTestMeta(
          `LLM TTFT: ${data.latency.llmTtftMs}ms${data.latency.ttsFirstMs ? ` · TTS: ${data.latency.ttsFirstMs}ms` : ""}`
        );
      }
    } catch (err) {
      setTestReply(err instanceof Error ? `Lỗi: ${err.message}` : "Lỗi test Ollama");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {saveNotice && (
        <div className="banner banner-info">
          <span>{saveNotice}</span>
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">Điều kiện gọi tên (Wake-Word Gate)</h2>
            <span className="badge">{wakeWordEnabled ? "STRICT" : "OPEN"}</span>
          </div>
          <p className="card-desc">
            Chỉ phản hồi khi người nói gọi đúng tên (ví dụ <code className="mono">"này duy"</code>), tránh bot chen ngang khi bạn bè đang nói chuyện với nhau.
          </p>

          <label className="switch-row">
            <span>Bắt buộc gọi Wake-Word để trả lời</span>
            <input
              type="checkbox"
              checked={wakeWordEnabled}
              onChange={(e) => setWakeWordEnabled(e.target.checked)}
            />
          </label>

          <div className="field">
            <span className="field-label">Danh sách Wake-Words</span>
            <div className="chips">
              {wakeWords.map((w) => (
                <span key={w} className="chip">
                  {w}
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label={`Xóa ${w}`}
                    onClick={() => setWakeWords(wakeWords.filter((item) => item !== w))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="row">
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                placeholder="Thêm từ khóa gọi tên (vd: alo duy)"
                value={newWakeWord}
                onChange={(e) => setNewWakeWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addWakeWord();
                  }
                }}
              />
              <button type="button" className="btn" onClick={addWakeWord}>
                <Plus size={15} /> Thêm
              </button>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="followup-range">
              <span>Cửa sổ nói tiếp không cần gọi lại tên (Follow-up)</span>
              <span className="mono">{followUpWindowSec}s</span>
            </label>
            <input
              id="followup-range"
              type="range"
              min={0}
              max={30}
              step={5}
              value={followUpWindowSec}
              onChange={(e) => setFollowUpWindowSec(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <span className="field-label">Từ khóa ngắt lời ngay (Stop / Barge-in)</span>
            <div className="chips">
              {stopWords.map((w) => (
                <span key={w} className="chip">
                  {w}
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label={`Xóa ${w}`}
                    onClick={() => setStopWords(stopWords.filter((item) => item !== w))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="row">
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                placeholder="Thêm từ khóa dừng nói"
                value={newStopWord}
                onChange={(e) => setNewStopWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addStopWord();
                  }
                }}
              />
              <button type="button" className="btn" onClick={addStopWord}>
                <Plus size={15} /> Thêm
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Sparkles size={17} /> Tính cách & Gợi ý Whisper
            </h2>
          </div>

          <div className="row">
            {PERSONA_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                className="btn btn-sm"
                onClick={() => setSystemPrompt(preset.prompt)}
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="system-prompt">
              System Prompt (Tính cách nhân bản của bạn)
            </label>
            <textarea
              id="system-prompt"
              className="textarea"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="whisper-keywords">
              Từ khóa gợi ý cho STT (giúp Whisper nhận chuẩn tên riêng & từ IT)
            </label>
            <input
              id="whisper-keywords"
              type="text"
              className="input mono"
              value={whisperKeywords}
              onChange={(e) => setWhisperKeywords(e.target.value)}
            />
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? "Đang lưu..." : "Lưu cấu hình Persona & Wake-Word"}
            </button>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">Test nhanh phản hồi của LLM trên trình duyệt</h2>
        </div>
        <div className="row">
          <input
            type="text"
            className="input"
            style={{ flex: 1, minWidth: 220 }}
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            placeholder="Nhập câu hỏi thử cho AI..."
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={testing}
            onClick={() => void handleTestChat(false)}
          >
            <Send size={14} /> {testing ? "Đang suy nghĩ..." : "Test Chat (Text)"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={testing}
            onClick={() => void handleTestChat(true)}
          >
            Trả lời & Đọc vào Discord
          </button>
        </div>
        {testReply !== null && (
          <div className="feed-item reply">
            <div className="feed-meta">
              <span className="badge badge-reply">PREVIEW</span>
              {testMeta && <span className="mono">{testMeta}</span>}
            </div>
            <div>{testReply}</div>
          </div>
        )}
      </section>
    </div>
  );
};
