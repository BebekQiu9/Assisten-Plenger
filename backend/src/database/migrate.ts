import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveMigrationsDir(): string {
  const localDir = path.join(__dirname, 'migrations');
  if (fsSync.existsSync(localDir)) {
    return localDir;
  }
  // Fallback when running compiled dist/database/migrate.js in production
  const srcDir = path.resolve(__dirname, '../../src/database/migrations');
  if (fsSync.existsSync(srcDir)) {
    return srcDir;
  }
  throw new Error(`Migrations directory not found at ${localDir} or ${srcDir}`);
}

async function runMigrations() {
  const connection = await mysql.createConnection({
    host: env.DATABASE_HOST,
    port: env.DATABASE_PORT,
    database: env.DATABASE_NAME,
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    connectTimeout: 10_000,
    multipleStatements: true,
    timezone: 'Z',
  });

  const MIGRATION_LOCK = 'assisten_plenger_migrations';
  let lockAcquired = false;

  try {
    const [lockRows] = await connection.query<mysql.RowDataPacket[]>(
      'SELECT GET_LOCK(?, 30) AS acquired',
      [MIGRATION_LOCK]
    );
    lockAcquired = Number(lockRows[0]?.acquired ?? 0) === 1;
    if (!lockAcquired) {
      throw new Error('Could not acquire migration lock within 30 seconds.');
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [rows] = await connection.query<mysql.RowDataPacket[]>(
      'SELECT filename FROM schema_migrations'
    );
    const applied = new Set(rows.map((r) => String(r.filename)));

    const migrationsDir = resolveMigrationsDir();
    const files = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[skip] ${file}`);
        continue;
      }

      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      console.log(`[apply] ${file}`);
      await connection.query(sql);
      await connection.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
    }

    console.log('Migrations completed successfully.');
  } finally {
    if (lockAcquired) {
      await connection.query('SELECT RELEASE_LOCK(?)', [MIGRATION_LOCK]).catch(() => undefined);
    }
    await connection.end();
  }
}

runMigrations().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
