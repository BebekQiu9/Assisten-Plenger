import {
  Events,
  PermissionFlagsBits,
  type Client,
  type GuildMember,
  type PartialGuildMember,
} from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import {
  embedPayloadSchema,
  sendDiscordChannelMessage,
} from '../../services/discordMessagingService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { resolveServerIdForGuild } from './guildLookup.js';

interface WelcomeConfigRow extends RowDataPacket {
  welcome_enabled: number;
  welcome_channel_id: string | null;
  welcome_message: string | null;
  welcome_use_embed: number;
  welcome_embed_color: string;
  auto_role_id: string | null;
  goodbye_enabled: number;
  goodbye_channel_id: string | null;
  goodbye_message: string | null;
  goodbye_use_embed: number;
  goodbye_embed_color: string;
}

interface CachedWelcomeConfig {
  welcomeEnabled: boolean;
  welcomeChannelId: string | null;
  welcomeMessage: string;
  welcomeUseEmbed: boolean;
  welcomeEmbedColor: string;
  autoRoleId: string | null;
  goodbyeEnabled: boolean;
  goodbyeChannelId: string | null;
  goodbyeMessage: string;
  goodbyeUseEmbed: boolean;
  goodbyeEmbedColor: string;
}

const CACHE_TTL_MS = 15_000;
const welcomeCache = new Map<number, { fetchedAt: number; config: CachedWelcomeConfig | null }>();

async function getWelcomeConfig(serverId: number): Promise<CachedWelcomeConfig | null> {
  const cached = welcomeCache.get(serverId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.config;
  }

  const [rows] = await dbPool.execute<WelcomeConfigRow[]>(
    `SELECT welcome_enabled, welcome_channel_id, welcome_message, welcome_use_embed, welcome_embed_color,
            auto_role_id, goodbye_enabled, goodbye_channel_id, goodbye_message, goodbye_use_embed,
            goodbye_embed_color
     FROM welcome_configs WHERE server_id = ? LIMIT 1`,
    [serverId]
  );

  const row = rows[0];
  const config: CachedWelcomeConfig | null = row
    ? {
        welcomeEnabled: Boolean(row.welcome_enabled),
        welcomeChannelId: row.welcome_channel_id,
        welcomeMessage:
          row.welcome_message ||
          'Selamat datang {user.mention} di **{guild}**! Kamu adalah member ke-{member_count}.',
        welcomeUseEmbed: Boolean(row.welcome_use_embed),
        welcomeEmbedColor: row.welcome_embed_color || '#10b981',
        autoRoleId: row.auto_role_id,
        goodbyeEnabled: Boolean(row.goodbye_enabled),
        goodbyeChannelId: row.goodbye_channel_id,
        goodbyeMessage:
          row.goodbye_message ||
          '**{user.tag}** telah meninggalkan **{guild}**. (Total member: {member_count})',
        goodbyeUseEmbed: Boolean(row.goodbye_use_embed),
        goodbyeEmbedColor: row.goodbye_embed_color || '#ef4444',
      }
    : null;

  welcomeCache.set(serverId, { fetchedAt: Date.now(), config });
  return config;
}

function renderMemberTemplate(
  template: string,
  member: GuildMember | PartialGuildMember
): string {
  const user = member.user;
  const displayName =
    ('displayName' in member && member.displayName) || user?.globalName || user?.username || 'Member';
  const tag = user ? (user.discriminator && user.discriminator !== '0' ? `${user.username}#${user.discriminator}` : user.username) : displayName;

  const vars: Record<string, string> = {
    user: displayName,
    'user.mention': `<@${member.id}>`,
    'user.tag': tag,
    guild: member.guild.name,
    member_count: String(member.guild.memberCount),
  };

  return template
    .replace(/\{\{?\s*([a-zA-Z0-9_.]+)\s*\}?\}/g, (match, key: string) => {
      const lower = key.toLowerCase();
      return Object.prototype.hasOwnProperty.call(vars, lower) ? vars[lower] : match;
    })
    .slice(0, 2000);
}

