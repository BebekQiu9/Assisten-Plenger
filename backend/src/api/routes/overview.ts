import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';

interface CountRow extends RowDataPacket {
  total: number;
}

interface DeliveryStatsRow extends RowDataPacket {
  sent: number | null;
  failed: number | null;
}

interface RecentLogRow extends RowDataPacket {
  id: number;
  server_id: number | null;
  server_name: string | null;
  actor_username: string | null;
  action: string;
  category: string;
  created_at: Date;
}

export const overviewRouter = Router();

overviewRouter.use(requireAuth);

overviewRouter.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;

    const [serverRows] = await dbPool.execute<(RowDataPacket & { server_id: number })[]>(
      'SELECT server_id FROM server_memberships WHERE user_id = ?',
      [userId]
    );

    const serverIds = serverRows.map((r) => Number(r.server_id));

    if (serverIds.length === 0) {
      const [recentOwn] = await dbPool.execute<RecentLogRow[]>(
        `SELECT al.id, al.server_id, NULL AS server_name, u.username AS actor_username,
                al.action, al.category, al.created_at
         FROM activity_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         WHERE al.actor_user_id = ?
         ORDER BY al.created_at DESC
         LIMIT 8`,
        [userId]
      );

      res.json({
        stats: {
          connectedServers: 0,
          activeIntegrations: 0,
          activeCommands: 0,
          activeTimers: 0,
          activeSubscriptions: 0,
          notificationsSent: 0,
          notificationsFailed: 0,
        },
        recentLogs: recentOwn.map((r) => ({
          id: Number(r.id),
          serverId: r.server_id ? Number(r.server_id) : null,
          serverName: r.server_name,
          actorUsername: r.actor_username,
          action: r.action,
          category: r.category,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      });
      return;
    }

    const placeholders = serverIds.map(() => '?').join(', ');

    const [
      [integrationsRes],
      [commandsRes],
      [timersRes],
      [subsRes],
      [deliveriesRes],
      [recentLogs],
    ] = await Promise.all([
      dbPool.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM integrations
         WHERE server_id IN (${placeholders}) AND status = 'active' AND provider != 'system_settings'`,
        serverIds
      ),
      dbPool.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM custom_commands
         WHERE server_id IN (${placeholders}) AND enabled = 1`,
        serverIds
      ),
      dbPool.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM timers
         WHERE server_id IN (${placeholders}) AND enabled = 1`,
        serverIds
      ),
      dbPool.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM notification_subscriptions
         WHERE server_id IN (${placeholders}) AND enabled = 1`,
        serverIds
      ),
      dbPool.execute<DeliveryStatsRow[]>(
        `SELECT
           SUM(CASE WHEN nd.status = 'sent' THEN 1 ELSE 0 END) AS sent,
           SUM(CASE WHEN nd.status = 'failed' THEN 1 ELSE 0 END) AS failed
         FROM notification_deliveries nd
         INNER JOIN notification_events ne ON ne.id = nd.event_id
         INNER JOIN notification_subscriptions ns ON ns.id = ne.subscription_id
         WHERE ns.server_id IN (${placeholders})`,
        serverIds
      ),
      dbPool.execute<RecentLogRow[]>(
        `SELECT al.id, al.server_id, s.name AS server_name, u.username AS actor_username,
                al.action, al.category, al.created_at
         FROM activity_logs al
         LEFT JOIN servers s ON s.id = al.server_id
         LEFT JOIN users u ON u.id = al.actor_user_id
         WHERE al.server_id IN (${placeholders}) OR (al.server_id IS NULL AND al.actor_user_id = ?)
         ORDER BY al.created_at DESC
         LIMIT 8`,
        [...serverIds, userId]
      ),
    ]);

    res.json({
      stats: {
        connectedServers: serverIds.length,
        activeIntegrations: Number(integrationsRes[0]?.total ?? 0),
        activeCommands: Number(commandsRes[0]?.total ?? 0),
        activeTimers: Number(timersRes[0]?.total ?? 0),
        activeSubscriptions: Number(subsRes[0]?.total ?? 0),
        notificationsSent: Number(deliveriesRes[0]?.sent ?? 0),
        notificationsFailed: Number(deliveriesRes[0]?.failed ?? 0),
      },
      recentLogs: recentLogs.map((r) => ({
        id: Number(r.id),
        serverId: r.server_id ? Number(r.server_id) : null,
        serverName: r.server_name,
        actorUsername: r.actor_username,
        action: r.action,
        category: r.category,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});
