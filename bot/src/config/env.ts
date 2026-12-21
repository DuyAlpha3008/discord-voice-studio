import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

dotenv.config({ path: path.join(REPO_ROOT, ".env") });

const EnvSchema = z.object({
  DISCORD_TOKEN: z.string().optional().default(""),
  DISCORD_CLIENT_ID: z.string().optional().default(""),
  DISCORD_GUILD_ID: z.string().optional().default(""),
  AI_SERVER_URL: z.string().url().default("http://127.0.0.1:8000"),
  OLLAMA_URL: z.string().url().default("http://127.0.0.1:11434"),
  GEMINI_API_KEY: z.string().optional().default(""),
  STUDIO_PORT: z.coerce.number().int().min(1024).max(65535).default(3001),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

export function loadEnv(): EnvConfig {
  return EnvSchema.parse(process.env);
}
