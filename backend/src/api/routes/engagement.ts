import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import {
  embedPayloadSchema,
  sendDiscordChannelMessage,
} from '../../services/discordMessagingService.js';
import { ServiceError } from '../../utils/errors.js';

const STAFF_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator'];
const ADMIN_ROLES: ServerRole[] = ['owner', 'administrator'];

const ticketIdParamSchema = serverIdParamSchema.extend({
  ticketId: z.coerce.number().int().positive(),
});

const formIdParamSchema = serverIdParamSchema.extend({
  formId: z.coerce.number().int().positive(),
});

const createTicketSchema = z.object({
  title: z.string().trim().min(2).max(150),
  channelId: z
    .union([z.string().trim().regex(/^\d{17,20}$/), z.literal(''), z.null()])
    .transform((v) => (v ? v : null))
    .optional(),
});

const updateTicketSchema = z.object({
  status: z.enum(['open', 'closed']).optional(),
  assignedStaffUsername: z.string().trim().max(120).nullable().optional(),
  transcriptText: z.string().max(10_000).nullable().optional(),
});

const createFormSchema = z.object({
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).nullable().optional(),
  destinationChannelId: z
    .union([z.string().trim().regex(/^\d{17,20}$/), z.literal(''), z.null()])
    .transform((v) => (v ? v : null))
    .optional(),
  questions: z.array(z.string().trim().min(2).max(200)).min(1).max(10),
  enabled: z.boolean().default(true),
});

const submitFormSchema = z.object({
  submitterName: z.string().trim().min(1).max(120).optional(),
  answers: z.array(z.string().trim().max(1000)).min(1).max(10),
});

function safeParseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export const engagementRouter = Router({ mergeParams: true });
engagementRouter.use(requireAuth);

// --- Discord Tickets ---
engagementRouter.get('/tickets', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<RowDataPacket[]>(
      `SELECT id, server_id, ticket_number, title, opener_discord_id, opener_username,
              channel_id, status, assigned_staff_username, transcript_text, created_at, closed_at
       FROM discord_tickets
       WHERE server_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [serverId]
    );

    res.json({
      tickets: rows.map((r) => ({
        id: Number(r.id),
        serverId: Number(r.server_id),
        ticketNumber: Number(r.ticket_number),
        title: String(r.title),
        openerDiscordId: String(r.opener_discord_id),
        openerUsername: String(r.opener_username),
        channelId: r.channel_id ? String(r.channel_id) : null,
        status: r.status as 'open' | 'closed',
        assignedStaffUsername: r.assigned_staff_username ? String(r.assigned_staff_username) : null,
        transcriptText: r.transcript_text ? String(r.transcript_text) : null,
        createdAt: new Date(r.created_at).toISOString(),
        closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

engagementRouter.post('/tickets', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);
    const body = createTicketSchema.parse(req.body);

    const conn = await dbPool.getConnection();
    let ticketId = 0;
    let ticketNumber = 1;
    try {
      await conn.beginTransaction();
      await conn.execute('SELECT id FROM servers WHERE id = ? FOR UPDATE', [serverId]);
      const [numRows] = await conn.execute<(RowDataPacket & { next_num: number })[]>(
        'SELECT COALESCE(MAX(ticket_number), 0) + 1 AS next_num FROM discord_tickets WHERE server_id = ?',
        [serverId]
      );
      ticketNumber = Number(numRows[0]?.next_num ?? 1);

      const [insertRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO discord_tickets (
           server_id, ticket_number, title, opener_discord_id, opener_username, channel_id, status
         )
         VALUES (?, ?, ?, ?, ?, ?, 'open')`,
        [
          serverId,
          ticketNumber,
          body.title,
          req.user!.discordId,
          req.user!.username,
          body.channelId ?? null,
        ]
      );
      ticketId = Number(insertRes.insertId);
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => undefined);
      throw err;
    } finally {
      conn.release();
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'ticket.created',
      category: 'tickets',
      metadata: { ticketId, ticketNumber, title: body.title },
    });

    res.status(201).json({ ok: true, id: ticketId, ticketNumber });
  } catch (err) {
    next(err);
  }
});

