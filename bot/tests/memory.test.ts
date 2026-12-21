import { describe, expect, it } from "vitest";
import { ConversationMemory } from "../src/pipeline/memory.js";

describe("ConversationMemory", () => {
  it("keeps sliding window and tags speakers", () => {
    const memory = new ConversationMemory(3);
    memory.addUserTurn("Hieu", "Câu 1");
    memory.addAssistantTurn("Trả lời 1");
    memory.addUserTurn("Lan", "Câu 2");
    memory.addAssistantTurn("Trả lời 2");

    const messages = memory.toOllamaMessages("SYS");
    expect(messages).toHaveLength(4); // system + 3 latest turns
    expect(messages[0]).toEqual({ role: "system", content: "SYS" });
    expect(messages[1]).toEqual({ role: "assistant", content: "Trả lời 1" });
    expect(messages[2]).toEqual({ role: "user", content: "[Lan]: Câu 2" });
  });
});