async function applyAutoRoleSafe(
  serverId: number,
  member: GuildMember,
  autoRoleId: string
): Promise<void> {
  if (member.user.bot) return;

  try {
    const botMember = member.guild.members.me ?? (await member.guild.members.fetchMe());
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await recordActivityLog({
        serverId,
        action: 'welcome.auto_role_failed',
        category: 'welcome',
        metadata: {
          targetDiscordId: member.id,
          roleId: autoRoleId,
          reason: 'Bot tidak memiliki izin ManageRoles.',
        },
      });
      return;
    }

    const role =
      member.guild.roles.cache.get(autoRoleId) ??
      (await member.guild.roles.fetch(autoRoleId).catch(() => null));

    if (!role) {
      await recordActivityLog({
        serverId,
        action: 'welcome.auto_role_failed',
        category: 'welcome',
        metadata: {
          targetDiscordId: member.id,
          roleId: autoRoleId,
          reason: 'Auto-role tidak ditemukan di server.',
        },
      });
      return;
    }

    if (role.managed || botMember.roles.highest.comparePositionTo(role) <= 0) {
      await recordActivityLog({
        serverId,
        action: 'welcome.auto_role_failed',
        category: 'welcome',
        metadata: {
          targetDiscordId: member.id,
          roleId: autoRoleId,
          roleName: role.name,
          reason: 'Hirarki role tidak mencukupi (posisi role lebih tinggi/setara dengan role tertinggi bot atau managed role).',
        },
      });
      return;
    }

    await member.roles.add(role, 'ASSISTEN PLENGER Auto-Role');
    await recordActivityLog({
      serverId,
      action: 'welcome.auto_role_assigned',
      category: 'welcome',
      metadata: {
        targetDiscordId: member.id,
        roleId: role.id,
        roleName: role.name,
      },
    });
  } catch (err) {
    console.warn(
      `[welcome] Failed assigning auto-role ${autoRoleId} in guild ${member.guild.id}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
  }
}

async function handleMemberJoin(member: GuildMember): Promise<void> {
  try {
    const serverId = await resolveServerIdForGuild(member.guild.id);
    if (!serverId) return;

    const config = await getWelcomeConfig(serverId);
    if (!config) return;

    if (config.autoRoleId) {
      await applyAutoRoleSafe(serverId, member, config.autoRoleId);
    }

    if (!config.welcomeEnabled || !config.welcomeChannelId) return;

    const rendered = renderMemberTemplate(config.welcomeMessage, member);
    const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 128 });

    if (config.welcomeUseEmbed) {
      await sendDiscordChannelMessage(config.welcomeChannelId, {
        content: `<@${member.id}>`,
        embed: embedPayloadSchema.parse({
          title: `Selamat Datang di ${member.guild.name}!`,
          description: rendered,
          color: config.welcomeEmbedColor,
          thumbnailUrl: avatarUrl,
          footerText: `Member #${member.guild.memberCount}`,
          timestamp: true,
        }),
        expectedGuildId: member.guild.id,
      });
    } else {
      await sendDiscordChannelMessage(config.welcomeChannelId, {
        content: rendered,
        expectedGuildId: member.guild.id,
      });
    }

    await recordActivityLog({
      serverId,
      action: 'welcome.member_welcomed',
      category: 'welcome',
      metadata: {
        targetDiscordId: member.id,
        channelId: config.welcomeChannelId,
      },
    });
  } catch (err) {
    console.warn(
      `[welcome] Failed handling member join in guild ${member.guild.id}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
  }
}

async function handleMemberLeave(member: GuildMember | PartialGuildMember): Promise<void> {
  try {
    const serverId = await resolveServerIdForGuild(member.guild.id);
    if (!serverId) return;

    const config = await getWelcomeConfig(serverId);
    if (!config || !config.goodbyeEnabled || !config.goodbyeChannelId) return;

    const rendered = renderMemberTemplate(config.goodbyeMessage, member);
    const avatarUrl = member.user?.displayAvatarURL({ extension: 'png', size: 128 }) ?? '';

    if (config.goodbyeUseEmbed) {
      await sendDiscordChannelMessage(config.goodbyeChannelId, {
        embed: embedPayloadSchema.parse({
          title: 'Member Keluar dari Server',
          description: rendered,
          color: config.goodbyeEmbedColor,
          thumbnailUrl: avatarUrl,
          footerText: `Sisa member: ${member.guild.memberCount}`,
          timestamp: true,
        }),
        expectedGuildId: member.guild.id,
      });
    } else {
      await sendDiscordChannelMessage(config.goodbyeChannelId, {
        content: rendered,
        expectedGuildId: member.guild.id,
      });
    }

    await recordActivityLog({
      serverId,
      action: 'welcome.member_goodbye',
      category: 'welcome',
      metadata: {
        targetDiscordId: member.id,
        channelId: config.goodbyeChannelId,
      },
    });
  } catch (err) {
    console.warn(
      `[welcome] Failed handling member leave in guild ${member.guild.id}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
  }
}

export function clearWelcomeCache(): void {
  welcomeCache.clear();
}

export function attachWelcomeRuntime(client: Client): void {
  client.on(Events.GuildMemberAdd, (member) => {
    void handleMemberJoin(member);
  });
  client.on(Events.GuildMemberRemove, (member) => {
    void handleMemberLeave(member);
  });
}
