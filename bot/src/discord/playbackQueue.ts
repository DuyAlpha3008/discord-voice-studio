import { PassThrough } from "node:stream";
import {
  AudioPlayer,
  AudioPlayerStatus,
  createAudioResource,
  StreamType,
} from "@discordjs/voice";

export interface PlaybackSink {
  playWav(wavBuffer: Buffer): Promise<void>;
  stop(): void;
}

export class DiscordPlaybackSink implements PlaybackSink {
  private readonly player: AudioPlayer;
  private readonly onError?: (err: Error) => void;
  private activeResolve: (() => void) | null = null;

  constructor(player: AudioPlayer, onError?: (err: Error) => void) {
    this.player = player;
    this.onError = onError;
  }

  playWav(wavBuffer: Buffer): Promise<void> {
    return new Promise((resolve) => {
      const stream = new PassThrough();
      stream.end(wavBuffer);
      const resource = createAudioResource(stream, {
        inputType: StreamType.Arbitrary,
      });

      const finish = (): void => {
        this.player.off(AudioPlayerStatus.Idle, onIdle);
        this.player.off("error", onPlayerError);
        if (this.activeResolve === finish) {
          this.activeResolve = null;
        }
        resolve();
      };

      const onIdle = (): void => finish();
      const onPlayerError = (err: Error): void => {
        this.onError?.(err);
        finish();
      };

      this.activeResolve = finish;
      this.player.once(AudioPlayerStatus.Idle, onIdle);
      this.player.once("error", onPlayerError);
      this.player.play(resource);
    });
  }

  stop(): void {
    this.player.stop(true);
    if (this.activeResolve) {
      const done = this.activeResolve;
      this.activeResolve = null;
      done();
    }
  }
}

interface QueueEntry {
  wavBuffer: Buffer;
  label?: string;
}

export class PlaybackQueue {
  private readonly sink: PlaybackSink;
  private queue: QueueEntry[] = [];
  private playing = false;
  private generation = 0;

  constructor(sink: PlaybackSink) {
    this.sink = sink;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  enqueue(wavBuffer: Buffer, label?: string): void {
    if (!wavBuffer || wavBuffer.length === 0) return;
    this.queue.push({ wavBuffer, label });
    if (!this.playing) {
      void this.drain();
    }
  }

  clearAndStop(): void {
    this.generation += 1;
    this.queue = [];
    this.playing = false;
    this.sink.stop();
  }

  private async drain(): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    const currentGen = this.generation;

    try {
      while (this.queue.length > 0 && currentGen === this.generation) {
        const next = this.queue.shift();
        if (!next) break;
        await this.sink.playWav(next.wavBuffer);
      }
    } finally {
      if (currentGen === this.generation) {
        this.playing = false;
      }
    }
  }
}
