import { ChannelType, PermissionFlagsBits, type GuildBasedChannel } from 'discord.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env.js';
import { dbPool } from '../database/pool.js';
import { getDiscordClient } from '../bot/client/discordClient.js';
import { recordActivityLog } from './activityLogService.js';
import { ServiceError } from '../utils/errors.js';

export { ServiceError };

const DISCORD_API_BASE = 'https://discord.com/api/v10';

const DEFAULT_BOT_PERMISSIONS =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.EmbedLinks |
  PermissionFlagsBits.ReadMessageHistory;

const REQUIRED_CHANNEL_PERMISSIONS = [
  { key: 'ViewChannel', bit: PermissionFlagsBits.ViewChannel },
  { key: 'SendMessages', bit: PermissionFlagsBits.SendMessages },
  { key: 'EmbedLinks', bit: PermissionFlagsBits.EmbedLinks },
] as const;

export type BotPresenceStatus = 'online' | 'offline' | 'missing_access';
export type ServerRole = 'owner' | 'administrator' | 'moderator' | 'editor' | 'viewer';

export interface ServerDto {
  id: number;
  discordGuildId: string;
  name: string;
  icon: string | null;
  iconUrl: string | null;
  ownerDiscordId: string;
  role: ServerRole;
  botPresent: boolean;
  botStatus: BotPresenceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelAuditItem {
  id: string;
  name: string;
  type: 'text' | 'announcement';
  position: number;
  canView: boolean;
  canSend: boolean;
  canEmbed: boolean;
  ready: boolean;
  missingPermissions: string[];
}

export interface ChannelAuditResult {
  serverId: number;
  discordGuildId: string;
  serverName: string;
  botStatus: BotPresenceStatus;
  workerMode: 'inline' | 'rest_fallback' | 'unavailable';
  note?: string;
  summary: {
    total: number;
    ready: number;
    needsAttention: number;
  };
  channels: ChannelAuditItem[];
}

interface ServerMembershipRow extends RowDataPacket {
  id: number;
  discord_guild_id: string;
  name: string;
  icon: string | null;
  owner_discord_id: string;
  bot_present: number;
  role: ServerRole;
  created_at: Date;
  updated_at: Date;
}

interface ServerExistsRow extends RowDataPacket {
  id: number;
  discord_guild_id: string;
  name: string;
}

interface DiscordRestRole {
  id: string;
  permissions: string;
}

interface DiscordRestMember {
  roles: string[];
}

interface DiscordRestOverwrite {
  id: string;
  type: number; // 0 = role, 1 = member
  allow: string;
  deny: string;
}

interface DiscordRestChannel {
  id: string;
  name: string;
  type: number;
  position?: number;
  permission_overwrites?: DiscordRestOverwrite[];
}

let cachedBotUserId: string | null = null;

export function buildBotInviteUrl(guildId?: string): string {
  if (!env.DISCORD_CLIENT_ID) {
    throw new ServiceError(
      503,
      'DISCORD_NOT_CONFIGURED',
      'DISCORD_CLIENT_ID belum dikonfigurasi di server.'
    );
  }

  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    scope: 'bot applications.commands',
    permissions: DEFAULT_BOT_PERMISSIONS.toString(),
  });

  if (guildId) {
    params.set('guild_id', guildId);
    params.set('disable_guild_select', 'true');
  }

  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

