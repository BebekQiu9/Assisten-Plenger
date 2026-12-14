import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { ServiceError } from '../../utils/errors.js';
import { recordActivityLog } from '../activityLogService.js';
import { getOrCreateStreamProfile } from './streamProfileService.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
export const YOUTUBE_NIGHTBOT_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';

export type YouTubeBotTokenSource = 'global_bot' | 'streamer_fallback' | 'none';

export interface YouTubeOAuthStatusDto {
  configured: boolean;
  connected: boolean;
  channelId: string | null;
  channelTitle: string | null;
  scopes: string | null;
  expiresAt: string | null;
  botConfigured: boolean;
  botChannelTitle: string | null;
  botTokenSource: YouTubeBotTokenSource;
  mode: 'oauth_nightbot' | 'read_only_api_key';
}

interface CachedGlobalBotToken {
  accessToken: string;
  expiresAtMs: number;
  channelTitle: string | null;
  channelTitleChecked: boolean;
}

let cachedGlobalBotToken: CachedGlobalBotToken | null = null;

export function isGlobalYouTubeBotConfigured(): boolean {
  return Boolean(env.YOUTUBE_BOT_REFRESH_TOKEN?.trim() && isGoogleOAuthConfigured());
}

export function resolveYouTubeBotTokenSource(
  botRefreshToken: string | undefined,
  hasStreamerConnection: boolean
): YouTubeBotTokenSource {
  if (botRefreshToken && botRefreshToken.trim().length > 0) {
    return 'global_bot';
  }
  if (hasStreamerConnection) {
    return 'streamer_fallback';
  }
  return 'none';
}

interface PlatformConnRow extends RowDataPacket {
  id: number;
  stream_profile_id: number;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  token_expires_at: Date | null;
  external_channel_id: string | null;
  external_channel_title: string | null;
  scopes: string | null;
}

function deriveAesKey(): Buffer {
  const source =
    env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 16
      ? env.ENCRYPTION_KEY
      : env.SESSION_SECRET;
  return crypto.createHash('sha256').update(source).digest();
}

export function encryptOAuthSecret(plain: string): string {
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptOAuthSecret(ciphertext: string): string | null {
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

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
      env.GOOGLE_CLIENT_SECRET?.trim() &&
      env.GOOGLE_REDIRECT_URI?.trim()
  );
}

