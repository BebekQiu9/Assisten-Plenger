import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { ServiceError } from '../../utils/errors.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator', 'editor'];

const commandIdParamSchema = serverIdParamSchema.extend({
  commandId: z.coerce.number().int().positive(),
});

const triggerSchema = z
  .string()
  .trim()
  .min(2, 'Trigger minimal 2 karakter (contoh: !discord)')
  .max(64, 'Trigger maksimal 64 karakter')
  .regex(/^[!/?]?[a-zA-Z0-9_-]+$/, 'Trigger hanya boleh huruf, angka, _ atau - (opsional awalan !, /, ?)')
  .transform((val) => {
    const lower = val.toLowerCase();
    return /^[!/?]/.test(lower) ? lower : `!${lower}`;
  });

const createCommandSchema = z.object({
  trigger: triggerSchema,
  response: z.string().trim().min(1, 'Response wajib diisi').max(2000, 'Response maksimal 2000 karakter'),
  permissionLevel: z.enum(['everyone', 'moderator', 'administrator']).default('everyone'),
  cooldownSeconds: z.coerce.number().int().min(0).max(86400).default(5),
  enabled: z.boolean().default(true),
});

const updateCommandSchema = createCommandSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  { message: 'Minimal satu field harus diubah.' }
);

interface CommandRow extends RowDataPacket {
  id: number;
  server_id: number;
  trigger: string;
  response: string;
  permission_level: 'everyone' | 'moderator' | 'administrator';
  cooldown_seconds: number;
  enabled: number;
  created_at: Date;
  updated_at: Date;
}

function mapCommand(row: CommandRow) {
  return {
    id: Number(row.id),
    serverId: Number(row.server_id),
    trigger: row.trigger,
    response: row.response,
    permissionLevel: row.permission_level,
    cooldownSeconds: Number(row.cooldown_seconds),
    enabled: Boolean(row.enabled),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export const commandsRouter = Router({ mergeParams: true });

commandsRouter.use(requireAuth);

commandsRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<CommandRow[]>(
      `SELECT id, server_id, \`trigger\`, response, permission_level, cooldown_seconds, enabled, created_at, updated_at
       FROM custom_commands
       WHERE server_id = ?
       ORDER BY \`trigger\` ASC`,
      [serverId]
    );

    res.json({ commands: rows.map(mapCommand), total: rows.length });
  } catch (err) {
    next(err);
  }
});

commandsRouter.post('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = createCommandSchema.parse(req.body);

    const [result] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO custom_commands (server_id, \`trigger\`, response, permission_level, cooldown_seconds, enabled)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [serverId, body.trigger, body.response, body.permissionLevel, body.cooldownSeconds, body.enabled ? 1 : 0]
    );

    const [rows] = await dbPool.execute<CommandRow[]>(
      `SELECT id, server_id, \`trigger\`, response, permission_level, cooldown_seconds, enabled, created_at, updated_at
       FROM custom_commands WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'command.created',
      category: 'commands',
      metadata: { commandId: result.insertId, trigger: body.trigger },
    });

    res.status(201).json({ command: mapCommand(rows[0]) });
  } catch (err) {
    next(err);
  }
});

commandsRouter.patch('/:commandId', async (req, res, next) => {
  try {
    const { serverId, commandId } = commandIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateCommandSchema.parse(req.body);

    const sets: string[] = [];
    const values: (string | number)[] = [];

    if (body.trigger !== undefined) {
      sets.push('`trigger` = ?');
      values.push(body.trigger);
    }
    if (body.response !== undefined) {
      sets.push('response = ?');
      values.push(body.response);
    }
    if (body.permissionLevel !== undefined) {
      sets.push('permission_level = ?');
      values.push(body.permissionLevel);
    }
    if (body.cooldownSeconds !== undefined) {
      sets.push('cooldown_seconds = ?');
      values.push(body.cooldownSeconds);
    }
    if (body.enabled !== undefined) {
      sets.push('enabled = ?');
      values.push(body.enabled ? 1 : 0);
    }

    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE custom_commands SET ${sets.join(', ')} WHERE id = ? AND server_id = ?`,
      [...values, commandId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'COMMAND_NOT_FOUND', 'Custom command tidak ditemukan.');
    }

    const [rows] = await dbPool.execute<CommandRow[]>(
      `SELECT id, server_id, \`trigger\`, response, permission_level, cooldown_seconds, enabled, created_at, updated_at
       FROM custom_commands WHERE id = ? AND server_id = ? LIMIT 1`,
      [commandId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'command.updated',
      category: 'commands',
      metadata: { commandId, trigger: rows[0].trigger },
    });

    res.json({ command: mapCommand(rows[0]) });
  } catch (err) {
    next(err);
  }
});

commandsRouter.delete('/:commandId', async (req, res, next) => {
  try {
    const { serverId, commandId } = commandIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM custom_commands WHERE id = ? AND server_id = ?',
      [commandId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'COMMAND_NOT_FOUND', 'Custom command tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'command.deleted',
      category: 'commands',
      metadata: { commandId },
    });

    res.json({ ok: true, id: commandId });
  } catch (err) {
    next(err);
  }
});