function buildGuildIconUrl(guildId: string, icon: string | null): string | null {
  if (!icon) return null;
  const ext = icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guildId}/${icon}.${ext}?size=128`;
}

function resolveBotStatusForServer(discordGuildId: string, botPresentFlag: boolean): BotPresenceStatus {
  const client = getDiscordClient();
  if (client && client.isReady()) {
    return client.guilds.cache.has(discordGuildId) ? 'online' : 'missing_access';
  }

  if (!env.DISCORD_BOT_TOKEN) {
    return 'offline';
  }

  return botPresentFlag ? 'offline' : 'missing_access';
}

export async function listUserServers(userId: number): Promise<ServerDto[]> {
  const [rows] = await dbPool.execute<ServerMembershipRow[]>(
    `SELECT
       s.id,
       s.discord_guild_id,
       s.name,
       s.icon,
       s.owner_discord_id,
       s.bot_present,
       sm.role,
       s.created_at,
       s.updated_at
     FROM server_memberships sm
     INNER JOIN servers s ON s.id = sm.server_id
     WHERE sm.user_id = ?
     ORDER BY s.name ASC`,
    [userId]
  );

  const client = getDiscordClient();
  const isInlineReady = Boolean(client && client.isReady());

  return rows.map((row) => {
    const botInCache = isInlineReady && client!.guilds.cache.has(row.discord_guild_id);
    const botPresent = isInlineReady ? botInCache : Boolean(row.bot_present);
    const botStatus = resolveBotStatusForServer(row.discord_guild_id, botPresent);

    return {
      id: Number(row.id),
      discordGuildId: row.discord_guild_id,
      name: row.name,
      icon: row.icon,
      iconUrl: buildGuildIconUrl(row.discord_guild_id, row.icon),
      ownerDiscordId: row.owner_discord_id,
      role: row.role,
      botPresent,
      botStatus,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  });
}

export async function requireUserServerAccess(
  userId: number,
  serverId: number,
  allowedRoles?: ServerRole[]
): Promise<{ serverId: number; discordGuildId: string; name: string; role: ServerRole }> {
  const [serverRows] = await dbPool.execute<ServerExistsRow[]>(
    'SELECT id, discord_guild_id, name FROM servers WHERE id = ? LIMIT 1',
    [serverId]
  );

  const server = serverRows[0];
  if (!server) {
    throw new ServiceError(404, 'SERVER_NOT_FOUND', 'Server Discord tidak ditemukan.');
  }

  const [membershipRows] = await dbPool.execute<(RowDataPacket & { role: ServerRole })[]>(
    'SELECT role FROM server_memberships WHERE user_id = ? AND server_id = ? LIMIT 1',
    [userId, serverId]
  );

  const membership = membershipRows[0];
  if (!membership) {
    throw new ServiceError(
      403,
      'SERVER_ACCESS_DENIED',
      'Anda tidak memiliki akses untuk mengelola server ini.'
    );
  }

  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    throw new ServiceError(
      403,
      'INSUFFICIENT_SERVER_ROLE',
      'Role Anda tidak memiliki izin untuk melakukan tindakan ini.'
    );
  }

  return {
    serverId: Number(server.id),
    discordGuildId: server.discord_guild_id,
    name: server.name,
    role: membership.role,
  };
}

async function syncBotPresentFlag(serverId: number, present: boolean): Promise<void> {
  try {
    await dbPool.execute('UPDATE servers SET bot_present = ? WHERE id = ?', [
      present ? 1 : 0,
      serverId,
    ]);
  } catch {
    // Non-fatal sync error
  }
}

function summarizeChannels(channels: ChannelAuditItem[]) {
  const ready = channels.filter((c) => c.ready).length;
  return {
    total: channels.length,
    ready,
    needsAttention: channels.length - ready,
  };
}

function buildAuditFromBitfield(
  id: string,
  name: string,
  type: 'text' | 'announcement',
  position: number,
  perms: bigint
): ChannelAuditItem {
  const isAdmin = (perms & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator;
  const canView = isAdmin || (perms & PermissionFlagsBits.ViewChannel) === PermissionFlagsBits.ViewChannel;
  const canSend = isAdmin || (perms & PermissionFlagsBits.SendMessages) === PermissionFlagsBits.SendMessages;
  const canEmbed = isAdmin || (perms & PermissionFlagsBits.EmbedLinks) === PermissionFlagsBits.EmbedLinks;

  const missingPermissions: string[] = [];
  if (!canView) missingPermissions.push('ViewChannel');
  if (!canSend) missingPermissions.push('SendMessages');
  if (!canEmbed) missingPermissions.push('EmbedLinks');

  return {
    id,
    name,
    type,
    position,
    canView,
    canSend,
    canEmbed,
    ready: missingPermissions.length === 0,
    missingPermissions,
  };
}

async function discordBotFetch<T>(endpoint: string): Promise<{ ok: boolean; status: number; data?: T }> {
  const res = await fetch(`${DISCORD_API_BASE}${endpoint}`, {
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
    },
  });

  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  return { ok: true, status: res.status, data: (await res.json()) as T };
}

async function getBotUserIdViaRest(): Promise<string | null> {
  if (cachedBotUserId) return cachedBotUserId;
  const me = await discordBotFetch<{ id: string }>('/users/@me');
  if (me.ok && me.data?.id) {
    cachedBotUserId = me.data.id;
    return cachedBotUserId;
  }
  return null;
}

function computeRestChannelPermissions(
  guildId: string,
  botUserId: string,
  memberRoleIds: string[],
  roles: DiscordRestRole[],
  overwrites: DiscordRestOverwrite[]
): bigint {
  const roleMap = new Map(roles.map((r) => [r.id, BigInt(r.permissions || '0')]));
  let perms = roleMap.get(guildId) ?? 0n; // @everyone role has id === guildId

  for (const roleId of memberRoleIds) {
    perms |= roleMap.get(roleId) ?? 0n;
  }

  if ((perms & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator) {
    return perms;
  }

  // 1. @everyone overwrite
  const everyoneOverwrite = overwrites.find((o) => o.id === guildId);
  if (everyoneOverwrite) {
    perms &= ~BigInt(everyoneOverwrite.deny || '0');
    perms |= BigInt(everyoneOverwrite.allow || '0');
  }

  // 2. Role overwrites combined
  let roleAllow = 0n;
  let roleDeny = 0n;
  const memberRoleSet = new Set(memberRoleIds);
  for (const ow of overwrites) {
    if (ow.type === 0 && memberRoleSet.has(ow.id)) {
      roleAllow |= BigInt(ow.allow || '0');
      roleDeny |= BigInt(ow.deny || '0');
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  // 3. Member-specific overwrite
  const memberOverwrite = overwrites.find((o) => o.type === 1 && o.id === botUserId);
  if (memberOverwrite) {
    perms &= ~BigInt(memberOverwrite.deny || '0');
    perms |= BigInt(memberOverwrite.allow || '0');
  }

  return perms;
}

export async function auditGuildChannels(
  serverId: number,
  discordGuildId: string,
  serverName: string
): Promise<ChannelAuditResult> {
  const client = getDiscordClient();

  // Path 1: Inline Discord.js Gateway client is online
  if (client && client.isReady()) {
    try {
      const guild =
        client.guilds.cache.get(discordGuildId) ??
        (await client.guilds.fetch(discordGuildId).catch(() => null));

      if (!guild) {
        await syncBotPresentFlag(serverId, false);
        return {
          serverId,
          discordGuildId,
          serverName,
          botStatus: 'missing_access',
          workerMode: 'inline',
          note: 'Bot belum berada di server ini atau tidak memiliki akses ke guild.',
          summary: { total: 0, ready: 0, needsAttention: 0 },
          channels: [],
        };
      }

      await syncBotPresentFlag(serverId, true);

      const botMember = guild.members.me ?? (await guild.members.fetchMe());
      const fetchedChannels = await guild.channels.fetch();

      const targetChannels: GuildBasedChannel[] = [];
      for (const ch of fetchedChannels.values()) {
        if (!ch) continue;
        if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
          targetChannels.push(ch);
        }
      }

      const audited: ChannelAuditItem[] = targetChannels
        .sort((a, b) => ('rawPosition' in a ? a.rawPosition : 0) - ('rawPosition' in b ? b.rawPosition : 0))
        .map((ch) => {
          const perms = ch.permissionsFor(botMember);
          const bitfield = perms ? perms.bitfield : 0n;
          const missingPermissions = REQUIRED_CHANNEL_PERMISSIONS.filter(
            (p) => !perms?.has(p.bit)
          ).map((p) => p.key);

          return {
            id: ch.id,
            name: ch.name,
            type: ch.type === ChannelType.GuildAnnouncement ? 'announcement' : 'text',
            position: 'rawPosition' in ch ? ch.rawPosition : 0,
            canView: Boolean(perms?.has(PermissionFlagsBits.ViewChannel)),
            canSend: Boolean(perms?.has(PermissionFlagsBits.SendMessages)),
            canEmbed: Boolean(perms?.has(PermissionFlagsBits.EmbedLinks)),
            ready: missingPermissions.length === 0 && bitfield !== 0n,
            missingPermissions,
          };
        });

      return {
        serverId,
        discordGuildId,
        serverName,
        botStatus: 'online',
        workerMode: 'inline',
        summary: summarizeChannels(audited),
        channels: audited,
      };
    } catch {
      return {
        serverId,
        discordGuildId,
        serverName,
        botStatus: 'offline',
        workerMode: 'inline',
        note: 'Gagal mengambil daftar channel dari Discord Gateway.',
        summary: { total: 0, ready: 0, needsAttention: 0 },
        channels: [],
      };
    }
  }

  // Path 2: Worker terpisah (ENABLE_INLINE_BOT=false) -> fallback ke Discord REST API jika token tersedia
  if (env.DISCORD_BOT_TOKEN) {
    try {
      const botUserId = await getBotUserIdViaRest();
      if (!botUserId) {
        return {
          serverId,
          discordGuildId,
          serverName,
          botStatus: 'offline',
          workerMode: 'unavailable',
          note: 'Bot Gateway berjalan terpisah dan autentikasi token bot ke Discord REST gagal.',
          summary: { total: 0, ready: 0, needsAttention: 0 },
          channels: [],
        };
      }

      const [channelsRes, rolesRes, memberRes] = await Promise.all([
        discordBotFetch<DiscordRestChannel[]>(`/guilds/${discordGuildId}/channels`),
        discordBotFetch<DiscordRestRole[]>(`/guilds/${discordGuildId}/roles`),
        discordBotFetch<DiscordRestMember>(`/guilds/${discordGuildId}/members/${botUserId}`),
      ]);

      if (channelsRes.status === 403 || channelsRes.status === 404 || memberRes.status === 403 || memberRes.status === 404) {
        await syncBotPresentFlag(serverId, false);
        return {
          serverId,
          discordGuildId,
          serverName,
          botStatus: 'missing_access',
          workerMode: 'rest_fallback',
          note: 'Bot belum diundang ke server ini atau tidak memiliki akses ke guild.',
          summary: { total: 0, ready: 0, needsAttention: 0 },
          channels: [],
        };
      }

      if (!channelsRes.ok || !rolesRes.ok || !memberRes.ok || !channelsRes.data || !rolesRes.data || !memberRes.data) {
        return {
          serverId,
          discordGuildId,
          serverName,
          botStatus: 'offline',
          workerMode: 'rest_fallback',
          note: 'Tidak dapat memverifikasi izin channel dari Discord API saat ini.',
          summary: { total: 0, ready: 0, needsAttention: 0 },
          channels: [],
        };
      }

      await syncBotPresentFlag(serverId, true);

      const audited = channelsRes.data
        .filter((ch) => ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((ch) => {
          const perms = computeRestChannelPermissions(
            discordGuildId,
            botUserId,
            memberRes.data!.roles,
            rolesRes.data!,
            ch.permission_overwrites ?? []
          );
          return buildAuditFromBitfield(
            ch.id,
            ch.name,
            ch.type === ChannelType.GuildAnnouncement ? 'announcement' : 'text',
            ch.position ?? 0,
            perms
          );
        });

      return {
        serverId,
        discordGuildId,
        serverName,
        botStatus: 'online',
        workerMode: 'rest_fallback',
        note: 'Diaudit via Discord REST API (mode worker terpisah).',
        summary: summarizeChannels(audited),
        channels: audited,
      };
    } catch {
      return {
        serverId,
        discordGuildId,
        serverName,
        botStatus: 'offline',
        workerMode: 'unavailable',
        note: 'Gagal menghubungi Discord API untuk audit channel.',
        summary: { total: 0, ready: 0, needsAttention: 0 },
        channels: [],
      };
    }
  }

  // Path 3: Bot tidak aktif & token tidak tersedia
  return {
    serverId,
    discordGuildId,
    serverName,
    botStatus: 'offline',
    workerMode: 'unavailable',
    note: 'Bot sedang offline atau DISCORD_BOT_TOKEN belum dikonfigurasi pada API.',
    summary: { total: 0, ready: 0, needsAttention: 0 },
    channels: [],
  };
}

export async function disconnectUserServer(userId: number, serverId: number): Promise<{
  serverId: number;
  discordGuildId: string;
  serverName: string;
}> {
  const access = await requireUserServerAccess(userId, serverId, ['owner', 'administrator']);

  const [result] = await dbPool.execute<ResultSetHeader>(
    'DELETE FROM server_memberships WHERE user_id = ? AND server_id = ?',
    [userId, serverId]
  );

  if (result.affectedRows === 0) {
    throw new ServiceError(404, 'MEMBERSHIP_NOT_FOUND', 'Koneksi server tidak ditemukan.');
  }

  await recordActivityLog({
    serverId: access.serverId,
    actorUserId: userId,
    action: 'server.disconnected',
    category: 'servers',
    metadata: {
      discordGuildId: access.discordGuildId,
      serverName: access.name,
      role: access.role,
    },
  });

  return {
    serverId: access.serverId,
    discordGuildId: access.discordGuildId,
    serverName: access.name,
  };
}
