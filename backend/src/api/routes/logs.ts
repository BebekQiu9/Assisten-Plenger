import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireUserServerAccess } from '../../services/discordServerService.js';

const logsQuerySchema = z.object({
  serverId: z.coerce.number().int().positive().optional(),
  category: z.string().trim().max(50).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

interface ActivityLogRow extends RowDataPacket {
  id: number;
  server_id: number | null;
  server_name: string | null;
  actor_user_id: number | null;
  actor_username: string | null;
  action: string;
  category: string;
  metadata_json: unknown;
  created_at: Date;
}

interface CountRow extends RowDataPacket {
  total: number;
}

function parseJsonColumn(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

export const logsRouter = Router();

logsRouter.use(requireAuth);

logsRouter.get('/', async (req, res, next) => {
  try {
    const query = logsQuerySchema.parse(req.query);
    const userId = req.user!.id;

    const whereParts: string[] = [];
    const params: (string | number)[] = [];

    if (query.serverId) {
      await requireUserServerAccess(userId, query.serverId);
      whereParts.push('al.server_id = ?');
      params.push(query.serverId);
    } else {
      const [memberships] = await dbPool.execute<(RowDataPacket & { server_id: number })[]>(
        'SELECT server_id FROM server_memberships WHERE user_id = ?',
        [userId]
      );
      const serverIds = memberships.map((m) => Number(m.server_id));
      if (serverIds.length > 0) {
        const placeholders = serverIds.map(() => '?').join(', ');
        whereParts.push(`(al.server_id IN (${placeholders}) OR (al.server_id IS NULL AND al.actor_user_id = ?))`);
        params.push(...serverIds, userId);
      } else {
        whereParts.push('(al.server_id IS NULL AND al.actor_user_id = ?)');
        params.push(userId);
      }
    }

    if (query.category) {
      whereParts.push('al.category = ?');
      params.push(query.category);
    }

    if (query.search) {
      whereParts.push('(al.action LIKE ? OR al.category LIKE ? OR s.name LIKE ? OR u.username LIKE ?)');
      const like = `%${query.search}%`;
      params.push(like, like, like, like);
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const [countRows] = await dbPool.execute<CountRow[]>(
      `SELECT COUNT(*) AS total
       FROM activity_logs al
       LEFT JOIN servers s ON s.id = al.server_id
       LEFT JOIN users u ON u.id = al.actor_user_id
       ${whereSql}`,
      params
    );

    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await dbPool.execute<ActivityLogRow[]>(
      `SELECT al.id, al.server_id, s.name AS server_name, al.actor_user_id,
              u.username AS actor_username, al.action, al.category, al.metadata_json, al.created_at
       FROM activity_logs al
       LEFT JOIN servers s ON s.id = al.server_id
       LEFT JOIN users u ON u.id = al.actor_user_id
       ${whereSql}
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT ${query.limit} OFFSET ${offset}`,
      params
    );

    res.json({
      logs: rows.map((row) => ({
        id: Number(row.id),
        serverId: row.server_id ? Number(row.server_id) : null,
        serverName: row.server_name,
        actorUserId: row.actor_user_id ? Number(row.actor_user_id) : null,
        actorUsername: row.actor_username,
        action: row.action,
        category: row.category,
        metadata: parseJsonColumn(row.metadata_json),
        createdAt: new Date(row.created_at).toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});
