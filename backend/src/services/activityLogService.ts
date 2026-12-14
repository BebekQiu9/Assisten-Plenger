import { dbPool } from '../database/pool.js';

export interface ActivityLogInput {
  serverId?: number | null;
  actorUserId?: number | null;
  action: string;
  category: string;
  metadata?: Record<string, unknown> | null;
}

export async function recordActivityLog(input: ActivityLogInput): Promise<void> {
  try {
    await dbPool.execute(
      `INSERT INTO activity_logs (server_id, actor_user_id, action, category, metadata_json)
       VALUES (?, ?, ?, ?, ?)`,
      [
        input.serverId ?? null,
        input.actorUserId ?? null,
        input.action,
        input.category,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ]
    );
  } catch (err) {
    console.error('[activity-log] Failed to record activity log:', (err as Error).message);
  }
}
