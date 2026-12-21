export interface ChatTurn {
  role: "user" | "assistant";
  speaker?: string;
  content: string;
  timestamp: number;
}

export class ConversationMemory {
  private readonly maxTurns: number;
  private turns: ChatTurn[] = [];

  constructor(maxTurns = 12) {
    this.maxTurns = maxTurns;
  }

  addUserTurn(speaker: string, content: string): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    this.turns.push({
      role: "user",
      speaker,
      content: trimmed,
      timestamp: Date.now(),
    });
    this.trim();
  }

  addAssistantTurn(content: string): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    this.turns.push({
      role: "assistant",
      content: trimmed,
      timestamp: Date.now(),
    });
    this.trim();
  }

  getHistory(): ChatTurn[] {
    return [...this.turns];
  }

  toOllamaMessages(systemPrompt: string): Array<{ role: "system" | "user" | "assistant"; content: string }> {
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
    ];
    for (const turn of this.turns) {
      if (turn.role === "user") {
        const label = turn.speaker ? `[${turn.speaker}]: ` : "";
        messages.push({ role: "user", content: `${label}${turn.content}` });
      } else {
        messages.push({ role: "assistant", content: turn.content });
      }
    }
    return messages;
  }

  clear(): void {
    this.turns = [];
  }

  private trim(): void {
    if (this.turns.length > this.maxTurns) {
      this.turns = this.turns.slice(this.turns.length - this.maxTurns);
    }
  }
}
