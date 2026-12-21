import { describe, expect, it } from "vitest";
import { sanitizeMessageForSpeech } from "../src/discord/textChannelReader.js";

describe("sanitizeMessageForSpeech", () => {
  it("resolves mentions, channels, URLs, code blocks, and custom emojis", () => {
    const input =
      "Hey <@123456> xem giúp mình <#987654> lỗi ở https://example.com/logs <:pepe:111222> ```const x = 1;``` nhé!";
    const output = sanitizeMessageForSpeech(input, {
      resolveUserName: (id) => (id === "123456" ? "Minh" : undefined),
      resolveChannelName: (id) => (id === "987654" ? "dev-backend" : undefined),
    });

    expect(output).toContain("Minh");
    expect(output).toContain("kênh dev-backend");
    expect(output).toContain("một đường link");
    expect(output).toContain("đã gửi một đoạn code");
    expect(output).not.toContain("111222");
    expect(output).not.toContain("https://");
  });

  it("truncates overly long messages cleanly", () => {
    const longMsg = "a ".repeat(200);
    const output = sanitizeMessageForSpeech(longMsg);
    expect(output.length).toBeLessThanOrEqual(280);
    expect(output.endsWith("...")).toBe(true);
  });
});