engagementRouter.patch('/tickets/:ticketId', async (req, res, next) => {
  try {
    const { serverId, ticketId } = ticketIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, STAFF_ROLES);
    const body = updateTicketSchema.parse(req.body);

    const [rows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT * FROM discord_tickets WHERE id = ? AND server_id = ? LIMIT 1',
      [ticketId, serverId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new ServiceError(404, 'TICKET_NOT_FOUND', 'Tiket tidak ditemukan.');
    }

    const nextStatus = body.status ?? existing.status;
    const nextAssigned =
      body.assignedStaffUsername !== undefined
        ? body.assignedStaffUsername
        : existing.assigned_staff_username;
    const nextTranscript =
      body.transcriptText !== undefined ? body.transcriptText : existing.transcript_text;
    const closedAt = nextStatus === 'closed' ? new Date() : null;

    await dbPool.execute(
      `UPDATE discord_tickets
       SET status = ?, assigned_staff_username = ?, transcript_text = ?, closed_at = ?
       WHERE id = ? AND server_id = ?`,
      [nextStatus, nextAssigned, nextTranscript, closedAt, ticketId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: nextStatus === 'closed' ? 'ticket.closed' : 'ticket.updated',
      category: 'tickets',
      metadata: { ticketId, status: nextStatus },
    });

    res.json({ ok: true, id: ticketId, status: nextStatus });
  } catch (err) {
    next(err);
  }
});

// --- Discord Forms ---
engagementRouter.get('/forms', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<RowDataPacket[]>(
      `SELECT f.*, (SELECT COUNT(*) FROM discord_form_submissions s WHERE s.form_id = f.id) AS submission_count
       FROM discord_forms f
       WHERE f.server_id = ?
       ORDER BY f.created_at DESC`,
      [serverId]
    );

    res.json({
      forms: rows.map((r) => ({
        id: Number(r.id),
        serverId: Number(r.server_id),
        title: String(r.title),
        description: r.description ? String(r.description) : null,
        destinationChannelId: r.destination_channel_id ? String(r.destination_channel_id) : null,
        questions: safeParseStringArray(r.questions_json),
        enabled: Boolean(r.enabled),
        submissionCount: Number(r.submission_count ?? 0),
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

engagementRouter.post('/forms', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const body = createFormSchema.parse(req.body);

    const [resInsert] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO discord_forms (server_id, title, description, destination_channel_id, questions_json, enabled)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        serverId,
        body.title,
        body.description ?? null,
        body.destinationChannelId ?? null,
        JSON.stringify(body.questions),
        body.enabled ? 1 : 0,
      ]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'form.created',
      category: 'forms',
      metadata: { formId: Number(resInsert.insertId), title: body.title },
    });

    res.status(201).json({ ok: true, id: Number(resInsert.insertId) });
  } catch (err) {
    next(err);
  }
});

engagementRouter.delete('/forms/:formId', async (req, res, next) => {
  try {
    const { serverId, formId } = formIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);

    const [del] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM discord_forms WHERE id = ? AND server_id = ?',
      [formId, serverId]
    );
    if (del.affectedRows === 0) {
      throw new ServiceError(404, 'FORM_NOT_FOUND', 'Form tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'form.deleted',
      category: 'forms',
      metadata: { formId },
    });

    res.json({ ok: true, id: formId });
  } catch (err) {
    next(err);
  }
});

engagementRouter.post('/forms/:formId/submit', async (req, res, next) => {
  try {
    const { serverId, formId } = formIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId);
    const body = submitFormSchema.parse(req.body);

    const [rows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT * FROM discord_forms WHERE id = ? AND server_id = ? LIMIT 1',
      [formId, serverId]
    );
    const form = rows[0];
    if (!form) {
      throw new ServiceError(404, 'FORM_NOT_FOUND', 'Form tidak ditemukan.');
    }

    const submitterName = body.submitterName || req.user!.globalName || req.user!.username;
    const questions = safeParseStringArray(form.questions_json);

    const [ins] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO discord_form_submissions (form_id, server_id, submitter_name, answers_json)
       VALUES (?, ?, ?, ?)`,
      [formId, serverId, submitterName, JSON.stringify(body.answers)]
    );

    let forwardedToDiscord = false;
    if (form.destination_channel_id) {
      try {
        await sendDiscordChannelMessage(String(form.destination_channel_id), {
          expectedGuildId: access.discordGuildId,
          embed: embedPayloadSchema.parse({
            title: `Form Submission: ${String(form.title)}`,
            description: `Dikirim oleh **${submitterName}**`,
            color: '#10b981',
            fields: questions.slice(0, 10).map((q, idx) => ({
              name: q.slice(0, 256),
              value: (body.answers[idx] || '—').slice(0, 1024),
              inline: false,
            })),
            timestamp: true,
          }),
        });
        forwardedToDiscord = true;
      } catch {
        forwardedToDiscord = false;
      }
    }

    res.status(201).json({
      ok: true,
      submissionId: Number(ins.insertId),
      forwardedToDiscord,
    });
  } catch (err) {
    next(err);
  }
});
