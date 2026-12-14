import { env } from '../config/env.js';
import { safeFetchExternalText } from '../utils/ssrf.js';
import { parseRssOrAtomXml } from './rssProvider.js';
import type { NormalizedNotificationItem } from './types.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const CHANNEL_ID_REGEX = /^UC[a-zA-Z0-9_-]{20,26}$/;
const handleToChannelIdCache = new Map<string, { channelId: string; cachedAt: number }>();
const HANDLE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface YouTubeChannelsResponse {
  items?: {
    id: string;
    snippet?: { title?: string };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }[];
  error?: { message?: string; errors?: { reason?: string }[] };
}

interface YouTubePlaylistItemsResponse {
  items?: {
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      publishedAt?: string;
      resourceId?: { videoId?: string };
      thumbnails?: {
        maxres?: { url?: string };
        high?: { url?: string };
        medium?: { url?: string };
      };
    };
  }[];
  error?: { message?: string; errors?: { reason?: string }[] };
}

function normalizeYouTubeTarget(rawTarget: string): { channelId?: string; handle?: string } {
  const trimmed = rawTarget.trim();
  if (CHANNEL_ID_REGEX.test(trimmed)) {
    return { channelId: trimmed };
  }

  const channelUrlMatch = trimmed.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,26})/i);
  if (channelUrlMatch?.[1]) {
    return { channelId: channelUrlMatch[1] };
  }

  const handleUrlMatch = trimmed.match(/youtube\.com\/@([a-zA-Z0-9_.-]+)/i);
  if (handleUrlMatch?.[1]) {
    return { handle: handleUrlMatch[1] };
  }

  if (trimmed.startsWith('@')) {
    return { handle: trimmed.slice(1) };
  }

  return { handle: trimmed };
}

async function fetchViaPublicAtomFeed(channelId: string): Promise<NormalizedNotificationItem[]> {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await safeFetchExternalText(feedUrl, {
    timeoutMs: 10_000,
    maxBytes: 1_000_000,
    maxRedirects: 2,
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`YouTube Atom feed mengembalikan HTTP ${res.status}.`);
  }

  return parseRssOrAtomXml(res.text, 10).map((item) => {
    const videoId = item.providerEventId.replace(/^yt:video:/i, '');
    const thumb = item.thumbnailUrl || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : undefined);
    return {
      ...item,
      providerEventId: videoId || item.providerEventId,
      thumbnailUrl: thumb,
      imageUrl: thumb,
    };
  });
}

async function resolveChannelDetailsViaApi(
  target: { channelId?: string; handle?: string },
  apiKey: string
): Promise<{ channelId: string; uploadsPlaylistId?: string } | null> {
  const params = new URLSearchParams({
    part: 'contentDetails,snippet',
    key: apiKey,
  });

  if (target.channelId) {
    params.set('id', target.channelId);
  } else if (target.handle) {
    const cached = handleToChannelIdCache.get(target.handle.toLowerCase());
    if (cached && Date.now() - cached.cachedAt < HANDLE_CACHE_TTL_MS) {
      params.set('id', cached.channelId);
    } else {
      params.set('forHandle', target.handle);
    }
  } else {
    return null;
  }

  const res = await fetch(`${YOUTUBE_API_BASE}/channels?${params.toString()}`, {
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await res.json().catch(() => null)) as YouTubeChannelsResponse | null;
  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded') {
      throw new Error('YOUTUBE_QUOTA_EXCEEDED');
    }
    throw new Error(`YouTube Data API error (HTTP ${res.status})`);
  }

  const channel = data?.items?.[0];
  if (!channel?.id) return null;

  if (target.handle) {
    handleToChannelIdCache.set(target.handle.toLowerCase(), {
      channelId: channel.id,
      cachedAt: Date.now(),
    });
  }

  return {
    channelId: channel.id,
    uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads,
  };
}

export async function fetchYouTubeItems(rawTarget: string): Promise<NormalizedNotificationItem[]> {
  const target = normalizeYouTubeTarget(rawTarget);
  const apiKey = env.YOUTUBE_API_KEY?.trim();

  if (apiKey) {
    try {
      const details = await resolveChannelDetailsViaApi(target, apiKey);
      if (details?.uploadsPlaylistId) {
        const params = new URLSearchParams({
          part: 'snippet',
          playlistId: details.uploadsPlaylistId,
          maxResults: '10',
          key: apiKey,
        });

        const res = await fetch(`${YOUTUBE_API_BASE}/playlistItems?${params.toString()}`, {
          signal: AbortSignal.timeout(10_000),
        });

        const data = (await res.json().catch(() => null)) as YouTubePlaylistItemsResponse | null;
        if (res.ok && data?.items) {
          return data.items
            .filter((entry) => Boolean(entry.snippet?.resourceId?.videoId))
            .map((entry) => {
              const s = entry.snippet!;
              const videoId = s.resourceId!.videoId!;
              const thumb = s.thumbnails?.maxres?.url || s.thumbnails?.high?.url || s.thumbnails?.medium?.url;
              return {
                providerEventId: videoId,
                title: (s.title || 'New YouTube Video').slice(0, 250),
                description: (s.description || '').trim().slice(0, 600),
                url: `https://www.youtube.com/watch?v=${videoId}`,
                author: s.channelTitle?.slice(0, 120),
                thumbnailUrl: thumb,
                imageUrl: thumb,
                publishedAt: s.publishedAt || new Date().toISOString(),
                rawPayload: {
                  videoId,
                  channelId: details.channelId,
                  title: s.title,
                  publishedAt: s.publishedAt,
                },
              };
            });
        }
      }

      if (details?.channelId) {
        return await fetchViaPublicAtomFeed(details.channelId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      if (target.channelId) {
        console.warn(`[youtube] Data API unavailable (${msg}); falling back to YouTube Atom feed.`);
        return await fetchViaPublicAtomFeed(target.channelId);
      }
      throw new Error(
        msg === 'YOUTUBE_QUOTA_EXCEEDED'
          ? 'Kuota YouTube Data API habis; gunakan Channel ID (UC...) untuk fallback RSS.'
          : msg
      );
    }
  }

  if (target.channelId) {
    return await fetchViaPublicAtomFeed(target.channelId);
  }

  throw new Error(
    'YOUTUBE_API_KEY belum dikonfigurasi untuk resolve @handle. Gunakan YouTube Channel ID (format UC...) agar dapat memakai mode Atom feed.'
  );
}
