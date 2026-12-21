import { Client, Events, GatewayIntentBits } from "discord.js";
import http from "node:http";
import path from "node:path";
import { loadEnv, REPO_ROOT } from "./config/env.js";
import { SecretsStore } from "./config/secretsStore.js";
import { SettingsStore } from "./config/settingsStore.js";
import { attachCommandHandlers, registerSlashCommands } from "./discord/commands.js";
import { TextChannelReader } from "./discord/textChannelReader.js";
import { VoiceManager } from "./discord/voiceManager.js";
import { VoiceOrchestrator } from "./pipeline/orchestrator.js";
import { GeminiLLMProvider } from "./providers/geminiLlm.js";
import { LocalSTTProvider } from "./providers/localStt.js";
import { LocalTTSProvider } from "./providers/localTts.js";
import { OllamaLLMProvider } from "./providers/ollamaLlm.js";
import { createHttpApi } from "./server/httpApi.js";
import { WsHub } from "./server/wsHub.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const settingsPath = path.join(REPO_ROOT, "data", "settings.json");
  const settingsStore = new SettingsStore(settingsPath);
  const secretsPath = path.join(REPO_ROOT, "data", "secrets.json");
  const secretsStore = new SecretsStore(secretsPath, env.GEMINI_API_KEY);

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  const voiceManager = new VoiceManager(client, settingsStore);
  const stt = new LocalSTTProvider(env.AI_SERVER_URL);
  const ollama = new OllamaLLMProvider(env.OLLAMA_URL);
  const gemini = new GeminiLLMProvider(() => secretsStore.getGeminiApiKey());
  const tts = new LocalTTSProvider(env.AI_SERVER_URL);

  const server = http.createServer();
  const wsHub = new WsHub(server);

  const orchestrator = new VoiceOrchestrator({
    settingsStore,
    stt,
    llmProviders: {
      ollama,
      gemini,
    },
    tts,
    voiceManager,
    wsHub,
  });

  voiceManager.on("utterance", (utterance) => {
    orchestrator.handleUtterance(utterance);
  });

  voiceManager.on("audioError", (err: Error) => {
    wsHub.publish("error", `Discord audio playback error: ${err.message}`);
  });

  const textReader = new TextChannelReader(client, settingsStore, (ev) => {
    void orchestrator.handleTextChannelMessage(ev);
  });
  textReader.attach();

  attachCommandHandlers({
    client,
    settingsStore,
    voiceManager,
    orchestrator,
    wsHub,
  });

  const app = createHttpApi({
    env,
    client,
    settingsStore,
    secretsStore,
    voiceManager,
    orchestrator,
    ollama,
    tts,
    wsHub,
  });
  server.on("request", app);

  server.listen(env.STUDIO_PORT, "127.0.0.1", () => {
    console.log(`[Studio] Web Studio & API running at http://127.0.0.1:${env.STUDIO_PORT}`);
  });

  if (!env.DISCORD_TOKEN) {
    console.warn(
      "[Discord] DISCORD_TOKEN is not set in .env. Web Studio is running in standalone/setup mode."
    );
    wsHub.publish(
      "log",
      "DISCORD_TOKEN missing in .env — Web Studio running in setup mode"
    );
    return;
  }

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Discord] Logged in as ${readyClient.user.tag}`);
    wsHub.publish("log", `Discord bot online as ${readyClient.user.tag}`);
    try {
      await registerSlashCommands(env);
      console.log("[Discord] Slash commands registered.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[Discord] Failed to register slash commands:", msg);
      wsHub.publish("error", `Slash command registration failed: ${msg}`);
    }
  });

  await client.login(env.DISCORD_TOKEN);
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
