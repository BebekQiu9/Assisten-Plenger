import { PermissionFlagsBits } from 'discord.js';
import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { getDiscordClient } from '../../bot/client/discordClient.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator'];
const DISCORD_API_BASE = 'https://discord.com/api/v10';

const optionalSnowflake = z
  .string()
  .trim()
  .regex(/^\d{17,20}$/, 'ID harus berupa Discord snowflake ID (17-20 digit)')
  .nullable()
  .optional()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Warna harus format hex (#RRGGBB)');

const updateWelcomeSchema = z.object({
  welcomeEnabled: z.boolean().optional(),
  welcomeChannelId: optionalSnowflake,
  welcomeMessage: z.string().trim().max(2000).nullable().optional(),
  welcomeUseEmbed: z.boolean().optional(),
  welcomeEmbedColor: hexColorSchema.optional(),
  autoRoleId: optionalSnowflake,
  goodbyeEnabled: z.boolean().optional(),
  goodbyeChannelId: optionalSnowflake,
  goodbyeMessage: z.string().trim().max(2000).nullable().optional(),
  goodbyeUseEmbed: z.boolean().optional(),
  goodbyeEmbedColor: hexColorSchema.optional(),
});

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
  updated_at: Date;
}

export interface GuildRoleOption {
  id: string;
  name: string;
  position: number;
  managed: boolean;
  assignableByBot: boolean;
}

const DEFAULT_WELCOME_MESSAGE =
  'Selamat datang {user.mention} di **{guild}**! Kamu adalah member ke-{member_count}.';
const DEFAULT_GOODBYE_MESSAGE =
  '**{user.tag}** telah meninggalkan **{guild}**. Sampai jumpa lagi! (Total member: {member_count})';

function mapRow(row?: WelcomeConfigRow) {
  if (!row) {
    return {
      welcomeEnabled: false,
      welcomeChannelId: null as string | null,
      welcomeMessage: DEFAULT_WELCOME_MESSAGE,
      welcomeUseEmbed: true,
      welcomeEmbedColor: '#10b981',
      autoRoleId: null as string | null,
      goodbyeEnabled: false,
      goodbyeChannelId: null as string | null,
      goodbyeMessage: DEFAULT_GOODBYE_MESSAGE,
      goodbyeUseEmbed: true,
      goodbyeEmbedColor: '#ef4444',
      updatedAt: null as string | null,
    };
  }

  return {
    welcomeEnabled: Boolean(row.welcome_enabled),
    welcomeChannelId: row.welcome_channel_id,
    welcomeMessage: row.welcome_message ?? DEFAULT_WELCOME_MESSAGE,
    welcomeUseEmbed: Boolean(row.welcome_use_embed),
    welcomeEmbedColor: row.welcome_embed_color || '#10b981',
    autoRoleId: row.auto_role_id,
    goodbyeEnabled: Boolean(row.goodbye_enabled),
    goodbyeChannelId: row.goodbye_channel_id,
    goodbyeMessage: row.goodbye_message ?? DEFAULT_GOODBYE_MESSAGE,
    goodbyeUseEmbed: Boolean(row.goodbye_use_embed),
    goodbyeEmbedColor: row.goodbye_embed_color || '#ef4444',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

async function fetchGuildRolesSafe(discordGuildId: string): Promise<GuildRoleOption[]> {
  const client = getDiscordClient();
  if (client && client.isReady()) {
    try {
      const guild =
        client.guilds.cache.get(discordGuildId) ??
        (await client.guilds.fetch(discordGuildId).catch(() => null));
      if (!guild) return [];
      const botMember = guild.members.me ?? (await guild.members.fetchMe());
      const canManageRoles = botMember.permissions.has(PermissionFlagsBits.ManageRoles);
      const roles = await guild.roles.fetch();

      return [...roles.values()]
        .filter((r) => r.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({
          id: r.id,
          name: r.name,
          position: r.position,
          managed: r.managed,
          assignableByBot:
            canManageRoles && !r.managed && botMember.roles.highest.comparePositionTo(r) > 0,
        }));
    } catch {
      return [];
    }
  }

  if (env.DISCORD_BOT_TOKEN) {
    try {
      const res = await fetch(`${DISCORD_API_BASE}/guilds/${discordGuildId}/roles`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        id: string;
        name: string;
        position: number;
        managed: boolean;
      }[];
      return data
        .filter((r) => r.id !== discordGuildId)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({
          id: r.id,
          name: r.name,
          position: r.position,
          managed: Boolean(r.managed),
          assignableByBot: !r.managed,
        }));
    } catch {
      return [];
    }
  }

  return [];
}

export const welcomeRouter = Router({ mergeParams: true });
welcomeRouter.use(requireAuth);

welcomeRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);

    const [[rows], roles] = await Promise.all([
      dbPool.execute<WelcomeConfigRow[]>(
        `SELECT welcome_enabled, welcome_channel_id, welcome_message, welcome_use_embed, welcome_embed_color,
                auto_role_id, goodbye_enabled, goodbye_channel_id, goodbye_message, goodbye_use_embed,
                goodbye_embed_color, updated_at
         FROM welcome_configs WHERE server_id = ? LIMIT 1`,
        [serverId]
      ),
      fetchGuildRolesSafe(access.discordGuildId),
    ]);

    res.json({
      config: mapRow(rows[0]),
      roles,
    });
  } catch (err) {
    next(err);
  }
});

