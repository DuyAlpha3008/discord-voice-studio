import { LLMChatMessage, LLMProvider } from "./interfaces.js";

export interface GeminiContent {
  role: "user" | "model";
  parts: Array<{ text: string }>;
}

export interface GeminiGeneratePayload {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: GeminiContent[];
  generationConfig: {
    temperature: number;
  };
}

export function buildGeminiPayload(messages: LLMChatMessage[]): GeminiGeneratePayload {
  const systemTexts: string[] = [];
  const contents: GeminiContent[] = [];

  for (const msg of messages) {
    const text = msg.content.trim();
    if (!text) continue;

    if (msg.role === "system") {
      systemTexts.push(text);
      continue;
    }

    const role: "user" | "model" = msg.role === "assistant" ? "model" : "user";

    // Gemini requires the conversation to begin with a "user" turn.
    if (contents.length === 0 && role === "model") {
      continue;
    }

    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts[0].text = `${last.parts[0].text}\n${text}`;
    } else {
      contents.push({
        role,
        parts: [{ text }],
      });
    }
  }

  const payload: GeminiGeneratePayload = {
    contents,
    generationConfig: {
      temperature: 0.7,
    },
  };

  if (systemTexts.length > 0) {
    payload.systemInstruction = {
      parts: [{ text: systemTexts.join("\n\n") }],
    };
  }

  return payload;
}

export function resolveGeminiStreamUrl(
  _apiKey: string,
  model: string,
  customBaseUrl?: string
): string {
  const encodedModel = encodeURIComponent(model);
  const base = (
    customBaseUrl ?? "https://generativelanguage.googleapis.com/v1beta"
  ).replace(/\/+$/, "");
  return `${base}/models/${encodedModel}:streamGenerateContent?alt=sse`;
}

export class GeminiLLMProvider implements LLMProvider {
  private readonly getApiKey: () => string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl?: string;

  constructor(
    getApiKey: () => string,
    options: { fetchImpl?: typeof fetch; baseUrl?: string } = {}
  ) {
    this.getApiKey = getApiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = options.baseUrl;
  }

  async *streamChat(
    messages: LLMChatMessage[],
    options: { model: string; think: boolean; numCtx: number },
    signal: AbortSignal
  ): AsyncIterable<string> {
    const apiKey = this.getApiKey().trim();
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY chưa được cấu hình (nhập trong .env hoặc tab Models & VRAM)."
      );
    }

    const payload = buildGeminiPayload(messages);
    if (payload.contents.length === 0) {
      throw new Error("Không có nội dung hội thoại để gửi tới Gemini API.");
    }

    const url = resolveGeminiStreamUrl(apiKey, options.model, this.baseUrl);
    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}: ${detail || "No response body"}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let lineBuffer = "";

    const extractTextFromDataLine = (line: string): string | null => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return null;
      const jsonText = trimmed.slice(5).trim();
      if (!jsonText || jsonText === "[DONE]") return null;

      const parsed = JSON.parse(jsonText) as {
        error?: { message?: string };
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string; thought?: boolean }>;
          };
        }>;
      };

      if (parsed.error?.message) {
        throw new Error(`Gemini stream error: ${parsed.error.message}`);
      }

      const parts = parsed.candidates?.[0]?.content?.parts;
      if (!parts || parts.length === 0) return null;
      const chunk = parts
        .filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join("");
      return chunk || null;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        lineBuffer += decoder.decode(value, { stream: true });

        let newlineIdx = lineBuffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const rawLine = lineBuffer.slice(0, newlineIdx);
          lineBuffer = lineBuffer.slice(newlineIdx + 1);
          const chunk = extractTextFromDataLine(rawLine);
          if (chunk) yield chunk;
          newlineIdx = lineBuffer.indexOf("\n");
        }
      }

      if (lineBuffer.trim()) {
        const tailChunk = extractTextFromDataLine(lineBuffer);
        if (tailChunk) yield tailChunk;
      }
    } finally {
      reader.releaseLock();
    }
  }
}
