import type { RowDataPacket } from 'mysql2/promise';
import { env } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { ServiceError } from '../../utils/errors.js';
import { safeFetchExternalText } from '../../utils/ssrf.js';
import { recordActivityLog } from '../activityLogService.js';
import {
  getOrCreateStreamProfile,
  type StreamProfileDto,
} from './streamProfileService.js';
import type { StreamCommandPermission } from './streamBotService.js';
import {
  ingestLiveAlertEvent,
  type StreamAlertEventType,
} from './streamAlertsWidgetsService.js';
import { publishOverlayEvent } from './overlayEventBus.js';
import { processStreamChatMessage } from '../../workers/stream/streamChatEngine.js';
import {
  deleteYouTubeLiveChatMessage,
  fetchYouTubeRecentSubscribers,
  getValidYouTubeBotAccessToken,
  getValidYouTubeStreamerAccessToken,
  postYouTubeLiveChatMessage,
  timeoutYouTubeLiveChatUser,
  type YouTubeBotTokenSource,
  type YouTubeRecentSubscriber,
  type YouTubeWriteActionResult,
} from './youtubeOAuthService.js';
import {
  dispatchYouTubeLiveDiscordAnnouncement,
  type YouTubeLiveAnnouncementResult,
} from './discordLiveAnnouncementService.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const MIN_POLL_INTERVAL_MS = 5000;
const SUBSCRIBER_POLL_INTERVAL_MS = 25_000;
const MIN_WRITE_ACTION_GAP_MS = 2000;
const MAX_SEEN_IDS = 2000;
const MAX_SEEN_SUBSCRIBER_IDS = 1000;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const EMOTE_EXTRACT_REGEX = /(?::[a-zA-Z0-9_+-]+:|[\p{Extended_Pictographic}])/gu;

export type YouTubeWorkerConnectionStatus = 'connected' | 'disconnected' | 'error';

export interface YouTubeLiveWorkerStatus {
  status: YouTubeWorkerConnectionStatus;
  mode: 'oauth_nightbot' | 'read_only_api_key';
  apiKeyConfigured: boolean;
  oauthConnected: boolean;
  botTokenSource: YouTubeBotTokenSource;
  writeActionsSent: number;
  writeQuotaBlocked: boolean;
  discordAnnouncementStatus: YouTubeLiveAnnouncementResult['status'] | null;
  discordAnnouncementsSent: number;
  newSubscribersDetected: number;
  subscriberQuotaBlocked: boolean;
  videoId: string | null;
  liveChatId: string | null;
  liveTitle: string | null;
  messagesProcessed: number;
  alertsTriggered: number;
  pollingIntervalMs: number;
  connectedAt: string | null;
  lastPolledAt: string | null;
  lastError: string | null;
}

export interface YouTubeLiveChatItem {
  id: string;
  snippet?: {
    type?: string;
    publishedAt?: string;
    displayMessage?: string;
    textMessageDetails?: { messageText?: string };
    superChatDetails?: {
      amountDisplayString?: string;
      userComment?: string;
    };
    superStickerDetails?: {
      amountDisplayString?: string;
      superStickerMetadata?: { altText?: string };
    };
    newSponsorDetails?: {
      memberLevelName?: string;
    };
    memberMilestoneChatDetails?: {
      memberLevelName?: string;
      memberMonth?: number;
      userComment?: string;
    };
    membershipGiftingDetails?: {
      giftMembershipsCount?: number;
      giftMembershipsLevelName?: string;
    };
  };
  authorDetails?: {
    channelId?: string;
    displayName?: string;
    isChatOwner?: boolean;
    isChatModerator?: boolean;
    isChatSponsor?: boolean;
  };
}

interface YouTubeVideosResponse {
  items?: {
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      liveBroadcastContent?: string;
    };
    liveStreamingDetails?: {
      activeLiveChatId?: string;
      actualStartTime?: string;
      actualEndTime?: string;
    };
  }[];
  error?: {
    message?: string;
    errors?: { reason?: string }[];
  };
}

interface YouTubeLiveChatResponse {
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  offlineAt?: string;
  items?: YouTubeLiveChatItem[];
  error?: {
    message?: string;
    errors?: { reason?: string }[];
  };
}

