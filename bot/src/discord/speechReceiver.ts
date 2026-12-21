import { EventEmitter } from "node:events";
import { EndBehaviorType, VoiceConnection } from "@discordjs/voice";
import prism from "prism-media";
import { SettingsStore } from "../config/settingsStore.js";
import { Utterance } from "../providers/interfaces.js";
import {
  calculateRms,
  estimatePcmDurationMs,
  pcm48kStereoToWav16kMono,
} from "./audioUtils.js";

const MIN_RMS_THRESHOLD = 180;

export class SpeechReceiver extends EventEmitter {
  private readonly settingsStore: SettingsStore;
  private readonly resolveUsername: (userId: string) => string;
  private readonly activeStreams = new Set<string>();
  private connection: VoiceConnection | null = null;
  private speakingListener: ((userId: string) => void) | null = null;

  constructor(
    settingsStore: SettingsStore,
    resolveUsername: (userId: string) => string
  ) {
    super();
    this.settingsStore = settingsStore;
    this.resolveUsername = resolveUsername;
  }

  attach(connection: VoiceConnection, botUserId?: string): void {
    this.detach();
    this.connection = connection;

    const onStart = (userId: string): void => {
      if (botUserId && userId === botUserId) return;
      const settings = this.settingsStore.get();
      if (settings.muted) return;
      if (this.activeStreams.has(userId)) return;

      this.activeStreams.add(userId);
      const opusStream = connection.receiver.subscribe(userId, {
        end: {
          behavior: EndBehaviorType.AfterSilence,
          duration: settings.vadSilenceMs,
        },
      });

      const decoder = new prism.opus.Decoder({
        rate: 48000,
        channels: 2,
        frameSize: 960,
      });

      const chunks: Buffer[] = [];
      let cleanedUp = false;

      const cleanup = (): void => {
        if (cleanedUp) return;
        cleanedUp = true;
        this.activeStreams.delete(userId);
        opusStream.unpipe(decoder);
        decoder.destroy();
      };

      opusStream.on("error", () => cleanup());
      decoder.on("error", () => cleanup());

      decoder.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
      });

      decoder.on("end", () => {
        cleanup();
        const latestSettings = this.settingsStore.get();
        if (latestSettings.muted || chunks.length === 0) return;

        const pcmBuffer = Buffer.concat(chunks);
        const durationMs = estimatePcmDurationMs(pcmBuffer.length, 48000, 2, 2);
        if (durationMs < latestSettings.minSpeechMs) {
          return;
        }

        const rms = calculateRms(pcmBuffer);
        if (rms < MIN_RMS_THRESHOLD) {
          return;
        }

        const wavBuffer = pcm48kStereoToWav16kMono(pcmBuffer);
        const utterance: Utterance = {
          userId,
          username: this.resolveUsername(userId),
          wavBuffer,
          durationMs,
          capturedAt: Date.now(),
        };
        this.emit("utterance", utterance);
      });

      opusStream.pipe(decoder);
    };

    this.speakingListener = onStart;
    connection.receiver.speaking.on("start", onStart);
  }

  detach(): void {
    if (this.connection && this.speakingListener) {
      this.connection.receiver.speaking.off("start", this.speakingListener);
    }
    this.speakingListener = null;
    this.connection = null;
    this.activeStreams.clear();
  }
}
