import { describe, expect, it } from "vitest";
import {
  buildGeminiPayload,
  GeminiLLMProvider,
  resolveGeminiStreamUrl,
} from "../src/providers/geminiLlm.js";

describe("GeminiLLMProvider", () => {
  it("builds generativelanguage.googleapis.com stream URL by default and supports custom baseUrl", () => {
    expect(resolveGeminiStreamUrl("AQ.Ab8SampleKey", "gemini-3.1-flash-lite-preview")).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:streamGenerateContent?alt=sse"
    );
    expect(
      resolveGeminiStreamUrl(
        "AQ.Ab8SampleKey",
        "gemini-3.1-flash-lite-preview",
        "https://aiplatform.googleapis.com/v1beta1/publishers/google"
      )
    ).toBe(
      "https://aiplatform.googleapis.com/v1beta1/publishers/google/models/gemini-3.1-flash-lite-preview:streamGenerateContent?alt=sse"
    );
  });

  it("extracts systemInstruction, drops leading model turns, and merges consecutive user turns", () => {
    const payload = buildGeminiPayload([
      { role: "system", content: "Bạn là Duy." },
      { role: "assistant", content: "Tin cũ bị cắt cửa sổ" },
      { role: "user", content: "[Minh]: Alo" },
      { role: "user", content: "[Lan]: Có nhà không?" },
      { role: "assistant", content: "Có nhé!" },
    ]);

    expect(payload.systemInstruction?.parts[0]?.text).toBe("Bạn là Duy.");
    expect(payload.contents).toEqual([
      { role: "user", parts: [{ text: "[Minh]: Alo\n[Lan]: Có nhà không?" }] },
      { role: "model", parts: [{ text: "Có nhé!" }] },
    ]);
  });

  it("throws a clear error when GEMINI_API_KEY is missing", async () => {
    const provider = new GeminiLLMProvider(() => "");
    const iter = provider.streamChat(
      [{ role: "user", content: "Chào Duy" }],
      { model: "gemini-3.1-flash-lite-preview", think: false, numCtx: 4096 },
      new AbortController().signal
    );

    await expect(async () => {
      for await (const _chunk of iter) {
        // unreachable
      }
    }).rejects.toThrow("GEMINI_API_KEY");
  });

  it("parses chunked SSE streams, filters thought parts, and passes x-goog-api-key header", async () => {
    let capturedUrl = "";
    let capturedKey = "";

    const sseChunks = [
      'data: {"candidates":[{"content":{"parts":[{"text":"internal thought","thought":true},{"text":"Chào bạn, "}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"mình là "}]}}]}\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"Duy đây."}]}}]}\n\n',
    ];

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedKey = headers["x-goog-api-key"];

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const allBytes = encoder.encode(sseChunks.join(""));
          controller.enqueue(allBytes.slice(0, 22));
          controller.enqueue(allBytes.slice(22, 95));
          controller.enqueue(allBytes.slice(95));
          controller.close();
        },
      });

      return new Response(stream, { status: 200 });
    };

    const provider = new GeminiLLMProvider(() => "AQ.TestExpressKey1234", {
      fetchImpl: fakeFetch,
    });

    const parts: string[] = [];
    for await (const token of provider.streamChat(
      [
        { role: "system", content: "Ngắn gọn." },
        { role: "user", content: "Giới thiệu đi" },
      ],
      { model: "gemini-3.1-flash-lite-preview", think: false, numCtx: 4096 },
      new AbortController().signal
    )) {
      parts.push(token);
    }

    expect(capturedUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:streamGenerateContent?alt=sse"
    );
    expect(capturedKey).toBe("AQ.TestExpressKey1234");
    expect(parts.join("")).toBe("Chào bạn, mình là Duy đây.");
  });
});