interface WorkerRuntimeState {
  userId: number;
  streamProfileId: number;
  status: YouTubeWorkerConnectionStatus;
  videoId: string | null;
  liveChatId: string | null;
  liveTitle: string | null;
  nextPageToken: string | null;
  pollingIntervalMs: number;
  messagesProcessed: number;
  alertsTriggered: number;
  oauthConnected: boolean;
  botTokenSource: YouTubeBotTokenSource;
  writeActionsSent: number;
  writeQuotaBlocked: boolean;
  discordAnnouncementStatus: YouTubeLiveAnnouncementResult['status'] | null;
  discordAnnouncementsSent: number;
  lastWriteActionAtMs: number;
  connectedAtMs: number;
  lastPolledAt: string | null;
  lastError: string | null;
  isFirstPoll: boolean;
  stopped: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  subscriberPollTimer: ReturnType<typeof setTimeout> | null;
  subscriberBaselineInitialized: boolean;
  subscriberQuotaBlocked: boolean;
  newSubscribersDetected: number;
  seenSubscriberIds: Set<string>;
  seenMessageIds: Set<string>;
  recentEmote: { emote: string; count: number; lastAt: number } | null;
}

export function detectNewSubscribers(
  subscribers: YouTubeRecentSubscriber[],
  seenIds: Set<string>,
  isBaseline: boolean
): YouTubeRecentSubscriber[] {
  if (isBaseline) {
    for (const sub of subscribers) {
      if (sub.channelId) seenIds.add(sub.channelId);
    }
    return [];
  }

  const fresh: YouTubeRecentSubscriber[] = [];
  for (const sub of subscribers) {
    if (!sub.channelId || seenIds.has(sub.channelId)) continue;
    if (seenIds.size >= MAX_SEEN_SUBSCRIBER_IDS) {
      const oldest = seenIds.values().next().value;
      if (oldest) seenIds.delete(oldest);
    }
    seenIds.add(sub.channelId);
    fresh.push(sub);
  }
  return fresh;
}

const workersByProfile = new Map<number, WorkerRuntimeState>();

