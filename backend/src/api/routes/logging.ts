import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator'];

const optionalSnowflake = z
  .string()
  .trim()
  .regex(/^\d{17,20}$/, 'Channel ID harus berupa Discord snowflake ID (17-20 digit)')
  .nullable()
  .optional()
  .or(z.literal(''))
  .transform((v) => (v ? v : null));

const updateLoggingSchema = z.object({
  enabled: z.boolean().optional(),
  logChannelId: optionalSnowflake,
  events: z
    .object({
      messageDelete: z.boolean().optional(),
      messageEdit: z.boolean().optional(),
      memberJoin: z.boolean().optional(),
      memberLeave: z.boolean().optional(),
      memberBan: z.boolean().optional(),
      memberUnban: z.boolean().optional(),
    })
    .optional(),
});

interface LoggingConfigRow extends RowDataPacket {
  enabled: number;
  log_channel_id: string | null;
  log_message_delete: number;
  log_message_edit: number;
  log_member_join: number;
  log_member_leave: number;
  log_member_ban: number;
  log_member_unban: number;
  updated_at: Date;
}

function mapLoggingRow(row?: LoggingConfigRow) {
  if (!row) {
    return {
      enabled: false,
      logChannelId: null as string | null,
      events: {
        messageDelete: true,
        messageEdit: true,
        memberJoin: true,
        memberLeave: true,
        memberBan: true,
        memberUnban: true,
      },
      updatedAt: null as string | null,
    };
  }

  return {
    enabled: Boolean(row.enabled),
    logChannelId: row.log_channel_id,
    events: {
      messageDelete: Boolean(row.log_message_delete),
      messageEdit: Boolean(row.log_message_edit),
      memberJoin: Boolean(row.log_member_join),
      memberLeave: Boolean(row.log_member_leave),
      memberBan: Boolean(row.log_member_ban),
      memberUnban: Boolean(row.log_member_unban),
    },
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export const serverLoggingRouter = Router({ mergeParams: true });
serverLoggingRouter.use(requireAuth);

serverLoggingRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<LoggingConfigRow[]>(
      `SELECT enabled, log_channel_id, log_message_delete, log_message_edit,
              log_member_join, log_member_leave, log_member_ban, log_member_unban, updated_at
       FROM server_logging_configs WHERE server_id = ? LIMIT 1`,
      [serverId]
    );

    res.json({ config: mapLoggingRow(rows[0]) });
  } catch (err) {
    next(err);
  }
});

serverLoggingRouter.patch('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateLoggingSchema.parse(req.body);

    const [existingRows] = await dbPool.execute<LoggingConfigRow[]>(
      `SELECT enabled, log_channel_id, log_message_delete, log_message_edit,
              log_member_join, log_member_leave, log_member_ban, log_member_unban, updated_at
       FROM server_logging_configs WHERE server_id = ? LIMIT 1`,
      [serverId]
    );

    const current = mapLoggingRow(existingRows[0]);
    const nextConfig = {
      enabled: body.enabled ?? current.enabled,
      logChannelId: body.logChannelId !== undefined ? body.logChannelId : current.logChannelId,
      events: {
        messageDelete: body.events?.messageDelete ?? current.events.messageDelete,
        messageEdit: body.events?.messageEdit ?? current.events.messageEdit,
        memberJoin: body.events?.memberJoin ?? current.events.memberJoin,
        memberLeave: body.events?.memberLeave ?? current.events.memberLeave,
        memberBan: body.events?.memberBan ?? current.events.memberBan,
        memberUnban: body.events?.memberUnban ?? current.events.memberUnban,
      },
    };

    await dbPool.execute(
      `INSERT INTO server_logging_configs (
         server_id, enabled, log_channel_id, log_message_delete, log_message_edit,
         log_member_join, log_member_leave, log_member_ban, log_member_unban
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         log_channel_id = VALUES(log_channel_id),
         log_message_delete = VALUES(log_message_delete),
         log_message_edit = VALUES(log_message_edit),
         log_member_join = VALUES(log_member_join),
         log_member_leave = VALUES(log_member_leave),
         log_member_ban = VALUES(log_member_ban),
         log_member_unban = VALUES(log_member_unban)`,
      [
        serverId,
        nextConfig.enabled ? 1 : 0,
        nextConfig.logChannelId,
        nextConfig.events.messageDelete ? 1 : 0,
        nextConfig.events.messageEdit ? 1 : 0,
        nextConfig.events.memberJoin ? 1 : 0,
        nextConfig.events.memberLeave ? 1 : 0,
        nextConfig.events.memberBan ? 1 : 0,
        nextConfig.events.memberUnban ? 1 : 0,
      ]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'logging.config_updated',
      category: 'logging',
      metadata: {
        enabled: nextConfig.enabled,
        logChannelId: nextConfig.logChannelId,
      },
    });

    const [updatedRows] = await dbPool.execute<LoggingConfigRow[]>(
      `SELECT enabled, log_channel_id, log_message_delete, log_message_edit,
              log_member_join, log_member_leave, log_member_ban, log_member_unban, updated_at
       FROM server_logging_configs WHERE server_id = ? LIMIT 1`,
      [serverId]
    );

    res.json({ ok: true, config: mapLoggingRow(updatedRows[0]) });
  } catch (err) {
    next(err);
  }
});
