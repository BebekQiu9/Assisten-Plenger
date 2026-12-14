import type { NextFunction, Request, Response } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { getSessionFromRequest } from '../../auth/session.js';
import { dbPool } from '../../database/pool.js';

export interface AuthenticatedUser {
  id: number;
  discordId: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

interface UserRow extends RowDataPacket {
  id: number;
  discord_id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Authentication required. Please log in with Discord.',
    });
    return;
  }

  try {
    const [rows] = await dbPool.execute<UserRow[]>(
      'SELECT id, discord_id, username, global_name, avatar FROM users WHERE id = ? AND discord_id = ? LIMIT 1',
      [session.userId, session.discordId]
    );

    const userRow = rows[0];
    if (!userRow) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Session is no longer valid. Please log in again.',
      });
      return;
    }

    req.user = {
      id: Number(userRow.id),
      discordId: userRow.discord_id,
      username: userRow.username,
      globalName: userRow.global_name,
      avatar: userRow.avatar,
    };

    next();
  } catch (err) {
    next(err);
  }
}
