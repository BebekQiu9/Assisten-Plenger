import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { serverIdParamSchema } from '../validators/serversValidator.js';
import { requireUserServerAccess, type ServerRole } from '../../services/discordServerService.js';
import {
  customNotificationEmbedSchema,
  embedPayloadSchema,
  renderEmbedVariables,
  sendDiscordChannelMessage,
  type EmbedPayload,
} from '../../services/discordMessagingService.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { ServiceError } from '../../utils/errors.js';
import { validateExternalHttpUrl } from '../../utils/ssrf.js';

const WRITE_ROLES: ServerRole[] = ['owner', 'administrator', 'moderator', 'editor'];

export const NOTIFICATION_PROVIDERS = [
  'youtube',
  'twitch',
  'tiktok',
  'instagram',
  'twitter',
  'reddit',
  'rss',
  'github',
  'webhooks',
] as const;

export type NotificationProvider = (typeof NOTIFICATION_PROVIDERS)[number];

export interface ProviderMetadata {
  id: NotificationProvider;
  name: string;
  phase: string;
  availability: 'available' | 'requires_credentials' | 'limited_optional';
  availabilityLabel: string;
  envConfigured: boolean;
  description: string;
  targetLabel: string;
  targetPlaceholder: string;
  eventTypes: { value: string; label: string }[];
  notes: string;
}

