import {
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  Events,
  GuildMember,
  REST,
  Routes,
  SlashCommandBuilder,
} from "discord.js";
import { EnvConfig } from "../config/env.js";
import { SettingsStore, TextChannelMode } from "../config/settingsStore.js";
import { VoiceManager } from "./voiceManager.js";
import { VoiceOrchestrator } from "../pipeline/orchestrator.js";
import { WsHub } from "../server/wsHub.js";

export function buildSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName("join")
      .setDescription("Mời bot vào Voice Channel bạn đang đứng"),
    new SlashCommandBuilder()
      .setName("leave")
      .setDescription("Cho bot rời khỏi Voice Channel hiện tại"),
    new SlashCommandBuilder()
      .setName("set-channel")
      .setDescription("Chọn kênh text để bot đọc chat vào Voice Channel")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Kênh text cần theo dõi (mặc định là kênh hiện tại)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName("mode")
          .setDescription("Chế độ xử lý tin nhắn trong kênh")
          .setRequired(false)
          .addChoices(
            { name: "Đọc nguyên văn vào Voice (read_aloud)", value: "read_aloud" },
            { name: "Chỉ trả lời AI khi gọi tên (ask_on_wake)", value: "ask_on_wake" },
            { name: "Đọc tin thường + trả lời khi gọi tên (both)", value: "both" }
          )
      ),
    new SlashCommandBuilder()
      .setName("unset-channel")
      .setDescription("Tắt theo dõi và đọc tin nhắn từ kênh text"),
    new SlashCommandBuilder()
      .setName("persona")
      .setDescription("Xem hoặc đổi nhanh System Prompt của bot")
      .addStringOption((opt) =>
        opt
          .setName("prompt")
          .setDescription("Nội dung System Prompt mới (bỏ trống để xem prompt hiện tại)")
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("voice-test")
      .setDescription("Phát thử một câu nói bằng giọng clone vào Voice Channel")
      .addStringOption((opt) =>
        opt
          .setName("text")
          .setDescription("Câu muốn bot đọc thử")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("mute")
      .setDescription("Bật/tắt tạm dừng nghe Voice Channel và đọc kênh chat"),
  ].map((cmd) => cmd.toJSON());
}

export async function registerSlashCommands(env: EnvConfig): Promise<void> {
  if (!env.DISCORD_TOKEN || !env.DISCORD_CLIENT_ID) return;
  const rest = new REST({ version: "10" }).setToken(env.DISCORD_TOKEN);
  const body = buildSlashCommands();

  if (env.DISCORD_GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID),
      { body }
    );
  } else {
    await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body });
  }
}

export function attachCommandHandlers(deps: {
  client: Client;
  settingsStore: SettingsStore;
  voiceManager: VoiceManager;
  orchestrator: VoiceOrchestrator;
  wsHub: WsHub;
}): void {
  const { client, settingsStore, voiceManager, orchestrator, wsHub } = deps;

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    try {
      await handleCommand(interaction, {
        settingsStore,
        voiceManager,
        orchestrator,
        wsHub,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      wsHub.publish("error", `Slash command /${interaction.commandName} error: ${msg}`);
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(`Có lỗi xảy ra: ${msg}`);
      } else {
        await interaction.reply({ content: `Có lỗi xảy ra: ${msg}`, ephemeral: true });
      }
    }
  });
}

async function handleCommand(
  interaction: ChatInputCommandInteraction,
  deps: {
    settingsStore: SettingsStore;
    voiceManager: VoiceManager;
    orchestrator: VoiceOrchestrator;
    wsHub: WsHub;
  }
): Promise<void> {
  const { settingsStore, voiceManager, orchestrator, wsHub } = deps;

  switch (interaction.commandName) {
    case "join": {
      const member = interaction.member as GuildMember | null;
      const voiceChannel = member?.voice?.channel;
      if (!voiceChannel) {
        await interaction.reply({
          content: "Bạn cần vào một Voice Channel trước khi dùng `/join`.",
          ephemeral: true,
        });
        return;
      }
      await interaction.deferReply();
      await voiceManager.joinChannel(voiceChannel);
      wsHub.publish("log", `Joined Voice Channel #${voiceChannel.name}`);
      await interaction.editReply(`Đã vào kênh thoại **${voiceChannel.name}**. Gọi **"này duy"** để nói chuyện với mình nhé!`);
      return;
    }

    case "leave": {
      voiceManager.leave();
      wsHub.publish("log", "Left Voice Channel via /leave");
      await interaction.reply("Đã rời khỏi Voice Channel.");
      return;
    }

    case "set-channel": {
      const chosen = interaction.options.getChannel("channel") ?? interaction.channel;
      if (!chosen || chosen.type !== ChannelType.GuildText) {
        await interaction.reply({
          content: "Vui lòng chọn một kênh Text hợp lệ.",
          ephemeral: true,
        });
        return;
      }
      const mode = (interaction.options.getString("mode") ??
        settingsStore.get().textChannelMode) as TextChannelMode;

      const updated = settingsStore.patch({
        activeTextChannelId: chosen.id,
        activeTextGuildId: interaction.guildId ?? null,
        textChannelMode: mode,
      });
      const channelId = chosen.id;
      const channelLabel = chosen.name ?? channelId;
      wsHub.publish(
        "log",
        `Set text channel #${channelLabel} (mode: ${updated.textChannelMode})`
      );
      await interaction.reply(
        `Đã gắn đọc chat từ kênh <#${channelId}> với chế độ \`${updated.textChannelMode}\`.`
      );
      return;
    }

    case "unset-channel": {
      settingsStore.patch({ activeTextChannelId: null, activeTextGuildId: null });
      wsHub.publish("log", "Cleared active text channel reader");
      await interaction.reply("Đã tắt đọc tin nhắn từ kênh text.");
      return;
    }

    case "persona": {
      const newPrompt = interaction.options.getString("prompt");
      if (!newPrompt) {
        const current = settingsStore.get().systemPrompt;
        await interaction.reply({
          content: `**System Prompt hiện tại:**\n\`\`\`\n${current}\n\`\`\``,
          ephemeral: true,
        });
        return;
      }
      settingsStore.patch({ systemPrompt: newPrompt });
      wsHub.publish("log", "Updated persona system prompt via /persona");
      await interaction.reply("Đã cập nhật tính cách (System Prompt) cho bot.");
      return;
    }

    case "voice-test": {
      const text = interaction.options.getString("text", true);
      if (!voiceManager.isConnected) {
        await interaction.reply({
          content: "Bot chưa ở trong Voice Channel. Hãy dùng `/join` trước.",
          ephemeral: true,
        });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      await orchestrator.speakDirect(text, { source: "slash_voice_test" });
      await interaction.editReply(`Đang phát thử: "${text}"`);
      return;
    }

    case "mute": {
      const nextMuted = !settingsStore.get().muted;
      settingsStore.patch({ muted: nextMuted });
      if (nextMuted) {
        orchestrator.interruptCurrentResponse("Muted via /mute");
      }
      wsHub.publish("log", nextMuted ? "Bot muted" : "Bot unmuted");
      await interaction.reply(
        nextMuted ? "Bot đã tạm dừng nghe & đọc chat." : "Bot đã bật lại chế độ nghe."
      );
      return;
    }
  }
}
