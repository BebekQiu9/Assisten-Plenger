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

const timerIdParamSchema = serverIdParamSchema.extend({
  timerId: z.coerce.number().int().positive(),
});

const createTimerSchema = z.object({
  destinationChannelId: z
    .string()
    .trim()
    .regex(/^\d{17,20}$/, 'Channel ID harus berupa Discord snowflake ID (17-20 digit)'),
  message: z.string().trim().min(1, 'Pesan timer wajib diisi').max(2000, 'Pesan maksimal 2000 karakter'),
  intervalSeconds: z.coerce
    .number()
    .int()
    .min(60, 'Interval minimal 60 detik untuk mencegah spam')
    .max(604800, 'Interval maksimal 7 hari (604800 detik)')
    .default(900),
  enabled: z.boolean().default(true),
});

const updateTimerSchema = createTimerSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  { message: 'Minimal satu field harus diubah.' }
);

interface TimerRow extends RowDataPacket {
  id: number;
  server_id: number;
  destination_channel_id: string;
  message: string;
  interval_seconds: number;
  enabled: number;
  last_sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function mapTimer(row: TimerRow) {
  return {
    id: Number(row.id),
    serverId: Number(row.server_id),
    destinationChannelId: row.destination_channel_id,
    message: row.message,
    intervalSeconds: Number(row.interval_seconds),
    enabled: Boolean(row.enabled),
    lastSentAt: row.last_sent_at ? new Date(row.last_sent_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export const timersRouter = Router({ mergeParams: true });

timersRouter.use(requireAuth);

timersRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<TimerRow[]>(
      `SELECT id, server_id, destination_channel_id, message, interval_seconds, enabled, last_sent_at, created_at, updated_at
       FROM timers
       WHERE server_id = ?
       ORDER BY created_at DESC`,
      [serverId]
    );

    res.json({ timers: rows.map(mapTimer), total: rows.length });
  } catch (err) {
    next(err);
  }
});

timersRouter.post('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = createTimerSchema.parse(req.body);

    const [result] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO timers (server_id, destination_channel_id, message, interval_seconds, enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [serverId, body.destinationChannelId, body.message, body.intervalSeconds, body.enabled ? 1 : 0]
    );

    const [rows] = await dbPool.execute<TimerRow[]>(
      `SELECT id, server_id, destination_channel_id, message, interval_seconds, enabled, last_sent_at, created_at, updated_at
       FROM timers WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'timer.created',
      category: 'timers',
      metadata: {
        timerId: result.insertId,
        destinationChannelId: body.destinationChannelId,
        intervalSeconds: body.intervalSeconds,
      },
    });

    res.status(201).json({ timer: mapTimer(rows[0]) });
  } catch (err) {
    next(err);
  }
});

timersRouter.patch('/:timerId', async (req, res, next) => {
  try {
    const { serverId, timerId } = timerIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateTimerSchema.parse(req.body);

    const sets: string[] = [];
    const values: (string | number)[] = [];

    if (body.destinationChannelId !== undefined) {
      sets.push('destination_channel_id = ?');
      values.push(body.destinationChannelId);
    }
    if (body.message !== undefined) {
      sets.push('message = ?');
      values.push(body.message);
    }
    if (body.intervalSeconds !== undefined) {
      sets.push('interval_seconds = ?');
      values.push(body.intervalSeconds);
    }
    if (body.enabled !== undefined) {
      sets.push('enabled = ?');
      values.push(body.enabled ? 1 : 0);
    }

    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE timers SET ${sets.join(', ')} WHERE id = ? AND server_id = ?`,
      [...values, timerId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'TIMER_NOT_FOUND', 'Timer tidak ditemukan.');
    }

    const [rows] = await dbPool.execute<TimerRow[]>(
      `SELECT id, server_id, destination_channel_id, message, interval_seconds, enabled, last_sent_at, created_at, updated_at
       FROM timers WHERE id = ? AND server_id = ? LIMIT 1`,
      [timerId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'timer.updated',
      category: 'timers',
      metadata: { timerId, enabled: Boolean(rows[0].enabled) },
    });

    res.json({ timer: mapTimer(rows[0]) });
  } catch (err) {
    next(err);
  }
});

timersRouter.delete('/:timerId', async (req, res, next) => {
  try {
    const { serverId, timerId } = timerIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM timers WHERE id = ? AND server_id = ?',
      [timerId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'TIMER_NOT_FOUND', 'Timer tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'timer.deleted',
      category: 'timers',
      metadata: { timerId },
    });

    res.json({ ok: true, id: timerId });
  } catch (err) {
    next(err);
  }
});
