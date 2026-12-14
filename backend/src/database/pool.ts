import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

export const dbPool = mysql.createPool({
  host: env.DATABASE_HOST,
  port: env.DATABASE_PORT,
  database: env.DATABASE_NAME,
  user: env.DATABASE_USER,
  password: env.DATABASE_PASSWORD,
  waitForConnections: true,
  connectionLimit: env.DATABASE_POOL_LIMIT,
  queueLimit: 100,
  connectTimeout: 10_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 30_000,
  timezone: 'Z',
});

export async function testDatabaseConnection(): Promise<boolean> {
  let conn: mysql.PoolConnection | null = null;
  try {
    conn = await dbPool.getConnection();
    await conn.ping();
    return true;
  } catch {
    return false;
  } finally {
    if (conn) {
      conn.release();
    }
  }
}