export function extractYouTubeVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (VIDEO_ID_REGEX.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return VIDEO_ID_REGEX.test(seg) ? seg : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'studio.youtube.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && VIDEO_ID_REGEX.test(vParam)) return vParam;

      const segments = parsed.pathname.split('/').filter(Boolean);
      if ((segments[0] === 'live' || segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'video') && segments[1]) {
        return VIDEO_ID_REGEX.test(segments[1]) ? segments[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function mapYouTubeEventToAlert(item: YouTubeLiveChatItem): {
  eventType: StreamAlertEventType;
  actorName: string;
  amountDisplay: string | null;
  message: string | null;
  bonusPoints: number;
} | null {
  const type = item.snippet?.type;
  const actorName = item.authorDetails?.displayName?.trim() || 'YouTube Viewer';

  if (type === 'superChatEvent') {
    const d = item.snippet?.superChatDetails;
    return {
      eventType: 'super_chat',
      actorName,
      amountDisplay: d?.amountDisplayString || null,
      message: d?.userComment || item.snippet?.displayMessage || null,
      bonusPoints: 100,
    };
  }

  if (type === 'superStickerEvent') {
    const d = item.snippet?.superStickerDetails;
    return {
      eventType: 'super_chat',
      actorName,
      amountDisplay: d?.amountDisplayString || null,
      message: d?.superStickerMetadata?.altText
        ? `Super Sticker: ${d.superStickerMetadata.altText}`
        : 'Super Sticker!',
      bonusPoints: 100,
    };
  }

  if (type === 'newSponsorEvent') {
    const level = item.snippet?.newSponsorDetails?.memberLevelName;
    return {
      eventType: 'member',
      actorName,
      amountDisplay: level || 'Member Baru',
      message: item.snippet?.displayMessage || null,
      bonusPoints: 100,
    };
  }

  if (type === 'memberMilestoneChatEvent') {
    const d = item.snippet?.memberMilestoneChatDetails;
    const label = d?.memberMonth ? `${d.memberMonth} Bulan` : d?.memberLevelName || 'Milestone';
    return {
      eventType: 'member',
      actorName,
      amountDisplay: label,
      message: d?.userComment || item.snippet?.displayMessage || null,
      bonusPoints: 100,
    };
  }

  if (type === 'membershipGiftingEvent') {
    const d = item.snippet?.membershipGiftingDetails;
    const count = d?.giftMembershipsCount ?? 1;
    return {
      eventType: 'gifted_member',
      actorName,
      amountDisplay: `${count}x`,
      message: d?.giftMembershipsLevelName
        ? `Gift ${count} membership (${d.giftMembershipsLevelName})`
        : `Membagikan ${count} Gift Membership!`,
      bonusPoints: 150 * Math.min(count, 20),
    };
  }

  return null;
}

function mapAuthorRole(author?: YouTubeLiveChatItem['authorDetails']): StreamCommandPermission {
  if (author?.isChatOwner) return 'broadcaster';
  if (author?.isChatModerator) return 'moderator';
  if (author?.isChatSponsor) return 'member';
  return 'everyone';
}

function addSeenId(seen: Set<string>, id: string): boolean {
  if (seen.has(id)) return false;
  if (seen.size >= MAX_SEEN_IDS) {
    const oldest = seen.values().next().value;
    if (oldest) seen.delete(oldest);
  }
  seen.add(id);
  return true;
}

async function resolveLiveVideoIdFromChannelPage(channelId: string): Promise<string | null> {
  if (!/^UC[a-zA-Z0-9_-]{20,26}$/.test(channelId)) return null;
  try {
    const res = await safeFetchExternalText(
      `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/live`,
      { timeoutMs: 8000, maxBytes: 1_500_000, maxRedirects: 3 }
    );
    if (res.status < 200 || res.status >= 300) return null;
    const canonical = res.text.match(/rel="canonical"[^>]*href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})"/i);
    if (canonical?.[1]) return canonical[1];
  } catch {
    return null;
  }
  return null;
}

async function awardLoyaltyPoints(
  streamProfileId: number,
  viewerName: string,
  basePoints: number,
  isMember: boolean
): Promise<void> {
  if (basePoints <= 0) return;
  try {
    const [cfgRows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT enabled, points_per_chat, sub_multiplier FROM stream_loyalty_configs WHERE stream_profile_id = ? LIMIT 1',
      [streamProfileId]
    );
    const cfg = cfgRows[0];
    if (cfg && !cfg.enabled) return;

    const multiplier = isMember ? Math.max(1, Number(cfg?.sub_multiplier ?? 2)) : 1;
    const total = basePoints * multiplier;
    if (total <= 0) return;

    await dbPool.execute(
      `INSERT INTO stream_loyalty_balances (stream_profile_id, viewer_name, points)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE points = points + ?`,
      [streamProfileId, viewerName.slice(0, 120), total, total]
    );
  } catch {
    // non-fatal
  }
}

async function getChatLoyaltyPoints(streamProfileId: number): Promise<number> {
  try {
    const [rows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT enabled, points_per_chat FROM stream_loyalty_configs WHERE stream_profile_id = ? LIMIT 1',
      [streamProfileId]
    );
    if (!rows[0]) return 5;
    if (!rows[0].enabled) return 0;
    return Number(rows[0].points_per_chat ?? 5);
  } catch {
    return 0;
  }
}

async function syncProfileLiveState(
  streamProfileId: number,
  isLive: boolean,
  liveTitle?: string | null,
  startedAt?: string | null
): Promise<void> {
  try {
    if (isLive) {
      await dbPool.execute(
        `UPDATE stream_profiles
         SET active_platform = 'youtube',
             is_live = 1,
             live_title = COALESCE(?, live_title),
             live_started_at = COALESCE(?, live_started_at, CURRENT_TIMESTAMP)
         WHERE id = ?`,
        [liveTitle ?? null, startedAt ? new Date(startedAt) : null, streamProfileId]
      );
    } else {
      await dbPool.execute(
        'UPDATE stream_profiles SET is_live = 0, live_started_at = NULL WHERE id = ?',
        [streamProfileId]
      );
    }
  } catch {
    // non-fatal
  }
}

function stopWorkerInternal(
  state: WorkerRuntimeState,
  nextStatus: YouTubeWorkerConnectionStatus,
  errorMessage: string | null
): void {
  state.stopped = true;
  state.status = nextStatus;
  state.lastError = errorMessage;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (state.subscriberPollTimer) {
    clearTimeout(state.subscriberPollTimer);
    state.subscriberPollTimer = null;
  }
  void syncProfileLiveState(state.streamProfileId, false);
}

function scheduleSubscriberPoll(state: WorkerRuntimeState, delayMs: number): void {
  if (state.stopped || state.status !== 'connected' || state.subscriberQuotaBlocked) return;
  if (state.subscriberPollTimer) clearTimeout(state.subscriberPollTimer);
  state.subscriberPollTimer = setTimeout(() => {
    void pollYouTubeSubscribersOnce(state);
  }, Math.max(20_000, delayMs));
}

async function pollYouTubeSubscribersOnce(state: WorkerRuntimeState): Promise<void> {
  if (state.stopped || state.status !== 'connected' || state.subscriberQuotaBlocked) return;

  try {
    // Strictly uses Streamer Channel Token from stream_platform_connections
    const token = await getValidYouTubeStreamerAccessToken(state.streamProfileId);
    if (!token) {
      // OAuth not connected yet; retry later in case user connects during live
      scheduleSubscriberPoll(state, SUBSCRIBER_POLL_INTERVAL_MS);
      return;
    }

    const res = await fetchYouTubeRecentSubscribers(token, 10);
    if (state.stopped || state.status !== 'connected') return;

    if (!res.ok) {
      if (res.quotaExceeded || res.forbidden) {
        state.subscriberQuotaBlocked = true;
        await recordActivityLog({
          actorUserId: state.userId,
          action: 'stream.youtube.subscriber_poll_blocked',
          category: 'stream',
          metadata: { reason: res.reason ?? 'blocked', videoId: state.videoId },
        });
        return;
      }
      scheduleSubscriberPoll(state, SUBSCRIBER_POLL_INTERVAL_MS);
      return;
    }

    const isBaseline = !state.subscriberBaselineInitialized;
    const newlyDetected = detectNewSubscribers(res.subscribers, state.seenSubscriberIds, isBaseline);
    state.subscriberBaselineInitialized = true;

    for (const sub of newlyDetected) {
      state.newSubscribersDetected += 1;
      state.alertsTriggered += 1;

      await ingestLiveAlertEvent(state.streamProfileId, {
        eventType: 'subscription',
        actorName: sub.title,
        amountDisplay: null,
        message: 'Baru saja subscribe channel YouTube!',
      });

      await awardLoyaltyPoints(state.streamProfileId, sub.title, 25, false);

      await recordActivityLog({
        actorUserId: state.userId,
        action: 'stream.youtube.new_subscriber',
        category: 'stream',
        metadata: {
          subscriberChannelId: sub.channelId,
          subscriberName: sub.title,
          videoId: state.videoId,
        },
      });
    }
  } catch {
    // Non-fatal: never interrupt live chat worker
  }

  scheduleSubscriberPoll(state, SUBSCRIBER_POLL_INTERVAL_MS);
}

function trackEmoteCombo(state: WorkerRuntimeState, messageText: string): void {
  const matches = messageText.match(EMOTE_EXTRACT_REGEX);
  if (!matches || matches.length === 0) return;

  const primaryEmote = matches[0];
  const now = Date.now();
  if (state.recentEmote && state.recentEmote.emote === primaryEmote && now - state.recentEmote.lastAt <= 10_000) {
    state.recentEmote.count += 1;
    state.recentEmote.lastAt = now;
    if (state.recentEmote.count >= 3) {
      publishOverlayEvent(state.streamProfileId, {
        kind: 'emote_combo',
        emote: primaryEmote,
        count: state.recentEmote.count,
        timestamp: new Date().toISOString(),
      });
    }
  } else {
    state.recentEmote = { emote: primaryEmote, count: 1, lastAt: now };
  }
}

function canPerformWriteAction(state: WorkerRuntimeState): boolean {
  if (state.writeQuotaBlocked) return false;
  return Date.now() - state.lastWriteActionAtMs >= MIN_WRITE_ACTION_GAP_MS;
}

function handleWriteResult(
  state: WorkerRuntimeState,
  actionName: string,
  result: YouTubeWriteActionResult
): void {
  if (result.ok) {
    state.writeActionsSent += 1;
    state.lastWriteActionAtMs = Date.now();
    return;
  }

  if (result.quotaExceeded || result.forbidden) {
    state.writeQuotaBlocked = true;
    state.lastError = result.quotaExceeded
      ? `Nightbot write circuit breaker aktif (${actionName}): kuota YouTube API habis.`
      : `Nightbot write dinonaktifkan (${actionName}): izin ditolak YouTube (${result.reason ?? 'forbidden'}).`;
    void recordActivityLog({
      actorUserId: state.userId,
      action: 'stream.youtube.write_circuit_open',
      category: 'stream',
      metadata: { actionName, reason: result.reason ?? 'unknown' },
    });
  }
}

async function pollYouTubeLiveChatOnce(state: WorkerRuntimeState): Promise<void> {
  if (state.stopped || !state.liveChatId) return;

  const apiKey = env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    stopWorkerInternal(state, 'error', 'YOUTUBE_API_KEY tidak tersedia di environment.');
    return;
  }

  const params = new URLSearchParams({
    liveChatId: state.liveChatId,
    part: 'snippet,authorDetails',
    key: apiKey,
  });
  if (state.nextPageToken) {
    params.set('pageToken', state.nextPageToken);
  }

  try {
    const res = await fetch(`${YOUTUBE_API_BASE}/liveChat/messages?${params.toString()}`, {
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as YouTubeLiveChatResponse | null;
    state.lastPolledAt = new Date().toISOString();

    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
        stopWorkerInternal(
          state,
          'error',
          'Circuit breaker aktif: kuota harian YouTube Data API habis (quotaExceeded).'
        );
        return;
      }
      if (reason === 'liveChatEnded' || reason === 'liveChatNotFound' || res.status === 404) {
        stopWorkerInternal(
          state,
          'disconnected',
          'Live chat YouTube telah berakhir atau tidak lagi ditemukan.'
        );
        return;
      }
      if (res.status === 403) {
        stopWorkerInternal(
          state,
          'error',
          'Akses live chat ditolak oleh YouTube API (pastikan stream berstatus Public & live chat aktif).'
        );
        return;
      }

      state.lastError = `YouTube Live Chat HTTP ${res.status}`;
      scheduleNextPoll(state, Math.max(state.pollingIntervalMs * 2, 15_000));
      return;
    }

    if (data?.offlineAt) {
      stopWorkerInternal(state, 'disconnected', 'Siaran YouTube telah selesai (offline).');
      return;
    }

    if (data?.nextPageToken) {
      state.nextPageToken = data.nextPageToken;
    }

    const nextInterval = Math.max(MIN_POLL_INTERVAL_MS, Number(data?.pollingIntervalMillis ?? MIN_POLL_INTERVAL_MS));
    state.pollingIntervalMs = nextInterval;
    state.lastError = null;

    const items = data?.items ?? [];
    if (items.length > 0) {
      const profile: StreamProfileDto = await getOrCreateStreamProfile(state.userId);
      const chatPoints = await getChatLoyaltyPoints(state.streamProfileId);
      const botTokenRes = state.writeQuotaBlocked
        ? { token: null, source: 'none' as YouTubeBotTokenSource }
        : await getValidYouTubeBotAccessToken(state.streamProfileId);
      const oauthAccessToken = botTokenRes.token;
      state.oauthConnected = Boolean(oauthAccessToken);
      state.botTokenSource = botTokenRes.source;

      for (const item of items) {
        if (!item.id || !addSeenId(state.seenMessageIds, item.id)) {
          continue;
        }

        const msgType = item.snippet?.type;
        if (msgType === 'liveChatEndedEvent') {
          stopWorkerInternal(state, 'disconnected', 'Live chat berakhir (liveChatEndedEvent).');
          return;
        }

        // Skip historical backlog from before worker connected to avoid re-triggering old alerts
        const publishedMs = item.snippet?.publishedAt ? new Date(item.snippet.publishedAt).getTime() : Date.now();
        if (state.isFirstPoll && publishedMs < state.connectedAtMs - 15_000) {
          continue;
        }

        // 1. Monetization & Membership alerts
        const alertPayload = mapYouTubeEventToAlert(item);
        if (alertPayload) {
          await ingestLiveAlertEvent(state.streamProfileId, {
            eventType: alertPayload.eventType,
            actorName: alertPayload.actorName,
            amountDisplay: alertPayload.amountDisplay,
            message: alertPayload.message,
          });
          state.alertsTriggered += 1;
          await awardLoyaltyPoints(
            state.streamProfileId,
            alertPayload.actorName,
            alertPayload.bonusPoints,
            Boolean(item.authorDetails?.isChatSponsor)
          );
          continue;
        }

        // 2. Regular text chat messages
        if (msgType === 'textMessageEvent') {
          const text =
            item.snippet?.textMessageDetails?.messageText ??
            item.snippet?.displayMessage ??
            '';
          if (!text.trim()) continue;

          const authorName = item.authorDetails?.displayName?.trim() || 'YouTube Viewer';
          const authorRole = mapAuthorRole(item.authorDetails);
          const timestamp = item.snippet?.publishedAt || new Date().toISOString();

          state.messagesProcessed += 1;

          const evalRes = await processStreamChatMessage(profile, {
            authorName,
            authorRole,
            message: text,
          });

          if (chatPoints > 0) {
            await awardLoyaltyPoints(
              state.streamProfileId,
              authorName,
              chatPoints,
              Boolean(item.authorDetails?.isChatSponsor)
            );
          }

          if (evalRes.moderation.blocked) {
            // Nightbot OAuth2 mode: delete violating message + optional temporary timeout (throttled)
            if (oauthAccessToken && canPerformWriteAction(state)) {
              const delRes = await deleteYouTubeLiveChatMessage(oauthAccessToken, item.id);
              handleWriteResult(state, 'delete_message', delRes);

              if (
                delRes.ok &&
                item.authorDetails?.channelId &&
                authorRole === 'everyone' &&
                !state.writeQuotaBlocked
              ) {
                const banRes = await timeoutYouTubeLiveChatUser(
                  oauthAccessToken,
                  state.liveChatId,
                  item.authorDetails.channelId,
                  60
                );
                handleWriteResult(state, 'timeout_user', banRes);
              }
            }

            // Always surface moderation notice to OBS Chat Overlay
            publishOverlayEvent(state.streamProfileId, {
              kind: 'chat_message',
              chat: {
                id: `mod_${item.id}`,
                platform: 'youtube',
                authorName: 'ASSISTEN PLENGER',
                authorRole: 'bot',
                message: `[Moderasi] Pesan ${authorName} terdeteksi melanggar filter (${evalRes.moderation.rule}).`,
                isBot: true,
                timestamp: new Date().toISOString(),
              },
            });
            continue;
          }

          // Broadcast clean live chat message to OBS Chat Overlay
          publishOverlayEvent(state.streamProfileId, {
            kind: 'chat_message',
            chat: {
              id: item.id,
              platform: 'youtube',
              authorName,
              authorRole,
              message: text,
              isBot: false,
              timestamp,
            },
          });

          trackEmoteCombo(state, text);

          // Forward Stream Command reply & Stream Timers to YouTube Live Chat (OAuth2 Nightbot) + OBS Overlay
          if (evalRes.commandReply) {
            if (oauthAccessToken && canPerformWriteAction(state)) {
              const postRes = await postYouTubeLiveChatMessage(
                oauthAccessToken,
                state.liveChatId,
                evalRes.commandReply
              );
              handleWriteResult(state, 'post_command_reply', postRes);
            }
            publishOverlayEvent(state.streamProfileId, {
              kind: 'chat_message',
              chat: {
                id: `cmd_${item.id}`,
                platform: 'youtube',
                authorName: 'ASSISTEN PLENGER',
                authorRole: 'bot',
                message: evalRes.commandReply,
                isBot: true,
                timestamp: new Date().toISOString(),
              },
            });
          }

          for (const timer of evalRes.triggeredTimers) {
            if (oauthAccessToken && canPerformWriteAction(state)) {
              const postRes = await postYouTubeLiveChatMessage(
                oauthAccessToken,
                state.liveChatId,
                timer.message
              );
              handleWriteResult(state, 'post_timer', postRes);
            }
            publishOverlayEvent(state.streamProfileId, {
              kind: 'chat_message',
              chat: {
                id: `timer_${timer.timerId}_${Date.now()}`,
                platform: 'youtube',
                authorName: 'ASSISTEN PLENGER',
                authorRole: 'bot',
                message: timer.message,
                isBot: true,
                timestamp: new Date().toISOString(),
              },
            });
          }
        }
      }
    }

    state.isFirstPoll = false;
    scheduleNextPoll(state, nextInterval);
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : 'Network error saat polling YouTube Live Chat.';
    scheduleNextPoll(state, Math.max(state.pollingIntervalMs * 2, 15_000));
  }
}

function scheduleNextPoll(state: WorkerRuntimeState, delayMs: number): void {
  if (state.stopped) return;
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    void pollYouTubeLiveChatOnce(state);
  }, Math.max(MIN_POLL_INTERVAL_MS, delayMs));
}

