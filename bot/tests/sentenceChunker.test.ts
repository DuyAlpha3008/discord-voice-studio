import { describe, expect, it } from "vitest";
import { cleanForSpeech, SentenceChunker } from "../src/pipeline/sentenceChunker.js";

describe("SentenceChunker", () => {
  it("emits complete Vietnamese sentences without breaking on version numbers or domains", () => {
    const chunker = new SentenceChunker();
    const tokens = [
      "Mình đang dùng ",
      "node.js v2.0 ",
      "chạy trên Docker. ",
      "Bạn thử restart ",
      "container xem sao?",
    ];

    const emitted: string[] = [];
    for (const token of tokens) {
      emitted.push(...chunker.push(token));
    }
    const tail = chunker.flush();
    if (tail) emitted.push(tail);

    expect(emitted).toEqual([
      "Mình đang dùng node.js v2.0 chạy trên Docker.",
      "Bạn thử restart container xem sao?",
    ]);
  });

  it("strips markdown formatting for clean speech", () => {
    expect(cleanForSpeech("**Chú ý:** chạy `npm test` nhé!")).toBe(
      "Chú ý: chạy npm test nhé!"
    );
  });
});
