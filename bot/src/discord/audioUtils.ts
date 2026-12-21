/**
 * Pure TypeScript PCM utilities for Discord 48kHz stereo -> 16kHz mono WAV.
 */

export function calculateRms(pcmBuffer: Buffer): number {
  const sampleCount = Math.floor(pcmBuffer.length / 2);
  if (sampleCount === 0) return 0;

  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcmBuffer.readInt16LE(i * 2);
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / sampleCount);
}

export function estimatePcmDurationMs(
  pcmBytes: number,
  sampleRate = 48000,
  channels = 2,
  bytesPerSample = 2
): number {
  const bytesPerSec = sampleRate * channels * bytesPerSample;
  if (bytesPerSec <= 0) return 0;
  return Math.round((pcmBytes / bytesPerSec) * 1000);
}

export function encodeWavHeader(
  pcmDataLength: number,
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmDataLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmDataLength, 40);

  return header;
}

/**
 * Downsample 48kHz stereo 16-bit signed PCM (Discord decode output) to
 * 16kHz mono 16-bit signed WAV by averaging 3 stereo frames per output sample.
 */
export function pcm48kStereoToWav16kMono(pcm48kStereo: Buffer): Buffer {
  const bytesPerStereoFrame = 4; // 2 channels * 2 bytes
  const totalStereoFrames = Math.floor(pcm48kStereo.length / bytesPerStereoFrame);
  const outSamples = Math.floor(totalStereoFrames / 3);
  const monoPcm = Buffer.allocUnsafe(outSamples * 2);

  for (let i = 0; i < outSamples; i++) {
    let acc = 0;
    const baseFrame = i * 3;
    for (let k = 0; k < 3; k++) {
      const offset = (baseFrame + k) * bytesPerStereoFrame;
      const left = pcm48kStereo.readInt16LE(offset);
      const right = pcm48kStereo.readInt16LE(offset + 2);
      acc += (left + right) * 0.5;
    }
    const avg = Math.max(-32768, Math.min(32767, Math.round(acc / 3)));
    monoPcm.writeInt16LE(avg, i * 2);
  }

  const header = encodeWavHeader(monoPcm.length, 16000, 1, 16);
  return Buffer.concat([header, monoPcm]);
}
