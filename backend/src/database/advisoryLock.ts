import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { dbPool } from './pool.js';

export type AdvisoryLockStatus = 'acquired' | 'held_by_other' | 'db_unavailable';

export interface AdvisoryLockHandle {
  acquired: boolean;
  status: AdvisoryLockStatus;
  release: () => Promise<void>;
}

/**
 * Acquires a session-scoped MySQL advisory lock on a dedicated pooled connection
 * so GET_LOCK and RELEASE_LOCK always execute on the exact same session.
 */
export async function acquireMySqlAdvisoryLock(lockName: string): Promise<AdvisoryLockHandle> {
  let conn: PoolConnection | null = null;
  try {
    conn = await dbPool.getConnection();
    const [rows] = await conn.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 0) AS acquired',
      [lockName]
    );

    const acquired = Number(rows[0]?.acquired) === 1;
    if (!acquired) {
      conn.release();
      return { acquired: false, status: 'held_by_other', release: async () => undefined };
    }

    let released = false;
    const lockedConn = conn;
    return {
      acquired: true,
      status: 'acquired',
      release: async () => {
        if (released) return;
        released = true;
        try {
          await lockedConn.execute('SELECT RELEASE_LOCK(?)', [lockName]);
        } catch {
          // ignore release error on closed socket
        } finally {
          lockedConn.release();
        }
      },
    };
  } catch {
    if (conn) {
      conn.release();
    }
    return { acquired: false, status: 'db_unavailable', release: async () => undefined };
  }
}