export function getNotificationProvidersCatalog(): ProviderMetadata[] {
  const youtubeReady = Boolean(env.YOUTUBE_API_KEY);
  const twitchReady = Boolean(env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET);

  return [
    {
      id: 'rss',
      name: 'RSS Feeds',
      phase: 'Phase 2',
      availability: 'available',
      availabilityLabel: 'Tersedia',
      envConfigured: true,
      description: 'Pantau feed RSS/Atom publik dengan proteksi SSRF, filter kata kunci, dan deduplication.',
      targetLabel: 'URL RSS / Atom Feed',
      targetPlaceholder: 'https://example.com/feed.xml',
      eventTypes: [
        { value: 'rss.new_item', label: 'Artikel / Item Baru' },
      ],
      notes: 'Hanya URL publik HTTP/HTTPS yang diizinkan (alamat localhost/private/metadata otomatis diblokir).',
    },
    {
      id: 'webhooks',
      name: 'Webhooks',
      phase: 'Phase 5 (Aktif)',
      availability: 'available',
      availabilityLabel: 'Tersedia',
      envConfigured: true,
      description: 'Endpoint webhook eksternal per server dengan shared secret, deduplication, dan mapping embed Discord.',
      targetLabel: 'Nama Sumber Webhook',
      targetPlaceholder: 'Deploy Pipeline / Saweria / Custom Script',
      eventTypes: [
        { value: 'webhook.generic', label: 'Generic Webhook Event' },
        { value: 'webhook.alert', label: 'System / Stream Alert' },
      ],
      notes: 'Kirim POST JSON ke endpoint webhook dengan header X-Webhook-Secret. Secret hanya ditampilkan sekali saat dibuat.',
    },
    {
      id: 'youtube',
      name: 'YouTube',
      phase: 'Phase 2',
      availability: youtubeReady ? 'available' : 'requires_credentials',
      availabilityLabel: youtubeReady ? 'Tersedia (API Key Aktif)' : 'Memerlukan Kredensial / Mode RSS',
      envConfigured: youtubeReady,
      description: 'Pantau upload video baru dan livestream channel YouTube ke channel Discord.',
      targetLabel: 'Channel ID / Handle YouTube',
      targetPlaceholder: 'UC_x5XG1OV2P6uZZ5FSM9Ttw atau @BlankBoyz',
      eventTypes: [
        { value: 'youtube.video_upload', label: 'Video Upload Baru' },
        { value: 'youtube.live_start', label: 'Livestream Dimulai' },
      ],
      notes: youtubeReady
        ? 'YOUTUBE_API_KEY terdeteksi di backend. Subscription tersimpan siap diproses notification worker.'
        : 'YOUTUBE_API_KEY belum diisi di backend/.env. Anda tetap bisa menyimpan subscription; deteksi upload dapat memakai RSS YouTube.',
    },
    {
      id: 'twitch',
      name: 'Twitch',
      phase: 'Phase 2',
      availability: twitchReady ? 'available' : 'requires_credentials',
      availabilityLabel: twitchReady ? 'Tersedia (Kredensial Aktif)' : 'Memerlukan Kredensial',
      envConfigured: twitchReady,
      description: 'Notifikasi otomatis saat streamer mulai live atau stream berakhir melalui Twitch EventSub.',
      targetLabel: 'Username Channel Twitch',
      targetPlaceholder: 'blankboyz_live',
      eventTypes: [
        { value: 'twitch.stream_online', label: 'Streamer Mulai Live' },
        { value: 'twitch.stream_offline', label: 'Stream Berakhir' },
      ],
      notes: twitchReady
        ? 'TWITCH_CLIENT_ID & TWITCH_CLIENT_SECRET aktif. EventSub memerlukan URL HTTPS publik atau worker terpisah.'
        : 'Isi TWITCH_CLIENT_ID dan TWITCH_CLIENT_SECRET di backend/.env untuk mengaktifkan verifikasi EventSub.',
    },
    {
      id: 'github',
      name: 'GitHub',
      phase: 'Phase 5',
      availability: 'available',
      availabilityLabel: 'Tersedia (Konfigurasi)',
      envConfigured: true,
      description: 'Pantau release baru, issue, dan pull request dari repository GitHub publik atau terotorisasi.',
      targetLabel: 'Repository (owner/repo)',
      targetPlaceholder: 'blankboyz/assisten-plenger',
      eventTypes: [
        { value: 'github.release', label: 'Release Baru' },
        { value: 'github.issue', label: 'Issue Baru' },
        { value: 'github.pull_request', label: 'Pull Request' },
      ],
      notes: 'Konfigurasi subscription tersimpan di database. Gunakan Webhook atau polling worker untuk pengiriman otomatis.',
    },
    {
      id: 'reddit',
      name: 'Reddit',
      phase: 'Phase 5',
      availability: 'requires_credentials',
      availabilityLabel: 'Memerlukan Kredensial API',
      envConfigured: false,
      description: 'Pantau post baru dari subreddit pilihan dengan filter kata kunci atau flair sesuai ketentuan Reddit API.',
      targetLabel: 'Subreddit',
      targetPlaceholder: 'r/indonesia',
      eventTypes: [
        { value: 'reddit.new_post', label: 'Post Baru' },
      ],
      notes: 'Pengiriman otomatis mengikuti kebijakan Reddit OAuth API & rate limit pada notification worker.',
    },
    {
      id: 'tiktok',
      name: 'TikTok',
      phase: 'Opsional (PRD 5.10)',
      availability: 'limited_optional',
      availabilityLabel: 'Terbatas / Opsional',
      envConfigured: false,
      description: 'Update video/live akun TikTok (sesuai PRD 5.10: bergantung akses API resmi tanpa scraping ilegal).',
      targetLabel: 'Username TikTok',
      targetPlaceholder: '@blankboyz',
      eventTypes: [
        { value: 'tiktok.new_video', label: 'Video Baru (API Resmi)' },
      ],
      notes: 'Integrasi TikTok bersifat opsional hingga akses API resmi tersedia. Anda dapat menyiapkan draft subscription atau menggunakan Webhook.',
    },
    {
      id: 'instagram',
      name: 'Instagram',
      phase: 'Opsional (PRD 5.10)',
      availability: 'limited_optional',
      availabilityLabel: 'Terbatas / Opsional',
      envConfigured: false,
      description: 'Notifikasi postingan akun Instagram Business/Creator melalui Meta Graph API resmi.',
      targetLabel: 'Username Instagram Business',
      targetPlaceholder: '@blankboyz.official',
      eventTypes: [
        { value: 'instagram.new_post', label: 'Post / Reels Baru (Graph API)' },
      ],
      notes: 'Memerlukan akun Instagram Professional & izin Meta Graph API resmi (tidak menggunakan scraping).',
    },
    {
      id: 'twitter',
      name: 'X / Twitter',
      phase: 'Opsional (PRD 5.10)',
      availability: 'limited_optional',
      availabilityLabel: 'Terbatas / Opsional (API Berbayar)',
      envConfigured: false,
      description: 'Notifikasi tweet/post terbaru dari akun X pilihan jika paket X API resmi dikonfigurasi.',
      targetLabel: 'Handle X / Twitter',
      targetPlaceholder: '@blankboyz',
      eventTypes: [
        { value: 'twitter.new_post', label: 'Post Baru (X API)' },
      ],
      notes: 'Akses X API resmi memerlukan paket berbayar. Integrasi ini ditandai opsional sesuai PRD 5.10.',
    },
  ];
}

