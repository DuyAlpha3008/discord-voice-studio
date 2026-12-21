import cors from "cors";
import { Client } from "discord.js";
import express, { Express, Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { EnvConfig, REPO_ROOT } from "../config/env.js";
import { SecretsStore } from "../config/secretsStore.js";
import { SettingsSchema, SettingsStore } from "../config/settingsStore.js";
import { VoiceManager } from "../discord/voiceManager.js";
import { VoiceOrchestrator } from "../pipeline/orchestrator.js";
import { OllamaLLMProvider } from "../providers/ollamaLlm.js";
import { LocalTTSProvider } from "../providers/localTts.js";
import { WsHub } from "./wsHub.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const rvcUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 },
});

export function createHttpApi(deps: {
  env: EnvConfig;
  client: Client;
  settingsStore: SettingsStore;
  secretsStore: SecretsStore;
  voiceManager: VoiceManager;
  orchestrator: VoiceOrchestrator;
  ollama: OllamaLLMProvider;
  tts: LocalTTSProvider;
  wsHub: WsHub;
}): Express {
  const {
    env,
    client,
    settingsStore,
    secretsStore,
    voiceManager,
    orchestrator,
    ollama,
    tts,
    wsHub,
  } = deps;
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/status", async (_req: Request, res: Response) => {
    let aiHealth: Record<string, unknown> = { ok: false };
    try {
      const resp = await fetch(`${env.AI_SERVER_URL}/health`, {
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        aiHealth = (await resp.json()) as Record<string, unknown>;
      }
    } catch {
      aiHealth = { ok: false };
    }

    const ollamaStatus = await ollama.listModels();
    res.json({
      discord: {
        configured: Boolean(env.DISCORD_TOKEN),
        ready: client.isReady(),
        botTag: client.user?.tag ?? null,
      },
      voice: voiceManager.getStatus(),
      aiServer: aiHealth,
      ollama: {
        reachable: ollamaStatus.reachable,
        modelCount: ollamaStatus.models.length,
      },
      gemini: {
        configured: Boolean(secretsStore.getGeminiApiKey()),
        maskedKey: secretsStore.getGeminiKeyMask(),
      },
      settings: settingsStore.get(),
    });
  });

  app.post("/api/secrets/gemini-key", (req: Request, res: Response) => {
    const apiKey = typeof (req.body as { apiKey?: unknown }).apiKey === "string"
      ? (req.body as { apiKey: string }).apiKey.trim()
      : "";
    secretsStore.setGeminiApiKey(apiKey);
    const configured = Boolean(secretsStore.getGeminiApiKey());
    const maskedKey = secretsStore.getGeminiKeyMask();
    wsHub.publish(
      "log",
      apiKey ? "Updated Gemini API key from Web Studio" : "Cleared saved Gemini API key"
    );
    res.json({ ok: true, configured, maskedKey });
  });

  app.get("/api/settings", (_req: Request, res: Response) => {
    res.json(settingsStore.get());
  });

  app.patch("/api/settings", (req: Request, res: Response) => {
    try {
      const partialSchema = SettingsSchema.partial();
      const parsed = partialSchema.parse(req.body);
      const updated = settingsStore.patch(parsed);
      wsHub.publish("settings", "Settings updated from Web Studio", {
        meta: { settings: updated },
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: msg });
    }
  });

  app.get("/api/models", async (_req: Request, res: Response) => {
    const status = await ollama.listModels();
    res.json(status);
  });

  app.get("/api/discord/channels", (_req: Request, res: Response) => {
    res.json({ guilds: voiceManager.listGuildChannels() });
  });

  app.post("/api/discord/join", async (req: Request, res: Response) => {
    const { guildId, channelId } = req.body as { guildId?: string; channelId?: string };
    if (!guildId || !channelId) {
      res.status(400).json({ error: "guildId and channelId are required" });
      return;
    }
    try {
      const status = await voiceManager.joinByIds(guildId, channelId);
      wsHub.publish("log", `Joined Voice Channel #${status.channelName ?? channelId}`);
      res.json(status);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/discord/leave", (_req: Request, res: Response) => {
    const status = voiceManager.leave();
    wsHub.publish("log", "Left Voice Channel from Web Studio");
    res.json(status);
  });

  app.post("/api/discord/stop", (_req: Request, res: Response) => {
    orchestrator.interruptCurrentResponse("Stopped from Web Studio");
    res.json({ ok: true });
  });

  app.post("/api/discord/memory/clear", (_req: Request, res: Response) => {
    orchestrator.clearMemory();
    res.json({ ok: true });
  });

  app.post("/api/discord/text-channel", (req: Request, res: Response) => {
    try {
      const { guildId, channelId, mode } = req.body as {
        guildId?: string | null;
        channelId?: string | null;
        mode?: "read_aloud" | "ask_on_wake" | "both";
      };
      const updated = settingsStore.patch({
        activeTextGuildId: guildId ?? null,
        activeTextChannelId: channelId ?? null,
        ...(mode ? { textChannelMode: mode } : {}),
      });
      wsHub.publish(
        "log",
        updated.activeTextChannelId
          ? `Text reader bound to channel ${updated.activeTextChannelId} (${updated.textChannelMode})`
          : "Text reader unbound"
      );
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: msg });
    }
  });

  app.get("/api/voices", async (_req: Request, res: Response) => {
    try {
      const resp = await fetch(`${env.AI_SERVER_URL}/voices`, {
        signal: AbortSignal.timeout(3000),
      });
      const data = await resp.json();
      res.status(resp.status).json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: `AI Server unreachable: ${msg}`, voices: [] });
    }
  });

  app.post(
    "/api/voices/register",
    upload.single("audio"),
    async (req: Request, res: Response) => {
      const name = String((req.body as { name?: string }).name ?? "").trim();
      const maxDuration = String(
        (req.body as { max_duration_sec?: string }).max_duration_sec ?? "8"
      );
      if (!name || !req.file) {
        res.status(400).json({ error: "Both voice name and audio file are required" });
        return;
      }

      try {
        const form = new FormData();
        const blob = new Blob([new Uint8Array(req.file.buffer)], {
          type: req.file.mimetype || "audio/webm",
        });
        form.append("name", name);
        form.append("max_duration_sec", maxDuration);
        form.append("audio", blob, req.file.originalname || "sample.webm");

        const resp = await fetch(`${env.AI_SERVER_URL}/voices/register`, {
          method: "POST",
          body: form,
        });
        const data = (await resp.json()) as Record<string, unknown>;
        if (resp.ok) {
          settingsStore.patch({ activeVoice: name });
          wsHub.publish("log", `Registered and activated voice profile "${name}"`);
        }
        res.status(resp.status).json(data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(502).json({ error: `AI Server unreachable: ${msg}` });
      }
    }
  );

  app.delete("/api/voices/:name", async (req: Request, res: Response) => {
    try {
      const name = String(req.params.name ?? "");
      const resp = await fetch(
        `${env.AI_SERVER_URL}/voices/${encodeURIComponent(name)}`,
        { method: "DELETE" }
      );
      const data = await resp.json();
      res.status(resp.status).json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  app.get("/api/rvc/models", async (_req: Request, res: Response) => {
    try {
      const resp = await fetch(`${env.AI_SERVER_URL}/rvc/models`, {
        signal: AbortSignal.timeout(3000),
      });
      const data = await resp.json();
      res.status(resp.status).json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        error: `AI Server unreachable: ${msg}`,
        models: [],
        worker: { online: false, applio_installed: false },
      });
    }
  });

  app.post(
    "/api/rvc/models/upload",
    rvcUpload.fields([
      { name: "pth_file", maxCount: 1 },
      { name: "index_file", maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      const name = String((req.body as { name?: string }).name ?? "").trim();
      const files = req.files as
        | Record<string, Express.Multer.File[]>
        | undefined;
      const pthFile = files?.pth_file?.[0];
      const indexFile = files?.index_file?.[0];

      if (!name || !pthFile) {
        res.status(400).json({ error: "Both model name and .pth file are required" });
        return;
      }

      try {
        const form = new FormData();
        form.append("name", name);
        form.append(
          "pth_file",
          new Blob([new Uint8Array(pthFile.buffer)], {
            type: pthFile.mimetype || "application/octet-stream",
          }),
          pthFile.originalname || `${name}.pth`
        );
        if (indexFile) {
          form.append(
            "index_file",
            new Blob([new Uint8Array(indexFile.buffer)], {
              type: indexFile.mimetype || "application/octet-stream",
            }),
            indexFile.originalname || `${name}.index`
          );
        }

        const resp = await fetch(`${env.AI_SERVER_URL}/rvc/models/upload`, {
          method: "POST",
          body: form,
        });
        const data = (await resp.json()) as Record<string, unknown>;
        if (resp.ok) {
          settingsStore.patch({ rvcModel: name, rvcEnabled: true });
          wsHub.publish("log", `Uploaded and activated RVC model "${name}"`);
        }
        res.status(resp.status).json(data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(502).json({ error: `AI Server unreachable: ${msg}` });
      }
    }
  );

  app.delete("/api/rvc/models/:name", async (req: Request, res: Response) => {
    try {
      const name = String(req.params.name ?? "");
      const resp = await fetch(
        `${env.AI_SERVER_URL}/rvc/models/${encodeURIComponent(name)}`,
        { method: "DELETE" }
      );
      const data = await resp.json();
      if (resp.ok && settingsStore.get().rvcModel === name) {
        settingsStore.patch({ rvcModel: "", rvcEnabled: false });
      }
      res.status(resp.status).json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  app.post("/api/test/tts", async (req: Request, res: Response) => {
    const { text, voiceName, speakInDiscord } = req.body as {
      text?: string;
      voiceName?: string;
      speakInDiscord?: boolean;
    };
    const cleaned = (text ?? "").trim();
    if (!cleaned) {
      res.status(400).json({ error: "Text is required" });
      return;
    }

    const settings = settingsStore.get();
    try {
      const wav = await tts.synthesize(
        cleaned,
        {
          voiceName: voiceName || settings.activeVoice,
          speed: settings.ttsSpeed,
          ttsDevice: settings.ttsDevice,
          rvcEnabled: settings.rvcEnabled,
          rvcModel: settings.rvcModel,
          rvcPitch: settings.rvcPitch,
          rvcIndexRate: settings.rvcIndexRate,
          rvcProtect: settings.rvcProtect,
        },
        AbortSignal.timeout(45_000)
      );

      if (speakInDiscord && voiceManager.isConnected) {
        voiceManager.enqueueAudio(wav, cleaned);
        wsHub.publish("reply", cleaned, {
          speaker: "Duy AI (Test)",
          meta: { source: "web_tts_test" },
        });
      }

      res.setHeader("Content-Type", "audio/wav");
      res.send(wav);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  app.post("/api/test/chat", async (req: Request, res: Response) => {
    const { text, speaker, speakInDiscord } = req.body as {
      text?: string;
      speaker?: string;
      speakInDiscord?: boolean;
    };
    const cleaned = (text ?? "").trim();
    if (!cleaned) {
      res.status(400).json({ error: "Text is required" });
      return;
    }

    try {
      const result = await orchestrator.testTextChat(
        speaker || "Tester",
        cleaned,
        Boolean(speakInDiscord)
      );
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  const webDistDir = path.join(REPO_ROOT, "web", "dist");
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get("*", (req: Request, res: Response, next) => {
      if (req.path.startsWith("/api") || req.path.startsWith("/ws")) {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  }

  return app;
}
