import { startBotRuntime, stopBotRuntime } from './runtime/index.js';
import { dbPool } from '../database/pool.js';

async function main() {
  console.log('[bot-worker] Starting ASSISTEN PLENGER Discord Bot & Notification Poller worker...');
  await startBotRuntime();
}

let shuttingDown = false;
const shutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[bot-worker] Received ${signal}. Shutting down gracefully...`);
  const forceTimer = setTimeout(() => {
    console.error('[bot-worker] Graceful shutdown timed out after 10s; forcing exit.');
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  try {
    await stopBotRuntime();
    await dbPool.end();
    process.exit(0);
  } catch (err) {
    console.error('[bot-worker] Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

main().catch((err) => {
  console.error('[bot-worker] Fatal error:', err);
  process.exit(1);
});
