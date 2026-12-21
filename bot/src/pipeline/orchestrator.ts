import { BotSettings, LlmProviderType, SettingsStore } from "../config/settingsStore.js";
import { TextChannelMessageEvent } from "../discord/textChannelReader.js";
import { VoiceManager } from "../discord/voiceManager.js";
import { LLMProvider, STTProvider, TTSOptions, TTSProvider, Utterance } from "../providers/interfaces.js";
import { WsHub } from "../server/wsHub.js";
import { ConversationMemory } from "./memory.js";
import { cleanForSpeech, SentenceChunker } from "./sentenceChunker.js";
import { FollowUpTracker, isStopCommand, matchWakeWord } from "./wakeWord.js";

export interface LatencyBreakdown {
  sttMs: number;
  llmTtftMs: number;
  ttsFirstMs: number;
  totalE2eMs: number;
}

export class VoiceOrchestrator {
  private readonly settingsStore: SettingsStore;
  private readonly stt: STTProvider;
  private readonly llmProviders: Record<LlmProviderType, LLMProvider>;
  private readonly tts: TTSProvider;
  private readonly voiceManager: VoiceManager;
  private readonly wsHub: WsHub;
  private readonly memory = new ConversationMemory(12);
  private readonly followUp = new FollowUpTracker();
  private activeAbort: AbortController | null = null;
  private sttChain: Promise<void> = Promise.resolve();

  constructor(deps: {
    settingsStore: SettingsStore;
    stt: STTProvider;
    llmProviders: Record<LlmProviderType, LLMProvider>;
    tts: TTSProvider;
    voiceManager: VoiceManager;
    wsHub: WsHub;
  }) {
    this.settingsStore = deps.settingsStore;
    this.stt = deps.stt;
    this.llmProviders = deps.llmProviders;
    this.tts = deps.tts;
    this.voiceManager = deps.voiceManager;
    this.wsHub = deps.wsHub;
  }