welcomeRouter.patch('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateWelcomeSchema.parse(req.body);

    const [existingRows] = await dbPool.execute<WelcomeConfigRow[]>(
      `SELECT welcome_enabled, welcome_channel_id, welcome_message, welcome_use_embed, welcome_embed_color,
              auto_role_id, goodbye_enabled, goodbye_channel_id, goodbye_message, goodbye_use_embed,
              goodbye_embed_color, updated_at
       FROM welcome_configs WHERE server_id = ? LIMIT 1`,
      [serverId]
    );

    const current = mapRow(existingRows[0]);
    const nextConfig = {
      welcomeEnabled: body.welcomeEnabled ?? current.welcomeEnabled,
      welcomeChannelId:
        body.welcomeChannelId !== undefined ? body.welcomeChannelId : current.welcomeChannelId,
      welcomeMessage:
        body.welcomeMessage !== undefined ? body.welcomeMessage : current.welcomeMessage,
      welcomeUseEmbed: body.welcomeUseEmbed ?? current.welcomeUseEmbed,
      welcomeEmbedColor: body.welcomeEmbedColor ?? current.welcomeEmbedColor,
      autoRoleId: body.autoRoleId !== undefined ? body.autoRoleId : current.autoRoleId,
      goodbyeEnabled: body.goodbyeEnabled ?? current.goodbyeEnabled,
      goodbyeChannelId:
        body.goodbyeChannelId !== undefined ? body.goodbyeChannelId : current.goodbyeChannelId,
      goodbyeMessage:
        body.goodbyeMessage !== undefined ? body.goodbyeMessage : current.goodbyeMessage,
      goodbyeUseEmbed: body.goodbyeUseEmbed ?? current.goodbyeUseEmbed,
      goodbyeEmbedColor: body.goodbyeEmbedColor ?? current.goodbyeEmbedColor,
    };

    await dbPool.execute(
      `INSERT INTO welcome_configs (
         server_id, welcome_enabled, welcome_channel_id, welcome_message, welcome_use_embed,
         welcome_embed_color, auto_role_id, goodbye_enabled, goodbye_channel_id, goodbye_message,
         goodbye_use_embed, goodbye_embed_color
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         welcome_enabled = VALUES(welcome_enabled),
         welcome_channel_id = VALUES(welcome_channel_id),
         welcome_message = VALUES(welcome_message),
         welcome_use_embed = VALUES(welcome_use_embed),
         welcome_embed_color = VALUES(welcome_embed_color),
         auto_role_id = VALUES(auto_role_id),
         goodbye_enabled = VALUES(goodbye_enabled),
         goodbye_channel_id = VALUES(goodbye_channel_id),
         goodbye_message = VALUES(goodbye_message),
         goodbye_use_embed = VALUES(goodbye_use_embed),
         goodbye_embed_color = VALUES(goodbye_embed_color)`,
      [
        serverId,
        nextConfig.welcomeEnabled ? 1 : 0,
        nextConfig.welcomeChannelId,
        nextConfig.welcomeMessage,
        nextConfig.welcomeUseEmbed ? 1 : 0,
        nextConfig.welcomeEmbedColor,
        nextConfig.autoRoleId,
        nextConfig.goodbyeEnabled ? 1 : 0,
        nextConfig.goodbyeChannelId,
        nextConfig.goodbyeMessage,
        nextConfig.goodbyeUseEmbed ? 1 : 0,
        nextConfig.goodbyeEmbedColor,
      ]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'welcome.config_updated',
      category: 'welcome',
      metadata: {
        welcomeEnabled: nextConfig.welcomeEnabled,
        goodbyeEnabled: nextConfig.goodbyeEnabled,
        hasAutoRole: Boolean(nextConfig.autoRoleId),
      },
    });

    const [updatedRows] = await dbPool.execute<WelcomeConfigRow[]>(
      `SELECT welcome_enabled, welcome_channel_id, welcome_message, welcome_use_embed, welcome_embed_color,
              auto_role_id, goodbye_enabled, goodbye_channel_id, goodbye_message, goodbye_use_embed,
              goodbye_embed_color, updated_at
       FROM welcome_configs WHERE server_id = ? LIMIT 1`,
      [serverId]
    );

    res.json({ ok: true, config: mapRow(updatedRows[0]) });
  } catch (err) {
    next(err);
  }
});
