import { Router } from 'express';
import { testDatabaseConnection } from '../../database/pool.js';
import { getDiscordBotStatus } from '../../bot/client/discordClient.js';
import { getBotRuntimeStatus } from '../../bot/runtime/index.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const dbConnected = await testDatabaseConnection();
  const bot = getDiscordBotStatus();
  const workers = getBotRuntimeStatus();

  res.json({
    status: 'ok',
    service: 'ASSISTEN PLENGER API',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database: dbConnected ? 'connected' : 'disconnected',
    bot,
    workers,
  });
});
