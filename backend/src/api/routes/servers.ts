import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { inviteUrlQuerySchema, serverIdParamSchema } from '../validators/serversValidator.js';
import {
  ServiceError,
  auditGuildChannels,
  buildBotInviteUrl,
  disconnectUserServer,
  listUserServers,
  requireUserServerAccess,
} from '../../services/discordServerService.js';

export const serversRouter = Router();

serversRouter.use(requireAuth);

serversRouter.get('/', async (req, res, next) => {
  try {
    const servers = await listUserServers(req.user!.id);
    res.json({
      servers,
      total: servers.length,
    });
  } catch (err) {
    next(err);
  }
});

serversRouter.get('/invite-url', (req, res, next) => {
  const parsed = inviteUrlQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter query tidak valid.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const url = buildBotInviteUrl(parsed.data.guildId);
    res.json({
      url,
      guildId: parsed.data.guildId ?? null,
    });
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
      return;
    }
    next(err);
  }
});

serversRouter.get('/:serverId/channels', async (req, res, next) => {
  const parsed = serverIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter serverId tidak valid.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const access = await requireUserServerAccess(req.user!.id, parsed.data.serverId);
    const audit = await auditGuildChannels(access.serverId, access.discordGuildId, access.name);
    res.json(audit);
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
      return;
    }
    next(err);
  }
});

serversRouter.delete('/:serverId', async (req, res, next) => {
  const parsed = serverIdParamSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter serverId tidak valid.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const disconnected = await disconnectUserServer(req.user!.id, parsed.data.serverId);
    res.json({
      ok: true,
      message: `Koneksi server ${disconnected.serverName} berhasil diputuskan.`,
      server: disconnected,
    });
  } catch (err) {
    if (err instanceof ServiceError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
      return;
    }
    next(err);
  }
});
