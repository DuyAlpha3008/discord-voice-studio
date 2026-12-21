import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SecretsStore } from "../src/config/secretsStore.js";

describe("SecretsStore", () => {
  it("falls back to env key, masks properly, and persists saved key", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "secrets-test-"));
    const filePath = path.join(tmpDir, "secrets.json");

    const store = new SecretsStore(filePath, "AIzaEnvFallback9999");
    expect(store.getGeminiApiKey()).toBe("AIzaEnvFallback9999");
    expect(store.getGeminiKeyMask()).toBe("AIza...9999");

    store.setGeminiApiKey("AIzaWebStudio1234");
    expect(store.getGeminiApiKey()).toBe("AIzaWebStudio1234");
    expect(store.getGeminiKeyMask()).toBe("AIza...1234");

    const reloaded = new SecretsStore(filePath, "AIzaEnvFallback9999");
    expect(reloaded.getGeminiApiKey()).toBe("AIzaWebStudio1234");

    store.setGeminiApiKey("");
    expect(store.getGeminiApiKey()).toBe("AIzaEnvFallback9999");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
