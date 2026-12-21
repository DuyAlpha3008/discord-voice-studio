import { describe, expect, it } from "vitest";
import { PlaybackQueue, PlaybackSink } from "../src/discord/playbackQueue.js";

describe("PlaybackQueue", () => {
  it("plays queued chunks sequentially and clears immediately on stop", async () => {
    const played: string[] = [];
    let stopCalls = 0;
    let releaseFirst: (() => void) | null = null;

    const fakeSink: PlaybackSink = {
      playWav(buf: Buffer) {
        const label = buf.toString("utf8");
        played.push(label);
        if (label === "chunk-1") {
          return new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve();
      },
      stop() {
        stopCalls += 1;
        releaseFirst?.();
      },
    };

    const queue = new PlaybackQueue(fakeSink);
    queue.enqueue(Buffer.from("chunk-1"));
    queue.enqueue(Buffer.from("chunk-2"));
    queue.enqueue(Buffer.from("chunk-3"));

    expect(queue.isPlaying).toBe(true);
    expect(queue.pendingCount).toBe(2);

    queue.clearAndStop();
    await new Promise((r) => setTimeout(r, 10));

    expect(stopCalls).toBe(1);
    expect(queue.pendingCount).toBe(0);
    expect(queue.isPlaying).toBe(false);
    expect(played).toEqual(["chunk-1"]);
  });
});
