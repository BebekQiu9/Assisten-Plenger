import crypto from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { ServiceError } from '../../utils/errors.js';
import { recordActivityLog } from '../activityLogService.js';
import { publishOverlayEvent } from './overlayEventBus.js';

export type StreamAlertEventType =
  | 'subscription'
  | 'super_chat'
  | 'tip'
  | 'member'
  | 'gifted_member'
  | 'jewels'
  | 'follow';

export type StreamWidgetType =
  | 'activity_feed'
  | 'chat_overlay'
  | 'donation_goal'
  | 'emote_combo'
  | 'end_credits'
  | 'cloud_tts';

export const ALERT_EVENT_TYPES: {
  type: StreamAlertEventType;
  label: string;
  defaultTemplate: string;
  sampleAmount: string | null;
}[] = [
  {
    type: 'subscription',
    label: 'Subscription',
    defaultTemplate: '{actor} baru saja subscribe channel!',
    sampleAmount: null,
  },
  {
    type: 'super_chat',
    label: 'Super Chat',
    defaultTemplate: '{actor} mengirim Super Chat {amount}!',
    sampleAmount: 'Rp 50.000',
  },
  {
    type: 'tip',
    label: 'Tip / Donate',
    defaultTemplate: '{actor} berdonasi {amount}!',
    sampleAmount: 'Rp 25.000',
  },
  {
    type: 'member',
    label: 'Member',
    defaultTemplate: 'Selamat datang {actor} sebagai Member baru!',
    sampleAmount: 'Tier 1',
  },
  {
    type: 'gifted_member',
    label: 'Gift Sub / Member',
    defaultTemplate: '{actor} membagikan {amount} Gift Membership!',
    sampleAmount: '5x',
  },
  {
    type: 'jewels',
    label: 'Jewels',
    defaultTemplate: '{actor} mengirim {amount} Jewels!',
    sampleAmount: '500',
  },
  {
    type: 'follow',
    label: 'Follow',
    defaultTemplate: '{actor} baru saja follow!',
    sampleAmount: null,
  },
];

export const WIDGET_CATALOG: {
  type: StreamWidgetType;
  name: string;
  description: string;
  defaultSettings: Record<string, unknown>;
}[] = [
  {
    type: 'activity_feed',
    name: 'Activity Feed',
    description: 'Pantau event terbaru (subs, donations, members) dengan kontrol replay, mute, pause, dan skip.',
    defaultSettings: { maxItems: 20, showTestEvents: true },
  },
  {
    type: 'chat_overlay',
    name: 'Chat Overlay',
    description: 'Menampilkan live chat channel secara real-time di layar siaran OBS.',
    defaultSettings: {
      themePreset: 'glass_card',
      fontSize: 15,
      usernameColor: '#34d399',
      direction: 'bottom_up',
      maxMessages: 15,
      hideAfterSeconds: 30,
      showAvatar: true,
      showPlatformBadge: true,
      customCss: '',
    },
  },
  {
    type: 'donation_goal',
    name: 'Donation Goal',
    description: 'Menampilkan target donasi di layar agar penonton melihat progres secara langsung.',
    defaultSettings: { title: 'Upgrade Mic & Setup', currentAmount: 250000, targetAmount: 1000000, currency: 'Rp' },
  },
  {
    type: 'emote_combo',
    name: 'Emote Combo',
    description: 'Menampilkan combo emote saat penonton mengirim emote yang sama berulang kali.',
    defaultSettings: { minCombo: 3, windowSeconds: 10 },
  },
  {
    type: 'end_credits',
    name: 'End Credits',
    description: 'Menampilkan daftar follows, subs, dan donations dari sesi stream dalam format end credits.',
    defaultSettings: { title: 'Terima Kasih Sudah Menonton!', scrollSpeed: 'normal' },
  },
  {
    type: 'cloud_tts',
    name: 'CloudTTS (Beta V3)',
    description: 'Membacakan pesan alert/donasi secara lantang di browser source tanpa beban CPU lokal.',
    defaultSettings: { language: 'id-ID', minAmount: 10000, volume: 0.8 },
  },
];

export const updateAlertConfigSchema = z.object({
  enabled: z.boolean().optional(),
  style: z.enum(['compact', 'banner', 'card']).optional(),
  durationMs: z.coerce.number().int().min(1500).max(20000).optional(),
  templateText: z.string().trim().min(1).max(255).optional(),
  settings: z.record(z.unknown()).optional(),
});

