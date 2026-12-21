import fs from "node:fs";
import path from "node:path";

interface SecretsFile {
  geminiApiKey?: string;
}

export class SecretsStore {
  private readonly filePath: string;
  private readonly envFallbackGeminiKey: string;
  private savedGeminiKey = "";

  constructor(filePath: string, envFallbackGeminiKey = "") {
    this.filePath = filePath;
    this.envFallbackGeminiKey = envFallbackGeminiKey.trim();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as SecretsFile;
      if (typeof parsed.geminiApiKey === "string") {
        this.savedGeminiKey = parsed.geminiApiKey.trim();
      }
    } catch {
      this.savedGeminiKey = "";
    }
  }

  private writeAtomic(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    const payload: SecretsFile = {
      geminiApiKey: this.savedGeminiKey,
    };
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }

  getGeminiApiKey(): string {
    return this.savedGeminiKey || this.envFallbackGeminiKey;
  }

  setGeminiApiKey(apiKey: string): void {
    this.savedGeminiKey = apiKey.trim();
    this.writeAtomic();
  }

  getGeminiKeyMask(): string | null {
    const key = this.getGeminiApiKey();
    if (!key) return null;
    if (key.length <= 8) return "****";
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  }
}
