import { useCallback, useEffect, useState } from "react";
import {
  BotSettings,
  GuildChannels,
  OllamaModelInfo,
  RvcModelInfo,
  RvcWorkerStatus,
  StudioEvent,
  SystemStatus,
  VoiceProfile,
} from "../types";

export function useStudioSocket() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [guilds, setGuilds] = useState<GuildChannels[]>([]);
  const [models, setModels] = useState<OllamaModelInfo[]>([]);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [rvcModels, setRvcModels] = useState<RvcModelInfo[]>([]);
  const [rvcWorker, setRvcWorker] = useState<RvcWorkerStatus>({
    online: false,
    applio_installed: false,
  });
  const [events, setEvents] = useState<StudioEvent[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const refreshAll = useCallback(async () => {
    try {
      const [statusRes, channelsRes, modelsRes, voicesRes, rvcRes] = await Promise.all([
        fetch("/api/status"),
        fetch("/api/discord/channels"),
        fetch("/api/models"),
        fetch("/api/voices"),
        fetch("/api/rvc/models"),
      ]);

      if (statusRes.ok) {
        const s = (await statusRes.json()) as SystemStatus;
        setStatus(s);
        if (s.aiServer?.voices) {
          setVoices(s.aiServer.voices);
        }
      }
      if (channelsRes.ok) {
        const c = (await channelsRes.json()) as { guilds: GuildChannels[] };
        setGuilds(c.guilds ?? []);
      }
      if (modelsRes.ok) {
        const m = (await modelsRes.json()) as { models: OllamaModelInfo[] };
        setModels(m.models ?? []);
      }
      if (voicesRes.ok) {
        const v = (await voicesRes.json()) as { voices: VoiceProfile[] };
        setVoices(v.voices ?? []);
      }
      if (rvcRes.ok) {
        const r = (await rvcRes.json()) as {
          models?: RvcModelInfo[];
          worker?: RvcWorkerStatus;
        };
        setRvcModels(r.models ?? []);
        if (r.worker) setRvcWorker(r.worker);
      }
    } catch {
      // Polling tolerates transient disconnects while local services restart.
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const timer = window.setInterval(() => {
      void refreshAll();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [refreshAll]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;

    const connect = () => {
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data as string) as
            | { kind: "init"; events: StudioEvent[] }
            | { kind: "event"; event: StudioEvent };
          if (data.kind === "init") {
            setEvents([...data.events].reverse());
          } else if (data.kind === "event") {
            if (data.event.type === "settings") {
              void refreshAll();
              return;
            }
            setEvents((prev) => [data.event, ...prev].slice(0, 80));
          }
        } catch {
          // Ignore malformed WS payloads.
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [refreshAll]);

  const patchSettings = useCallback(
    async (patch: Partial<BotSettings>) => {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to update settings");
      }
      const updated = (await res.json()) as BotSettings;
      setStatus((prev) => (prev ? { ...prev, settings: updated } : prev));
      return updated;
    },
    []
  );

  return {
    status,
    guilds,
    models,
    voices,
    rvcModels,
    rvcWorker,
    events,
    wsConnected,
    refreshAll,
    patchSettings,
  };
}
