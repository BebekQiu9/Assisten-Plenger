import {
  Events,
  type Client,
  type GuildBan,
  type GuildMember,
  type Message,
  type PartialGuildMember,
  type PartialMessage,
} from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import {
  embedPayloadSchema,
  sendDiscordChannelMessage,
} from '../../services/discordMessagingService.js';
import { resolveServerIdForGuild } from './guildLookup.js';

interface LoggingConfigRow extends RowDataPacket {
  enabled: number;
  log_channel_id: string | null;
  log_message_delete: number;
  log_message_edit: number;
  log_member_join: number;
  log_member_leave: number;
  log_member_ban: number;
  log_member_unban: number;
}

interface CachedLoggingConfig {
  enabled: boolean;
  logChannelId: string | null;
  messageDelete: boolean;
  messageEdit: boolean;
  memberJoin: boolean;
  memberLeave: boolean;
  memberBan: boolean;
  memberUnban: boolean;
}

const CACHE_TTL_MS = 15_000;
const loggingCache = new Map<number, { fetchedAt: number; config: CachedLoggingConfig | null }>();

async function getLoggingConfig(serverId: number): Promise<CachedLoggingConfig | null> {
  const cached = loggingCache.get(serverId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.config;
  }

  const [rows] = await dbPool.execute<LoggingConfigRow[]>(
    `SELECT enabled, log_channel_id, log_message_delete, log_message_edit,
            log_member_join, log_member_leave, log_member_ban, log_member_unban
     FROM server_logging_configs WHERE server_id = ? LIMIT 1`,
    [serverId]
  );

  const row = rows[0];
  const config: CachedLoggingConfig | null = row
    ? {
        enabled: Boolean(row.enabled),
        logChannelId: row.log_channel_id,
        messageDelete: Boolean(row.log_message_delete),
        messageEdit: Boolean(row.log_message_edit),
        memberJoin: Boolean(row.log_member_join),
        memberLeave: Boolean(row.log_member_leave),
        memberBan: Boolean(row.log_member_ban),
        memberUnban: Boolean(row.log_member_unban),
      }
    : null;

  loggingCache.set(serverId, { fetchedAt: Date.now(), config });
  return config;
}

async function sendLogEmbed(
  discordGuildId: string,
  channelId: string,
  payload: {
    title: string;
    description: string;
    color: string;
    fields?: { name: string; value: string; inline: boolean }[];
    footerText?: string;
  }
): Promise<void> {
  try {
    await sendDiscordChannelMessage(channelId, {
      embed: embedPayloadSchema.parse({
        title: payload.title,
        description: payload.description,
        color: payload.color,
        fields: payload.fields ?? [],
        footerText: payload.footerText ?? 'ASSISTEN PLENGER • Server Log',
        timestamp: true,
      }),
      expectedGuildId: discordGuildId,
    });
  } catch (err) {
    console.warn(
      `[server-log] Failed sending log embed in guild ${discordGuildId}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
  }
}

export function clearServerLoggingCache(): void {
  loggingCache.clear();
}

import { getServerSettings, isServerModuleEnabled } from '../../services/discordModuleService.js';
import { recordServerDailyEvent } from '../../services/discordStatsService.js';

function runLoggedListener(eventName: string, fn: () => Promise<void>): void {
  void fn().catch((err) => {
    console.warn(
      `[server-logging] Error in ${eventName}: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
  });
}

