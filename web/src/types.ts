export type TextChannelMode = "read_aloud" | "ask_on_wake" | "both";
export type LlmProvider = "ollama" | "gemini";

export interface BotSettings {
  wakeWordEnabled: boolean;
  wakeWords: string[];
  stopWords: string[];
  followUpWindowSec: number;
  activeTextChannelId: string | null;
  activeTextGuildId: string | null;
  textChannelMode: TextChannelMode;
  readAuthorName: boolean;
  llmProvider: LlmProvider;
  ollamaModel: string;
  geminiModel: string;
  ollamaThink: boolean;
  ollamaNumCtx: number;
  sttModel: "large-v3-turbo" | "medium" | "PhoWhisper-medium" | "small" | "base" | "tiny";
  ttsDevice: "cpu" | "cuda";
  activeVoice: string;
  ttsSpeed: number;
  rvcEnabled: boolean;
  rvcModel: string;
  rvcPitch: number;
  rvcIndexRate: number;
  rvcProtect: number;
  vadSilenceMs: number;
  minSpeechMs: number;
  muted: boolean;
  whisperKeywords: string;
  systemPrompt: string;
}

export interface VoiceProfile {
  name: string;
  filename: string;
  duration_sec: number;
  size_bytes: number;
}

export interface RvcModelInfo {
  name: string;
  pth_path: string;
  index_path: string;
  has_index: boolean;
  size_mb: number;
}

export interface RvcWorkerStatus {
  online: boolean;
  applio_installed: boolean;
  url?: string;
}

export interface SystemStatus {
  discord: {
    configured: boolean;
    ready: boolean;
    botTag: string | null;
  };
  voice: {
    connected: boolean;
    guildId: string | null;
    guildName: string | null;
    channelId: string | null;
    channelName: string | null;
    isSpeaking: boolean;
    pendingAudioChunks: number;
  };
  aiServer: {
    ok: boolean;
    mock_mode?: boolean;
    gpu_name?: string | null;
    vram_used_gb?: number | null;
    vram_total_gb?: number | null;
    stt_loaded?: boolean;
    tts_loaded?: boolean;
    voices?: VoiceProfile[];
  };
  ollama: {
    reachable: boolean;
    modelCount: number;
  };
  gemini: {
    configured: boolean;
    maskedKey: string | null;
  };
  settings: BotSettings;
}

export interface GuildChannels {
  guildId: string;
  guildName: string;
  voiceChannels: Array<{ id: string; name: string; memberCount: number }>;
  textChannels: Array<{ id: string; name: string }>;
}

export interface OllamaModelInfo {
  name: string;
  sizeGb: number;
  parameterSize: string | null;
  quantization: string | null;
}

export interface StudioEvent {
  id: string;
  type:
    | "log"
    | "transcript"
    | "ignored"
    | "reply"
    | "text_read"
    | "barge_in"
    | "status"
    | "settings"
    | "error";
  timestamp: number;
  speaker?: string;
  text: string;
  meta?: Record<string, unknown>;
}