export const testAlertSchema = z.object({
  eventType: z.enum(['subscription', 'super_chat', 'tip', 'member', 'gifted_member', 'jewels', 'follow']),
  actorName: z.string().trim().min(1).max(120).optional(),
  amountDisplay: z.string().trim().max(64).nullable().optional(),
  message: z.string().trim().max(500).nullable().optional(),
});

export const updateWidgetConfigSchema = z.object({
  enabled: z.boolean().optional(),
  settings: z.record(z.unknown()).optional(),
});

export const overlayControlSchema = z.object({
  action: z.enum(['mute', 'unmute', 'pause', 'resume', 'skip']),
});

export const testChatOverlaySchema = z.object({
  authorName: z.string().trim().min(1).max(60).optional(),
  authorRole: z.enum(['everyone', 'member', 'vip', 'moderator', 'broadcaster', 'bot']).optional(),
  platform: z.enum(['youtube', 'tiktok']).optional(),
  message: z.string().trim().min(1).max(300).optional(),
});

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const DEFAULT_ALERT_VISUAL_SETTINGS = {
  accentColor: '#10b981',
  textColor: '#ffffff',
  backgroundColor: '#09090b',
  cardStyle: 'glass' as 'glass' | 'solid' | 'neon' | 'minimal',
  fontFamily: 'Inter' as 'Inter' | 'Poppins' | 'JetBrains Mono' | 'Montserrat' | 'Comic Neue',
  fontSize: 20,
  animationIn: 'pop' as 'pop' | 'fade' | 'slide_up' | 'slide_left' | 'bounce',
  animationOut: 'fade' as 'fade' | 'slide_down' | 'scale',
  imageUrl: '',
  soundUrl: '',
  soundVolume: 70,
  defaultMessage: '',
  customCss: '',
};

/**
 * Strips dangerous HTML/CSS constructs (XSS, @import, javascript:, expression, behavior)
 * so user-supplied Custom CSS can be safely rendered inside an OBS overlay <style> block.
 */
export function sanitizeOverlayCss(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let css = raw.slice(0, 4000);
  // Strip any HTML tags / style breakouts
  css = css.replace(/<\/?[^>]*>/gi, '');
  css = css.replace(/[<>]/g, '');
  // Strip dangerous CSS at-rules and legacy script vectors
  css = css.replace(/@import\b[^;]*;?/gi, '');
  css = css.replace(/@charset\b[^;]*;?/gi, '');
  css = css.replace(/expression\s*\([^)]*\)/gi, '');
  css = css.replace(/javascript\s*:/gi, '');
  css = css.replace(/vbscript\s*:/gi, '');
  css = css.replace(/behavior\s*:[^;]*;?/gi, '');
  css = css.replace(/-moz-binding\s*:[^;]*;?/gi, '');
  css = css.replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data\s*:\s*text\/html)/gi, 'url(about:blank');
  return css.trim();
}

export function sanitizeOptionalMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
}

export function sanitizeAlertSettings(raw: Record<string, unknown>): Record<string, unknown> {
  const cardStyles = new Set(['glass', 'solid', 'neon', 'minimal']);
  const fonts = new Set(['Inter', 'Poppins', 'JetBrains Mono', 'Montserrat', 'Comic Neue']);
  const animsIn = new Set(['pop', 'fade', 'slide_up', 'slide_left', 'bounce']);
  const animsOut = new Set(['fade', 'slide_down', 'scale']);

  const fontSizeNum = Number(raw.fontSize);
  const soundVolNum = Number(raw.soundVolume);

  return {
    accentColor: sanitizeHexColor(raw.accentColor, DEFAULT_ALERT_VISUAL_SETTINGS.accentColor),
    textColor: sanitizeHexColor(raw.textColor, DEFAULT_ALERT_VISUAL_SETTINGS.textColor),
    backgroundColor: sanitizeHexColor(raw.backgroundColor, DEFAULT_ALERT_VISUAL_SETTINGS.backgroundColor),
    cardStyle:
      typeof raw.cardStyle === 'string' && cardStyles.has(raw.cardStyle)
        ? raw.cardStyle
        : DEFAULT_ALERT_VISUAL_SETTINGS.cardStyle,
    fontFamily:
      typeof raw.fontFamily === 'string' && fonts.has(raw.fontFamily)
        ? raw.fontFamily
        : DEFAULT_ALERT_VISUAL_SETTINGS.fontFamily,
    fontSize: Number.isFinite(fontSizeNum)
      ? Math.min(Math.max(Math.round(fontSizeNum), 12), 40)
      : DEFAULT_ALERT_VISUAL_SETTINGS.fontSize,
    animationIn:
      typeof raw.animationIn === 'string' && animsIn.has(raw.animationIn)
        ? raw.animationIn
        : DEFAULT_ALERT_VISUAL_SETTINGS.animationIn,
    animationOut:
      typeof raw.animationOut === 'string' && animsOut.has(raw.animationOut)
        ? raw.animationOut
        : DEFAULT_ALERT_VISUAL_SETTINGS.animationOut,
    imageUrl: sanitizeOptionalMediaUrl(raw.imageUrl),
    soundUrl: sanitizeOptionalMediaUrl(raw.soundUrl),
    soundVolume: Number.isFinite(soundVolNum)
      ? Math.min(Math.max(Math.round(soundVolNum), 0), 100)
      : DEFAULT_ALERT_VISUAL_SETTINGS.soundVolume,
    defaultMessage:
      typeof raw.defaultMessage === 'string' ? raw.defaultMessage.trim().slice(0, 300) : '',
    customCss: sanitizeOverlayCss(raw.customCss),
  };
}

