import crypto from 'node:crypto';
import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import {
  discordServerSettingsSchema,
  getServerSettings,
  updateServerSettings,
} from '../../services/discordModuleService.js';
import { ServiceError } from '../../utils/errors.js';
import { getNotificationProvidersCatalog } from './notifications.js';

const ADMIN_ROLES: ServerRole[] = ['owner', 'administrator'];

const integrationIdParamSchema = serverIdParamSchema.extend({
  integrationId: z.coerce.number().int().positive(),
});

const apiKeyIdParamSchema = serverIdParamSchema.extend({
  keyId: z.coerce.number().int().positive(),
});

const membershipIdParamSchema = serverIdParamSchema.extend({
  membershipId: z.coerce.number().int().positive(),
});

const updateIntegrationSchema = z
  .object({
    displayName: z.string().trim().min(1).max(150).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, { message: 'Minimal satu field harus diubah.' });

const createApiKeySchema = z.object({
  name: z.string().trim().min(1, 'Nama API Key wajib diisi').max(120),
  expiresInDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'administrator', 'moderator', 'editor', 'viewer']),
});

const serverSettingsSchema = z.object({
  language: z.enum(['id', 'en']).default('id'),
  timezone: z.string().trim().min(2).max(64).default('Asia/Jakarta'),
  logRetentionDays: z.coerce.number().int().min(7).max(365).default(30),
  defaultCooldownSeconds: z.coerce.number().int().min(0).max(3600).default(10),
  allowRoleMentions: z.boolean().default(true),
});

type ServerSettings = z.infer<typeof serverSettingsSchema>;

interface IntegrationRow extends RowDataPacket {
  id: number;
  server_id: number;
  provider: string;
  display_name: string;
  status: 'active' | 'inactive' | 'error' | 'pending_credentials';
  settings_json: unknown;
  created_at: Date;
  updated_at: Date;
}

interface ApiKeyRow extends RowDataPacket {
  id: number;
  server_id: number;
  name: string;
  last_used_at: Date | null;
  expires_at: Date | null;
  created_at: Date;
}

