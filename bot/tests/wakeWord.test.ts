import { describe, expect, it } from "vitest";
import {
  FollowUpTracker,
  isStopCommand,
  matchWakeWord,
} from "../src/pipeline/wakeWord.js";

const DEFAULT_WAKE_WORDS = ["này duy", "duy ơi", "ê duy", "hey duy"];

describe("wakeWord", () => {
  it("matches exact wake word and strips leading phrase", () => {
    const res = matchWakeWord("Này Duy, giải thích Docker Compose với", DEFAULT_WAKE_WORDS, {
      enabled: true,
    });
    expect(res.matched).toBe(true);
    expect(res.wakeWordUsed).toBe("này duy");
    expect(res.cleanedQuery).toBe("giải thích Docker Compose với");
    expect(res.reason).toBe("matched_wake_word");
  });

  it("matches without Vietnamese diacritics and phonetic variants", () => {
    const noTone = matchWakeWord("nay duy may gio roi", DEFAULT_WAKE_WORDS, {
      enabled: true,
    });
    expect(noTone.matched).toBe(true);
    expect(noTone.cleanedQuery).toBe("may gio roi");

    const variant = matchWakeWord("Này zuy ơi check log server giùm", DEFAULT_WAKE_WORDS, {
      enabled: true,
    });
    expect(variant.matched).toBe(true);
  });

  it("ignores normal chatter when wake word is absent", () => {
    const res = matchWakeWord("Ê ông kia vào làm ván game không", DEFAULT_WAKE_WORDS, {
      enabled: true,
      inFollowUpWindow: false,
    });
    expect(res.matched).toBe(false);
    expect(res.reason).toBe("no_wake_word");
  });

  it("returns empty cleanedQuery when user only calls wake word", () => {
    const res = matchWakeWord("Này Duy!", DEFAULT_WAKE_WORDS, {
      enabled: true,
    });
    expect(res.matched).toBe(true);
    expect(res.cleanedQuery).toBe("");
  });

  it("allows follow-up messages inside active follow-up window", () => {
    const tracker = new FollowUpTracker();
    tracker.markActive("user-1", 10, 1000);
    expect(tracker.isActive("user-1", 5000)).toBe(true);
    expect(tracker.isActive("user-1", 12000)).toBe(false);

    const res = matchWakeWord("thế còn Kubernetes thì sao?", DEFAULT_WAKE_WORDS, {
      enabled: true,
      inFollowUpWindow: true,
    });
    expect(res.matched).toBe(true);
    expect(res.reason).toBe("follow_up_window");
    expect(res.cleanedQuery).toBe("thế còn Kubernetes thì sao?");
  });

  it("detects stop commands with or without diacritics", () => {
    expect(isStopCommand("Dừng lại đi!", ["dừng lại", "thôi", "stop"])).toBe(true);
    expect(isStopCommand("dung lai", ["dừng lại", "thôi", "stop"])).toBe(true);
    expect(isStopCommand("tiếp tục đi", ["dừng lại", "thôi", "stop"])).toBe(false);
  });
});
