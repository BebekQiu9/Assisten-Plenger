import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import {
  embedPayloadSchema,
  renderEmbedVariables,
  sendDiscordChannelMessage,
  type EmbedPayload,
} from '../../services/discordMessagingService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { ServiceError } from '../../utils/errors.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator', 'editor'];

const testNotificationSchema = z.object({
  channelId: z
    .string()
    .trim()
    .regex(/^\d{17,20}$/, 'Channel ID harus berupa Discord snowflake ID (17-20 digit)'),
  content: z.string().trim().max(2000).optional(),
  templateId: z.coerce.number().int().positive().nullable().optional(),
  embed: embedPayloadSchema.optional(),
});

export const toolsRouter = Router({ mergeParams: true });

toolsRouter.use(requireAuth);

toolsRouter.post('/test-notification', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = testNotificationSchema.parse(req.body);

    const variables = {
      server_name: access.name,
      sender: req.user!.globalName || req.user!.username,
      timestamp: new Date().toISOString(),
      title: 'Test Notification — ASSISTEN PLENGER',
      description: 'Ini adalah pesan uji coba dari dashboard ASSISTEN PLENGER.',
      url: 'https://bot.blankboyz.xyz',
    };

    let embedToSend: EmbedPayload | null = null;

    if (body.templateId) {
      const [rows] = await dbPool.execute<(RowDataPacket & { template_json: unknown })[]>(
        'SELECT template_json FROM embed_templates WHERE id = ? AND server_id = ? LIMIT 1',
        [body.templateId, serverId]
      );
      if (!rows[0]) {
        throw new ServiceError(404, 'TEMPLATE_NOT_FOUND', 'Template embed tidak ditemukan pada server ini.');
      }
      const raw = typeof rows[0].template_json === 'string'
        ? JSON.parse(rows[0].template_json)
        : rows[0].template_json;
      embedToSend = renderEmbedVariables(embedPayloadSchema.parse(raw), variables);
    } else if (body.embed) {
      embedToSend = renderEmbedVariables(body.embed, variables);
    }

    const result = await sendDiscordChannelMessage(body.channelId, {
      content: body.content,
      embed: embedToSend,
      expectedGuildId: access.discordGuildId,
    });

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'tools.test_notification_sent',
      category: 'tools',
      metadata: {
        channelId: body.channelId,
        templateId: body.templateId ?? null,
        deliveryMode: result.mode,
      },
    });

    res.json({
      ok: true,
      message: 'Notifikasi uji coba berhasil dikirim ke Discord.',
      channelId: body.channelId,
      mode: result.mode,
      messageId: result.messageId,
    });
  } catch (err) {
    next(err);
  }
});
