import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { embedPayloadSchema, type EmbedPayload } from '../../services/discordMessagingService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { ServiceError } from '../../utils/errors.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator', 'editor'];

const templateIdParamSchema = serverIdParamSchema.extend({
  templateId: z.coerce.number().int().positive(),
});

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Nama template wajib diisi').max(120, 'Nama maksimal 120 karakter'),
  template: embedPayloadSchema,
});

const updateTemplateSchema = createTemplateSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  { message: 'Minimal satu field harus diubah.' }
);

interface TemplateRow extends RowDataPacket {
  id: number;
  server_id: number;
  name: string;
  template_json: unknown;
  created_at: Date;
  updated_at: Date;
}

function parseTemplateJson(raw: unknown): EmbedPayload {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const validated = embedPayloadSchema.safeParse(parsed);
  return validated.success ? validated.data : embedPayloadSchema.parse({});
}

function mapTemplate(row: TemplateRow) {
  return {
    id: Number(row.id),
    serverId: Number(row.server_id),
    name: row.name,
    template: parseTemplateJson(row.template_json),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export const templatesRouter = Router({ mergeParams: true });

templatesRouter.use(requireAuth);

templatesRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<TemplateRow[]>(
      `SELECT id, server_id, name, template_json, created_at, updated_at
       FROM embed_templates
       WHERE server_id = ?
       ORDER BY updated_at DESC`,
      [serverId]
    );

    res.json({ templates: rows.map(mapTemplate), total: rows.length });
  } catch (err) {
    next(err);
  }
});

templatesRouter.post('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = createTemplateSchema.parse(req.body);

    const [result] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO embed_templates (server_id, name, template_json)
       VALUES (?, ?, ?)`,
      [serverId, body.name, JSON.stringify(body.template)]
    );

    const [rows] = await dbPool.execute<TemplateRow[]>(
      `SELECT id, server_id, name, template_json, created_at, updated_at
       FROM embed_templates WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'template.created',
      category: 'templates',
      metadata: { templateId: result.insertId, name: body.name },
    });

    res.status(201).json({ template: mapTemplate(rows[0]) });
  } catch (err) {
    next(err);
  }
});

templatesRouter.patch('/:templateId', async (req, res, next) => {
  try {
    const { serverId, templateId } = templateIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateTemplateSchema.parse(req.body);

    const sets: string[] = [];
    const values: (string | number)[] = [];

    if (body.name !== undefined) {
      sets.push('name = ?');
      values.push(body.name);
    }
    if (body.template !== undefined) {
      sets.push('template_json = ?');
      values.push(JSON.stringify(body.template));
    }

    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE embed_templates SET ${sets.join(', ')} WHERE id = ? AND server_id = ?`,
      [...values, templateId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'TEMPLATE_NOT_FOUND', 'Template embed tidak ditemukan.');
    }

    const [rows] = await dbPool.execute<TemplateRow[]>(
      `SELECT id, server_id, name, template_json, created_at, updated_at
       FROM embed_templates WHERE id = ? AND server_id = ? LIMIT 1`,
      [templateId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'template.updated',
      category: 'templates',
      metadata: { templateId, name: rows[0].name },
    });

    res.json({ template: mapTemplate(rows[0]) });
  } catch (err) {
    next(err);
  }
});

templatesRouter.delete('/:templateId', async (req, res, next) => {
  try {
    const { serverId, templateId } = templateIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM embed_templates WHERE id = ? AND server_id = ?',
      [templateId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'TEMPLATE_NOT_FOUND', 'Template embed tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'template.deleted',
      category: 'templates',
      metadata: { templateId },
    });

    res.json({ ok: true, id: templateId });
  } catch (err) {
    next(err);
  }
});
