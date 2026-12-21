import { STTProvider, STTResult } from "./interfaces.js";

export class LocalSTTProvider implements STTProvider {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async transcribe(
    wavBuffer: Buffer,
    options: { initialPrompt: string; language?: string; model?: string },
    signal?: AbortSignal
  ): Promise<STTResult> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" });
    form.append("audio", blob, "utterance.wav");
    form.append("initial_prompt", options.initialPrompt);
    form.append("language", options.language ?? "vi");
    if (options.model) {
      form.append("model", options.model);
    }

    const res = await fetch(`${this.baseUrl}/stt`, {
      method: "POST",
      body: form,
      signal,
    });

    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`STT HTTP ${res.status}: ${detail}`);
    }

    const data = (await res.json()) as {
      text?: string;
      language?: string;
      duration_ms?: number;
    };

    return {
      text: (data.text ?? "").trim(),
      language: data.language ?? "vi",
      durationMs: data.duration_ms ?? 0,
    };
  }
}
