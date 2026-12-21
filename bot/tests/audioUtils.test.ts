import { describe, expect, it } from "vitest";
import {
  calculateRms,
  estimatePcmDurationMs,
  pcm48kStereoToWav16kMono,
} from "../src/discord/audioUtils.js";

describe("audioUtils", () => {
  it("calculates RMS and downsamples 48kHz stereo PCM to 16kHz mono WAV", () => {
    // 300ms of 48kHz stereo 16-bit PCM = 0.3 * 48000 * 4 = 57600 bytes
    const pcm = Buffer.alloc(57600);
    for (let i = 0; i < pcm.length; i += 4) {
      pcm.writeInt16LE(1200, i);
      pcm.writeInt16LE(1200, i + 2);
    }

    expect(estimatePcmDurationMs(pcm.length)).toBe(300);
    expect(Math.round(calculateRms(pcm))).toBe(1200);

    const wav = pcm48kStereoToWav16kMono(pcm);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(16000); // sampleRate
    expect(wav.readUInt16LE(22)).toBe(1); // mono
    // 300ms * 16000 * 2 bytes = 9600 bytes PCM + 44 header
    expect(wav.length).toBe(44 + 9600);
  });
});
