import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { ServiceError } from '../../utils/errors.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator'];

const ruleIdParamSchema = serverIdParamSchema.extend({
  ruleId: z.coerce.number().int().positive(),
});

const RULE_TYPES = [
  'anti_spam',
  'link_filter',
  'blocked_words',
  'caps_filter',
  'flood_protection',
] as const;

const createModerationRuleSchema = z.object({
  platform: z.enum(['discord']).default('discord'),
  ruleType: z.enum(RULE_TYPES),
  configuration: z
    .object({
      action: z.enum(['warn', 'delete', 'timeout']).default('delete'),
      timeoutSeconds: z.coerce.number().int().min(10).max(86400).optional(),
      maxMessages: z.coerce.number().int().min(2).max(50).optional(),
      windowSeconds: z.coerce.number().int().min(2).max(120).optional(),
      maxCapsPercent: z.coerce.number().int().min(50).max(100).optional(),
      minMessageLength: z.coerce.number().int().min(5).max(200).optional(),
      blockedWords: z.array(z.string().trim().min(1).max(64)).max(200).optional(),
      allowedDomains: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
      exemptRoleIds: z.array(z.string().regex(/^\d{17,20}$/)).max(20).optional(),
      notes: z.string().trim().max(300).optional(),
    })
    .default({ action: 'delete' }),
  enabled: z.boolean().default(true),
});

const updateModerationRuleSchema = createModerationRuleSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  { message: 'Minimal satu field harus diubah.' }
);

interface ModerationRuleRow extends RowDataPacket {
  id: number;
  server_id: number;
  platform: string;
  rule_type: string;
  configuration_json: unknown;
  enabled: number;
  created_at: Date;
  updated_at: Date;
}

function parseConfig(raw: unknown): Record<string, unknown> {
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

function mapRule(row: ModerationRuleRow) {
  return {
    id: Number(row.id),
    serverId: Number(row.server_id),
    platform: row.platform,
    ruleType: row.rule_type,
    configuration: parseConfig(row.configuration_json),
    enabled: Boolean(row.enabled),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

const CAPABILITY_MATRIX = [
  {
    platform: 'discord',
    status: 'supported',
    capabilities: ['anti_spam', 'link_filter', 'blocked_words', 'caps_filter', 'flood_protection', 'warn', 'delete', 'timeout'],
    note: 'Didukung melalui Discord.js + izin ManageMessages / ModerateMembers.',
  },
  {
    platform: 'twitch',
    status: 'planned_phase_4',
    capabilities: ['delete', 'timeout'],
    note: 'Memerlukan Twitch Moderator OAuth scope & Stream Assistant (Phase 4).',
  },
  {
    platform: 'youtube',
    status: 'planned_phase_4',
    capabilities: ['delete'],
    note: 'Bergantung pada kuota YouTube Live Chat API & izin moderator channel (Phase 4).',
  },
];

export const moderationRouter = Router({ mergeParams: true });

moderationRouter.use(requireAuth);

moderationRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<ModerationRuleRow[]>(
      `SELECT id, server_id, platform, rule_type, configuration_json, enabled, created_at, updated_at
       FROM moderation_rules
       WHERE server_id = ?
       ORDER BY created_at DESC`,
      [serverId]
    );

    res.json({
      rules: rows.map(mapRule),
      total: rows.length,
      capabilityMatrix: CAPABILITY_MATRIX,
    });
  } catch (err) {
    next(err);
  }
});

moderationRouter.post('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = createModerationRuleSchema.parse(req.body);

    const [result] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO moderation_rules (server_id, platform, rule_type, configuration_json, enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [serverId, body.platform, body.ruleType, JSON.stringify(body.configuration), body.enabled ? 1 : 0]
    );

    const [rows] = await dbPool.execute<ModerationRuleRow[]>(
      `SELECT id, server_id, platform, rule_type, configuration_json, enabled, created_at, updated_at
       FROM moderation_rules WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'moderation.rule_created',
      category: 'moderation',
      metadata: { ruleId: result.insertId, platform: body.platform, ruleType: body.ruleType },
    });

    res.status(201).json({ rule: mapRule(rows[0]) });
  } catch (err) {
    next(err);
  }
});

moderationRouter.patch('/:ruleId', async (req, res, next) => {
  try {
    const { serverId, ruleId } = ruleIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateModerationRuleSchema.parse(req.body);

    const sets: string[] = [];
    const values: (string | number)[] = [];

    if (body.platform !== undefined) {
      sets.push('platform = ?');
      values.push(body.platform);
    }
    if (body.ruleType !== undefined) {
      sets.push('rule_type = ?');
      values.push(body.ruleType);
    }
    if (body.configuration !== undefined) {
      sets.push('configuration_json = ?');
      values.push(JSON.stringify(body.configuration));
    }
    if (body.enabled !== undefined) {
      sets.push('enabled = ?');
      values.push(body.enabled ? 1 : 0);
    }

    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE moderation_rules SET ${sets.join(', ')} WHERE id = ? AND server_id = ?`,
      [...values, ruleId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'MODERATION_RULE_NOT_FOUND', 'Aturan moderasi tidak ditemukan.');
    }

    const [rows] = await dbPool.execute<ModerationRuleRow[]>(
      `SELECT id, server_id, platform, rule_type, configuration_json, enabled, created_at, updated_at
       FROM moderation_rules WHERE id = ? AND server_id = ? LIMIT 1`,
      [ruleId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'moderation.rule_updated',
      category: 'moderation',
      metadata: { ruleId, ruleType: rows[0].rule_type, enabled: Boolean(rows[0].enabled) },
    });

    res.json({ rule: mapRule(rows[0]) });
  } catch (err) {
    next(err);
  }
});

