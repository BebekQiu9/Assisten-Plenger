import { createApp, hasFrontendBuild } from './app.js';
import { env } from './config/env.js';
import { startBotRuntime, stopBotRuntime } from './bot/runtime/index.js';
import { stopAllYouTubeLiveWorkers } from './services/stream/youtubeLiveWorker.js';
import { stopAllTikTokLiveWorkers } from './services/stream/tiktokLiveWorker.js';
import { dbPool } from './database/pool.js';

async function bootstrap() {
  const app = createApp();
  const frontendReady = hasFrontendBuild();

  const server = app.listen(env.PORT, () => {
    console.log(`[api] ASSISTEN PLENGER API listening on ${env.API_URL} (port ${env.PORT})`);
    if (frontendReady) {
      console.log(`[web] Serving static frontend build (frontend/dist) at http://localhost:${env.PORT}`);
    } else {
      console.warn(
        '[web] frontend/dist/index.html not found. Run "npm run build" in frontend/ (or "npm run build" at root), or start dev mode with "node start.js --dev".'
      );
    }
  });

  if (env.ENABLE_INLINE_BOT) {
    await startBotRuntime();
  } else {
    console.log('[api] ENABLE_INLINE_BOT=false; bot runtime & background pollers skipped (run "node start.js bot" separately).');
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[api] Received ${signal}. Shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('[api] Graceful shutdown timed out after 10s; forcing exit.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    try {
      stopAllYouTubeLiveWorkers();
      stopAllTikTokLiveWorkers();
      await stopBotRuntime();
      server.closeIdleConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      await dbPool.end();
      process.exit(0);
    } catch (err) {
      console.error('[api] Error during shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[api] Failed to start:', err);
  process.exit(1);
});
