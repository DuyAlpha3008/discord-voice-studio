export interface Utterance {
  userId: string;
  username: string;
  wavBuffer: Buffer;
  durationMs: number;
  capturedAt: number;
}

export interface STTResult {
  text: string;
  language: string;
  durationMs: number;
}

export interface STTProvider {
  transcribe(
    wavBuffer: Buffer,
    options: { initialPrompt: string; language?: string; model?: string },
    signal?: AbortSignal
  ): Promise<STTResult>;
}

export interface LLMChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMProvider {
  streamChat(
    messages: LLMChatMessage[],
    options: { model: string; think: boolean; numCtx: number },
    signal: AbortSignal
  ): AsyncIterable<string>;
}

export interface TTSOptions {
  voiceName: string;
  speed: number;
  ttsDevice?: "cpu" | "cuda";
  rvcEnabled?: boolean;
  rvcModel?: string;
  rvcPitch?: number;
  rvcIndexRate?: number;
  rvcProtect?: number;
}

export interface TTSProvider {
  synthesize(
    text: string,
    options: TTSOptions,
    signal: AbortSignal
  ): Promise<Buffer>;
}
