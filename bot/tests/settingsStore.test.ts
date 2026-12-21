import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SettingsStore } from "../src/config/settingsStore.js";

describe("SettingsStore", () => {
  it("creates defaults, persists patches atomically, and emits change events", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "voice-bot-test-"));
    const filePath = path.join(tmpDir, "settings.json");

    const store = new SettingsStore(filePath);
    expect(store.get().ollamaModel).toBe("qwen3:8b");
    expect(store.get().wakeWords).toContain("này duy");

    let changedModel = "";
    store.on("change", (next) => {
      changedModel = next.ollamaModel;
    });

    store.patch({
      ollamaModel: "qwen2.5:7b",
      activeTextChannelId: "999888777",
      textChannelMode: "both",
    });

    expect(changedModel).toBe("qwen2.5:7b");

    const reloaded = new SettingsStore(filePath);
    expect(reloaded.get().ollamaModel).toBe("qwen2.5:7b");
    expect(reloaded.get().activeTextChannelId).toBe("999888777");
    expect(reloaded.get().textChannelMode).toBe("both");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