export function buildGoogleOAuthUrl(state: string): string {
  if (!isGoogleOAuthConfigured()) {
    throw new ServiceError(
      503,
      'GOOGLE_OAUTH_NOT_CONFIGURED',
      'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan GOOGLE_REDIRECT_URI belum dikonfigurasi di backend/.env.'
    );
  }

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: env.GOOGLE_REDIRECT_URI!.trim(),
    response_type: 'code',
    scope: YOUTUBE_NIGHTBOT_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function getYouTubeOAuthStatus(userId: number): Promise<YouTubeOAuthStatusDto> {
  const configured = isGoogleOAuthConfigured();
  const botConfigured = isGlobalYouTubeBotConfigured();
  const profile = await getOrCreateStreamProfile(userId);

  let botChannelTitle: string | null = cachedGlobalBotToken?.channelTitle ?? null;
  if (botConfigured && !cachedGlobalBotToken?.channelTitleChecked) {
    // Lazily populate bot channel title once in memory
    await getGlobalYouTubeBotAccessToken();
    botChannelTitle = cachedGlobalBotToken?.channelTitle ?? null;
  }

  try {
    const [rows] = await dbPool.execute<PlatformConnRow[]>(
      `SELECT external_channel_id, external_channel_title, scopes, token_expires_at
       FROM stream_platform_connections
       WHERE stream_profile_id = ? AND platform = 'youtube'
       LIMIT 1`,
      [profile.id]
    );
    const row = rows[0];
    const streamerConnected = Boolean(row);
    const botTokenSource = resolveYouTubeBotTokenSource(
      botConfigured ? env.YOUTUBE_BOT_REFRESH_TOKEN : '',
      streamerConnected
    );

    if (!row) {
      return {
        configured,
        connected: false,
        channelId: null,
        channelTitle: null,
        scopes: null,
        expiresAt: null,
        botConfigured,
        botChannelTitle,
        botTokenSource,
        mode: botConfigured ? 'oauth_nightbot' : 'read_only_api_key',
      };
    }

    return {
      configured,
      connected: true,
      channelId: row.external_channel_id,
      channelTitle: row.external_channel_title,
      scopes: row.scopes,
      expiresAt: row.token_expires_at ? new Date(row.token_expires_at).toISOString() : null,
      botConfigured,
      botChannelTitle,
      botTokenSource,
      mode: 'oauth_nightbot',
    };
  } catch (err) {
    if ((err as { code?: string })?.code === 'ER_NO_SUCH_TABLE') {
      const botTokenSource = resolveYouTubeBotTokenSource(
        botConfigured ? env.YOUTUBE_BOT_REFRESH_TOKEN : '',
        false
      );
      return {
        configured,
        connected: false,
        channelId: null,
        channelTitle: null,
        scopes: null,
        expiresAt: null,
        botConfigured,
        botChannelTitle,
        botTokenSource,
        mode: botConfigured ? 'oauth_nightbot' : 'read_only_api_key',
      };
    }
    throw err;
  }
}

/**
 * One-time admin helper: exchanges authorization code for a permanent bot refresh_token
 * WITHOUT persisting it to the database or logging the token.
 */
export async function exchangeGoogleCodeForBotToken(code: string): Promise<{
  refreshToken: string | null;
  channelId: string | null;
  channelTitle: string | null;
}> {
  if (!isGoogleOAuthConfigured()) {
    throw new ServiceError(503, 'GOOGLE_OAUTH_NOT_CONFIGURED', 'Google OAuth2 belum dikonfigurasi.');
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: env.GOOGLE_REDIRECT_URI!.trim(),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const tokenData = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
  } | null;

  if (!tokenRes.ok || !tokenData?.access_token) {
    throw new ServiceError(
      502,
      'GOOGLE_TOKEN_EXCHANGE_FAILED',
      'Gagal menukar authorization code untuk akun Bot YouTube.'
    );
  }

  let channelId: string | null = null;
  let channelTitle: string | null = null;
  try {
    const chRes = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (chRes.ok) {
      const chData = (await chRes.json()) as {
        items?: { id?: string; snippet?: { title?: string } }[];
      };
      channelId = chData.items?.[0]?.id ?? null;
      channelTitle = chData.items?.[0]?.snippet?.title ?? null;
    }
  } catch {
    // non-fatal
  }

  return {
    refreshToken: tokenData.refresh_token ?? null,
    channelId,
    channelTitle,
  };
}

export async function exchangeGoogleCodeAndSave(userId: number, code: string) {
  if (!isGoogleOAuthConfigured()) {
    throw new ServiceError(503, 'GOOGLE_OAUTH_NOT_CONFIGURED', 'Google OAuth2 belum dikonfigurasi.');
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: env.GOOGLE_REDIRECT_URI!.trim(),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const tokenData = (await tokenRes.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  } | null;

  if (!tokenRes.ok || !tokenData?.access_token) {
    throw new ServiceError(
      502,
      'GOOGLE_TOKEN_EXCHANGE_FAILED',
      'Gagal menukar authorization code dengan Google OAuth2.'
    );
  }

  // Fetch authenticated YouTube channel info
  let channelId: string | null = null;
  let channelTitle: string | null = null;
  try {
    const chRes = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (chRes.ok) {
      const chData = (await chRes.json()) as {
        items?: { id?: string; snippet?: { title?: string } }[];
      };
      channelId = chData.items?.[0]?.id ?? null;
      channelTitle = chData.items?.[0]?.snippet?.title ?? null;
    }
  } catch {
    // non-fatal
  }

  const profile = await getOrCreateStreamProfile(userId);
  const expiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;
  const accessEnc = encryptOAuthSecret(tokenData.access_token);
  const refreshEnc = tokenData.refresh_token ? encryptOAuthSecret(tokenData.refresh_token) : null;

  await dbPool.execute(
    `INSERT INTO stream_platform_connections (
       stream_profile_id, platform, access_token_encrypted, refresh_token_encrypted,
       token_expires_at, external_channel_id, external_channel_title, scopes
     )
     VALUES (?, 'youtube', ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       access_token_encrypted = VALUES(access_token_encrypted),
       refresh_token_encrypted = COALESCE(VALUES(refresh_token_encrypted), refresh_token_encrypted),
       token_expires_at = VALUES(token_expires_at),
       external_channel_id = COALESCE(VALUES(external_channel_id), external_channel_id),
       external_channel_title = COALESCE(VALUES(external_channel_title), external_channel_title),
       scopes = VALUES(scopes)`,
    [
      profile.id,
      accessEnc,
      refreshEnc,
      expiresAt,
      channelId,
      channelTitle,
      tokenData.scope ?? YOUTUBE_NIGHTBOT_SCOPE,
    ]
  );

  // Fill stream_profiles.channel_id if empty
  if (channelId && !profile.channelId) {
    await dbPool.execute('UPDATE stream_profiles SET channel_id = ? WHERE id = ?', [
      channelId,
      profile.id,
    ]);
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.youtube_oauth.connected',
    category: 'stream',
    metadata: { channelId, channelTitle },
  });

  return { channelId, channelTitle };
}

export async function disconnectYouTubeOAuth(userId: number): Promise<void> {
  const profile = await getOrCreateStreamProfile(userId);
  await dbPool.execute(
    `DELETE FROM stream_platform_connections WHERE stream_profile_id = ? AND platform = 'youtube'`,
    [profile.id]
  );

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.youtube_oauth.disconnected',
    category: 'stream',
    metadata: { streamProfileId: profile.id },
  });
}

