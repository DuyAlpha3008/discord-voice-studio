import { EventEmitter } from "node:events";
import {
  AudioPlayer,
  createAudioPlayer,
  entersState,
  getVoiceConnection,
  joinVoiceChannel,
  NoSubscriberBehavior,
  VoiceConnection,
  VoiceConnectionStatus,
} from "@discordjs/voice";
import { ChannelType, Client, VoiceBasedChannel } from "discord.js";
import { SettingsStore } from "../config/settingsStore.js";
import { Utterance } from "../providers/interfaces.js";
import { DiscordPlaybackSink, PlaybackQueue } from "./playbackQueue.js";
import { SpeechReceiver } from "./speechReceiver.js";

export interface GuildChannelsSnapshot {
  guildId: string;
  guildName: string;
  voiceChannels: Array<{ id: string; name: string; memberCount: number }>;
  textChannels: Array<{ id: string; name: string }>;
}

export interface VoiceStatusSnapshot {
  connected: boolean;
  guildId: string | null;
  guildName: string | null;
  channelId: string | null;
  channelName: string | null;
  isSpeaking: boolean;
  pendingAudioChunks: number;
}

export class VoiceManager extends EventEmitter {
  private readonly client: Client;
  private readonly settingsStore: SettingsStore;
  private readonly player: AudioPlayer;
  private readonly playbackQueue: PlaybackQueue;
  private readonly receiver: SpeechReceiver;
  private activeConnection: VoiceConnection | null = null;
  private activeGuildId: string | null = null;
  private activeChannelId: string | null = null;

  constructor(client: Client, settingsStore: SettingsStore) {
    super();
    this.client = client;
    this.settingsStore = settingsStore;
    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
    });
    this.player.on("error", (err) => {
      console.error("[VoiceManager] AudioPlayer error:", err.message);
      this.emit("audioError", err);
    });
    this.playbackQueue = new PlaybackQueue(
      new DiscordPlaybackSink(this.player, (err) => {
        console.error("[VoiceManager] Playback error:", err.message);
      })
    );
    this.receiver = new SpeechReceiver(settingsStore, (userId) =>
      this.resolveDisplayName(userId)
    );
    this.receiver.on("utterance", (utterance: Utterance) => {
      this.emit("utterance", utterance);
    });
  }

  private resolveDisplayName(userId: string): string {
    if (this.activeGuildId) {
      const guild = this.client.guilds.cache.get(this.activeGuildId);
      const member = guild?.members.cache.get(userId);
      if (member) return member.displayName;
    }
    const user = this.client.users.cache.get(userId);
    return user?.displayName ?? user?.username ?? `User-${userId.slice(-4)}`;
  }

  async joinChannel(channel: VoiceBasedChannel): Promise<VoiceStatusSnapshot> {
    const existing = getVoiceConnection(channel.guild.id);
    if (existing) {
      existing.destroy();
    }

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false,
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
    connection.subscribe(this.player);
    this.player.unpause();

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        if (this.activeConnection === connection) {
          connection.destroy();
          this.cleanupConnection();
          this.emit("status", this.getStatus());
        }
      }
    });
    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (this.activeConnection === connection) {
        this.cleanupConnection();
        this.emit("status", this.getStatus());
      }
    });

    this.activeConnection = connection;
    this.activeGuildId = channel.guild.id;
    this.activeChannelId = channel.id;
    this.receiver.attach(connection, this.client.user?.id);

    const status = this.getStatus();
    this.emit("status", status);
    return status;
  }

  async joinByIds(guildId: string, channelId: string): Promise<VoiceStatusSnapshot> {
    const guild = await this.client.guilds.fetch(guildId);
    const channel = await guild.channels.fetch(channelId);
    if (!channel || !channel.isVoiceBased()) {
      throw new Error("Selected channel is not a valid voice channel");
    }
    return this.joinChannel(channel);
  }

  leave(): VoiceStatusSnapshot {
    this.playbackQueue.clearAndStop();
    this.receiver.detach();
    if (this.activeConnection) {
      this.activeConnection.destroy();
    }
    this.cleanupConnection();
    const status = this.getStatus();
    this.emit("status", status);
    return status;
  }

  private cleanupConnection(): void {
    this.receiver.detach();
    this.playbackQueue.clearAndStop();
    this.activeConnection = null;
    this.activeGuildId = null;
    this.activeChannelId = null;
  }

  get isConnected(): boolean {
    return this.activeConnection !== null;
  }

  get isSpeaking(): boolean {
    return this.playbackQueue.isPlaying || this.playbackQueue.pendingCount > 0;
  }

  enqueueAudio(wavBuffer: Buffer, label?: string): void {
    if (!this.activeConnection) return;
    this.playbackQueue.enqueue(wavBuffer, label);
  }

  stopSpeaking(): void {
    this.playbackQueue.clearAndStop();
  }

  getStatus(): VoiceStatusSnapshot {
    const guild = this.activeGuildId
      ? this.client.guilds.cache.get(this.activeGuildId)
      : undefined;
    const channel =
      guild && this.activeChannelId
        ? guild.channels.cache.get(this.activeChannelId)
        : undefined;

    return {
      connected: this.activeConnection !== null,
      guildId: this.activeGuildId,
      guildName: guild?.name ?? null,
      channelId: this.activeChannelId,
      channelName: channel && "name" in channel ? channel.name : null,
      isSpeaking: this.playbackQueue.isPlaying,
      pendingAudioChunks: this.playbackQueue.pendingCount,
    };
  }

  listGuildChannels(): GuildChannelsSnapshot[] {
    if (!this.client.isReady()) return [];
    const result: GuildChannelsSnapshot[] = [];

    for (const guild of this.client.guilds.cache.values()) {
      const voiceChannels: GuildChannelsSnapshot["voiceChannels"] = [];
      const textChannels: GuildChannelsSnapshot["textChannels"] = [];

      for (const ch of guild.channels.cache.values()) {
        if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice) {
          voiceChannels.push({
            id: ch.id,
            name: ch.name,
            memberCount: ch.members.size,
          });
        } else if (ch.type === ChannelType.GuildText) {
          textChannels.push({
            id: ch.id,
            name: ch.name,
          });
        }
      }

      result.push({
        guildId: guild.id,
        guildName: guild.name,
        voiceChannels: voiceChannels.sort((a, b) => a.name.localeCompare(b.name)),
        textChannels: textChannels.sort((a, b) => a.name.localeCompare(b.name)),
      });
    }

    return result;
  }
}
