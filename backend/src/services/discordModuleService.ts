import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../database/pool.js';
import { getDiscordClient } from '../bot/client/discordClient.js';
import { recordActivityLog } from './activityLogService.js';
import { ServiceError } from '../utils/errors.js';

export type DiscordModuleKey =
  | 'moderation'
  | 'automod'
  | 'action_log'
  | 'welcome'
  | 'autoroles'
  | 'custom_commands'
  | 'timers'
  | 'afk'
  | 'notifications'
  | 'embeds';

export interface DiscordModuleDefinition {
  key: DiscordModuleKey;
  name: string;
  category: 'moderation' | 'members' | 'automation' | 'integrations';
  description: string;
  settingsPath: string;
  defaultEnabled: boolean;
}

export const DISCORD_MODULE_CATALOG: DiscordModuleDefinition[] = [
  {
    key: 'moderation',
    name: 'Moderation',
    category: 'moderation',
    description: 'Mengaktifkan command moderasi (!warn, !timeout, !kick, !ban, !purge) dan log kasus moderator.',
    settingsPath: '/moderation',
    defaultEnabled: true,
  },
  {
    key: 'automod',
    name: 'Automod',
    category: 'moderation',
    description: 'Moderasi otomatis real-time untuk menyaring spam, link, kata terlarang, caps, dan flood.',
    settingsPath: '/moderation',
    defaultEnabled: true,
  },
  {
    key: 'action_log',
    name: 'Action Log',
    category: 'moderation',
    description: 'Pencatatan event server (pesan dihapus/diedit, member join/leave, ban/unban) ke channel log.',
    settingsPath: '/server-logging',
    defaultEnabled: true,
  },
  {
    key: 'welcome',
    name: 'Welcome & Goodbye',
    category: 'members',
    description: 'Pesan sambutan otomatis saat member baru masuk dan notifikasi saat member keluar server.',
    settingsPath: '/welcome',
    defaultEnabled: true,
  },
  {
    key: 'autoroles',
    name: 'Autoroles',
    category: 'members',
    description: 'Pemberian role otomatis ketika member baru bergabung ke server Discord.',
    settingsPath: '/welcome',
    defaultEnabled: true,
  },
  {
    key: 'custom_commands',
    name: 'Custom Commands',
    category: 'automation',
    description: 'Perintah teks kustom buatan admin dengan variabel dinamis, cooldown, dan izin role.',
    settingsPath: '/commands',
    defaultEnabled: true,
  },
  {
    key: 'timers',
    name: 'Auto Messages (Timers)',
    category: 'automation',
    description: 'Mengirim pesan pengumuman atau pengingat terjadwal secara otomatis ke channel pilihan.',
    settingsPath: '/timers',
    defaultEnabled: true,
  },
  {
    key: 'afk',
    name: 'AFK Status',
    category: 'automation',
    description: 'Memungkinkan member mengatur status AFK dan memberi tahu saat mereka di-mention.',
    settingsPath: '/moderation',
    defaultEnabled: true,
  },
  {
    key: 'notifications',
    name: 'Social & RSS Notifications',
    category: 'integrations',
    description: 'Notifikasi otomatis dari YouTube, Twitch, RSS Feeds, dan Webhooks ke channel Discord.',
    settingsPath: '/notifications/youtube',
    defaultEnabled: true,
  },
  {
    key: 'embeds',
    name: 'Message Embedder',
    category: 'integrations',
    description: 'Pembuatan template embed, pratinjau visual, dan pengiriman pesan embed ke channel.',
    settingsPath: '/tools/embed-builder',
    defaultEnabled: true,
  },
];

const MODULE_KEY_SET = new Set<string>(DISCORD_MODULE_CATALOG.map((m) => m.key));

const optionalSnowflake = z
  .union([z.string().trim().regex(/^\d{17,20}$/, 'ID harus berupa Discord snowflake'), z.literal(''), z.null()])
  .transform((v) => (v ? v : null));

