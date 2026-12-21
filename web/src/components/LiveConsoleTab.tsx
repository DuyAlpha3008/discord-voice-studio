import React, { useMemo, useState } from "react";
import { Hash, MessageSquareText, PhoneCall, PhoneOff, RefreshCw, Square, Volume2, VolumeX } from "lucide-react";
import { BotSettings, GuildChannels, StudioEvent, SystemStatus, TextChannelMode } from "../types";

interface Props {
  status: SystemStatus | null;
  guilds: GuildChannels[];
  events: StudioEvent[];
  onRefresh: () => Promise<void>;
  onPatchSettings: (patch: Partial<BotSettings>) => Promise<BotSettings>;
}

const BADGE_LABEL: Record<StudioEvent["type"], string> = {
  transcript: "WAKE MATCH",
  ignored: "IGNORED",
  reply: "DUY AI",
  text_read: "CHAT READ",
  barge_in: "BARGE-IN",
  error: "ERROR",
  log: "SYSTEM",
  status: "STATUS",
  settings: "SETTINGS",
};

export const LiveConsoleTab: React.FC<Props> = ({
  status,
  guilds,
  events,
  onRefresh,
  onPatchSettings,
}) => {
  const settings = status?.settings;
  const [selectedGuildId, setSelectedGuildId] = useState<string>("");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>("");
  const [selectedTextId, setSelectedTextId] = useState<string>("");
  const [textMode, setTextMode] = useState<TextChannelMode>(
    settings?.textChannelMode ?? "read_aloud"
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const effectiveGuild = useMemo(() => {
    if (!guilds.length) return null;
    return guilds.find((g) => g.guildId === selectedGuildId) ?? guilds[0];
  }, [guilds, selectedGuildId]);

  const effectiveVoiceId =
    selectedVoiceId || effectiveGuild?.voiceChannels[0]?.id || "";
  const effectiveTextId =
    selectedTextId ||
    settings?.activeTextChannelId ||
    effectiveGuild?.textChannels[0]?.id ||
    "";

  const handleJoin = async () => {
    if (!effectiveGuild || !effectiveVoiceId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/discord/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId: effectiveGuild.guildId,
          channelId: effectiveVoiceId,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Join failed");
      }
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to join voice channel");
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    try {
      await fetch("/api/discord/leave", { method: "POST" });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleBindTextChannel = async (channelId: string | null) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fetch("/api/discord/text-channel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guildId: channelId ? effectiveGuild?.guildId ?? null : null,
          channelId,
          mode: textMode,
        }),
      });
      await onRefresh();
      setFeedback(
        channelId
          ? "Đã đồng bộ kênh đọc chat (tương đương /set-channel)."
          : "Đã tắt đọc kênh chat."
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Lỗi cập nhật kênh chat");
    } finally {
      setBusy(false);
    }
  };

  const handleStopSpeaking = async () => {
    await fetch("/api/discord/stop", { method: "POST" });
  };

  const handleClearMemory = async () => {
    await fetch("/api/discord/memory/clear", { method: "POST" });
    setFeedback("Đã xóa trí nhớ hội thoại ngắn hạn.");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {!status?.discord.configured && (
        <div className="banner">
          <span>
            <strong>Chế độ cài đặt trước (Standalone):</strong> Chưa phát hiện{" "}
            <code className="mono">DISCORD_TOKEN</code> trong <code className="mono">.env</code>.
            Bạn vẫn có thể thu âm giọng mẫu, chỉnh Wake-Word, test chat Ollama và test giọng clone ngay trên Web Studio này trước khi gắn bot vào Discord.
          </span>
        </div>
      )}

      {feedback && (
        <div className="banner banner-info">
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <PhoneCall size={17} /> Điều khiển Voice Channel
            </h2>
            <button type="button" className="btn btn-sm" onClick={() => void onRefresh()}>
              <RefreshCw size={13} /> Làm mới
            </button>
          </div>
          <p className="card-desc">
            Chọn Server & Voice Channel để bot tham gia, hoặc dùng lệnh <code className="mono">/join</code> trên Discord.
          </p>

          <div className="field">
            <label className="field-label" htmlFor="vc-guild">
              Discord Server
            </label>
            <select
              id="vc-guild"
              className="select"
              value={effectiveGuild?.guildId ?? ""}
              onChange={(e) => {
                setSelectedGuildId(e.target.value);
                setSelectedVoiceId("");
                setSelectedTextId("");
              }}
              disabled={!guilds.length}
            >
              {!guilds.length && <option value="">Chưa kết nối Discord Bot</option>}
              {guilds.map((g) => (
                <option key={g.guildId} value={g.guildId}>
                  {g.guildName}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="vc-channel">
              Voice Channel
            </label>
            <select
              id="vc-channel"
              className="select"
              value={effectiveVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              disabled={!effectiveGuild?.voiceChannels.length}
            >
              {!effectiveGuild?.voiceChannels.length && (
                <option value="">Không có kênh thoại</option>
              )}
              {effectiveGuild?.voiceChannels.map((vc) => (
                <option key={vc.id} value={vc.id}>
                  {vc.name} ({vc.memberCount} người)
                </option>
              ))}
            </select>
          </div>

          <div className="row">
            {!status?.voice.connected ? (
              <button
                type="button"
                className="btn btn-live"
                disabled={busy || !effectiveVoiceId}
                onClick={() => void handleJoin()}
              >
                <PhoneCall size={15} /> Join Voice
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy}
                onClick={() => void handleLeave()}
              >
                <PhoneOff size={15} /> Rời Voice
              </button>
            )}

            <button
              type="button"
              className="btn"
              onClick={() =>
                void onPatchSettings({ muted: !(settings?.muted ?? false) })
              }
            >
              {settings?.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              {settings?.muted ? "Đang Tạm Dừng (Muted)" : "Đang Lắng Nghe"}
            </button>

            <button type="button" className="btn btn-danger" onClick={() => void handleStopSpeaking()}>
              <Square size={14} /> Dừng nói ngay
            </button>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Hash size={17} /> Kênh đọc Chat (/set-channel)
            </h2>
            <span className="badge">
              {settings?.activeTextChannelId ? "ACTIVE" : "OFF"}
            </span>
          </div>
          <p className="card-desc">
            Đồng bộ 2 chiều với lệnh <code className="mono">/set-channel</code> trên Discord để đọc tin nhắn chat bằng giọng của bạn vào Voice Channel.
          </p>

          <div className="field">
            <label className="field-label" htmlFor="tc-channel">
              Text Channel theo dõi
            </label>
            <select
              id="tc-channel"
              className="select"
              value={effectiveTextId}
              onChange={(e) => setSelectedTextId(e.target.value)}
              disabled={!effectiveGuild?.textChannels.length}
            >
              {!effectiveGuild?.textChannels.length && (
                <option value="">Chưa có danh sách kênh text</option>
              )}
              {effectiveGuild?.textChannels.map((tc) => (
                <option key={tc.id} value={tc.id}>
                  #{tc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="tc-mode">
              Chế độ xử lý tin nhắn
            </label>
            <select
              id="tc-mode"
              className="select"
              value={textMode}
              onChange={(e) => setTextMode(e.target.value as TextChannelMode)}
            >
              <option value="read_aloud">Đọc nguyên văn vào Voice (read_aloud)</option>
              <option value="ask_on_wake">Chỉ trả lời AI khi gọi Wake-Word (ask_on_wake)</option>
              <option value="both">Đọc tin thường + trả lời AI khi gọi tên (both)</option>
            </select>
          </div>

          <label className="switch-row">
            <span>Đọc kèm tên người nhắn</span>
            <input
              type="checkbox"
              checked={settings?.readAuthorName ?? false}
              onChange={(e) =>
                void onPatchSettings({ readAuthorName: e.target.checked })
              }
            />
          </label>

          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !effectiveTextId}
              onClick={() => void handleBindTextChannel(effectiveTextId)}
            >
              Áp dụng kênh đọc chat
            </button>
            {settings?.activeTextChannelId && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void handleBindTextChannel(null)}
              >
                Tắt đọc kênh
              </button>
            )}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <MessageSquareText size={17} /> Nhật ký Hội thoại & Độ trễ Thời gian thực
          </h2>
          <button type="button" className="btn btn-sm" onClick={() => void handleClearMemory()}>
            Xóa ngữ cảnh hội thoại
          </button>
        </div>

        <div className="feed" aria-live="polite">
          {events.length === 0 && (
            <p className="card-desc">
              Chưa có sự kiện nào. Khi có người nói trong Voice Channel hoặc nhắn vào kênh đã <code className="mono">/set-channel</code>, dữ liệu transcript và độ trễ sẽ hiện tại đây.
            </p>
          )}
          {events.map((ev) => {
            const badgeClass =
              ev.type === "ignored"
                ? "badge badge-ignored"
                : ev.type === "reply"
                  ? "badge badge-reply"
                  : ev.type === "text_read"
                    ? "badge badge-read"
                    : ev.type === "error"
                      ? "badge badge-error"
                      : "badge";
            const sttMs = ev.meta?.sttMs as number | undefined;
            const llmMs = ev.meta?.llmTtftMs as number | undefined;
            const ttsMs = ev.meta?.ttsFirstMs as number | undefined;
            const e2eMs = ev.meta?.totalE2eMs as number | undefined;

            return (
              <div key={ev.id} className={`feed-item ${ev.type}`}>
                <div className="feed-meta">
                  <span className="row" style={{ gap: 8 }}>
                    <span className={badgeClass}>{BADGE_LABEL[ev.type]}</span>
                    {ev.speaker && <strong>{ev.speaker}</strong>}
                  </span>
                  <span className="mono">
                    {e2eMs ? `E2E ${e2eMs}ms` : ""}
                    {sttMs ? ` · STT ${sttMs}ms` : ""}
                    {llmMs ? ` · TTFT ${llmMs}ms` : ""}
                    {ttsMs ? ` · TTS ${ttsMs}ms` : ""}
                    {" · "}
                    {new Date(ev.timestamp).toLocaleTimeString("vi-VN")}
                  </span>
                </div>
                <div>{ev.text}</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
