import { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

export type StudioEventType =
  | "log"
  | "transcript"
  | "ignored"
  | "reply"
  | "text_read"
  | "barge_in"
  | "status"
  | "settings"
  | "error";

export interface StudioEvent {
  id: string;
  type: StudioEventType;
  timestamp: number;
  speaker?: string;
  text: string;
  meta?: Record<string, unknown>;
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly history: StudioEvent[] = [];
  private readonly maxHistory = 60;
  private seq = 0;

  constructor(server: HttpServer) {
    this.wss = new WebSocketServer({ server, path: "/ws" });
    this.wss.on("connection", (ws) => {
      ws.send(
        JSON.stringify({
          kind: "init",
          events: this.history,
        })
      );
    });
  }

  publish(
    type: StudioEventType,
    text: string,
    extra: { speaker?: string; meta?: Record<string, unknown> } = {}
  ): StudioEvent {
    this.seq += 1;
    const event: StudioEvent = {
      id: `${Date.now()}-${this.seq}`,
      type,
      timestamp: Date.now(),
      speaker: extra.speaker,
      text,
      meta: extra.meta,
    };

    if (type !== "status" && type !== "settings") {
      this.history.push(event);
      if (this.history.length > this.maxHistory) {
        this.history.shift();
      }
    }

    const payload = JSON.stringify({ kind: "event", event });
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
    return event;
  }

  close(): void {
    this.wss.close();
  }
}
