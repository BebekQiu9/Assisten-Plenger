import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { ServiceError } from '../../utils/errors.js';
import { recordActivityLog } from '../activityLogService.js';

export type StreamCommandPermission = 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster';

export interface StreamModerationConfigDto {
  capsEnabled: boolean;
  capsMaxPercent: number;
  capsMinLength: number;
  linksEnabled: boolean;
  linksAllowList: string[];
  emotesEnabled: boolean;
  emotesMaxCount: number;
  symbolsEnabled: boolean;
  symbolsMaxPercent: number;
  badWordsEnabled: boolean;
  badWordsList: string[];
  updatedAt: string | null;
}

export interface StreamCommandDto {
  id: number;
  streamProfileId: number;
  trigger: string;
  response: string;
  permissionLevel: StreamCommandPermission;
  cooldownSeconds: number;
  onlyWhenLive: boolean;
  usageCount: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StreamTimerDto {
  id: number;
  streamProfileId: number;
  name: string;
  message: string;
  intervalSeconds: number;
  minChatLines: number;
  onlyWhenLive: boolean;
  enabled: boolean;
  lastSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const streamModerationSchema = z.object({
  capsEnabled: z.boolean().default(false),
  capsMaxPercent: z.coerce.number().int().min(30).max(100).default(75),
  capsMinLength: z.coerce.number().int().min(4).max(100).default(10),
  linksEnabled: z.boolean().default(false),
  linksAllowList: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  emotesEnabled: z.boolean().default(false),
  emotesMaxCount: z.coerce.number().int().min(2).max(50).default(8),
  symbolsEnabled: z.boolean().default(false),
  symbolsMaxPercent: z.coerce.number().int().min(20).max(100).default(60),
  badWordsEnabled: z.boolean().default(false),
  badWordsList: z.array(z.string().trim().min(1).max(60)).max(200).default([]),
});

export const createStreamCommandSchema = z.object({
  trigger: z
    .string()
    .trim()
    .min(2, 'Trigger minimal 2 karakter')
    .max(64)
    .refine((v) => !/\s/.test(v), 'Trigger tidak boleh mengandung spasi')
    .transform((v) => (v.startsWith('!') ? v.toLowerCase() : `!${v.toLowerCase()}`)),
  response: z.string().trim().min(1, 'Respon wajib diisi').max(500),
  permissionLevel: z
    .enum(['everyone', 'member', 'vip', 'moderator', 'broadcaster'])
    .default('everyone'),
  cooldownSeconds: z.coerce.number().int().min(3).max(3600).default(10),
  onlyWhenLive: z.boolean().default(true),
  enabled: z.boolean().default(true),
});

export const updateStreamCommandSchema = createStreamCommandSchema.partial();

export const createStreamTimerSchema = z.object({
  name: z.string().trim().min(1, 'Nama timer wajib diisi').max(100),
  message: z.string().trim().min(1, 'Pesan timer wajib diisi').max(500),
  intervalSeconds: z.coerce.number().int().min(120, 'Interval minimal 120 detik').max(86400).default(900),
  minChatLines: z.coerce.number().int().min(0).max(500).default(5),
  onlyWhenLive: z.boolean().default(true),
  enabled: z.boolean().default(true),
});

export const updateStreamTimerSchema = createStreamTimerSchema.partial();

interface StreamModRow extends RowDataPacket {
  caps_enabled: number;
  caps_config_json: unknown;
  links_enabled: number;
  links_config_json: unknown;
  emotes_enabled: number;
  emotes_config_json: unknown;
  symbols_enabled: number;
  symbols_config_json: unknown;
  bad_words_enabled: number;
  bad_words_config_json: unknown;
  updated_at: Date;
}

interface StreamCommandRow extends RowDataPacket {
  id: number;
  stream_profile_id: number;
  trigger: string;
  response: string;
  permission_level: StreamCommandPermission;
  cooldown_seconds: number;
  only_when_live: number;
  usage_count: number;
  enabled: number;
  created_at: Date;
  updated_at: Date;
}

interface StreamTimerRow extends RowDataPacket {
  id: number;
  stream_profile_id: number;
  name: string;
  message: string;
  interval_seconds: number;
  min_chat_lines: number;
  only_when_live: number;
  enabled: number;
  last_sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function safeParseObj(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export async function getStreamModerationConfig(
  streamProfileId: number
): Promise<StreamModerationConfigDto> {
  const [rows] = await dbPool.execute<StreamModRow[]>(
    'SELECT * FROM stream_moderation_configs WHERE stream_profile_id = ? LIMIT 1',
    [streamProfileId]
  );

  const row = rows[0];
  if (!row) {
    return {
      ...streamModerationSchema.parse({}),
      updatedAt: null,
    };
  }

  const caps = safeParseObj(row.caps_config_json);
  const links = safeParseObj(row.links_config_json);
  const emotes = safeParseObj(row.emotes_config_json);
  const symbols = safeParseObj(row.symbols_config_json);
  const badWords = safeParseObj(row.bad_words_config_json);

  const parsed = streamModerationSchema.parse({
    capsEnabled: Boolean(row.caps_enabled),
    capsMaxPercent: caps.maxPercent,
    capsMinLength: caps.minLength,
    linksEnabled: Boolean(row.links_enabled),
    linksAllowList: links.allowList,
    emotesEnabled: Boolean(row.emotes_enabled),
    emotesMaxCount: emotes.maxCount,
    symbolsEnabled: Boolean(row.symbols_enabled),
    symbolsMaxPercent: symbols.maxPercent,
    badWordsEnabled: Boolean(row.bad_words_enabled),
    badWordsList: badWords.words,
  });

  return {
    ...parsed,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function updateStreamModerationConfig(
  streamProfileId: number,
  userId: number,
  partial: Partial<z.infer<typeof streamModerationSchema>>
): Promise<StreamModerationConfigDto> {
  const current = await getStreamModerationConfig(streamProfileId);
  const merged = streamModerationSchema.parse({ ...current, ...partial });

  await dbPool.execute(
    `INSERT INTO stream_moderation_configs (
       stream_profile_id, caps_enabled, caps_config_json,
       links_enabled, links_config_json, emotes_enabled, emotes_config_json,
       symbols_enabled, symbols_config_json, bad_words_enabled, bad_words_config_json
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       caps_enabled = VALUES(caps_enabled),
       caps_config_json = VALUES(caps_config_json),
       links_enabled = VALUES(links_enabled),
       links_config_json = VALUES(links_config_json),
       emotes_enabled = VALUES(emotes_enabled),
       emotes_config_json = VALUES(emotes_config_json),
       symbols_enabled = VALUES(symbols_enabled),
       symbols_config_json = VALUES(symbols_config_json),
       bad_words_enabled = VALUES(bad_words_enabled),
       bad_words_config_json = VALUES(bad_words_config_json)`,
    [
      streamProfileId,
      merged.capsEnabled ? 1 : 0,
      JSON.stringify({ maxPercent: merged.capsMaxPercent, minLength: merged.capsMinLength }),
      merged.linksEnabled ? 1 : 0,
      JSON.stringify({ allowList: merged.linksAllowList }),
      merged.emotesEnabled ? 1 : 0,
      JSON.stringify({ maxCount: merged.emotesMaxCount }),
      merged.symbolsEnabled ? 1 : 0,
      JSON.stringify({ maxPercent: merged.symbolsMaxPercent }),
      merged.badWordsEnabled ? 1 : 0,
      JSON.stringify({ words: merged.badWordsList }),
    ]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.moderation.updated',
    category: 'stream',
    metadata: {
      capsEnabled: merged.capsEnabled,
      linksEnabled: merged.linksEnabled,
      emotesEnabled: merged.emotesEnabled,
      symbolsEnabled: merged.symbolsEnabled,
      badWordsEnabled: merged.badWordsEnabled,
    },
  });

  return getStreamModerationConfig(streamProfileId);
}

function mapCommandRow(row: StreamCommandRow): StreamCommandDto {
  return {
    id: Number(row.id),
    streamProfileId: Number(row.stream_profile_id),
    trigger: row.trigger,
    response: row.response,
    permissionLevel: row.permission_level,
    cooldownSeconds: Number(row.cooldown_seconds),
    onlyWhenLive: Boolean(row.only_when_live),
    usageCount: Number(row.usage_count),
    enabled: Boolean(row.enabled),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listStreamCommands(streamProfileId: number): Promise<StreamCommandDto[]> {
  const [rows] = await dbPool.execute<StreamCommandRow[]>(
    'SELECT * FROM stream_commands WHERE stream_profile_id = ? ORDER BY `trigger` ASC',
    [streamProfileId]
  );
  return rows.map(mapCommandRow);
}

export async function createStreamCommand(
  streamProfileId: number,
  userId: number,
  input: z.infer<typeof createStreamCommandSchema>
): Promise<StreamCommandDto> {
  try {
    const [res] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO stream_commands (
         stream_profile_id, \`trigger\`, response, permission_level,
         cooldown_seconds, only_when_live, enabled
       )
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        streamProfileId,
        input.trigger,
        input.response,
        input.permissionLevel,
        input.cooldownSeconds,
        input.onlyWhenLive ? 1 : 0,
        input.enabled ? 1 : 0,
      ]
    );

    await recordActivityLog({
      actorUserId: userId,
      action: 'stream.command.created',
      category: 'stream',
      metadata: { trigger: input.trigger },
    });

    const [rows] = await dbPool.execute<StreamCommandRow[]>(
      'SELECT * FROM stream_commands WHERE id = ? LIMIT 1',
      [res.insertId]
    );
    return mapCommandRow(rows[0]);
  } catch (err) {
    if ((err as { code?: string })?.code === 'ER_DUP_ENTRY') {
      throw new ServiceError(409, 'DUPLICATE_TRIGGER', `Stream command "${input.trigger}" sudah ada.`);
    }
    throw err;
  }
}

export async function updateStreamCommand(
  streamProfileId: number,
  commandId: number,
  userId: number,
  input: z.infer<typeof updateStreamCommandSchema>
): Promise<StreamCommandDto> {
  const [existingRows] = await dbPool.execute<StreamCommandRow[]>(
    'SELECT * FROM stream_commands WHERE id = ? AND stream_profile_id = ? LIMIT 1',
    [commandId, streamProfileId]
  );
  const existing = existingRows[0];
  if (!existing) {
    throw new ServiceError(404, 'STREAM_COMMAND_NOT_FOUND', 'Stream command tidak ditemukan.');
  }

  try {
    await dbPool.execute(
      `UPDATE stream_commands
       SET \`trigger\` = ?, response = ?, permission_level = ?,
           cooldown_seconds = ?, only_when_live = ?, enabled = ?
       WHERE id = ? AND stream_profile_id = ?`,
      [
        input.trigger ?? existing.trigger,
        input.response ?? existing.response,
        input.permissionLevel ?? existing.permission_level,
        input.cooldownSeconds ?? existing.cooldown_seconds,
        input.onlyWhenLive !== undefined ? (input.onlyWhenLive ? 1 : 0) : existing.only_when_live,
        input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
        commandId,
        streamProfileId,
      ]
    );
  } catch (err) {
    if ((err as { code?: string })?.code === 'ER_DUP_ENTRY') {
      throw new ServiceError(409, 'DUPLICATE_TRIGGER', 'Trigger stream command sudah digunakan.');
    }
    throw err;
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.command.updated',
    category: 'stream',
    metadata: { commandId },
  });

  const [rows] = await dbPool.execute<StreamCommandRow[]>(
    'SELECT * FROM stream_commands WHERE id = ? LIMIT 1',
    [commandId]
  );
  return mapCommandRow(rows[0]);
}

export async function deleteStreamCommand(
  streamProfileId: number,
  commandId: number,
  userId: number
): Promise<void> {
  const [res] = await dbPool.execute<ResultSetHeader>(
    'DELETE FROM stream_commands WHERE id = ? AND stream_profile_id = ?',
    [commandId, streamProfileId]
  );
  if (res.affectedRows === 0) {
    throw new ServiceError(404, 'STREAM_COMMAND_NOT_FOUND', 'Stream command tidak ditemukan.');
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.command.deleted',
    category: 'stream',
    metadata: { commandId },
  });
}

function mapTimerRow(row: StreamTimerRow): StreamTimerDto {
  return {
    id: Number(row.id),
    streamProfileId: Number(row.stream_profile_id),
    name: row.name,
    message: row.message,
    intervalSeconds: Number(row.interval_seconds),
    minChatLines: Number(row.min_chat_lines),
    onlyWhenLive: Boolean(row.only_when_live),
    enabled: Boolean(row.enabled),
    lastSentAt: row.last_sent_at ? new Date(row.last_sent_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listStreamTimers(streamProfileId: number): Promise<StreamTimerDto[]> {
  const [rows] = await dbPool.execute<StreamTimerRow[]>(
    'SELECT * FROM stream_timers WHERE stream_profile_id = ? ORDER BY created_at DESC',
    [streamProfileId]
  );
  return rows.map(mapTimerRow);
}

export async function createStreamTimer(
  streamProfileId: number,
  userId: number,
  input: z.infer<typeof createStreamTimerSchema>
): Promise<StreamTimerDto> {
  const [res] = await dbPool.execute<ResultSetHeader>(
    `INSERT INTO stream_timers (
       stream_profile_id, name, message, interval_seconds,
       min_chat_lines, only_when_live, enabled
     )
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      streamProfileId,
      input.name,
      input.message,
      input.intervalSeconds,
      input.minChatLines,
      input.onlyWhenLive ? 1 : 0,
      input.enabled ? 1 : 0,
    ]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.timer.created',
    category: 'stream',
    metadata: { name: input.name, intervalSeconds: input.intervalSeconds },
  });

  const [rows] = await dbPool.execute<StreamTimerRow[]>(
    'SELECT * FROM stream_timers WHERE id = ? LIMIT 1',
    [res.insertId]
  );
  return mapTimerRow(rows[0]);
}

export async function updateStreamTimer(
  streamProfileId: number,
  timerId: number,
  userId: number,
  input: z.infer<typeof updateStreamTimerSchema>
): Promise<StreamTimerDto> {
  const [existingRows] = await dbPool.execute<StreamTimerRow[]>(
    'SELECT * FROM stream_timers WHERE id = ? AND stream_profile_id = ? LIMIT 1',
    [timerId, streamProfileId]
  );
  const existing = existingRows[0];
  if (!existing) {
    throw new ServiceError(404, 'STREAM_TIMER_NOT_FOUND', 'Stream timer tidak ditemukan.');
  }

  await dbPool.execute(
    `UPDATE stream_timers
     SET name = ?, message = ?, interval_seconds = ?,
         min_chat_lines = ?, only_when_live = ?, enabled = ?
     WHERE id = ? AND stream_profile_id = ?`,
    [
      input.name ?? existing.name,
      input.message ?? existing.message,
      input.intervalSeconds ?? existing.interval_seconds,
      input.minChatLines ?? existing.min_chat_lines,
      input.onlyWhenLive !== undefined ? (input.onlyWhenLive ? 1 : 0) : existing.only_when_live,
      input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
      timerId,
      streamProfileId,
    ]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.timer.updated',
    category: 'stream',
    metadata: { timerId },
  });

  const [rows] = await dbPool.execute<StreamTimerRow[]>(
    'SELECT * FROM stream_timers WHERE id = ? LIMIT 1',
    [timerId]
  );
  return mapTimerRow(rows[0]);
}

export async function deleteStreamTimer(
  streamProfileId: number,
  timerId: number,
  userId: number
): Promise<void> {
  const [res] = await dbPool.execute<ResultSetHeader>(
    'DELETE FROM stream_timers WHERE id = ? AND stream_profile_id = ?',
    [timerId, streamProfileId]
  );
  if (res.affectedRows === 0) {
    throw new ServiceError(404, 'STREAM_TIMER_NOT_FOUND', 'Stream timer tidak ditemukan.');
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.timer.deleted',
    category: 'stream',
    metadata: { timerId },
  });
}