export async function getGlobalYouTubeBotAccessToken(): Promise<string | null> {
  const refreshToken = env.YOUTUBE_BOT_REFRESH_TOKEN?.trim();
  if (!refreshToken || !isGoogleOAuthConfigured()) {
    return null;
  }

  if (
    cachedGlobalBotToken &&
    cachedGlobalBotToken.accessToken &&
    cachedGlobalBotToken.expiresAtMs - Date.now() > 120_000
  ) {
    return cachedGlobalBotToken.accessToken;
  }

  try {
    const refreshRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const refreshed = (await refreshRes.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
    } | null;

    if (!refreshRes.ok || !refreshed?.access_token) {
      return null;
    }

    const expiresAtMs = Date.now() + Math.max(300, refreshed.expires_in ?? 3600) * 1000;
    let channelTitle = cachedGlobalBotToken?.channelTitle ?? null;
    let channelTitleChecked = cachedGlobalBotToken?.channelTitleChecked ?? false;

    if (!channelTitleChecked) {
      channelTitleChecked = true;
      try {
        const chRes = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
          headers: { Authorization: `Bearer ${refreshed.access_token}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (chRes.ok) {
          const chData = (await chRes.json()) as {
            items?: { snippet?: { title?: string } }[];
          };
          channelTitle = chData.items?.[0]?.snippet?.title ?? null;
        }
      } catch {
        // non-fatal
      }
    }

    cachedGlobalBotToken = {
      accessToken: refreshed.access_token,
      expiresAtMs,
      channelTitle,
      channelTitleChecked,
    };

    return refreshed.access_token;
  } catch {
    return null;
  }
}

/**
 * Streamer Channel Token (from stream_platform_connections):
 * Used strictly for the streamer's own channel identity and polling subscriptions.list.
 */
export async function getValidYouTubeStreamerAccessToken(
  streamProfileId: number
): Promise<string | null> {
  return getValidYouTubeAccessToken(streamProfileId);
}

/**
 * Bot Identity Token (for write/moderation actions: reply, delete, timeout):
 * Prioritizes global YOUTUBE_BOT_REFRESH_TOKEN from .env; falls back to streamer OAuth
 * ONLY when YOUTUBE_BOT_REFRESH_TOKEN is empty.
 */
export async function getValidYouTubeBotAccessToken(streamProfileId: number): Promise<{
  token: string | null;
  source: YouTubeBotTokenSource;
}> {
  if (isGlobalYouTubeBotConfigured()) {
    const botToken = await getGlobalYouTubeBotAccessToken();
    return {
      token: botToken,
      source: botToken ? 'global_bot' : 'none',
    };
  }

  const streamerToken = await getValidYouTubeStreamerAccessToken(streamProfileId);
  return {
    token: streamerToken,
    source: streamerToken ? 'streamer_fallback' : 'none',
  };
}

export async function getValidYouTubeAccessToken(streamProfileId: number): Promise<string | null> {
  try {
    const [rows] = await dbPool.execute<PlatformConnRow[]>(
      `SELECT id, access_token_encrypted, refresh_token_encrypted, token_expires_at
       FROM stream_platform_connections
       WHERE stream_profile_id = ? AND platform = 'youtube'
       LIMIT 1`,
      [streamProfileId]
    );
    const row = rows[0];
    if (!row) return null;

    const currentAccess = decryptOAuthSecret(row.access_token_encrypted);
    const expiresMs = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
    const isFresh = Boolean(currentAccess && (!expiresMs || expiresMs - Date.now() > 120_000));
    if (isFresh) {
      return currentAccess;
    }

    // Attempt auto-refresh using refresh_token
    if (!row.refresh_token_encrypted || !isGoogleOAuthConfigured()) {
      return currentAccess;
    }

    const refreshToken = decryptOAuthSecret(row.refresh_token_encrypted);
    if (!refreshToken) return null;

    const refreshRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const refreshed = (await refreshRes.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
    } | null;

    if (!refreshRes.ok || !refreshed?.access_token) {
      return null;
    }

    const nextExpiresAt = refreshed.expires_in
      ? new Date(Date.now() + refreshed.expires_in * 1000)
      : null;

    await dbPool.execute(
      `UPDATE stream_platform_connections
       SET access_token_encrypted = ?, token_expires_at = ?
       WHERE id = ?`,
      [encryptOAuthSecret(refreshed.access_token), nextExpiresAt, row.id]
    );

    return refreshed.access_token;
  } catch {
    return null;
  }
}

export interface YouTubeWriteActionResult {
  ok: boolean;
  quotaExceeded?: boolean;
  forbidden?: boolean;
  reason?: string;
}

export function buildYouTubeChatReplyPayload(liveChatId: string, messageText: string) {
  return {
    snippet: {
      liveChatId,
      type: 'textMessageEvent',
      textMessageDetails: {
        messageText: messageText.slice(0, 200),
      },
    },
  };
}

export function buildYouTubeTimeoutPayload(
  liveChatId: string,
  authorChannelId: string,
  durationSeconds = 60
) {
  return {
    snippet: {
      liveChatId,
      type: 'temporary',
      banDurationSeconds: Math.min(Math.max(10, durationSeconds), 3600),
      bannedUserDetails: {
        channelId: authorChannelId,
      },
    },
  };
}

function classifyYouTubeWriteError(
  status: number,
  data: { error?: { errors?: { reason?: string }[] } } | null
): YouTubeWriteActionResult {
  const reason = data?.error?.errors?.[0]?.reason || `HTTP_${status}`;
  return {
    ok: false,
    quotaExceeded: reason === 'quotaExceeded' || reason === 'dailyLimitExceeded',
    forbidden: status === 403 || reason === 'forbidden' || reason === 'insufficientPermissions',
    reason,
  };
}

export async function postYouTubeLiveChatMessage(
  accessToken: string,
  liveChatId: string,
  messageText: string
): Promise<YouTubeWriteActionResult> {
  const res = await fetch(`${YOUTUBE_API_BASE}/liveChat/messages?part=snippet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildYouTubeChatReplyPayload(liveChatId, messageText)),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  return classifyYouTubeWriteError(res.status, data);
}

export async function deleteYouTubeLiveChatMessage(
  accessToken: string,
  messageId: string
): Promise<YouTubeWriteActionResult> {
  const params = new URLSearchParams({ id: messageId });
  const res = await fetch(`${YOUTUBE_API_BASE}/liveChat/messages?${params.toString()}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  return classifyYouTubeWriteError(res.status, data);
}

export async function timeoutYouTubeLiveChatUser(
  accessToken: string,
  liveChatId: string,
  authorChannelId: string,
  durationSeconds = 60
): Promise<YouTubeWriteActionResult> {
  const res = await fetch(`${YOUTUBE_API_BASE}/liveChat/bans?part=snippet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildYouTubeTimeoutPayload(liveChatId, authorChannelId, durationSeconds)),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  return classifyYouTubeWriteError(res.status, data);
}

export interface YouTubeRecentSubscriber {
  channelId: string;
  title: string;
  thumbnailUrl: string | null;
}

export interface YouTubeSubscribersFetchResult {
  ok: boolean;
  subscribers: YouTubeRecentSubscriber[];
  quotaExceeded?: boolean;
  forbidden?: boolean;
  reason?: string;
}

export function parseYouTubeRecentSubscribers(data: unknown): YouTubeRecentSubscriber[] {
  if (!data || typeof data !== 'object') return [];
  const items = (data as { items?: unknown[] }).items;
  if (!Array.isArray(items)) return [];

  const result: YouTubeRecentSubscriber[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const snippet = (raw as {
      subscriberSnippet?: {
        channelId?: unknown;
        title?: unknown;
        thumbnails?: { default?: { url?: unknown }; high?: { url?: unknown } };
      };
    }).subscriberSnippet;
    const channelId = typeof snippet?.channelId === 'string' ? snippet.channelId.trim() : '';
    if (!channelId || seen.has(channelId)) continue;
    seen.add(channelId);
    const title =
      typeof snippet?.title === 'string' && snippet.title.trim()
        ? snippet.title.trim().slice(0, 120)
        : 'Subscriber Baru';
    const thumb =
      typeof snippet?.thumbnails?.default?.url === 'string'
        ? snippet.thumbnails.default.url
        : typeof snippet?.thumbnails?.high?.url === 'string'
          ? snippet.thumbnails.high.url
          : null;
    result.push({ channelId, title, thumbnailUrl: thumb });
  }
  return result;
}

export async function fetchYouTubeRecentSubscribers(
  accessToken: string,
  maxResults = 10
): Promise<YouTubeSubscribersFetchResult> {
  const safeMax = Math.min(Math.max(1, maxResults), 50);
  const params = new URLSearchParams({
    part: 'subscriberSnippet',
    myRecentSubscribers: 'true',
    maxResults: String(safeMax),
  });

  try {
    const res = await fetch(`${YOUTUBE_API_BASE}/subscriptions?${params.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json().catch(() => null)) as {
      items?: unknown[];
      error?: { errors?: { reason?: string }[] };
    } | null;

    if (!res.ok) {
      const classified = classifyYouTubeWriteError(res.status, data);
      return {
        ok: false,
        subscribers: [],
        quotaExceeded: classified.quotaExceeded,
        forbidden: classified.forbidden,
        reason: classified.reason,
      };
    }

    return {
      ok: true,
      subscribers: parseYouTubeRecentSubscribers(data),
    };
  } catch (err) {
    return {
      ok: false,
      subscribers: [],
      reason: err instanceof Error ? err.message : 'SUBSCRIBER_FETCH_ERROR',
    };
  }
}