function toPublicStatus(state: WorkerRuntimeState | undefined): YouTubeLiveWorkerStatus {
  const apiKeyConfigured = Boolean(env.YOUTUBE_API_KEY?.trim());
  if (!state) {
    return {
      status: 'disconnected',
      mode: 'read_only_api_key',
      apiKeyConfigured,
      oauthConnected: false,
      botTokenSource: 'none',
      writeActionsSent: 0,
      writeQuotaBlocked: false,
      discordAnnouncementStatus: null,
      discordAnnouncementsSent: 0,
      newSubscribersDetected: 0,
      subscriberQuotaBlocked: false,
      videoId: null,
      liveChatId: null,
      liveTitle: null,
      messagesProcessed: 0,
      alertsTriggered: 0,
      pollingIntervalMs: MIN_POLL_INTERVAL_MS,
      connectedAt: null,
      lastPolledAt: null,
      lastError: null,
    };
  }

  return {
    status: state.status,
    mode: state.oauthConnected && !state.writeQuotaBlocked ? 'oauth_nightbot' : 'read_only_api_key',
    apiKeyConfigured,
    oauthConnected: state.oauthConnected,
    botTokenSource: state.botTokenSource,
    writeActionsSent: state.writeActionsSent,
    writeQuotaBlocked: state.writeQuotaBlocked,
    discordAnnouncementStatus: state.discordAnnouncementStatus,
    discordAnnouncementsSent: state.discordAnnouncementsSent,
    newSubscribersDetected: state.newSubscribersDetected,
    subscriberQuotaBlocked: state.subscriberQuotaBlocked,
    videoId: state.videoId,
    liveChatId: state.liveChatId,
    liveTitle: state.liveTitle,
    messagesProcessed: state.messagesProcessed,
    alertsTriggered: state.alertsTriggered,
    pollingIntervalMs: state.pollingIntervalMs,
    connectedAt: state.connectedAtMs ? new Date(state.connectedAtMs).toISOString() : null,
    lastPolledAt: state.lastPolledAt,
    lastError: state.lastError,
  };
}