  handleUtterance(utterance: Utterance): void {
    this.sttChain = this.sttChain
      .then(() => this.processUtterance(utterance))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.wsHub.publish("error", `Pipeline error: ${msg}`);
      });
  }

  private async processUtterance(utterance: Utterance): Promise<void> {
    const settings = this.settingsStore.get();
    if (settings.muted) return;

    const wakeHint = settings.wakeWords.join(", ");
    const initialPrompt = [wakeHint, settings.whisperKeywords]
      .filter(Boolean)
      .join(", ");

    const sttStart = Date.now();
    const sttRes = await this.stt.transcribe(utterance.wavBuffer, {
      initialPrompt,
      language: "vi",
      model: settings.sttModel,
    });
    const sttMs = Date.now() - sttStart;

    const transcript = sttRes.text.trim();
    if (!transcript) return;

    if (
      (this.activeAbort !== null || this.voiceManager.isSpeaking) &&
      isStopCommand(transcript, settings.stopWords)
    ) {
      this.interruptCurrentResponse(`Stopped by ${utterance.username}: "${transcript}"`);
      return;
    }

    const wakeMatch = matchWakeWord(transcript, settings.wakeWords, {
      enabled: settings.wakeWordEnabled,
      inFollowUpWindow: this.followUp.isActive(utterance.userId),
    });

    if (!wakeMatch.matched) {
      this.wsHub.publish("ignored", transcript, {
        speaker: utterance.username,
        meta: { sttMs, reason: wakeMatch.reason },
      });
      return;
    }

    if (this.activeAbort !== null || this.voiceManager.isSpeaking) {
      this.interruptCurrentResponse(`Barge-in by ${utterance.username}`);
    }

    this.wsHub.publish("transcript", transcript, {
      speaker: utterance.username,
      meta: {
        sttMs,
        wakeWordUsed: wakeMatch.wakeWordUsed,
        reason: wakeMatch.reason,
      },
    });

    if (!wakeMatch.cleanedQuery) {
      this.followUp.markActive(
        utterance.userId,
        Math.max(12, settings.followUpWindowSec)
      );
      await this.speakDirect("Duy đây, có chuyện gì thế?", { sttMs });
      return;
    }

    this.followUp.markActive(utterance.userId, settings.followUpWindowSec);
    await this.generateAndSpeak(utterance.username, wakeMatch.cleanedQuery, sttMs);
  }

  async handleTextChannelMessage(ev: TextChannelMessageEvent): Promise<void> {
    const settings = this.settingsStore.get();
    if (settings.muted) return;

    const wakeMatch = matchWakeWord(ev.cleanedText, settings.wakeWords, {
      enabled: true,
    });
    const shouldAskAi =
      ev.mode === "ask_on_wake"
        ? wakeMatch.matched || ev.mentionsBot
        : ev.mode === "both" && (wakeMatch.matched || ev.mentionsBot);

    if (shouldAskAi) {
      const query = wakeMatch.cleanedQuery || ev.cleanedText;
      this.wsHub.publish("transcript", `[Text #chat] ${ev.cleanedText}`, {
        speaker: ev.authorName,
        meta: { source: "text_channel", mode: ev.mode },
      });
      if (this.voiceManager.isConnected) {
        await this.generateAndSpeak(ev.authorName, query, 0);
      }
      return;
    }

    if (ev.mode === "ask_on_wake") {
      return;
    }

    const spokenLine = settings.readAuthorName
      ? `${ev.authorName} nhắn: ${ev.cleanedText}`
      : ev.cleanedText;
    this.wsHub.publish("text_read", spokenLine, {
      speaker: ev.authorName,
      meta: { channelId: ev.channelId, connected: this.voiceManager.isConnected },
    });

    if (this.voiceManager.isConnected) {
      await this.speakDirect(spokenLine);
    }
  }

  interruptCurrentResponse(reason = "Interrupted"): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.voiceManager.stopSpeaking();
    this.wsHub.publish("barge_in", reason);
  }

  clearMemory(): void {
    this.memory.clear();
    this.followUp.clear();
    this.wsHub.publish("log", "Cleared conversation memory");
  }

  private buildTtsOptions(settings: BotSettings): TTSOptions {
    return {
      voiceName: settings.activeVoice,
      speed: settings.ttsSpeed,
      ttsDevice: settings.ttsDevice,
      rvcEnabled: settings.rvcEnabled,
      rvcModel: settings.rvcModel,
      rvcPitch: settings.rvcPitch,
      rvcIndexRate: settings.rvcIndexRate,
      rvcProtect: settings.rvcProtect,
    };
  }

  async speakDirect(
    text: string,
    extraMeta: Record<string, unknown> = {}
  ): Promise<void> {
    const cleaned = cleanForSpeech(text);
    if (!cleaned) return;

    const settings = this.settingsStore.get();
    const abort = new AbortController();
    this.activeAbort = abort;

    try {
      const ttsStart = Date.now();
      const wav = await this.tts.synthesize(
        cleaned,
        this.buildTtsOptions(settings),
        abort.signal
      );
      const ttsMs = Date.now() - ttsStart;
      if (abort.signal.aborted) return;

      this.voiceManager.enqueueAudio(wav, cleaned);
      this.wsHub.publish("reply", cleaned, {
        speaker: "Duy AI",
        meta: { ...extraMeta, ttsFirstMs: ttsMs },
      });
    } catch (err) {
      if (abort.signal.aborted) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.wsHub.publish("error", `TTS error: ${msg}`);
    } finally {
      if (this.activeAbort === abort) {
        this.activeAbort = null;
      }
    }
  }

  async testTextChat(
    speaker: string,
    query: string,
    speakInDiscord = false
  ): Promise<{ reply: string; latency: LatencyBreakdown }> {
    return this.generateAndSpeak(speaker, query, 0, speakInDiscord);
  }

  private async generateAndSpeak(
    speaker: string,
    query: string,
    sttMs: number,
    speakInDiscord = true
  ): Promise<{ reply: string; latency: LatencyBreakdown }> {
    const settings = this.settingsStore.get();
    const abort = new AbortController();
    this.activeAbort = abort;

    const turnStart = Date.now();
    let llmTtftMs = 0;
    let ttsFirstMs = 0;
    let fullReply = "";
    const chunker = new SentenceChunker();

    this.memory.addUserTurn(speaker, query);
    const messages = this.memory.toOllamaMessages(settings.systemPrompt);

    let ttsChain: Promise<void> = Promise.resolve();
    const enqueueSentence = (sentence: string): void => {
      if (!speakInDiscord || !this.voiceManager.isConnected) return;
      ttsChain = ttsChain.then(async () => {
        if (abort.signal.aborted) return;
        const ttsStarted = Date.now();
        const wav = await this.tts.synthesize(
          sentence,
          this.buildTtsOptions(settings),
          abort.signal
        );
        if (ttsFirstMs === 0) {
          ttsFirstMs = Date.now() - ttsStarted;
        }
        if (!abort.signal.aborted) {
          this.voiceManager.enqueueAudio(wav, sentence);
        }
      });
    };

    const activeProvider = settings.llmProvider;
    const activeModel =
      activeProvider === "gemini" ? settings.geminiModel : settings.ollamaModel;
    const llm = this.llmProviders[activeProvider];

    try {
      const stream = llm.streamChat(
        messages,
        {
          model: activeModel,
          think: settings.ollamaThink,
          numCtx: settings.ollamaNumCtx,
        },
        abort.signal
      );

      for await (const token of stream) {
        if (abort.signal.aborted) break;
        if (llmTtftMs === 0) {
          llmTtftMs = Date.now() - turnStart;
        }
        fullReply += token;
        const sentences = chunker.push(token);
        for (const s of sentences) {
          enqueueSentence(s);
        }
      }

      if (!abort.signal.aborted) {
        const tail = chunker.flush();
        if (tail) {
          enqueueSentence(tail);
        }
        await ttsChain;
      }

      const cleanedReply = cleanForSpeech(fullReply) || fullReply.trim();
      if (cleanedReply) {
        this.memory.addAssistantTurn(cleanedReply);
      }

      const totalE2eMs = sttMs + llmTtftMs + ttsFirstMs;
      const latency: LatencyBreakdown = {
        sttMs,
        llmTtftMs,
        ttsFirstMs,
        totalE2eMs,
      };

      if (!abort.signal.aborted && cleanedReply) {
        this.wsHub.publish("reply", cleanedReply, {
          speaker: "Duy AI",
          meta: { ...latency, provider: activeProvider, model: activeModel },
        });
      }

      return { reply: cleanedReply, latency };
    } catch (err) {
      if (abort.signal.aborted) {
        return {
          reply: "",
          latency: { sttMs, llmTtftMs, ttsFirstMs, totalE2eMs: 0 },
        };
      }
      const msg = err instanceof Error ? err.message : String(err);
      const hint =
        activeProvider === "ollama" && /fetch failed|econnrefused/i.test(msg)
          ? " (Ollama chưa chạy — hãy mở Ollama hoặc đổi sang Google Gemini API trong tab Models & VRAM)"
          : "";
      this.wsHub.publish("error", `LLM/TTS pipeline error: ${msg}${hint}`);
      throw err;
    } finally {
      if (this.activeAbort === abort) {
        this.activeAbort = null;
      }
    }
  }
}