export const discordServerSettingsSchema = z.object({
  language: z.enum(['id', 'en']).default('id'),
  timezone: z.string().trim().min(2).max(64).default('Asia/Jakarta'),
  commandPrefix: z
    .string()
    .trim()
    .min(1, 'Prefix minimal 1 karakter')
    .max(5, 'Prefix maksimal 5 karakter')
    .refine((v) => !/\s/.test(v), 'Prefix tidak boleh mengandung spasi')
    .default('!'),
  botNickname: z
    .union([z.string().trim().max(32, 'Nickname Discord maksimal 32 karakter'), z.null()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .default(null),
  managerRoleIds: z
    .array(z.string().trim().regex(/^\d{17,20}$/, 'Role ID harus berupa Discord snowflake'))
    .max(25)
    .default([]),
  updatesChannelId: optionalSnowflake.default(null),
  disableModuleWarnings: z.boolean().default(false),
  logRetentionDays: z.coerce.number().int().min(7).max(365).default(30),
  defaultCooldownSeconds: z.coerce.number().int().min(0).max(3600).default(10),
  allowRoleMentions: z.boolean().default(true),
});

export type DiscordServerSettings = z.infer<typeof discordServerSettingsSchema>;

interface ServerSettingsRow extends RowDataPacket {
  language: 'id' | 'en';
  timezone: string;
  command_prefix: string;
  bot_nickname: string | null;
  manager_role_ids_json: unknown;
  updates_channel_id: string | null;
  disable_module_warnings: number;
  log_retention_days: number;
  default_cooldown_seconds: number;
  allow_role_mentions: number;
}

interface ServerModuleRow extends RowDataPacket {
  module_key: string;
  enabled: number;
  updated_at: Date;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 2000;

const settingsCache = new Map<number, CacheEntry<DiscordServerSettings>>();
const modulesCache = new Map<number, CacheEntry<Record<DiscordModuleKey, boolean>>>();

function setBoundedCache<T>(map: Map<number, CacheEntry<T>>, key: number, value: T) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string' && /^\d{17,20}$/.test(v));
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string' && /^\d{17,20}$/.test(v));
      }
    } catch {
      return [];
    }
  }
  return [];
}

function defaultModulesMap(): Record<DiscordModuleKey, boolean> {
  const map = {} as Record<DiscordModuleKey, boolean>;
  for (const mod of DISCORD_MODULE_CATALOG) {
    map[mod.key] = mod.defaultEnabled;
  }
  return map;
}

export function invalidateServerSettingsCache(serverId: number): void {
  settingsCache.delete(serverId);
}

export function invalidateServerModulesCache(serverId: number): void {
  modulesCache.delete(serverId);
}

export async function getServerSettings(serverId: number): Promise<DiscordServerSettings> {
  const cached = settingsCache.get(serverId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const [rows] = await dbPool.execute<ServerSettingsRow[]>(
      `SELECT language, timezone, command_prefix, bot_nickname, manager_role_ids_json,
              updates_channel_id, disable_module_warnings, log_retention_days,
              default_cooldown_seconds, allow_role_mentions
       FROM server_settings
       WHERE server_id = ?
       LIMIT 1`,
      [serverId]
    );

    const row = rows[0];
    const parsed = row
      ? discordServerSettingsSchema.parse({
          language: row.language,
          timezone: row.timezone,
          commandPrefix: row.command_prefix,
          botNickname: row.bot_nickname,
          managerRoleIds: parseStringArray(row.manager_role_ids_json),
          updatesChannelId: row.updates_channel_id,
          disableModuleWarnings: Boolean(row.disable_module_warnings),
          logRetentionDays: row.log_retention_days,
          defaultCooldownSeconds: row.default_cooldown_seconds,
          allowRoleMentions: Boolean(row.allow_role_mentions),
        })
      : discordServerSettingsSchema.parse({});

    setBoundedCache(settingsCache, serverId, parsed);
    return parsed;
  } catch (err) {
    // Graceful fallback if migration 004 has not been applied yet on localhost
    const code = (err as { code?: string })?.code;
    if (code === 'ER_NO_SUCH_TABLE') {
      return discordServerSettingsSchema.parse({});
    }
    throw err;
  }
}