export async function getYouTubeLiveStatus(userId: number): Promise<YouTubeLiveWorkerStatus> {
  const profile = await getOrCreateStreamProfile(userId);
  return toPublicStatus(workersByProfile.get(profile.id));
}

export async function connectYouTubeLive(
  userId: number,
  rawVideoInput?: string | null
): Promise<YouTubeLiveWorkerStatus> {
  const apiKey = env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    throw new ServiceError(
      503,
      'YOUTUBE_API_KEY_MISSING',
      'YOUTUBE_API_KEY belum dikonfigurasi di backend/.env.'
    );
  }

  const profile = await getOrCreateStreamProfile(userId);
  let videoId = rawVideoInput ? extractYouTubeVideoId(rawVideoInput) : null;

  if (!videoId && profile.channelId) {
    videoId = await resolveLiveVideoIdFromChannelPage(profile.channelId);
  }

  if (!videoId) {
    throw new ServiceError(
      400,
      'INVALID_YOUTUBE_VIDEO',
      'Masukkan URL atau Video ID YouTube Live yang valid (11 karakter), atau pastikan Channel ID (UC...) pada Stream Profile sedang live publik.'
    );
  }

  // Only 1 quota unit (videos.list — NEVER search.list)
  const params = new URLSearchParams({
    part: 'liveStreamingDetails,snippet',
    id: videoId,
    key: apiKey,
  });

  const res = await fetch(`${YOUTUBE_API_BASE}/videos?${params.toString()}`, {
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => null)) as YouTubeVideosResponse | null;

  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      throw new ServiceError(429, 'YOUTUBE_QUOTA_EXCEEDED', 'Kuota harian YouTube Data API sedang habis.');
    }
    throw new ServiceError(502, 'YOUTUBE_API_ERROR', `Gagal mengambil detail video YouTube (HTTP ${res.status}).`);
  }

  const video = data?.items?.[0];
  if (!video) {
    throw new ServiceError(404, 'YOUTUBE_VIDEO_NOT_FOUND', 'Video YouTube tidak ditemukan atau bersifat Private.');
  }

  const liveChatId = video.liveStreamingDetails?.activeLiveChatId;
  if (!liveChatId) {
    throw new ServiceError(
      400,
      'YOUTUBE_LIVE_CHAT_INACTIVE',
      'Stream ini tidak sedang live publik atau Live Chat sedang dinonaktifkan.'
    );
  }

  // Stop any previous worker for this profile
  const prev = workersByProfile.get(profile.id);
  if (prev) {
    prev.stopped = true;
    if (prev.timer) clearTimeout(prev.timer);
    if (prev.subscriberPollTimer) clearTimeout(prev.subscriberPollTimer);
  }

  const liveTitle = video.snippet?.title ?? null;
  const channelTitle = video.snippet?.channelTitle ?? profile.channelHandle ?? null;
  const startedAt = video.liveStreamingDetails?.actualStartTime ?? null;

  const initialBotToken = await getValidYouTubeBotAccessToken(profile.id);

  const state: WorkerRuntimeState = {
    userId,
    streamProfileId: profile.id,
    status: 'connected',
    videoId,
    liveChatId,
    liveTitle,
    nextPageToken: null,
    pollingIntervalMs: MIN_POLL_INTERVAL_MS,
    messagesProcessed: 0,
    alertsTriggered: 0,
    oauthConnected: Boolean(initialBotToken.token),
    botTokenSource: initialBotToken.source,
    writeActionsSent: 0,
    writeQuotaBlocked: false,
    lastWriteActionAtMs: 0,
    discordAnnouncementStatus: null,
    discordAnnouncementsSent: 0,
    connectedAtMs: Date.now(),
    lastPolledAt: null,
    lastError: null,
    isFirstPoll: true,
    stopped: false,
    timer: null,
    subscriberPollTimer: null,
    subscriberBaselineInitialized: false,
    subscriberQuotaBlocked: false,
    newSubscribersDetected: 0,
    seenSubscriberIds: new Set<string>(),
    seenMessageIds: new Set<string>(),
    recentEmote: null,
  };

  workersByProfile.set(profile.id, state);
  await syncProfileLiveState(profile.id, true, liveTitle, startedAt);

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.youtube.connected',
    category: 'stream',
    metadata: { videoId, liveTitle },
  });

  // Fire-and-forget Discord live announcement (errors are isolated inside service)
  void dispatchYouTubeLiveDiscordAnnouncement({
    userId,
    streamProfileId: profile.id,
    videoId,
    liveTitle,
    channelTitle,
  })
    .then((annRes) => {
      state.discordAnnouncementStatus = annRes.status;
      state.discordAnnouncementsSent += annRes.sentCount;
    })
    .catch(() => {
      state.discordAnnouncementStatus = 'failed';
    });

  // Trigger first chat poll immediately & initialize subscriber baseline
  void pollYouTubeLiveChatOnce(state);
  void pollYouTubeSubscribersOnce(state);

  return toPublicStatus(state);
}

export async function disconnectYouTubeLive(userId: number): Promise<YouTubeLiveWorkerStatus> {
  const profile = await getOrCreateStreamProfile(userId);
  const existing = workersByProfile.get(profile.id);

  if (existing) {
    stopWorkerInternal(existing, 'disconnected', null);
  } else {
    await syncProfileLiveState(profile.id, false);
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.youtube.disconnected',
    category: 'stream',
    metadata: { videoId: existing?.videoId ?? null },
  });

  return toPublicStatus(existing);
}

export function stopAllYouTubeLiveWorkers(): void {
  for (const state of workersByProfile.values()) {
    state.stopped = true;
    state.status = 'disconnected';
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    if (state.subscriberPollTimer) {
      clearTimeout(state.subscriberPollTimer);
      state.subscriberPollTimer = null;
    }
  }
}
