/**
 * Incremental token buffer that emits speakable Vietnamese sentences as soon as
 * punctuation boundaries arrive, avoiding premature splits on decimals (v1.2)
 * or domains (node.js).
 */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/[#>_~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class SentenceChunker {
  private buffer = "";
  private readonly minClauseWords: number;

  constructor(minClauseWords = 14) {
    this.minClauseWords = minClauseWords;
  }

  push(token: string): string[] {
    this.buffer += token;
    const ready: string[] = [];

    while (true) {
      const splitIdx = this.findBoundaryIndex(this.buffer);
      if (splitIdx === -1) break;

      const rawChunk = this.buffer.slice(0, splitIdx + 1);
      this.buffer = this.buffer.slice(splitIdx + 1);
      const cleaned = cleanForSpeech(rawChunk);
      if (cleaned) {
        ready.push(cleaned);
      }
    }

    return ready;
  }

  flush(): string | null {
    const cleaned = cleanForSpeech(this.buffer);
    this.buffer = "";
    return cleaned || null;
  }

  reset(): void {
    this.buffer = "";
  }

  private findBoundaryIndex(text: string): number {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (ch === "\n") {
        if (text.slice(0, i).trim().length > 0) {
          return i;
        }
        continue;
      }

      if (ch === "!" || ch === "?" || ch === ";") {
        const next = text[i + 1];
        if (next === undefined || /\s/.test(next)) {
          return i;
        }
      }

      if (ch === ".") {
        const prev = text[i - 1] ?? "";
        const next = text[i + 1] ?? "";
        // Avoid splitting numbers like 1.5, v2.0, or domains like node.js
        const isDecimalOrDomain = /[0-9a-zA-Z]/.test(prev) && /[0-9a-zA-Z]/.test(next);
        if (isDecimalOrDomain) continue;
        if (next === "" || /\s/.test(next)) {
          const prefix = text.slice(0, i).trim();
          // Don't flush single short abbreviations or numbers like "1."
          if (prefix.length >= 3 && !/^\d+$/.test(prefix)) {
            return i;
          }
        }
      }

      if (ch === ",") {
        const next = text[i + 1] ?? "";
        if (next === "" || /\s/.test(next)) {
          const words = text.slice(0, i).trim().split(/\s+/).filter(Boolean);
          if (words.length >= this.minClauseWords) {
            return i;
          }
        }
      }
    }

    return -1;
  }
}
