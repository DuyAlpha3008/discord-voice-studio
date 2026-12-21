import { TTSOptions, TTSProvider } from "./interfaces.js";

export class LocalTTSProvider implements TTSProvider {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async synthesize(
    text: string,
    options: TTSOptions,
    signal: AbortSignal
  ): Promise<Buffer> {
    const res = await fetch(`${this.baseUrl}/tts/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice_name: options.voiceName,
        speed: options.speed,
        tts_device: options.ttsDevice,
        rvc_enabled: options.rvcEnabled ?? false,
        rvc_model: options.rvcModel ?? "",
        rvc_pitch: options.rvcPitch ?? 0,
        rvc_index_rate: options.rvcIndexRate ?? 0.75,
        rvc_protect: options.rvcProtect ?? 0.33,
      }),
      signal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`TTS HTTP ${res.status}: ${detail}`);
    }

    const arrBuf = await res.arrayBuffer();
    return Buffer.from(arrBuf);
  }
}