const subscriptionIdParamSchema = serverIdParamSchema.extend({
  subscriptionId: z.coerce.number().int().positive(),
});

const listNotificationsQuerySchema = z.object({
  provider: z.enum(NOTIFICATION_PROVIDERS).optional(),
});

const filtersSchema = z
  .object({
    keywords: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
    roleMentionId: z
      .string()
      .trim()
      .regex(/^\d{17,20}$/, 'Role ID harus berupa Discord snowflake ID')
      .optional()
      .or(z.literal('')),
    pollIntervalMinutes: z.coerce.number().int().min(1).max(1440).optional(),
    flair: z.string().trim().max(64).optional(),
    customEmbed: customNotificationEmbedSchema.optional(),
  })
  .optional()
  .default({});

const createNotificationSchema = z.object({
  provider: z.enum(NOTIFICATION_PROVIDERS),
  displayName: z.string().trim().min(1, 'Nama integrasi wajib diisi').max(150),
  sourceTarget: z.string().trim().min(1, 'Sumber/target wajib diisi').max(500),
  destinationChannelId: z
    .string()
    .trim()
    .regex(/^\d{17,20}$/, 'Channel ID harus berupa Discord snowflake ID (17-20 digit)'),
  eventType: z.string().trim().min(1).max(64),
  templateId: z.coerce.number().int().positive().nullable().optional(),
  filters: filtersSchema,
  cooldownSeconds: z.coerce.number().int().min(0).max(86400).default(0),
  enabled: z.boolean().default(true),
});

const updateNotificationSchema = z
  .object({
    displayName: z.string().trim().min(1).max(150).optional(),
    sourceTarget: z.string().trim().min(1).max(500).optional(),
    destinationChannelId: z
      .string()
      .trim()
      .regex(/^\d{17,20}$/, 'Channel ID harus berupa Discord snowflake ID')
      .optional(),
    eventType: z.string().trim().min(1).max(64).optional(),
    templateId: z.coerce.number().int().positive().nullable().optional(),
    filters: filtersSchema.optional(),
    cooldownSeconds: z.coerce.number().int().min(0).max(86400).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Minimal satu field harus diubah.',
  });

