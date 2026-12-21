export interface WakeWordResult {
  matched: boolean;
  wakeWordUsed: string | null;
  cleanedQuery: string;
  reason: "disabled" | "matched_wake_word" | "follow_up_window" | "no_wake_word";
}

export function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normalizeViText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[.,!?;:"'()\[\]{}…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function expandPhoneticVariants(phrase: string): string[] {
  const base = normalizeViText(phrase);
  const noTone = stripDiacritics(base);
  const variants = new Set<string>([base, noTone]);

  // Whisper occasionally transcribes "duy" as "zuy", "giuy", or "juy".
  for (const variant of [base, noTone]) {
    if (/\bduy\b/.test(variant)) {
      variants.add(variant.replace(/\bduy\b/g, "zuy"));
      variants.add(variant.replace(/\bduy\b/g, "giuy"));
      variants.add(variant.replace(/\bduy\b/g, "juy"));
    }
  }
  return Array.from(variants);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripLeadingWakeWord(original: string, normalizedCandidate: string): string {
  const tokens = normalizedCandidate.split(" ").filter(Boolean);
  if (tokens.length === 0) return original.trim();

  // Strip the matching number of words from the start when wake word appears at start,
  // preserving Vietnamese diacritics in the user's remaining query.
  const wordRegex = new RegExp(
    `^\\s*(?:${tokens.map(() => "[\\p{L}\\p{N}_-]+").join("[\\s,.:;!?-]+")})[\\s,.:;!?-]*`,
    "iu"
  );
  const originalNormPrefix = normalizeViText(
    original
      .trim()
      .split(/\s+/)
      .slice(0, tokens.length)
      .join(" ")
  );
  if (
    originalNormPrefix === normalizedCandidate ||
    stripDiacritics(originalNormPrefix) === stripDiacritics(normalizedCandidate)
  ) {
    return original.replace(wordRegex, "").trim();
  }

  return original.trim();
}

export function matchWakeWord(
  transcript: string,
  wakeWords: string[],
  options: { enabled: boolean; inFollowUpWindow?: boolean }
): WakeWordResult {
  const trimmed = transcript.trim();
  if (!trimmed) {
    return {
      matched: false,
      wakeWordUsed: null,
      cleanedQuery: "",
      reason: "no_wake_word",
    };
  }

  if (!options.enabled) {
    return {
      matched: true,
      wakeWordUsed: null,
      cleanedQuery: trimmed,
      reason: "disabled",
    };
  }

  const normTranscript = normalizeViText(trimmed);
  const noToneTranscript = stripDiacritics(normTranscript);

  for (const wakeWord of wakeWords) {
    const candidates = expandPhoneticVariants(wakeWord);
    for (const candidate of candidates) {
      const pattern = new RegExp(`(^|\\s)${escapeRegExp(candidate)}(\\s|$)`, "i");
      if (pattern.test(normTranscript) || pattern.test(noToneTranscript)) {
        const cleanedQuery = stripLeadingWakeWord(trimmed, candidate);
        return {
          matched: true,
          wakeWordUsed: wakeWord,
          cleanedQuery,
          reason: "matched_wake_word",
        };
      }
    }
  }

  if (options.inFollowUpWindow) {
    return {
      matched: true,
      wakeWordUsed: null,
      cleanedQuery: trimmed,
      reason: "follow_up_window",
    };
  }

  return {
    matched: false,
    wakeWordUsed: null,
    cleanedQuery: "",
    reason: "no_wake_word",
  };
}

export function isStopCommand(transcript: string, stopWords: string[]): boolean {
  const norm = normalizeViText(transcript);
  const noTone = stripDiacritics(norm);
  if (!norm) return false;

  for (const phrase of stopWords) {
    const pNorm = normalizeViText(phrase);
    const pNoTone = stripDiacritics(pNorm);
    if (!pNorm) continue;
    const re = new RegExp(`(^|\\s)${escapeRegExp(pNorm)}(\\s|$)`, "i");
    const reNoTone = new RegExp(`(^|\\s)${escapeRegExp(pNoTone)}(\\s|$)`, "i");
    if (re.test(norm) || reNoTone.test(noTone)) {
      return true;
    }
  }
  return false;
}

export class FollowUpTracker {
  private readonly expiresAtByUser = new Map<string, number>();

  markActive(userId: string, windowSec: number, nowMs = Date.now()): void {
    if (windowSec <= 0) {
      this.expiresAtByUser.delete(userId);
      return;
    }
    this.expiresAtByUser.set(userId, nowMs + windowSec * 1000);
  }

  isActive(userId: string, nowMs = Date.now()): boolean {
    const expiry = this.expiresAtByUser.get(userId);
    if (!expiry) return false;
    if (nowMs > expiry) {
      this.expiresAtByUser.delete(userId);
      return false;
    }
    return true;
  }

  clear(userId?: string): void {
    if (userId) {
      this.expiresAtByUser.delete(userId);
    } else {
      this.expiresAtByUser.clear();
    }
  }
}
