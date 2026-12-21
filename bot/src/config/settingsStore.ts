import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const TextChannelModeSchema = z.enum(["read_aloud", "ask_on_wake", "both"]);
export type TextChannelMode = z.infer<typeof TextChannelModeSchema>;

export const LlmProviderSchema = z.enum(["ollama", "gemini"]);
export type LlmProviderType = z.infer<typeof LlmProviderSchema>;

export const SettingsSchema = z.object({
  wakeWordEnabled: z.boolean().default(true),
  wakeWords: z
    .array(z.string().trim().min(1).max(40))
    .min(1)
    .default(["này duy", "duy ơi", "ê duy", "hey duy"]),
  stopWords: z
    .array(z.string().trim().min(1).max(40))
    .default(["dừng lại", "thôi", "im đi", "stop"]),
  followUpWindowSec: z.number().min(0).max(60).default(0),
  activeTextChannelId: z.string().nullable().default(null),
  activeTextGuildId: z.string().nullable().default(null),
  textChannelMode: TextChannelModeSchema.default("read_aloud"),
  readAuthorName: z.boolean().default(false),
  llmProvider: LlmProviderSchema.default("ollama"),
  ollamaModel: z.string().trim().min(1).default("qwen3:8b"),
  geminiModel: z.string().trim().min(1).max(80).default("gemini-3.1-flash-lite-preview"),
  ollamaThink: z.boolean().default(false),
  ollamaNumCtx: z.number().int().min(1024).max(32768).default(4096),
  sttModel: z
    .enum(["large-v3-turbo", "medium", "PhoWhisper-medium", "small", "base", "tiny"])
    .default("large-v3-turbo"),
  ttsDevice: z.enum(["cpu", "cuda"]).default("cpu"),
  activeVoice: z.string().trim().min(1).max(40).default("my_voice"),
  ttsSpeed: z.number().min(0.6).max(1.6).default(1.0),
  rvcEnabled: z.boolean().default(false),
  rvcModel: z.string().trim().max(40).default(""),
  rvcPitch: z.number().int().min(-12).max(12).default(0),
  rvcIndexRate: z.number().min(0).max(1).default(0.75),
  rvcProtect: z.number().min(0).max(0.5).default(0.33),
  vadSilenceMs: z.number().int().min(250).max(2000).default(600),
  minSpeechMs: z.number().int().min(150).max(1500).default(350),
  muted: z.boolean().default(false),
  whisperKeywords: z
    .string()
    .max(500)
    .default(
      "này duy, Duy ơi, Docker, Kubernetes, TypeScript, Python, API, Git, server, bug, deploy, Discord"
    ),
  systemPrompt: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .default(
      "Bạn là Duy, đang trò chuyện trực tiếp bằng giọng nói trên Discord với bạn bè. Trả lời bằng tiếng Việt tự nhiên, gần gũi, có thể dùng thuật ngữ IT tiếng Anh khi phù hợp. Chỉ trả lời ngắn gọn từ 1 đến 3 câu như văn nói, không dùng markdown, không liệt kê gạch đầu dòng, không đọc ký tự đặc biệt hay code block."
    ),
});

export type BotSettings = z.infer<typeof SettingsSchema>;
export type SettingsPatch = Partial<BotSettings>;

export class SettingsStore extends EventEmitter {
  private readonly filePath: string;
  private current: BotSettings;

  constructor(filePath: string) {
    super();
    this.filePath = filePath;
    this.current = this.loadFromDisk();
  }

  private loadFromDisk(): BotSettings {
    if (!fs.existsSync(this.filePath)) {
      const defaults = SettingsSchema.parse({});
      this.writeAtomic(defaults);
      return defaults;
    }

    const raw = fs.readFileSync(this.filePath, "utf8");
    const parsedJson = JSON.parse(raw) as unknown;
    return SettingsSchema.parse(parsedJson);
  }

  private writeAtomic(settings: BotSettings): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }

  get(): BotSettings {
    return {
      ...this.current,
      wakeWords: [...this.current.wakeWords],
      stopWords: [...this.current.stopWords],
    };
  }

  patch(updates: SettingsPatch): BotSettings {
    const merged = SettingsSchema.parse({
      ...this.current,
      ...updates,
    });
    this.current = merged;
    this.writeAtomic(merged);
    const snapshot = this.get();
    this.emit("change", snapshot);
    return snapshot;
  }
}