export function attachServerLoggingRuntime(client: Client): void {
  client.on(Events.MessageDelete, (message: Message | PartialMessage) => {
    runLoggedListener('MessageDelete', async () => {
      if (!message.guild) return;
      if (message.author?.bot || message.author?.id === client.user?.id) return;

      const serverId = await resolveServerIdForGuild(message.guild.id);
      if (!serverId) return;
      if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
      const cfg = await getLoggingConfig(serverId);
      if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.messageDelete) return;
      // Anti-loop guard: never log deletions happening inside the log channel itself
      if (message.channelId === cfg.logChannelId) return;

      const content = message.content?.trim() || '*(Konten tidak tersedia di cache atau hanya lampiran)*';
      await sendLogEmbed(message.guild.id, cfg.logChannelId, {
        title: 'Pesan Dihapus',
        description: content.slice(0, 1000),
        color: '#ef4444',
        fields: [
          { name: 'Pengirim', value: message.author ? `<@${message.author.id}> (${message.author.username})` : 'Tidak diketahui', inline: true },
          { name: 'Channel', value: `<#${message.channelId}>`, inline: true },
        ],
      });
    });
  });

  client.on(
    Events.MessageUpdate,
    (oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage) => {
      runLoggedListener('MessageUpdate', async () => {
        if (!newMessage.guild) return;
        if (newMessage.author?.bot || newMessage.author?.id === client.user?.id) return;
        if (oldMessage.content === newMessage.content) return;

        const serverId = await resolveServerIdForGuild(newMessage.guild.id);
        if (!serverId) return;
        if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
        const cfg = await getLoggingConfig(serverId);
        if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.messageEdit) return;
        if (newMessage.channelId === cfg.logChannelId) return;

        const before = oldMessage.content?.trim() || '*(Tidak ada di cache)*';
        const after = newMessage.content?.trim() || '*(Kosong)*';

        await sendLogEmbed(newMessage.guild.id, cfg.logChannelId, {
          title: 'Pesan Diedit',
          description: `Pesan oleh ${newMessage.author ? `<@${newMessage.author.id}>` : 'Member'} di <#${newMessage.channelId}>`,
          color: '#f59e0b',
          fields: [
            { name: 'Sebelum', value: before.slice(0, 1000), inline: false },
            { name: 'Sesudah', value: after.slice(0, 1000), inline: false },
          ],
        });
      });
    }
  );

  client.on(Events.GuildMemberAdd, (member: GuildMember) => {
    runLoggedListener('GuildMemberAdd', async () => {
      const serverId = await resolveServerIdForGuild(member.guild.id);
      if (!serverId) return;

      const settings = await getServerSettings(serverId);
      if (!member.user.bot) {
        void recordServerDailyEvent(
          serverId,
          'joins_count',
          settings.timezone,
          member.guild.memberCount,
          member.guild.approximatePresenceCount ?? 0
        );
      }

      if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
      const cfg = await getLoggingConfig(serverId);
      if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.memberJoin) return;

      await sendLogEmbed(member.guild.id, cfg.logChannelId, {
        title: 'Member Bergabung',
        description: `<@${member.id}> (**${member.user.username}**) bergabung ke server.`,
        color: '#10b981',
        fields: [
          { name: 'User ID', value: member.id, inline: true },
          { name: 'Total Member', value: String(member.guild.memberCount), inline: true },
        ],
      });
    });
  });

  client.on(Events.GuildMemberRemove, (member: GuildMember | PartialGuildMember) => {
    runLoggedListener('GuildMemberRemove', async () => {
      const serverId = await resolveServerIdForGuild(member.guild.id);
      if (!serverId) return;

      const settings = await getServerSettings(serverId);
      if (!member.user?.bot) {
        void recordServerDailyEvent(
          serverId,
          'leaves_count',
          settings.timezone,
          member.guild.memberCount,
          member.guild.approximatePresenceCount ?? 0
        );
      }

      if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
      const cfg = await getLoggingConfig(serverId);
      if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.memberLeave) return;

      await sendLogEmbed(member.guild.id, cfg.logChannelId, {
        title: 'Member Keluar',
        description: `**${member.user?.username ?? member.id}** (<@${member.id}>) meninggalkan server.`,
        color: '#f97316',
        fields: [
          { name: 'User ID', value: member.id, inline: true },
          { name: 'Sisa Member', value: String(member.guild.memberCount), inline: true },
        ],
      });
    });
  });

  client.on(Events.GuildBanAdd, (ban: GuildBan) => {
    runLoggedListener('GuildBanAdd', async () => {
      const serverId = await resolveServerIdForGuild(ban.guild.id);
      if (!serverId) return;
      if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
      const cfg = await getLoggingConfig(serverId);
      if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.memberBan) return;

      await sendLogEmbed(ban.guild.id, cfg.logChannelId, {
        title: 'Member Di-Ban',
        description: `**${ban.user.username}** (<@${ban.user.id}>) telah di-ban dari server.`,
        color: '#dc2626',
        fields: [
          { name: 'User ID', value: ban.user.id, inline: true },
          { name: 'Alasan', value: ban.reason || 'Tidak ada alasan', inline: false },
        ],
      });
    });
  });

  client.on(Events.GuildBanRemove, (ban: GuildBan) => {
    runLoggedListener('GuildBanRemove', async () => {
      const serverId = await resolveServerIdForGuild(ban.guild.id);
      if (!serverId) return;
      if (!(await isServerModuleEnabled(serverId, 'action_log'))) return;
      const cfg = await getLoggingConfig(serverId);
      if (!cfg || !cfg.enabled || !cfg.logChannelId || !cfg.memberUnban) return;

      await sendLogEmbed(ban.guild.id, cfg.logChannelId, {
        title: 'Member Di-Unban',
        description: `Ban untuk **${ban.user.username}** (<@${ban.user.id}>) telah dicabut.`,
        color: '#3b82f6',
        fields: [{ name: 'User ID', value: ban.user.id, inline: true }],
      });
    });
  });
}
