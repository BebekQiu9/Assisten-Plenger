import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess } from '../../services/discordServerService.js';
import {
  buildStatsCsv,
  getServerGuildInfo,
  getServerStats,
  type StatsRange,
} from '../../services/discordStatsService.js';

const statsQuerySchema = z.object({
  range: z.enum(['today', '7d', '30d', '90d']).default('7d'),
  compare: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

export const statsRouter = Router({ mergeParams: true });
statsRouter.use(requireAuth);

statsRouter.get('/info', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);
    const info = await getServerGuildInfo(
      access.serverId,
      access.discordGuildId,
      access.name,
      null
    );
    res.json(info);
  } catch (err) {
    next(err);
  }
});

statsRouter.get('/stats', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);
    const query = statsQuerySchema.parse(req.query);

    const stats = await getServerStats(
      access.serverId,
      access.discordGuildId,
      access.name,
      query.range as StatsRange,
      Boolean(query.compare)
    );
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

statsRouter.get('/stats/export.csv', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);
    const query = statsQuerySchema.parse(req.query);

    const stats = await getServerStats(
      access.serverId,
      access.discordGuildId,
      access.name,
      query.range as StatsRange,
      false
    );
    const csv = buildStatsCsv(stats);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="assisten-plenger-stats-${access.discordGuildId}-${query.range}.csv"`
    );
    res.send(csv);
  } catch (err) {
    next(err);
  }
});
