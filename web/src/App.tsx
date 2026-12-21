import React, { useState } from "react";
import { Cpu, Headphones, Mic, Radio, Sliders } from "lucide-react";
import { LiveConsoleTab } from "./components/LiveConsoleTab";
import { ModelsVramTab } from "./components/ModelsVramTab";
import { PersonaTab } from "./components/PersonaTab";
import { VoiceStudioTab } from "./components/VoiceStudioTab";
import { useStudioSocket } from "./hooks/useStudioSocket";

type TabId = "console" | "persona" | "voice" | "models";

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>("console");
  const {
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
  } = useStudioSocket();

  const vramText =
    status?.aiServer?.vram_used_gb != null
      ? `${status.aiServer.vram_used_gb}/${status.aiServer.vram_total_gb} GB`
      : "AI Offline";

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Headphones size={18} />
            </div>
            <div>
              <h1 className="brand-title">Duy Voice Studio</h1>
              <div className="brand-sub">Discord Local Voice Clone · RTX 2080 Ti</div>
            </div>
          </div>

          <div className="telemetry-strip">
            <span className="pill">
              <span className={`dot ${status?.discord.ready ? "dot-live" : "dot-warn"}`} />
              Discord: {status?.discord.ready ? status.discord.botTag : "Standby"}
            </span>
            <span className="pill">
              <span className={`dot ${status?.voice.connected ? "dot-live" : ""}`} />
              Voice: {status?.voice.connected ? `#${status.voice.channelName}` : "Chưa vào kênh"}
            </span>
            <span className="pill pill-mono">
              <span className={`dot ${status?.aiServer?.ok ? "dot-live" : "dot-danger"}`} />
              VRAM: {vramText}
            </span>
            <span className="pill pill-mono">
              <span className={`dot ${wsConnected ? "dot-live" : "dot-warn"}`} />
              {status?.settings.llmProvider === "gemini"
                ? `Gemini · ${status.settings.geminiModel}`
                : `Ollama · ${status?.settings.ollamaModel ?? "qwen3:8b"}`}
            </span>
          </div>
        </div>
      </header>

      <nav className="nav-wrap" aria-label="Studio navigation">
        <div className="tab-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "console"}
            className={`tab-btn ${activeTab === "console" ? "active" : ""}`}
            onClick={() => setActiveTab("console")}
          >
            <Radio size={15} /> Live Console
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "persona"}
            className={`tab-btn ${activeTab === "persona" ? "active" : ""}`}
            onClick={() => setActiveTab("persona")}
          >
            <Sliders size={15} /> Wake-Word & Tính cách
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "voice"}
            className={`tab-btn ${activeTab === "voice" ? "active" : ""}`}
            onClick={() => setActiveTab("voice")}
          >
            <Mic size={15} /> Voice Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "models"}
            className={`tab-btn ${activeTab === "models" ? "active" : ""}`}
            onClick={() => setActiveTab("models")}
          >
            <Cpu size={15} /> Models & VRAM
          </button>
        </div>
      </nav>

      <main className="main-content">
        {activeTab === "console" && (
          <LiveConsoleTab
            status={status}
            guilds={guilds}
            events={events}
            onRefresh={refreshAll}
            onPatchSettings={patchSettings}
          />
        )}
        {activeTab === "persona" && (
          <PersonaTab
            settings={status?.settings ?? null}
            onPatchSettings={patchSettings}
          />
        )}
        {activeTab === "voice" && (
          <VoiceStudioTab
            settings={status?.settings ?? null}
            voices={voices}
            rvcModels={rvcModels}
            rvcWorker={rvcWorker}
            voiceConnected={Boolean(status?.voice.connected)}
            onRefresh={refreshAll}
            onPatchSettings={patchSettings}
          />
        )}
        {activeTab === "models" && (
          <ModelsVramTab
            status={status}
            models={models}
            onPatchSettings={patchSettings}
          />
        )}
      </main>
    </div>
  );
};

export default App;
