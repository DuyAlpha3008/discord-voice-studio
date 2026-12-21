import { Client, Events, Message } from "discord.js";
import { SettingsStore, TextChannelMode } from "../config/settingsStore.js";

export interface MessageResolvers {
  resolveUserName?: (userId: string) => string | undefined;
  resolveChannelName?: (channelId: string) => string | undefined;
}

export function sanitizeMessageForSpeech(
  content: string,
  resolvers: MessageResolvers = {}
): string {
  let text = content.trim();
  if (!text) return "";

  text = text.replace(/```[\s\S]*?```/g, " đã gửi một đoạn code ");
  text = text.replace(/`([^`]+)`/g, "$1");
  text = text.replace(/<@!?(\d+)>/g, (_, id: string) => {
    const resolved = resolvers.resolveUserName?.(id);
    return resolved ? resolved : "ai đó";
  });
  text = text.replace(/<#(\d+)>/g, (_, id: string) => {
    const resolved = resolvers.resolveChannelName?.(id);
    return resolved ? `kênh ${resolved}` : "một kênh khác";
  });
  text = text.replace(/<@&\d+>/g, "một vai trò");
  text = text.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, " ");
  text = text.replace(/https?:\/\/\S+/gi, " một đường link ");
  text = text.replace(/[*_~|>]/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  if (text.length > 280) {
    text = `${text.slice(0, 277).trim()}...`;
  }
  return text;
}

export interface TextChannelMessageEvent {
  guildId: string;
  channelId: string;
  userId: string;
  authorName: string;
  cleanedText: string;
  mode: TextChannelMode;
  mentionsBot: boolean;
}

export type TextChannelHandler = (event: TextChannelMessageEvent) => void;

export class TextChannelReader {
  private readonly client: Client;
  private readonly settingsStore: SettingsStore;
  private readonly onMessage: TextChannelHandler;

  constructor(
    client: Client,
    settingsStore: SettingsStore,
    onMessage: TextChannelHandler
  ) {
    this.client = client;
    this.settingsStore = settingsStore;
    this.onMessage = onMessage;
  }

  attach(): void {
    this.client.on(Events.MessageCreate, (message) => {
      this.handleMessage(message);
    });
  }

  private handleMessage(message: Message): void {
    if (message.author.bot) return;
    if (!message.guildId) return;

    const settings = this.settingsStore.get();
    if (settings.muted) return;
    if (!settings.activeTextChannelId) return;
    if (message.channelId !== settings.activeTextChannelId) return;

    const cleanedText = sanitizeMessageForSpeech(message.content, {
      resolveUserName: (id) =>
        message.mentions.users.get(id)?.displayName ??
        message.guild?.members.cache.get(id)?.displayName,
      resolveChannelName: (id) => {
        const ch = message.guild?.channels.cache.get(id);
        return ch && "name" in ch ? ch.name : undefined;
      },
    });

    if (!cleanedText) {
      if (message.attachments.size > 0) {
        const authorName =
          message.member?.displayName ?? message.author.displayName ?? message.author.username;
        this.onMessage({
          guildId: message.guildId,
          channelId: message.channelId,
          userId: message.author.id,
          authorName,
          cleanedText: "đã gửi một tệp đính kèm",
          mode: settings.textChannelMode,
          mentionsBot: false,
        });
      }
      return;
    }

    const botId = this.client.user?.id;
    const mentionsBot = botId ? message.mentions.has(botId) : false;
    const authorName =
      message.member?.displayName ?? message.author.displayName ?? message.author.username;

    this.onMessage({
      guildId: message.guildId,
      channelId: message.channelId,
      userId: message.author.id,
      authorName,
      cleanedText,
      mode: settings.textChannelMode,
      mentionsBot,
    });
  }
}