export function sanitizeWidgetSettings(
  widgetType: StreamWidgetType,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  if ('customCss' in out) {
    out.customCss = sanitizeOverlayCss(out.customCss);
  }

  if (widgetType === 'chat_overlay') {
    const presets = new Set(['transparent_clean', 'dark_terminal', 'glass_card', 'compact_bubble']);
    const dirs = new Set(['bottom_up', 'top_down']);
    const fontSize = Number(out.fontSize);
    const maxMessages = Number(out.maxMessages);
    const hideAfter = Number(out.hideAfterSeconds);

    return {
      themePreset:
        typeof out.themePreset === 'string' && presets.has(out.themePreset)
          ? out.themePreset
          : 'glass_card',
      fontSize: Number.isFinite(fontSize) ? Math.min(Math.max(Math.round(fontSize), 11), 28) : 15,
      usernameColor: sanitizeHexColor(out.usernameColor, '#34d399'),
      direction:
        typeof out.direction === 'string' && dirs.has(out.direction) ? out.direction : 'bottom_up',
      maxMessages: Number.isFinite(maxMessages)
        ? Math.min(Math.max(Math.round(maxMessages), 3), 50)
        : 15,
      hideAfterSeconds: Number.isFinite(hideAfter)
        ? Math.min(Math.max(Math.round(hideAfter), 0), 300)
        : 30,
      showAvatar: typeof out.showAvatar === 'boolean' ? out.showAvatar : true,
      showPlatformBadge: typeof out.showPlatformBadge === 'boolean' ? out.showPlatformBadge : true,
      customCss: sanitizeOverlayCss(out.customCss),
    };
  }

  return out;
}

function deriveAesKey(): Buffer {
  const source = env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 16
    ? env.ENCRYPTION_KEY
    : env.SESSION_SECRET;
  return crypto.createHash('sha256').update(source).digest();
}

