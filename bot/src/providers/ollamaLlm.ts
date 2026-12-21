import { LLMChatMessage, LLMProvider } from "./interfaces.js";

export interface OllamaModelInfo {
  name: string;
  sizeGb: number;
  parameterSize: string | null;
  quantization: string | null;
}

export class OllamaLLMProvider implements LLMProvider {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async *streamChat(
    messages: LLMChatMessage[],
    options: { model: string; think: boolean; numCtx: number },
    signal: AbortSignal
  ): AsyncIterable<string> {
    const payload: Record<string, unknown> = {
      model: options.model,
      messages,
      stream: true,
      think: options.think,
      options: {
        num_ctx: options.numCtx,
        temperature: 0.7,
      },
    };

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Ollama HTTP ${res.status}: ${detail || "No response body"}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let lineBuffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        lineBuffer += decoder.decode(value, { stream: true });

        let newlineIdx = lineBuffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const line = lineBuffer.slice(0, newlineIdx).trim();
          lineBuffer = lineBuffer.slice(newlineIdx + 1);

          if (line) {
            const parsed = JSON.parse(line) as {
              message?: { content?: string };
              done?: boolean;
              error?: string;
            };
            if (parsed.error) {
              throw new Error(`Ollama stream error: ${parsed.error}`);
            }
            if (parsed.message?.content) {
              yield parsed.message.content;
            }
          }
          newlineIdx = lineBuffer.indexOf("\n");
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async listModels(): Promise<{ reachable: boolean; models: OllamaModelInfo[] }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        return { reachable: false, models: [] };
      }
      const data = (await res.json()) as {
        models?: Array<{
          name: string;
          size?: number;
          details?: { parameter_size?: string; quantization_level?: string };
        }>;
      };
      const models = (data.models ?? []).map((m) => ({
        name: m.name,
        sizeGb: m.size ? Number((m.size / 1024 ** 3).toFixed(2)) : 0,
        parameterSize: m.details?.parameter_size ?? null,
        quantization: m.details?.quantization_level ?? null,
      }));
      return { reachable: true, models };
    } catch {
      return { reachable: false, models: [] };
    }
  }
}