interface SubscriptionRow extends RowDataPacket {
  id: number;
  server_id: number;
  integration_id: number;
  provider: NotificationProvider;
  integration_name: string;
  integration_status: 'active' | 'inactive' | 'error' | 'pending_credentials';
  integration_settings_json: unknown;
  destination_channel_id: string;
  event_type: string;
  template_id: number | null;
  template_name: string | null;
  filters_json: unknown;
  cooldown_seconds: number;
  enabled: number;
  last_checked_at: Date | null;
  last_sent_at: Date | null;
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

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function mapSubscription(row: SubscriptionRow) {
  const integrationSettings = parseJsonObject(row.integration_settings_json);
  const webhookUrl =
    row.provider === 'webhooks'
      ? `${env.API_URL.replace(/\/$/, '')}/api/v1/webhooks/incoming/${row.integration_id}`
      : null;

  return {
    id: Number(row.id),
    serverId: Number(row.server_id),
    integrationId: Number(row.integration_id),
    provider: row.provider,
    displayName: row.integration_name,
    integrationStatus: row.integration_status,
    sourceTarget: typeof integrationSettings.sourceTarget === 'string' ? integrationSettings.sourceTarget : '',
    webhookUrl,
    destinationChannelId: row.destination_channel_id,
    eventType: row.event_type,
    templateId: row.template_id ? Number(row.template_id) : null,
    templateName: row.template_name ?? null,
    filters: parseJsonObject(row.filters_json),
    cooldownSeconds: Number(row.cooldown_seconds),
    enabled: Boolean(row.enabled),
    lastCheckedAt: row.last_checked_at ? new Date(row.last_checked_at).toISOString() : null,
    lastSentAt: row.last_sent_at ? new Date(row.last_sent_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function validateProviderTarget(provider: NotificationProvider, rawTarget: string): string {
  const trimmed = rawTarget.trim();
  if (provider === 'rss') {
    const check = validateExternalHttpUrl(trimmed);
    if (!check.valid || !check.normalized) {
      throw new ServiceError(400, 'INVALID_RSS_URL', check.reason ?? 'URL RSS tidak valid.');
    }
    return check.normalized;
  }
  if (provider === 'github' && !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    throw new ServiceError(400, 'INVALID_GITHUB_REPO', 'Format repository GitHub harus "owner/repo".');
  }
  return trimmed;
}

// 1. Public/Authenticated provider metadata router
export const notificationsGlobalRouter = Router();

notificationsGlobalRouter.get('/providers', (_req, res) => {
  res.json({ providers: getNotificationProvidersCatalog() });
});

// 2. Server-scoped notification subscriptions CRUD
export const serverNotificationsRouter = Router({ mergeParams: true });
serverNotificationsRouter.use(requireAuth);

serverNotificationsRouter.get('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId);
    const { provider } = listNotificationsQuerySchema.parse(req.query);

    const where = ['ns.server_id = ?'];
    const params: (string | number)[] = [serverId];
    if (provider) {
      where.push('i.provider = ?');
      params.push(provider);
    }

    const [rows] = await dbPool.execute<SubscriptionRow[]>(
      `SELECT
         ns.id,
         ns.server_id,
         ns.integration_id,
         i.provider,
         i.display_name AS integration_name,
         i.status AS integration_status,
         i.settings_json AS integration_settings_json,
         ns.destination_channel_id,
         ns.event_type,
         ns.template_id,
         et.name AS template_name,
         ns.filters_json,
         ns.cooldown_seconds,
         ns.enabled,
         ns.last_checked_at,
         ns.last_sent_at,
         ns.created_at,
         ns.updated_at
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ${where.join(' AND ')}
       ORDER BY ns.created_at DESC`,
      params
    );

    res.json({
      subscriptions: rows.map(mapSubscription),
      total: rows.length,
    });
  } catch (err) {
    next(err);
  }
});

serverNotificationsRouter.post('/', async (req, res, next) => {
  try {
    const { serverId } = serverIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = createNotificationSchema.parse(req.body);

    const normalizedTarget = validateProviderTarget(body.provider, body.sourceTarget);

    if (body.templateId) {
      const [tplRows] = await dbPool.execute<RowDataPacket[]>(
        'SELECT id FROM embed_templates WHERE id = ? AND server_id = ? LIMIT 1',
        [body.templateId, serverId]
      );
      if (tplRows.length === 0) {
        throw new ServiceError(404, 'TEMPLATE_NOT_FOUND', 'Template embed tidak ditemukan pada server ini.');
      }
    }

    const catalog = getNotificationProvidersCatalog();
    const providerInfo = catalog.find((p) => p.id === body.provider);

    let generatedSecret: string | null = null;
    let encryptedCredentials: string | null = null;
    let initialStatus: 'active' | 'inactive' | 'pending_credentials' = body.enabled ? 'active' : 'inactive';

    if (body.provider === 'webhooks') {
      generatedSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
      encryptedCredentials = sha256Hex(generatedSecret);
    } else if (providerInfo && providerInfo.availability !== 'available') {
      initialStatus = 'pending_credentials';
    }

    const [intResult] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO integrations (server_id, provider, display_name, encrypted_credentials, status, settings_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        serverId,
        body.provider,
        body.displayName,
        encryptedCredentials,
        initialStatus,
        JSON.stringify({ sourceTarget: normalizedTarget }),
      ]
    );

    const integrationId = intResult.insertId;

    const [subResult] = await dbPool.execute<ResultSetHeader>(
      `INSERT INTO notification_subscriptions
         (server_id, integration_id, destination_channel_id, event_type, template_id, filters_json, cooldown_seconds, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        serverId,
        integrationId,
        body.destinationChannelId,
        body.eventType,
        body.templateId ?? null,
        JSON.stringify(body.filters ?? {}),
        body.cooldownSeconds,
        body.enabled ? 1 : 0,
      ]
    );

    const [rows] = await dbPool.execute<SubscriptionRow[]>(
      `SELECT
         ns.id, ns.server_id, ns.integration_id, i.provider,
         i.display_name AS integration_name, i.status AS integration_status,
         i.settings_json AS integration_settings_json, ns.destination_channel_id,
         ns.event_type, ns.template_id, et.name AS template_name, ns.filters_json,
         ns.cooldown_seconds, ns.enabled, ns.last_checked_at, ns.last_sent_at,
         ns.created_at, ns.updated_at
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ns.id = ? LIMIT 1`,
      [subResult.insertId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'notification.subscription_created',
      category: 'notifications',
      metadata: {
        subscriptionId: subResult.insertId,
        integrationId,
        provider: body.provider,
        eventType: body.eventType,
      },
    });

    res.status(201).json({
      subscription: mapSubscription(rows[0]),
      ...(generatedSecret ? { generatedSecret } : {}),
    });
  } catch (err) {
    next(err);
  }
});

serverNotificationsRouter.patch('/:subscriptionId', async (req, res, next) => {
  try {
    const { serverId, subscriptionId } = subscriptionIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);
    const body = updateNotificationSchema.parse(req.body);

    const [existingRows] = await dbPool.execute<
      (RowDataPacket & { integration_id: number; provider: NotificationProvider; settings_json: unknown })[]
    >(
      `SELECT ns.integration_id, i.provider, i.settings_json
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       WHERE ns.id = ? AND ns.server_id = ? LIMIT 1`,
      [subscriptionId, serverId]
    );

    const existing = existingRows[0];
    if (!existing) {
      throw new ServiceError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription notifikasi tidak ditemukan.');
    }

    if (body.templateId) {
      const [tplRows] = await dbPool.execute<RowDataPacket[]>(
        'SELECT id FROM embed_templates WHERE id = ? AND server_id = ? LIMIT 1',
        [body.templateId, serverId]
      );
      if (tplRows.length === 0) {
        throw new ServiceError(404, 'TEMPLATE_NOT_FOUND', 'Template embed tidak ditemukan pada server ini.');
      }
    }

    if (body.displayName !== undefined || body.sourceTarget !== undefined || body.enabled !== undefined) {
      const intSets: string[] = [];
      const intVals: (string | number | null)[] = [];

      if (body.displayName !== undefined) {
        intSets.push('display_name = ?');
        intVals.push(body.displayName);
      }
      if (body.sourceTarget !== undefined) {
        const normalized = validateProviderTarget(existing.provider, body.sourceTarget);
        const currentSettings = parseJsonObject(existing.settings_json);
        intSets.push('settings_json = ?');
        intVals.push(JSON.stringify({ ...currentSettings, sourceTarget: normalized }));
      }
      if (body.enabled !== undefined) {
        intSets.push('status = ?');
        intVals.push(body.enabled ? 'active' : 'inactive');
      }

      if (intSets.length > 0) {
        await dbPool.execute(
          `UPDATE integrations SET ${intSets.join(', ')} WHERE id = ? AND server_id = ?`,
          [...intVals, existing.integration_id, serverId]
        );
      }
    }

    const subSets: string[] = [];
    const subVals: (string | number | null)[] = [];
    if (body.destinationChannelId !== undefined) {
      subSets.push('destination_channel_id = ?');
      subVals.push(body.destinationChannelId);
    }
    if (body.eventType !== undefined) {
      subSets.push('event_type = ?');
      subVals.push(body.eventType);
    }
    if (body.templateId !== undefined) {
      subSets.push('template_id = ?');
      subVals.push(body.templateId);
    }
    if (body.filters !== undefined) {
      subSets.push('filters_json = ?');
      subVals.push(JSON.stringify(body.filters));
    }
    if (body.cooldownSeconds !== undefined) {
      subSets.push('cooldown_seconds = ?');
      subVals.push(body.cooldownSeconds);
    }
    if (body.enabled !== undefined) {
      subSets.push('enabled = ?');
      subVals.push(body.enabled ? 1 : 0);
    }

    if (subSets.length > 0) {
      await dbPool.execute(
        `UPDATE notification_subscriptions SET ${subSets.join(', ')} WHERE id = ? AND server_id = ?`,
        [...subVals, subscriptionId, serverId]
      );
    }

    const [rows] = await dbPool.execute<SubscriptionRow[]>(
      `SELECT
         ns.id, ns.server_id, ns.integration_id, i.provider,
         i.display_name AS integration_name, i.status AS integration_status,
         i.settings_json AS integration_settings_json, ns.destination_channel_id,
         ns.event_type, ns.template_id, et.name AS template_name, ns.filters_json,
         ns.cooldown_seconds, ns.enabled, ns.last_checked_at, ns.last_sent_at,
         ns.created_at, ns.updated_at
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ns.id = ? LIMIT 1`,
      [subscriptionId]
    );

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'notification.subscription_updated',
      category: 'notifications',
      metadata: { subscriptionId, provider: existing.provider, enabled: Boolean(rows[0].enabled) },
    });

    res.json({ subscription: mapSubscription(rows[0]) });
  } catch (err) {
    next(err);
  }
});

serverNotificationsRouter.delete('/:subscriptionId', async (req, res, next) => {
  try {
    const { serverId, subscriptionId } = subscriptionIdParamSchema.parse(req.params);
    await requireUserServerAccess(req.user!.id, serverId, WRITE_ROLES);

    const [existingRows] = await dbPool.execute<
      (RowDataPacket & { integration_id: number; provider: string })[]
    >(
      `SELECT ns.integration_id, i.provider
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       WHERE ns.id = ? AND ns.server_id = ? LIMIT 1`,
      [subscriptionId, serverId]
    );

    const existing = existingRows[0];
    if (!existing) {
      throw new ServiceError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription notifikasi tidak ditemukan.');
    }

    await dbPool.execute(
      'DELETE FROM notification_subscriptions WHERE id = ? AND server_id = ?',
      [subscriptionId, serverId]
    );

    const [remaining] = await dbPool.execute<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM notification_subscriptions WHERE integration_id = ?',
      [existing.integration_id]
    );

    if (Number(remaining[0]?.total ?? 0) === 0) {
      await dbPool.execute('DELETE FROM integrations WHERE id = ? AND server_id = ?', [
        existing.integration_id,
        serverId,
      ]);
    }

    await recordActivityLog({
      serverId,
      actorUserId: req.user!.id,
      action: 'notification.subscription_deleted',
      category: 'notifications',
      metadata: { subscriptionId, provider: existing.provider },
    });

    res.json({ ok: true, id: subscriptionId });
  } catch (err) {
    next(err);
  }
});

// 3. Incoming Webhook Receiver (PRD 5.11)
const incomingWebhookSchema = z.object({
  eventId: z.string().trim().max(191).optional(),
  title: z.string().trim().max(256).optional(),
  description: z.string().trim().max(4000).optional(),
  content: z.string().trim().max(2000).optional(),
  url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const u = new URL(val);
          return u.protocol === 'http:' || u.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'URL harus menggunakan protokol http:// atau https://' }
    )
    .optional(),
  color: z.string().trim().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
});

export const incomingWebhookRouter = Router();

incomingWebhookRouter.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

incomingWebhookRouter.post('/:integrationId', async (req, res, next) => {
  try {
    const { integrationId } = z
      .object({ integrationId: z.coerce.number().int().positive() })
      .parse(req.params);

    const providedSecret = req.get('x-webhook-secret') || '';
    if (!providedSecret) {
      throw new ServiceError(401, 'MISSING_WEBHOOK_SECRET', 'Header X-Webhook-Secret wajib disertakan.');
    }

    const [intRows] = await dbPool.execute<
      (RowDataPacket & {
        id: number;
        server_id: number;
        discord_guild_id: string;
        display_name: string;
        encrypted_credentials: string | null;
        status: string;
      })[]
    >(
      `SELECT i.id, i.server_id, s.discord_guild_id, i.display_name, i.encrypted_credentials, i.status
       FROM integrations i
       INNER JOIN servers s ON s.id = i.server_id
       WHERE i.id = ? AND i.provider = 'webhooks' LIMIT 1`,
      [integrationId]
    );

    const integration = intRows[0];
    if (!integration || !integration.encrypted_credentials) {
      throw new ServiceError(404, 'WEBHOOK_NOT_FOUND', 'Endpoint webhook tidak ditemukan.');
    }

    if (integration.status === 'inactive') {
      throw new ServiceError(403, 'WEBHOOK_DISABLED', 'Integrasi webhook sedang dinonaktifkan.');
    }

    const providedHash = sha256Hex(providedSecret);
    const a = Buffer.from(providedHash, 'utf8');
    const b = Buffer.from(integration.encrypted_credentials, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new ServiceError(401, 'INVALID_WEBHOOK_SECRET', 'Secret webhook tidak valid.');
    }

    const payload = incomingWebhookSchema.parse(req.body ?? {});

    const [subs] = await dbPool.execute<
      (RowDataPacket & {
        id: number;
        destination_channel_id: string;
        template_json: unknown;
        filters_json: unknown;
      })[]
    >(
      `SELECT ns.id, ns.destination_channel_id, et.template_json, ns.filters_json
       FROM notification_subscriptions ns
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ns.integration_id = ? AND ns.enabled = 1`,
      [integrationId]
    );

    if (subs.length === 0) {
      res.status(200).json({ ok: true, delivered: 0, note: 'Webhook diterima tetapi tidak ada subscription aktif.' });
      return;
    }

    const rawEventId = payload.eventId || crypto.randomUUID();
    const fingerprint = sha256Hex(`${integrationId}:${rawEventId}`);

    let deliveredCount = 0;
    const results: { subscriptionId: number; status: string; error?: string }[] = [];

    for (const sub of subs) {
      const [evRes] = await dbPool.execute<ResultSetHeader>(
        `INSERT IGNORE INTO notification_events (subscription_id, provider_event_id, fingerprint, payload_json)
         VALUES (?, ?, ?, ?)`,
        [sub.id, rawEventId, fingerprint, JSON.stringify({ title: payload.title, url: payload.url })]
      );

      if (evRes.affectedRows === 0) {
        results.push({ subscriptionId: Number(sub.id), status: 'duplicate_skipped' });
        continue;
      }

      const eventId = evRes.insertId;
      const filters = parseJsonObject(sub.filters_json);
      const roleMentionId = typeof filters.roleMentionId === 'string' && filters.roleMentionId ? filters.roleMentionId : null;
      const contentParts = [roleMentionId ? `<@&${roleMentionId}>` : '', payload.content ?? ''].filter(Boolean);

      let embedToSend: EmbedPayload;
      if (sub.template_json) {
        const parsedTpl = embedPayloadSchema.safeParse(
          typeof sub.template_json === 'string' ? JSON.parse(sub.template_json) : sub.template_json
        );
        const base = parsedTpl.success ? parsedTpl.data : embedPayloadSchema.parse({});
        embedToSend = renderEmbedVariables(base, {
          title: payload.title ?? integration.display_name,
          description: payload.description ?? '',
          url: payload.url ?? '',
          source: integration.display_name,
        });
      } else {
        embedToSend = embedPayloadSchema.parse({
          title: payload.title ?? `Webhook: ${integration.display_name}`,
          description: payload.description ?? payload.content ?? 'Event webhook baru diterima.',
          url: payload.url ?? '',
          color: payload.color ?? '#10b981',
          footerText: `ASSISTEN PLENGER • ${integration.display_name}`,
          timestamp: true,
        });
      }

      try {
        await sendDiscordChannelMessage(sub.destination_channel_id, {
          content: contentParts.join(' ') || undefined,
          embed: embedToSend,
          expectedGuildId: integration.discord_guild_id,
        });

        await dbPool.execute(
          `INSERT INTO notification_deliveries (event_id, destination_channel_id, status, attempts, sent_at)
           VALUES (?, ?, 'sent', 1, CURRENT_TIMESTAMP)`,
          [eventId, sub.destination_channel_id]
        );
        await dbPool.execute(
          'UPDATE notification_subscriptions SET last_sent_at = CURRENT_TIMESTAMP, last_checked_at = CURRENT_TIMESTAMP WHERE id = ?',
          [sub.id]
        );

        deliveredCount += 1;
        results.push({ subscriptionId: Number(sub.id), status: 'sent' });
      } catch (err) {
        const errCode = err instanceof ServiceError ? err.code : 'DELIVERY_FAILED';
        await dbPool.execute(
          `INSERT INTO notification_deliveries (event_id, destination_channel_id, status, attempts, error_code)
           VALUES (?, ?, 'failed', 1, ?)`,
          [eventId, sub.destination_channel_id, errCode.slice(0, 64)]
        );
        results.push({
          subscriptionId: Number(sub.id),
          status: 'failed',
          error: err instanceof Error ? err.message : 'Delivery failed',
        });
      }
    }

    await recordActivityLog({
      serverId: Number(integration.server_id),
      action: 'webhook.received',
      category: 'notifications',
      metadata: { integrationId, deliveredCount, totalSubscriptions: subs.length },
    });

    res.json({ ok: true, delivered: deliveredCount, results });
  } catch (err) {
    next(err);
  }
});
