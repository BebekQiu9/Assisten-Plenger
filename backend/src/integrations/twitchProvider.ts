import { env } from '../config/env.js';
import type { NormalizedNotificationItem } from './types.js';

const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_STREAMS_URL = 'https://api.twitch.tv/helix/streams';

interface TwitchTokenCache {
  accessToken: string;
  expiresAt: number;
  clientId: string;
}

interface TwitchStreamItem {
  id: string;
  user_id: string;
  user_login: string;
  user_name: string;
  game_name: string;
  type: string;
  title: string;
  viewer_count: number;
  started_at: string;
  thumbnail_url: string;
}

let cachedAppToken: TwitchTokenCache | null = null;

function normalizeTwitchLogin(rawTarget: string): string {
  const cleaned = rawTarget
    .trim()
    .replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .toLowerCase();

  if (!/^[a-z0-9_]{2,32}$/.test(cleaned)) {
    throw new Error('Username Twitch tidak valid.');
  }
  return cleaned;
}

async function getTwitchAppAccessToken(clientId: string, clientSecret: string): Promise<string> {
  const now = Date.now();
  if (
    cachedAppToken &&
    cachedAppToken.clientId === clientId &&
    cachedAppToken.expiresAt - 60_000 > now
  ) {
    return cachedAppToken.accessToken;
  }

  const res = await fetch(TWITCH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Gagal memperoleh Twitch App Access Token (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Response token Twitch tidak valid.');
  }

  cachedAppToken = {
    accessToken: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600) * 1000,
    clientId,
  };

  return cachedAppToken.accessToken;
}

export async function fetchTwitchLiveItems(rawTarget: string): Promise<NormalizedNotificationItem[]> {
  const clientId = env.TWITCH_CLIENT_ID?.trim();
  const clientSecret = env.TWITCH_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    // Gracefully skip when Twitch credentials are not configured
    return [];
  }

  const userLogin = normalizeTwitchLogin(rawTarget);
  const accessToken = await getTwitchAppAccessToken(clientId, clientSecret);

  const url = `${TWITCH_STREAMS_URL}?user_login=${encodeURIComponent(userLogin)}`;
  const res = await fetch(url, {
    headers: {
      'Client-Id': clientId,
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 401) {
    // Invalidate token so next cycle refreshes cleanly
    cachedAppToken = null;
    throw new Error('Token Twitch kedaluwarsa atau ditolak (HTTP 401).');
  }

  if (res.status === 429) {
    throw new Error('Twitch API rate limit tercapai (HTTP 429).');
  }

  if (!res.ok) {
    throw new Error(`Twitch Helix API error (HTTP ${res.status}).`);
  }

  const body = (await res.json()) as { data?: TwitchStreamItem[] };
  const stream = body.data?.find((s) => s.type === 'live');
  if (!stream) {
    return [];
  }

  const thumbnail = stream.thumbnail_url
    ? stream.thumbnail_url.replace('{width}', '1280').replace('{height}', '720')
    : undefined;

  return [
    {
      providerEventId: stream.id,
      title: `${stream.user_name} sedang LIVE di Twitch!`,
      description: stream.title || 'Stream sedang berlangsung.',
      url: `https://www.twitch.tv/${stream.user_login}`,
      author: stream.user_name,
      category: stream.game_name || 'Just Chatting',
      thumbnailUrl: thumbnail,
      imageUrl: thumbnail,
      publishedAt: stream.started_at || new Date().toISOString(),
      rawPayload: {
        streamId: stream.id,
        userLogin: stream.user_login,
        gameName: stream.game_name,
        viewerCount: stream.viewer_count,
        startedAt: stream.started_at,
      },
    },
  ];
}