function encryptToken(plain: string): string {
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptToken(ciphertext: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = ciphertext.split('.');
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const key = deriveAesKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function safeParseJson(raw: unknown): Record<string, unknown> {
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

interface TokenRow extends RowDataPacket {
  stream_profile_id: number;
  token_ciphertext: string;
  rotated_at: Date;
}

export async function getOrCreateOverlayToken(streamProfileId: number): Promise<{
  token: string;
  rotatedAt: string;
}> {
  const [rows] = await dbPool.execute<TokenRow[]>(
    'SELECT stream_profile_id, token_ciphertext, rotated_at FROM stream_overlay_tokens WHERE stream_profile_id = ? LIMIT 1',
    [streamProfileId]
  );

  if (rows[0]) {
    const plain = decryptToken(rows[0].token_ciphertext);
    if (plain) {
      return {
        token: plain,
        rotatedAt: new Date(rows[0].rotated_at).toISOString(),
      };
    }
  }

  return rotateOverlayToken(streamProfileId, null);
}

export async function rotateOverlayToken(
  streamProfileId: number,
  actorUserId: number | null
): Promise<{ token: string; rotatedAt: string }> {
  const plainToken = `ovl_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenHash = sha256Hex(plainToken);
  const ciphertext = encryptToken(plainToken);

  await dbPool.execute(
    `INSERT INTO stream_overlay_tokens (stream_profile_id, token_hash, token_ciphertext, rotated_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE
       token_hash = VALUES(token_hash),
       token_ciphertext = VALUES(token_ciphertext),
       rotated_at = CURRENT_TIMESTAMP`,
    [streamProfileId, tokenHash, ciphertext]
  );

  if (actorUserId) {
    await recordActivityLog({
      actorUserId,
      action: 'stream.overlay_token.rotated',
      category: 'stream',
      metadata: { streamProfileId },
    });
  }

  return { token: plainToken, rotatedAt: new Date().toISOString() };
}

export async function resolveProfileIdByOverlayToken(rawToken: string): Promise<number | null> {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 128) return null;
  const hash = sha256Hex(rawToken);
  const [rows] = await dbPool.execute<(RowDataPacket & { stream_profile_id: number })[]>(
    'SELECT stream_profile_id FROM stream_overlay_tokens WHERE token_hash = ? LIMIT 1',
    [hash]
  );
  return rows[0] ? Number(rows[0].stream_profile_id) : null;
}

interface AlertConfigRow extends RowDataPacket {
  event_type: StreamAlertEventType;
  enabled: number;
  style: string;
  duration_ms: number;
  template_text: string;
  settings_json: unknown;
  updated_at: Date;
}

export async function listAlertConfigs(streamProfileId: number) {
  const [rows] = await dbPool.execute<AlertConfigRow[]>(
    'SELECT * FROM stream_alert_configs WHERE stream_profile_id = ?',
    [streamProfileId]
  );
  const byType = new Map(rows.map((r) => [r.event_type, r]));

  return ALERT_EVENT_TYPES.map((def) => {
    const row = byType.get(def.type);
    return {
      eventType: def.type,
      label: def.label,
      enabled: row ? Boolean(row.enabled) : true,
      style: (row?.style as 'compact' | 'banner' | 'card') ?? 'compact',
      durationMs: row ? Number(row.duration_ms) : 5000,
      templateText: row?.template_text ?? def.defaultTemplate,
      settings: sanitizeAlertSettings(row ? safeParseJson(row.settings_json) : {}),
      updatedAt: row ? new Date(row.updated_at).toISOString() : null,
    };
  });
}

export async function updateAlertConfig(
  streamProfileId: number,
  eventType: StreamAlertEventType,
  userId: number,
  input: z.infer<typeof updateAlertConfigSchema>
) {
  const configs = await listAlertConfigs(streamProfileId);
  const current = configs.find((c) => c.eventType === eventType);
  if (!current) {
    throw new ServiceError(404, 'ALERT_EVENT_NOT_FOUND', 'Tipe event alert tidak dikenal.');
  }

  const nextEnabled = input.enabled ?? current.enabled;
  const nextStyle = input.style ?? current.style;
  const nextDuration = input.durationMs ?? current.durationMs;
  const nextTemplate = input.templateText ?? current.templateText;
  const nextSettings = sanitizeAlertSettings(
    input.settings ? { ...current.settings, ...input.settings } : current.settings
  );

  await dbPool.execute(
    `INSERT INTO stream_alert_configs (
       stream_profile_id, event_type, enabled, style, duration_ms, template_text, settings_json
     )
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       style = VALUES(style),
       duration_ms = VALUES(duration_ms),
       template_text = VALUES(template_text),
       settings_json = VALUES(settings_json)`,
    [
      streamProfileId,
      eventType,
      nextEnabled ? 1 : 0,
      nextStyle,
      nextDuration,
      nextTemplate,
      JSON.stringify(nextSettings),
    ]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.alert_config.updated',
    category: 'stream',
    metadata: { eventType, enabled: nextEnabled, style: nextStyle },
  });

  const refreshed = await listAlertConfigs(streamProfileId);
  return refreshed.find((c) => c.eventType === eventType)!;
}

export function renderAlertText(
  template: string,
  actorName: string,
  eventLabel: string,
  amountDisplay: string | null,
  message?: string | null,
  platform = 'YouTube'
): string {
  return template
    .replaceAll('{user}', actorName)
    .replaceAll('{actor}', actorName)
    .replaceAll('{event}', eventLabel)
    .replaceAll('{amount}', amountDisplay || '')
    .replaceAll('{tier}', amountDisplay || 'Member')
    .replaceAll('{message}', message || '')
    .replaceAll('{platform}', platform);
}

export async function triggerTestAlert(
  streamProfileId: number,
  userId: number,
  input: z.infer<typeof testAlertSchema>
) {
  const def = ALERT_EVENT_TYPES.find((d) => d.type === input.eventType)!;
  const configs = await listAlertConfigs(streamProfileId);
  const cfg = configs.find((c) => c.eventType === input.eventType)!;

  const actorName = input.actorName || 'PenontonDemo';
  const amountDisplay = input.amountDisplay !== undefined ? input.amountDisplay : def.sampleAmount;
  const customDefaultMsg =
    typeof cfg.settings.defaultMessage === 'string' && cfg.settings.defaultMessage.trim()
      ? renderAlertText(cfg.settings.defaultMessage, actorName, def.label, amountDisplay, null)
      : null;
  const message =
    input.message !== undefined
      ? input.message
      : customDefaultMsg || `Ini adalah uji coba alert ${def.label} dari ASSISTEN PLENGER!`;

  const [res] = await dbPool.execute<ResultSetHeader>(
    `INSERT INTO stream_alert_events (
       stream_profile_id, event_type, actor_name, amount_display, message, is_test, status
     )
     VALUES (?, ?, ?, ?, ?, 1, 'played')`,
    [streamProfileId, input.eventType, actorName, amountDisplay, message]
  );

  const eventId = Number(res.insertId);
  const createdAt = new Date().toISOString();
  const renderedText = renderAlertText(cfg.templateText, actorName, def.label, amountDisplay, message);

  publishOverlayEvent(streamProfileId, {
    kind: 'alert',
    event: {
      id: eventId,
      eventType: input.eventType,
      actorName,
      amountDisplay,
      message,
      isTest: true,
      style: cfg.style,
      durationMs: cfg.durationMs,
      renderedText,
      settings: cfg.settings,
      createdAt,
    },
  });

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.alert.tested',
    category: 'stream',
    metadata: { eventType: input.eventType, eventId },
  });

  return {
    id: eventId,
    eventType: input.eventType,
    actorName,
    amountDisplay,
    message,
    isTest: true,
    renderedText,
    createdAt,
  };
}

export async function ingestLiveAlertEvent(
  streamProfileId: number,
  input: {
    eventType: StreamAlertEventType;
    actorName: string;
    amountDisplay?: string | null;
    message?: string | null;
  }
) {
  const def = ALERT_EVENT_TYPES.find((d) => d.type === input.eventType);
  if (!def) return null;

  const configs = await listAlertConfigs(streamProfileId);
  const cfg = configs.find((c) => c.eventType === input.eventType);
  const actorName = input.actorName.slice(0, 120) || 'Viewer';
  const amountDisplay = input.amountDisplay ? input.amountDisplay.slice(0, 64) : null;
  const message = input.message ? input.message.slice(0, 500) : null;

  const [res] = await dbPool.execute<ResultSetHeader>(
    `INSERT INTO stream_alert_events (
       stream_profile_id, event_type, actor_name, amount_display, message, is_test, status
     )
     VALUES (?, ?, ?, ?, ?, 0, 'played')`,
    [streamProfileId, input.eventType, actorName, amountDisplay, message]
  );

  const eventId = Number(res.insertId);
  const createdAt = new Date().toISOString();
  const template = cfg?.templateText ?? def.defaultTemplate;
  const renderedText = renderAlertText(template, actorName, def.label, amountDisplay, message);

  if (!cfg || cfg.enabled) {
    publishOverlayEvent(streamProfileId, {
      kind: 'alert',
      event: {
        id: eventId,
        eventType: input.eventType,
        actorName,
        amountDisplay,
        message,
        isTest: false,
        style: cfg?.style ?? 'compact',
        durationMs: cfg?.durationMs ?? 5000,
        renderedText,
        settings: cfg?.settings ?? DEFAULT_ALERT_VISUAL_SETTINGS,
        createdAt,
      },
    });
  }

  return {
    id: eventId,
    eventType: input.eventType,
    actorName,
    amountDisplay,
    message,
    renderedText,
    createdAt,
  };
}

interface AlertEventRow extends RowDataPacket {
  id: number;
  event_type: StreamAlertEventType;
  actor_name: string;
  amount_display: string | null;
  message: string | null;
  is_test: number;
  status: 'queued' | 'played' | 'skipped';
  created_at: Date;
}

export async function listActivityFeedEvents(streamProfileId: number, limit = 25) {
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const [rows] = await dbPool.execute<AlertEventRow[]>(
    `SELECT id, event_type, actor_name, amount_display, message, is_test, status, created_at
     FROM stream_alert_events
     WHERE stream_profile_id = ?
     ORDER BY created_at DESC
     LIMIT ${safeLimit}`,
    [streamProfileId]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    eventType: r.event_type,
    actorName: r.actor_name,
    amountDisplay: r.amount_display,
    message: r.message,
    isTest: Boolean(r.is_test),
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function replayAlertEvent(streamProfileId: number, eventId: number) {
  const [rows] = await dbPool.execute<AlertEventRow[]>(
    'SELECT * FROM stream_alert_events WHERE id = ? AND stream_profile_id = ? LIMIT 1',
    [eventId, streamProfileId]
  );
  const row = rows[0];
  if (!row) {
    throw new ServiceError(404, 'ALERT_EVENT_NOT_FOUND', 'Event alert tidak ditemukan.');
  }

  const def = ALERT_EVENT_TYPES.find((d) => d.type === row.event_type)!;
  const configs = await listAlertConfigs(streamProfileId);
  const cfg = configs.find((c) => c.eventType === row.event_type)!;
  const renderedText = renderAlertText(
    cfg.templateText,
    row.actor_name,
    def.label,
    row.amount_display,
    row.message
  );

  publishOverlayEvent(streamProfileId, {
    kind: 'alert',
    event: {
      id: Number(row.id),
      eventType: row.event_type,
      actorName: row.actor_name,
      amountDisplay: row.amount_display,
      message: row.message,
      isTest: Boolean(row.is_test),
      style: cfg.style,
      durationMs: cfg.durationMs,
      renderedText,
      settings: cfg.settings,
      createdAt: new Date().toISOString(),
    },
  });

  return { ok: true, eventId: Number(row.id) };
}

interface WidgetConfigRow extends RowDataPacket {
  widget_type: StreamWidgetType;
  enabled: number;
  settings_json: unknown;
  updated_at: Date;
}

export async function listWidgetConfigs(streamProfileId: number) {
  const [rows] = await dbPool.execute<WidgetConfigRow[]>(
    'SELECT * FROM stream_widget_configs WHERE stream_profile_id = ?',
    [streamProfileId]
  );
  const byType = new Map(rows.map((r) => [r.widget_type, r]));

  return WIDGET_CATALOG.map((def) => {
    const row = byType.get(def.type);
    return {
      widgetType: def.type,
      name: def.name,
      description: def.description,
      enabled: row ? Boolean(row.enabled) : true,
      settings: sanitizeWidgetSettings(def.type, {
        ...def.defaultSettings,
        ...(row ? safeParseJson(row.settings_json) : {}),
      }),
      updatedAt: row ? new Date(row.updated_at).toISOString() : null,
    };
  });
}

export async function updateWidgetConfig(
  streamProfileId: number,
  widgetType: StreamWidgetType,
  userId: number,
  input: z.infer<typeof updateWidgetConfigSchema>
) {
  const all = await listWidgetConfigs(streamProfileId);
  const current = all.find((w) => w.widgetType === widgetType);
  if (!current) {
    throw new ServiceError(404, 'WIDGET_NOT_FOUND', 'Widget tidak dikenal.');
  }

  const nextEnabled = input.enabled ?? current.enabled;
  const nextSettings = sanitizeWidgetSettings(
    widgetType,
    input.settings ? { ...current.settings, ...input.settings } : current.settings
  );

  await dbPool.execute(
    `INSERT INTO stream_widget_configs (stream_profile_id, widget_type, enabled, settings_json)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       settings_json = VALUES(settings_json)`,
    [streamProfileId, widgetType, nextEnabled ? 1 : 0, JSON.stringify(nextSettings)]
  );

  publishOverlayEvent(streamProfileId, {
    kind: 'widget_update',
    widgetType,
    enabled: nextEnabled,
    settings: nextSettings,
  });

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.widget.updated',
    category: 'stream',
    metadata: { widgetType, enabled: nextEnabled },
  });

  const refreshed = await listWidgetConfigs(streamProfileId);
  return refreshed.find((w) => w.widgetType === widgetType)!;
}

export function triggerTestChatOverlay(
  streamProfileId: number,
  input: z.infer<typeof testChatOverlaySchema>
) {
  const chat = {
    id: `test-chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    platform: input.platform ?? ('youtube' as const),
    authorName: input.authorName ?? 'PenontonDemo',
    authorRole: input.authorRole ?? ('member' as const),
    message: input.message ?? 'Halo bang, overlay chat barunya keren banget! 🔥',
    isBot: input.authorRole === 'bot',
    timestamp: new Date().toISOString(),
  };

  publishOverlayEvent(streamProfileId, {
    kind: 'chat_message',
    chat,
  });

  return chat;
}

// --- Desktop Transparent Chat Overlay (Restream-Style) Config ---
export interface DesktopChatOverlayConfig {
  fontFamily: 'Inter' | 'JetBrains Mono' | 'Roboto' | 'Poppins';
  fontSize: number;
  textColor: string;
  authorColor: string;
  badgeColors: {
    owner: string;
    moderator: string;
    member: string;
    donator: string;
  };
  backgroundColor: string;
  borderRadius: number;
  maxMessages: number;
  autoFadeSeconds: number;
  chatDirection: 'bottom' | 'top';
  showTimestamps: boolean;
  showAvatars: boolean;
  showPlatformBadge: boolean;
  platformFilter: 'all' | 'youtube' | 'tiktok';
  customCss: string;
}

export const DEFAULT_DESKTOP_CHAT_CONFIG: DesktopChatOverlayConfig = {
  fontFamily: 'Inter',
  fontSize: 15,
  textColor: '#FFFFFF',
  authorColor: '#00FF00',
  badgeColors: {
    owner: '#f59e0b',
    moderator: '#38bdf8',
    member: '#10b981',
    donator: '#ec4899',
  },
  backgroundColor: 'rgba(10, 10, 15, 0.45)',
  borderRadius: 8,
  maxMessages: 25,
  autoFadeSeconds: 15,
  chatDirection: 'bottom',
  showTimestamps: false,
  showAvatars: true,
  showPlatformBadge: true,
  platformFilter: 'all',
  customCss: '',
};

const CSS_COLOR_REGEX =
  /^(?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|transparent)$/;

function sanitizeCssColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return CSS_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
}

export const desktopChatOverlayConfigSchema = z.object({
  fontFamily: z.enum(['Inter', 'JetBrains Mono', 'Roboto', 'Poppins']).optional(),
  fontSize: z.coerce.number().int().min(11).max(32).optional(),
  textColor: z.string().trim().max(64).optional(),
  authorColor: z.string().trim().max(64).optional(),
  badgeColors: z
    .object({
      owner: z.string().trim().max(64).optional(),
      moderator: z.string().trim().max(64).optional(),
      member: z.string().trim().max(64).optional(),
      donator: z.string().trim().max(64).optional(),
    })
    .optional(),
  backgroundColor: z.string().trim().max(64).optional(),
  borderRadius: z.coerce.number().int().min(0).max(32).optional(),
  maxMessages: z.coerce.number().int().min(3).max(100).optional(),
  autoFadeSeconds: z.coerce.number().int().min(0).max(300).optional(),
  chatDirection: z.enum(['bottom', 'top']).optional(),
  showTimestamps: z.boolean().optional(),
  showAvatars: z.boolean().optional(),
  showPlatformBadge: z.boolean().optional(),
  platformFilter: z.enum(['all', 'youtube', 'tiktok']).optional(),
  customCss: z.string().max(4000).optional(),
  regenerateToken: z.boolean().optional(),
});

export function sanitizeDesktopChatConfig(raw: Record<string, unknown>): DesktopChatOverlayConfig {
  const fonts = new Set(['Inter', 'JetBrains Mono', 'Roboto', 'Poppins']);
  const badgesRaw =
    raw.badgeColors && typeof raw.badgeColors === 'object'
      ? (raw.badgeColors as Record<string, unknown>)
      : {};
  const fontSize = Number(raw.fontSize);
  const borderRadius = Number(raw.borderRadius);
  const maxMessages = Number(raw.maxMessages);
  const autoFadeSeconds = Number(raw.autoFadeSeconds);

  return {
    fontFamily: (typeof raw.fontFamily === 'string' && fonts.has(raw.fontFamily)
      ? raw.fontFamily
      : DEFAULT_DESKTOP_CHAT_CONFIG.fontFamily) as DesktopChatOverlayConfig['fontFamily'],
    fontSize: Number.isFinite(fontSize)
      ? Math.min(Math.max(Math.round(fontSize), 11), 32)
      : DEFAULT_DESKTOP_CHAT_CONFIG.fontSize,
    textColor: sanitizeCssColor(raw.textColor, DEFAULT_DESKTOP_CHAT_CONFIG.textColor),
    authorColor: sanitizeCssColor(raw.authorColor, DEFAULT_DESKTOP_CHAT_CONFIG.authorColor),
    badgeColors: {
      owner: sanitizeCssColor(badgesRaw.owner, DEFAULT_DESKTOP_CHAT_CONFIG.badgeColors.owner),
      moderator: sanitizeCssColor(badgesRaw.moderator, DEFAULT_DESKTOP_CHAT_CONFIG.badgeColors.moderator),
      member: sanitizeCssColor(badgesRaw.member, DEFAULT_DESKTOP_CHAT_CONFIG.badgeColors.member),
      donator: sanitizeCssColor(badgesRaw.donator, DEFAULT_DESKTOP_CHAT_CONFIG.badgeColors.donator),
    },
    backgroundColor: sanitizeCssColor(
      raw.backgroundColor,
      DEFAULT_DESKTOP_CHAT_CONFIG.backgroundColor
    ),
    borderRadius: Number.isFinite(borderRadius)
      ? Math.min(Math.max(Math.round(borderRadius), 0), 32)
      : DEFAULT_DESKTOP_CHAT_CONFIG.borderRadius,
    maxMessages: Number.isFinite(maxMessages)
      ? Math.min(Math.max(Math.round(maxMessages), 3), 100)
      : DEFAULT_DESKTOP_CHAT_CONFIG.maxMessages,
    autoFadeSeconds: Number.isFinite(autoFadeSeconds)
      ? Math.min(Math.max(Math.round(autoFadeSeconds), 0), 300)
      : DEFAULT_DESKTOP_CHAT_CONFIG.autoFadeSeconds,
    chatDirection: raw.chatDirection === 'top' ? 'top' : 'bottom',
    showTimestamps:
      typeof raw.showTimestamps === 'boolean'
        ? raw.showTimestamps
        : DEFAULT_DESKTOP_CHAT_CONFIG.showTimestamps,
    showAvatars:
      typeof raw.showAvatars === 'boolean'
        ? raw.showAvatars
        : DEFAULT_DESKTOP_CHAT_CONFIG.showAvatars,
    showPlatformBadge:
      typeof raw.showPlatformBadge === 'boolean'
        ? raw.showPlatformBadge
        : DEFAULT_DESKTOP_CHAT_CONFIG.showPlatformBadge,
    platformFilter:
      raw.platformFilter === 'youtube' || raw.platformFilter === 'tiktok'
        ? raw.platformFilter
        : 'all',
    customCss: sanitizeOverlayCss(raw.customCss),
  };
}

export async function getDesktopChatOverlayConfig(
  streamProfileId: number
): Promise<DesktopChatOverlayConfig> {
  const [rows] = await dbPool.execute<WidgetConfigRow[]>(
    `SELECT settings_json FROM stream_widget_configs
     WHERE stream_profile_id = ? AND widget_type = 'chat_overlay'
     LIMIT 1`,
    [streamProfileId]
  );
  const raw = rows[0] ? safeParseJson(rows[0].settings_json) : {};
  const nested =
    raw.desktopChat && typeof raw.desktopChat === 'object'
      ? (raw.desktopChat as Record<string, unknown>)
      : raw;
  return sanitizeDesktopChatConfig(nested);
}

export async function saveDesktopChatOverlayConfig(
  streamProfileId: number,
  userId: number,
  input: z.infer<typeof desktopChatOverlayConfigSchema>
): Promise<DesktopChatOverlayConfig> {
  const [rows] = await dbPool.execute<WidgetConfigRow[]>(
    `SELECT enabled, settings_json FROM stream_widget_configs
     WHERE stream_profile_id = ? AND widget_type = 'chat_overlay'
     LIMIT 1`,
    [streamProfileId]
  );
  const existingEnabled = rows[0] ? Boolean(rows[0].enabled) : true;
  const existingSettings = rows[0] ? safeParseJson(rows[0].settings_json) : {};
  const currentDesktop = await getDesktopChatOverlayConfig(streamProfileId);

  const merged = sanitizeDesktopChatConfig({
    ...currentDesktop,
    ...input,
    badgeColors: {
      ...currentDesktop.badgeColors,
      ...(input.badgeColors ?? {}),
    },
  });

  const nextSettings = {
    ...existingSettings,
    desktopChat: merged,
  };

  await dbPool.execute(
    `INSERT INTO stream_widget_configs (stream_profile_id, widget_type, enabled, settings_json)
     VALUES (?, 'chat_overlay', ?, ?)
     ON DUPLICATE KEY UPDATE
       settings_json = VALUES(settings_json)`,
    [streamProfileId, existingEnabled ? 1 : 0, JSON.stringify(nextSettings)]
  );

  publishOverlayEvent(streamProfileId, {
    kind: 'overlay:config_updated',
    config: merged as unknown as Record<string, unknown>,
    timestamp: new Date().toISOString(),
  });

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.desktop_chat_config.updated',
    category: 'stream',
    metadata: { fontFamily: merged.fontFamily, fontSize: merged.fontSize },
  });

  return merged;
}