interface MemberRow extends RowDataPacket {
  id: number;
  user_id: number;
  discord_id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  role: ServerRole;
  created_at: Date;
  updated_at: Date;
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export const systemRouter = Router({ mergeParams: true });
systemRouter.use(requireAuth);

// --- Integrations ---
systemRouter.get('/integrations', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<IntegrationRow[]>(
      `SELECT id, server_id, provider, display_name, status, settings_json, created_at, updated_at
       FROM integrations
       WHERE server_id = ? AND provider != 'system_settings'
       ORDER BY created_at DESC`,
      [serverId]
    );

    res.json({
      integrations: rows.map((row) => ({
        id: Number(row.id),
        serverId: Number(row.server_id),
        provider: row.provider,
        displayName: row.display_name,
        status: row.status,
        settings: parseJsonObject(row.settings_json),
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      })),
      providers: getNotificationProvidersCatalog(),
      runtime: {
        discordOAuthConfigured: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
        discordBotTokenConfigured: Boolean(env.DISCORD_BOT_TOKEN),
        inlineBotEnabled: env.ENABLE_INLINE_BOT,
        youtubeApiKeyConfigured: Boolean(env.YOUTUBE_API_KEY),
        twitchConfigured: Boolean(env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET),
      },
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.patch('/integrations/:integrationId', async (req, res, next) => {
  try {
    const { serverId, integrationId } = integrationIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const body = updateIntegrationSchema.parse(req.body);

    const sets: string[] = [];
    const vals: (string | number)[] = [];
    if (body.displayName !== undefined) {
      sets.push('display_name = ?');
      vals.push(body.displayName);
    }
    if (body.status !== undefined) {
      sets.push('status = ?');
      vals.push(body.status);
    }

    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE integrations SET ${sets.join(', ')}
       WHERE id = ? AND server_id = ? AND provider != 'system_settings'`,
      [...vals, integrationId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'INTEGRATION_NOT_FOUND', 'Integrasi tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'integration.updated',
      category: 'system',
      metadata: { integrationId, status: body.status },
    });

    res.json({ ok: true, id: integrationId });
  } catch (err) {
    next(err);
  }
});

systemRouter.delete('/integrations/:integrationId', async (req, res, next) => {
  try {
    const { serverId, integrationId } = integrationIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      `DELETE FROM integrations WHERE id = ? AND server_id = ? AND provider != 'system_settings'`,
      [integrationId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'INTEGRATION_NOT_FOUND', 'Integrasi tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'integration.deleted',
      category: 'system',
      metadata: { integrationId },
    });

    res.json({ ok: true, id: integrationId });
  } catch (err) {
    next(err);
  }
});

// --- API Keys ---
systemRouter.get('/api-keys', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);

    const [rows] = await dbPool.execute<ApiKeyRow[]>(
      `SELECT id, server_id, name, last_used_at, expires_at, created_at
       FROM api_keys
       WHERE server_id = ?
       ORDER BY created_at DESC`,
      [serverId]
    );

    res.json({
      apiKeys: rows.map((row) => ({
        id: Number(row.id),
        serverId: Number(row.server_id),
        name: row.name,
        lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.post('/api-keys', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const body = createApiKeySchema.parse(req.body);

    const rawKey = `ap_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
    const expiresAt = body.expiresInDays
      ? new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const [result] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO api_keys (server_id, name, key_hash, expires_at)
       VALUES (?, ?, ?, ?)`,
      [serverId, body.name, keyHash, expiresAt]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'api_key.created',
      category: 'system',
      metadata: { keyId: result.insertId, name: body.name },
    });

    res.status(201).json({
      apiKey: {
        id: result.insertId,
        serverId,
        name: body.name,
        lastUsedAt: null,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        createdAt: new Date().toISOString(),
      },
      plainTextKey: rawKey,
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.delete('/api-keys/:keyId', async (req, res, next) => {
  try {
    const { serverId, keyId } = apiKeyIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);

    const [result] = await dbPool.execute<ResultSetHeader>(
      'DELETE FROM api_keys WHERE id = ? AND server_id = ?',
      [keyId, serverId]
    );

    if (result.affectedRows === 0) {
      throw new ServiceError(404, 'API_KEY_NOT_FOUND', 'API Key tidak ditemukan.');
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'api_key.revoked',
      category: 'system',
      metadata: { keyId },
    });

    res.json({ ok: true, id: keyId });
  } catch (err) {
    next(err);
  }
});

// --- Server Members (User Management) ---
systemRouter.get('/members', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const [rows] = await dbPool.execute<MemberRow[]>(
      `SELECT sm.id, sm.user_id, u.discord_id, u.username, u.global_name, u.avatar,
              sm.role, sm.created_at, sm.updated_at
       FROM server_memberships sm
       INNER JOIN users u ON u.id = sm.user_id
       WHERE sm.server_id = ?
       ORDER BY FIELD(sm.role, 'owner', 'administrator', 'moderator', 'editor', 'viewer'), u.username ASC`,
      [serverId]
    );

    res.json({
      members: rows.map((row) => ({
        id: Number(row.id),
        userId: Number(row.user_id),
        discordId: row.discord_id,
        username: row.username,
        globalName: row.global_name,
        avatar: row.avatar,
        role: row.role,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.patch('/members/:membershipId', async (req, res, next) => {
  try {
    const { serverId, membershipId } = membershipIdParamSchema.parse(req.params);
    const actorAccess = await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const body = updateMemberRoleSchema.parse(req.body);

    const [targetRows] = await dbPool.execute<
      (RowDataPacket & { id: number; user_id: number; role: ServerRole })[]
    >(
      'SELECT id, user_id, role FROM server_memberships WHERE id = ? AND server_id = ? LIMIT 1',
      [membershipId, serverId]
    );

    const target = targetRows[0];
    if (!target) {
      throw new ServiceError(404, 'MEMBER_NOT_FOUND', 'Anggota server tidak ditemukan.');
    }

    if (Number(target.user_id) === req.user!.id) {
      throw new ServiceError(400, 'CANNOT_CHANGE_OWN_ROLE', 'Anda tidak dapat mengubah role akun Anda sendiri.');
    }

    if (target.role === 'owner' && actorAccess.role !== 'owner') {
      throw new ServiceError(403, 'CANNOT_MODIFY_OWNER', 'Hanya Owner yang dapat mengubah role Owner.');
    }

    if (body.role === 'owner' && actorAccess.role !== 'owner') {
      throw new ServiceError(403, 'CANNOT_ASSIGN_OWNER', 'Hanya Owner yang dapat menetapkan role Owner.');
    }

    await dbPool.execute(
      'UPDATE server_memberships SET role = ? WHERE id = ? AND server_id = ?',
      [body.role, membershipId, serverId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'member.role_updated',
      category: 'users',
      metadata: { membershipId, targetUserId: Number(target.user_id), previousRole: target.role, newRole: body.role },
    });

    res.json({ ok: true, id: membershipId, role: body.role });
  } catch (err) {
    next(err);
  }
});

systemRouter.delete('/members/:membershipId', async (req, res, next) => {
  try {
    const { serverId, membershipId } = membershipIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);

    const [targetRows] = await dbPool.execute<
      (RowDataPacket & { id: number; user_id: number; role: ServerRole })[]
    >(
      'SELECT id, user_id, role FROM server_memberships WHERE id = ? AND server_id = ? LIMIT 1',
      [membershipId, serverId]
    );

    const target = targetRows[0];
    if (!target) {
      throw new ServiceError(404, 'MEMBER_NOT_FOUND', 'Anggota server tidak ditemukan.');
    }

    if (Number(target.user_id) === req.user!.id) {
      throw new ServiceError(400, 'CANNOT_REMOVE_SELF', 'Gunakan menu Discord Servers untuk memutuskan koneksi akun Anda sendiri.');
    }

    if (target.role === 'owner') {
      throw new ServiceError(403, 'CANNOT_REMOVE_OWNER', 'Owner server tidak dapat dihapus dari daftar akses.');
    }

    await dbPool.execute('DELETE FROM server_memberships WHERE id = ? AND server_id = ?', [
      membershipId,
      serverId,
    ]);

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'member.removed',
      category: 'users',
      metadata: { membershipId, targetUserId: Number(target.user_id) },
    });

    res.json({ ok: true, id: membershipId });
  } catch (err) {
    next(err);
  }
});

// --- Server Settings (persisted in dedicated server_settings table) ---
systemRouter.get('/settings', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);

    const settings = await getServerSettings(serverId);

    res.json({
      settings,
      environment: {
        nodeEnv: env.NODE_ENV,
        inlineBotEnabled: env.ENABLE_INLINE_BOT,
      },
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.patch('/settings', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    const access = await requireUserServerAccess(req.user!.id, serverId, ADMIN_ROLES);
    const body = discordServerSettingsSchema.partial().parse(req.body);

    const result = await updateServerSettings(
      serverId,
      access.discordGuildId,
      req.user!.id,
      body
    );

    res.json({
      ok: true,
      settings: result.settings,
      nicknameSyncStatus: result.nicknameSyncStatus,
    });
  } catch (err) {
    next(err);
  }
});