moderationRouter.delete('/:ruleId', async (req, res, next) => {
  try {
    const { serverId, ruleId } = ruleIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM moderation_rules WHERE id = ? AND server_id = ?',
      [ruleId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'MODERATION_RULE_NOT_FOUND', 'Aturan moderasi tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'moderation.rule_deleted',
      category: 'moderation',
      metadata: { ruleId },
    });

    res.json({ ok: true, id: ruleId });
  } catch (err) {
    next(err);
  }
});

// --- Moderation Cases History & AFK Visibility ---
const casesQuerySchema = z.object({
  action: z.enum(['warn', 'timeout', 'kick', 'ban', 'purge']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const caseIdParamSchema = serverIdParamSchema.extend({
  caseId: z.coerce.number().int().positive(),
});

interface ModerationCaseRow extends RowDataPacket {
  id: number;
  server_id: number;
  case_number: number;
  action: 'warn' | 'timeout' | 'kick' | 'ban' | 'purge';
  target_discord_id: string | null;
  target_username: string | null;
  moderator_discord_id: string;
  moderator_username: string;
  reason: string | null;
  duration_seconds: number | null;
  channel_id: string | null;
  metadata_json: unknown;
  created_at: Date;
}

interface AfkRow extends RowDataPacket {
  id: number;
  user_discord_id: string;
  username: string;
  reason: string;
  set_at: Date;
}

moderationRouter.get('/cases', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);
    const query = casesQuerySchema.parse(req.query);

    const where = ['server_id = ?'];
    const params: (string | number)[] = [serverId];

    if (query.action) {
      where.push('action = ?');
      params.push(query.action);
    }

    if (query.search) {
      const like = `%${query.search}%`;
      where.push('(target_username LIKE ? OR target_discord_id LIKE ? OR moderator_username LIKE ? OR reason LIKE ?)');
      params.push(like, like, like, like);
    }

    const whereSql = where.join(' AND ');
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(query.limit)));
    const safeOffset = Math.max(0, (Math.trunc(query.page) - 1) * safeLimit);

    const [countRows] = await dbPool.execute<(RowDataPacket & { total: number })[]>(
      `SELECT COUNT(*) AS total FROM moderation_cases WHERE ${whereSql}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await dbPool.execute<ModerationCaseRow[]>(
      `SELECT id, server_id, case_number, action, target_discord_id, target_username,
              moderator_discord_id, moderator_username, reason, duration_seconds,
              channel_id, metadata_json, created_at
       FROM moderation_cases
       WHERE ${whereSql}
       ORDER BY case_number DESC
       LIMIT ${safeLimit} OFFSET ${safeOffset}`,
      params
    );

    res.json({
      cases: rows.map((row) => ({
        id: Number(row.id),
        serverId: Number(row.server_id),
        caseNumber: Number(row.case_number),
        action: row.action,
        targetDiscordId: row.target_discord_id,
        targetUsername: row.target_username,
        moderatorDiscordId: row.moderator_discord_id,
        moderatorUsername: row.moderator_username,
        reason: row.reason,
        durationSeconds: row.duration_seconds !== null ? Number(row.duration_seconds) : null,
        channelId: row.channel_id,
        metadata: parseConfig(row.metadata_json),
        createdAt: new Date(row.created_at).toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

moderationRouter.delete('/cases/:caseId', async (req, res, next) => {
  try {
    const { serverId, caseId } = caseIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ['owner', 'administrator']);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM moderation_cases WHERE id = ? AND server_id = ?',
      [caseId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'MODERATION_CASE_NOT_FOUND', 'Kasus moderasi tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'moderation.case_deleted',
      category: 'moderation',
      metadata: { caseId },
    });

    res.json({ ok: true, id: caseId });
  } catch (err) {
    next(err);
  }
});

moderationRouter.get('/afk', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<AfkRow[]>(
      `SELECT id, user_discord_id, username, reason, set_at
       FROM afk_statuses
       WHERE server_id = ?
       ORDER BY set_at DESC
       LIMIT 100`,
      [serverId]
    );

    res.json({
      afkUsers: rows.map((r) => ({
        id: Number(r.id),
        userDiscordId: r.user_discord_id,
        username: r.username,
        reason: r.reason,
        setAt: new Date(r.set_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});