export async function updateServerSettings(
  serverId: number,
  discordGuildId: string,
  actorUserId: number,
  partialInput: Partial<DiscordServerSettings>
): Promise<{
  settings: DiscordServerSettings;
  nicknameSyncStatus: 'synced' | 'skipped' | 'failed';
}> {
  const current = await getServerSettings(serverId);
  const merged = discordServerSettingsSchema.parse({ ...current, ...partialInput });

  await dbPool.execute(
    `INSERT INTO server_settings (
       server_id, language, timezone, command_prefix, bot_nickname,
       manager_role_ids_json, updates_channel_id, disable_module_warnings,
       log_retention_days, default_cooldown_seconds, allow_role_mentions
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       language = VALUES(language),
       timezone = VALUES(timezone),
       command_prefix = VALUES(command_prefix),
       bot_nickname = VALUES(bot_nickname),
       manager_role_ids_json = VALUES(manager_role_ids_json),
       updates_channel_id = VALUES(updates_channel_id),
       disable_module_warnings = VALUES(disable_module_warnings),
       log_retention_days = VALUES(log_retention_days),
       default_cooldown_seconds = VALUES(default_cooldown_seconds),
       allow_role_mentions = VALUES(allow_role_mentions)`,
    [
      serverId,
      merged.language,
      merged.timezone,
      merged.commandPrefix,
      merged.botNickname,
      JSON.stringify(merged.managerRoleIds),
      merged.updatesChannelId,
      merged.disableModuleWarnings ? 1 : 0,
      merged.logRetentionDays,
      merged.defaultCooldownSeconds,
      merged.allowRoleMentions ? 1 : 0,
    ]
  );

  invalidateServerSettingsCache(serverId);

  let nicknameSyncStatus: 'synced' | 'skipped' | 'failed' = 'skipped';
  if (partialInput.botNickname !== undefined) {
    const client = getDiscordClient();
    if (client && client.isReady()) {
      try {
        const guild =
          client.guilds.cache.get(discordGuildId) ??
          (await client.guilds.fetch(discordGuildId).catch(() => null));
        if (guild) {
          const me = guild.members.me ?? (await guild.members.fetchMe());
          await me.setNickname(merged.botNickname);
          nicknameSyncStatus = 'synced';
        }
      } catch {
        nicknameSyncStatus = 'failed';
      }
    }
  }

  await recordActivityLog({
    serverId,
    actorUserId,
    action: 'settings.updated',
    category: 'settings',
    metadata: {
      commandPrefix: merged.commandPrefix,
      timezone: merged.timezone,
      language: merged.language,
      botNickname: merged.botNickname,
      managerRoleCount: merged.managerRoleIds.length,
      updatesChannelId: merged.updatesChannelId,
      disableModuleWarnings: merged.disableModuleWarnings,
      nicknameSyncStatus,
    },
  });

  return { settings: merged, nicknameSyncStatus };
}

export async function getServerModulesMap(serverId: number): Promise<Record<DiscordModuleKey, boolean>> {
  const cached = modulesCache.get(serverId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const map = defaultModulesMap();
  try {
    const [rows] = await dbPool.execute<ServerModuleRow[]>(
      'SELECT module_key, enabled FROM server_modules WHERE server_id = ?',
      [serverId]
    );
    for (const row of rows) {
      if (MODULE_KEY_SET.has(row.module_key)) {
        map[row.module_key as DiscordModuleKey] = Boolean(row.enabled);
      }
    }
    setBoundedCache(modulesCache, serverId, map);
    return map;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ER_NO_SUCH_TABLE') {
      return map;
    }
    throw err;
  }
}

export async function isServerModuleEnabled(
  serverId: number,
  moduleKey: DiscordModuleKey
): Promise<boolean> {
  const map = await getServerModulesMap(serverId);
  return map[moduleKey] ?? true;
}

export async function listServerModules(serverId: number) {
  const map = await getServerModulesMap(serverId);
  const updatedAtMap = new Map<string, string>();

  try {
    const [rows] = await dbPool.execute<ServerModuleRow[]>(
      'SELECT module_key, updated_at FROM server_modules WHERE server_id = ?',
      [serverId]
    );
    for (const row of rows) {
      updatedAtMap.set(row.module_key, new Date(row.updated_at).toISOString());
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  return DISCORD_MODULE_CATALOG.map((def) => ({
    ...def,
    enabled: map[def.key],
    status: map[def.key] ? ('active' as const) : ('disabled' as const),
    updatedAt: updatedAtMap.get(def.key) ?? null,
  }));
}

export async function setServerModuleEnabled(
  serverId: number,
  moduleKey: string,
  enabled: boolean,
  actorUserId: number
) {
  if (!MODULE_KEY_SET.has(moduleKey)) {
    throw new ServiceError(404, 'MODULE_NOT_FOUND', `Modul "${moduleKey}" tidak dikenal.`);
  }

  await dbPool.execute(
    `INSERT INTO server_modules (server_id, module_key, enabled, updated_by_user_id)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       updated_by_user_id = VALUES(updated_by_user_id)`,
    [serverId, moduleKey, enabled ? 1 : 0, actorUserId]
  );

  invalidateServerModulesCache(serverId);

  await recordActivityLog({
    serverId,
    actorUserId,
    action: enabled ? 'module.enabled' : 'module.disabled',
    category: 'modules',
    metadata: { moduleKey, enabled },
  });

  const def = DISCORD_MODULE_CATALOG.find((m) => m.key === moduleKey)!;
  return {
    ...def,
    enabled,
    status: enabled ? ('active' as const) : ('disabled' as const),
    updatedAt: new Date().toISOString(),
  };
}
