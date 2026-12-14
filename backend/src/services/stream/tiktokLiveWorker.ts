import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { dbPool } from '../../database/pool.js';
import { recordActivityLog } from '../activityLogService.js';
import { getOrCreateStreamProfile } from './streamProfileService.js';
import { ingestLiveAlertEvent } from './streamAlertsWidgetsService.js';
import { publishOverlayEvent } from './overlayEventBus.js';
import { processStreamChatMessage } from '../../workers/stream/streamChatEngine.js';
import { decryptOAuthSecret, encryptOAuthSecret } from './youtubeOAuthService.js';

export type TikTokConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'room_offline'
  | 'disconnected'
  | 'error';

export type TikTokBotSenderStatus =
  | 'ready'
  | 'unconfigured'
  | 'session_expired'
  | 'rate_limited';

export type OverlayPlatformMode = 'all' | 'youtube' | 'tiktok';

export interface TikTokLiveConfigDto {
  tiktokEnabled: boolean;
  tiktokUsername: string;
  tiktokBotEnabled: boolean;
  hasBotSession: boolean;
  overlayPlatformMode: OverlayPlatformMode;
}

export interface TikTokLiveStatusDto extends TikTokLiveConfigDto {
  status: TikTokConnectionStatus;
  botStatus: TikTokBotSenderStatus;
  roomId: string | null;
  messagesProcessed: number;
  giftsProcessed: number;
  botMessagesSent: number;
  connectedAt: string | null;
  lastError: string | null;
}

export const updateTikTokConfigSchema = z.object({
  tiktokEnabled: z.boolean().optional(),
  tiktokUsername: z.string().trim().max(80).optional(),
  tiktokBotEnabled: z.boolean().optional(),
  botSessionId: z.string().trim().max(2048).optional(),
  clearBotSession: z.boolean().optional(),
  overlayPlatformMode: z.enum(['all', 'youtube', 'tiktok']).optional(),
});

const BACKOFF_DELAYS_MS = [5_000, 15_000, 30_000, 60_000];
const DEFAULT_MIN_SEND_GAP_MS = 3_000;
const DEFAULT_COMMAND_COOLDOWN_MS = 15_000;
const DEFAULT_MIN_TIMER_INTERVAL_MS = 180_000;
const MAX_OUTBOUND_QUEUE_SIZE = 20;

export function normalizeTikTokUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 64);
}

export function encryptTikTokBotSession(plainSession: string): string {
  return encryptOAuthSecret(plainSession.trim());
}

export function decryptTikTokBotSession(ciphertext: string): string | null {
  return decryptOAuthSecret(ciphertext);
}

export interface NormalizedTikTokChat {
  id: string;
  platform: 'tiktok';
  authorName: string;
  authorRole: 'everyone' | 'member' | 'vip' | 'moderator' | 'broadcaster' | 'bot';
  message: string;
  timestamp: string;
}

export interface NormalizedTikTokGift {
  senderName: string;
  giftName: string;
  repeatCount: number;
  diamondCount: number;
  amountDisplay: string;
  message: string;
}

export function normalizeTikTokChatEvent(raw: Record<string, unknown>): NormalizedTikTokChat | null {
  const comment = typeof raw.comment === 'string' ? raw.comment.trim() : '';
  if (!comment) return null;

  const userObj = (raw.user && typeof raw.user === 'object' ? raw.user : {}) as Record<string, unknown>;
  const nickname =
    (typeof raw.nickname === 'string' && raw.nickname.trim()) ||
    (typeof userObj.nickname === 'string' && userObj.nickname.trim()) ||
    (typeof raw.uniqueId === 'string' && raw.uniqueId.trim()) ||
    (typeof userObj.uniqueId === 'string' && userObj.uniqueId.trim()) ||
    'TikTokViewer';

  const isMod = Boolean(raw.isModerator || userObj.isModerator);
  const isSub = Boolean(raw.isSubscriber || userObj.isSubscriber);
  const isTopGifter = Number(raw.topGifterRank ?? 0) > 0;

  let authorRole: NormalizedTikTokChat['authorRole'] = 'everyone';
  if (isMod) authorRole = 'moderator';
  else if (isSub) authorRole = 'member';
  else if (isTopGifter) authorRole = 'vip';

  const msgId =
    typeof raw.msgId === 'string' && raw.msgId
      ? raw.msgId
      : `tt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id: msgId,
    platform: 'tiktok',
    authorName: nickname.slice(0, 80),
    authorRole,
    message: comment.slice(0, 500),
    timestamp: new Date().toISOString(),
  };
}

export function normalizeTikTokGiftEvent(raw: Record<string, unknown>): NormalizedTikTokGift | null {
  const giftName =
    (typeof raw.giftName === 'string' && raw.giftName.trim()) ||
    (raw.extendedGiftInfo &&
    typeof (raw.extendedGiftInfo as { name?: unknown }).name === 'string'
      ? String((raw.extendedGiftInfo as { name: string }).name).trim()
      : 'Gift');

  const repeatCount = Math.max(1, Number(raw.repeatCount ?? 1) || 1);
  const diamondPerUnit = Math.max(0, Number(raw.diamondCount ?? 0) || 0);
  const totalDiamonds = diamondPerUnit * repeatCount;

  const userObj = (raw.user && typeof raw.user === 'object' ? raw.user : {}) as Record<string, unknown>;
  const senderName =
    (typeof raw.nickname === 'string' && raw.nickname.trim()) ||
    (typeof userObj.nickname === 'string' && userObj.nickname.trim()) ||
    (typeof raw.uniqueId === 'string' && raw.uniqueId.trim()) ||
    'TikTokGifter';

  const amountDisplay =
    totalDiamonds > 0
      ? `${repeatCount}x ${giftName} (${totalDiamonds} 💎)`
      : `${repeatCount}x ${giftName}`;

  return {
    senderName: senderName.slice(0, 80),
    giftName: giftName.slice(0, 80),
    repeatCount,
    diamondCount: totalDiamonds,
    amountDisplay: amountDisplay.slice(0, 64),
    message: `Mengirim ${amountDisplay} di TikTok Live!`,
  };
}

export interface QueuedOutboundMessage {
  text: string;
  kind: 'command' | 'timer';
  commandKey?: string;
}

/**
 * Safe FIFO outbound queue with rate-limit gap, per-command cooldown,
 * timer activity guard, and auto-pause on session_expired / rate_limited.
 */
export class TikTokOutboundQueue {
  private queue: QueuedOutboundMessage[] = [];
  private lastSentAtMs = 0;
  private lastTimerSentAtMs = 0;
  private chatsSinceLastTimer = 0;
  private commandCooldowns = new Map<string, number>();
  public pausedReason: 'session_expired' | 'rate_limited' | null = null;

  constructor(
    private readonly minGapMs = DEFAULT_MIN_SEND_GAP_MS,
    private readonly commandCooldownMs = DEFAULT_COMMAND_COOLDOWN_MS,
    private readonly minTimerIntervalMs = DEFAULT_MIN_TIMER_INTERVAL_MS
  ) {}

  recordIncomingChat(): void {
    this.chatsSinceLastTimer += 1;
  }

  enqueue(item: QueuedOutboundMessage, nowMs = Date.now()): boolean {
    if (this.pausedReason) return false;
    const text = item.text.trim().slice(0, 150);
    if (!text) return false;

    if (item.kind === 'command' && item.commandKey) {
      const lastCmd = this.commandCooldowns.get(item.commandKey) ?? 0;
      if (nowMs - lastCmd < this.commandCooldownMs) {
        return false;
      }
      this.commandCooldowns.set(item.commandKey, nowMs);
    }

    if (item.kind === 'timer') {
      if (nowMs - this.lastTimerSentAtMs < this.minTimerIntervalMs) {
        return false;
      }
      if (this.chatsSinceLastTimer < 2) {
        return false;
      }
      this.lastTimerSentAtMs = nowMs;
      this.chatsSinceLastTimer = 0;
    }

    if (this.queue.length >= MAX_OUTBOUND_QUEUE_SIZE) {
      return false;
    }

    this.queue.push({ ...item, text });
    return true;
  }

  dequeueReady(nowMs = Date.now()): QueuedOutboundMessage | null {
    if (this.pausedReason || this.queue.length === 0) return null;
    if (nowMs - this.lastSentAtMs < this.minGapMs) return null;
    this.lastSentAtMs = nowMs;
    return this.queue.shift() ?? null;
  }

  size(): number {
    return this.queue.length;
  }

  pause(reason: 'session_expired' | 'rate_limited'): void {
    this.pausedReason = reason;
    this.queue = [];
  }

  resume(): void {
    this.pausedReason = null;
  }
}

interface TikTokRuntimeState {
  userId: number;
  streamProfileId: number;
  username: string;
  status: TikTokConnectionStatus;
  botStatus: TikTokBotSenderStatus;
  roomId: string | null;
  messagesProcessed: number;
  giftsProcessed: number;
  botMessagesSent: number;
  connectedAtMs: number | null;
  lastError: string | null;
  reconnectAttempt: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  drainTimer: ReturnType<typeof setInterval> | null;
  stopped: boolean;
  connection: { disconnect?: () => void } | null;
  seenFollowers: Set<string>;
  outboundQueue: TikTokOutboundQueue;
}

const tiktokWorkersByProfile = new Map<number, TikTokRuntimeState>();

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

async function readTikTokConfigFromDb(streamProfileId: number): Promise<TikTokLiveConfigDto> {
  const [widgetRows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT settings_json FROM stream_widget_configs
     WHERE stream_profile_id = ? AND widget_type = 'chat_overlay'
     LIMIT 1`,
    [streamProfileId]
  );
  const rawSettings = widgetRows[0] ? safeParseJson(widgetRows[0].settings_json) : {};
  const tt =
    rawSettings.tiktokConfig && typeof rawSettings.tiktokConfig === 'object'
      ? (rawSettings.tiktokConfig as Record<string, unknown>)
      : {};

  let hasBotSession = false;
  try {
    const [connRows] = await dbPool.execute<RowDataPacket[]>(
      `SELECT id FROM stream_platform_connections
       WHERE stream_profile_id = ? AND platform = 'tiktok' AND access_token_encrypted <> ''
       LIMIT 1`,
      [streamProfileId]
    );
    hasBotSession = Boolean(connRows[0]);
  } catch {
    hasBotSession = false;
  }

  const mode =
    tt.overlayPlatformMode === 'youtube' || tt.overlayPlatformMode === 'tiktok'
      ? tt.overlayPlatformMode
      : 'all';

  return {
    tiktokEnabled: Boolean(tt.tiktokEnabled),
    tiktokUsername: typeof tt.tiktokUsername === 'string' ? tt.tiktokUsername : '',
    tiktokBotEnabled: Boolean(tt.tiktokBotEnabled),
    hasBotSession,
    overlayPlatformMode: mode,
  };
}

async function getDecryptedTikTokBotSession(streamProfileId: number): Promise<string | null> {
  try {
    const [rows] = await dbPool.execute<RowDataPacket[]>(
      `SELECT access_token_encrypted FROM stream_platform_connections
       WHERE stream_profile_id = ? AND platform = 'tiktok'
       LIMIT 1`,
      [streamProfileId]
    );
    if (!rows[0] || typeof rows[0].access_token_encrypted !== 'string') return null;
    return decryptTikTokBotSession(rows[0].access_token_encrypted);
  } catch {
    return null;
  }
}

async function sendTikTokChatMessage(
  roomId: string,
  sessionCookie: string,
  content: string
): Promise<{ ok: boolean; status: number; sessionExpired?: boolean; rateLimited?: boolean }> {
  const cookieHeader = sessionCookie.includes('sessionid=')
    ? sessionCookie
    : `sessionid=${sessionCookie}`;

  try {
    const body = new URLSearchParams({
      room_id: roomId,
      content: content.slice(0, 150),
    });

    const res = await fetch('https://webcast.tiktok.com/webcast/room/chat/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookieHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, sessionExpired: true };
    }
    if (res.status === 429) {
      return { ok: false, status: res.status, rateLimited: true };
    }

    const data = (await res.json().catch(() => null)) as { status_code?: number } | null;
    if (data && typeof data.status_code === 'number' && data.status_code !== 0) {
      if (data.status_code === 20003 || data.status_code === 401) {
        return { ok: false, status: res.status, sessionExpired: true };
      }
      if (data.status_code === 20014 || data.status_code === 429) {
        return { ok: false, status: res.status, rateLimited: true };
      }
      return { ok: false, status: res.status };
    }

    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function stopTikTokWorkerInternal(
  state: TikTokRuntimeState,
  nextStatus: TikTokConnectionStatus,
  errorMessage: string | null
): void {
  state.stopped = true;
  state.status = nextStatus;
  state.lastError = errorMessage;
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  if (state.drainTimer) {
    clearInterval(state.drainTimer);
    state.drainTimer = null;
  }
  try {
    state.connection?.disconnect?.();
  } catch {
    // ignore disconnect error
  }
  state.connection = null;
}

function scheduleReconnect(state: TikTokRuntimeState): void {
  if (state.stopped) return;
  const idx = Math.min(state.reconnectAttempt, BACKOFF_DELAYS_MS.length - 1);
  const delay = BACKOFF_DELAYS_MS[idx];
  state.reconnectAttempt += 1;

  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  state.reconnectTimer = setTimeout(() => {
    if (!state.stopped) {
      void startTikTokConnection(state);
    }
  }, delay);
}

async function drainOutboundQueueTick(state: TikTokRuntimeState): Promise<void> {
  if (state.stopped || state.status !== 'connected' || !state.roomId) return;
  const item = state.outboundQueue.dequeueReady();
  if (!item) return;

  const cfg = await readTikTokConfigFromDb(state.streamProfileId);
  if (!cfg.tiktokBotEnabled || !cfg.hasBotSession) return;

  const session = await getDecryptedTikTokBotSession(state.streamProfileId);
  if (!session) {
    state.botStatus = 'unconfigured';
    return;
  }

  const res = await sendTikTokChatMessage(state.roomId, session, item.text);
  if (res.ok) {
    state.botMessagesSent += 1;
    state.botStatus = 'ready';
    return;
  }

  if (res.sessionExpired) {
    state.botStatus = 'session_expired';
    state.outboundQueue.pause('session_expired');
    await recordActivityLog({
      actorUserId: state.userId,
      action: 'stream.tiktok.bot_session_expired',
      category: 'stream',
      metadata: { username: state.username },
    });
  } else if (res.rateLimited) {
    state.botStatus = 'rate_limited';
    state.outboundQueue.pause('rate_limited');
    setTimeout(() => {
      if (!state.stopped && state.outboundQueue.pausedReason === 'rate_limited') {
        state.outboundQueue.resume();
        state.botStatus = 'ready';
      }
    }, 5 * 60_000);
  }
}

async function startTikTokConnection(state: TikTokRuntimeState): Promise<void> {
  if (state.stopped || !state.username) return;
  state.status = 'connecting';
  state.lastError = null;

  try {
    const mod = (await import('tiktok-live-connector')) as Record<string, unknown>;
    const ConnectorCtor = (mod.WebcastPushConnection || mod.TikTokLiveConnection) as
      | (new (uniqueId: string, opts?: Record<string, unknown>) => {
          connect: () => Promise<{ roomId?: string }>;
          disconnect: () => void;
          on: (event: string, listener: (data: Record<string, unknown>) => void) => void;
        })
      | undefined;

    if (!ConnectorCtor) {
      state.status = 'error';
      state.lastError = 'Library tiktok-live-connector tidak tersedia.';
      return;
    }

    const conn = new ConnectorCtor(state.username, {
      processInitialData: false,
      enableExtendedGiftInfo: true,
    });
    state.connection = conn;

    conn.on('chat', (raw) => {
      if (state.stopped) return;
      void (async () => {
        try {
          const normalized = normalizeTikTokChatEvent(raw);
          if (!normalized) return;
          state.messagesProcessed += 1;
          state.outboundQueue.recordIncomingChat();

          publishOverlayEvent(state.streamProfileId, {
            kind: 'chat_message',
            chat: normalized,
          });

          const profile = await getOrCreateStreamProfile(state.userId);
          const engineRes = await processStreamChatMessage(profile, {
            authorName: normalized.authorName,
            authorRole: normalized.authorRole === 'bot' ? 'everyone' : normalized.authorRole,
            message: normalized.message,
          });

          if (engineRes.commandReply) {
            const cmdKey = normalized.message.split(/\s+/)[0]?.toLowerCase() || 'cmd';
            state.outboundQueue.enqueue({
              kind: 'command',
              commandKey: cmdKey,
              text: engineRes.commandReply,
            });
          }

          for (const timerItem of engineRes.triggeredTimers) {
            state.outboundQueue.enqueue({
              kind: 'timer',
              text: timerItem.message,
            });
          }
        } catch {
          // isolate chat handler errors
        }
      })();
    });

    conn.on('gift', (raw) => {
      if (state.stopped) return;
      // Avoid duplicate alerts during gift streak; fire on streak end or non-streakable gifts
      if (raw.giftType === 1 && !raw.repeatEnd) return;
      void (async () => {
        try {
          const gift = normalizeTikTokGiftEvent(raw);
          if (!gift) return;
          state.giftsProcessed += 1;
          await ingestLiveAlertEvent(state.streamProfileId, {
            eventType: 'tip',
            actorName: gift.senderName,
            amountDisplay: gift.amountDisplay,
            message: gift.message,
          });
        } catch {
          // isolate gift handler errors
        }
      })();
    });

    conn.on('follow', (raw) => {
      if (state.stopped) return;
      void (async () => {
        try {
          const name =
            (typeof raw.nickname === 'string' && raw.nickname.trim()) ||
            (typeof raw.uniqueId === 'string' && raw.uniqueId.trim()) ||
            'TikTokFollower';
          if (state.seenFollowers.has(name)) return;
          state.seenFollowers.add(name);
          await ingestLiveAlertEvent(state.streamProfileId, {
            eventType: 'follow',
            actorName: name,
            amountDisplay: null,
            message: 'Baru saja follow di TikTok Live!',
          });
        } catch {
          // ignore
        }
      })();
    });

    conn.on('streamEnd', () => {
      if (state.stopped) return;
      state.status = 'room_offline';
      state.roomId = null;
      scheduleReconnect(state);
    });

    conn.on('disconnected', () => {
      if (state.stopped) return;
      state.status = 'room_offline';
      scheduleReconnect(state);
    });

    conn.on('error', () => {
      // swallow connector internal error events to prevent uncaughtException crash
    });

    const roomInfo = await conn.connect();
    if (state.stopped) {
      conn.disconnect();
      return;
    }

    state.status = 'connected';
    state.roomId = roomInfo?.roomId ? String(roomInfo.roomId) : null;
    state.connectedAtMs = Date.now();
    state.reconnectAttempt = 0;
    state.lastError = null;
  } catch (err) {
    if (state.stopped) return;
    const msg = err instanceof Error ? err.message : 'Gagal terhubung ke room TikTok Live.';
    const isOffline = /offline|not live|room_id|live has ended/i.test(msg);
    state.status = isOffline ? 'room_offline' : 'error';
    state.lastError = isOffline
      ? `Room @${state.username} sedang tidak live. Auto-reconnect aktif...`
      : msg.slice(0, 200);
    scheduleReconnect(state);
  }
}

export async function getTikTokLiveStatus(userId: number): Promise<TikTokLiveStatusDto> {
  const profile = await getOrCreateStreamProfile(userId);
  const cfg = await readTikTokConfigFromDb(profile.id);
  const worker = tiktokWorkersByProfile.get(profile.id);

  const botStatus: TikTokBotSenderStatus = !cfg.hasBotSession
    ? 'unconfigured'
    : worker?.botStatus ?? 'ready';

  return {
    ...cfg,
    status: worker?.status ?? 'disconnected',
    botStatus,
    roomId: worker?.roomId ?? null,
    messagesProcessed: worker?.messagesProcessed ?? 0,
    giftsProcessed: worker?.giftsProcessed ?? 0,
    botMessagesSent: worker?.botMessagesSent ?? 0,
    connectedAt: worker?.connectedAtMs ? new Date(worker.connectedAtMs).toISOString() : null,
    lastError: worker?.lastError ?? null,
  };
}

export async function connectTikTokLive(userId: number): Promise<TikTokLiveStatusDto> {
  const profile = await getOrCreateStreamProfile(userId);
  const cfg = await readTikTokConfigFromDb(profile.id);
  const username = normalizeTikTokUsername(cfg.tiktokUsername);

  if (!username) {
    return getTikTokLiveStatus(userId);
  }

  const prev = tiktokWorkersByProfile.get(profile.id);
  if (prev) {
    stopTikTokWorkerInternal(prev, 'disconnected', null);
  }

  const state: TikTokRuntimeState = {
    userId,
    streamProfileId: profile.id,
    username,
    status: 'connecting',
    botStatus: cfg.hasBotSession ? 'ready' : 'unconfigured',
    roomId: null,
    messagesProcessed: 0,
    giftsProcessed: 0,
    botMessagesSent: 0,
    connectedAtMs: null,
    lastError: null,
    reconnectAttempt: 0,
    reconnectTimer: null,
    drainTimer: null,
    stopped: false,
    connection: null,
    seenFollowers: new Set<string>(),
    outboundQueue: new TikTokOutboundQueue(),
  };

  state.drainTimer = setInterval(() => {
    void drainOutboundQueueTick(state);
  }, 1_000);

  tiktokWorkersByProfile.set(profile.id, state);
  void startTikTokConnection(state);

  return getTikTokLiveStatus(userId);
}

export async function disconnectTikTokLive(userId: number): Promise<TikTokLiveStatusDto> {
  const profile = await getOrCreateStreamProfile(userId);
  const existing = tiktokWorkersByProfile.get(profile.id);
  if (existing) {
    stopTikTokWorkerInternal(existing, 'disconnected', null);
  }
  return getTikTokLiveStatus(userId);
}

export async function updateTikTokLiveConfig(
  userId: number,
  input: z.infer<typeof updateTikTokConfigSchema>
): Promise<TikTokLiveStatusDto> {
  const profile = await getOrCreateStreamProfile(userId);
  const current = await readTikTokConfigFromDb(profile.id);

  const nextUsername =
    input.tiktokUsername !== undefined
      ? normalizeTikTokUsername(input.tiktokUsername)
      : current.tiktokUsername;
  const nextEnabled =
    input.tiktokEnabled !== undefined ? input.tiktokEnabled : current.tiktokEnabled;
  const nextBotEnabled =
    input.tiktokBotEnabled !== undefined ? input.tiktokBotEnabled : current.tiktokBotEnabled;
  const nextMode = input.overlayPlatformMode ?? current.overlayPlatformMode;

  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT enabled, settings_json FROM stream_widget_configs
     WHERE stream_profile_id = ? AND widget_type = 'chat_overlay'
     LIMIT 1`,
    [profile.id]
  );
  const existingEnabled = rows[0] ? Boolean(rows[0].enabled) : true;
  const existingSettings = rows[0] ? safeParseJson(rows[0].settings_json) : {};

  const nextSettings = {
    ...existingSettings,
    tiktokConfig: {
      tiktokEnabled: nextEnabled,
      tiktokUsername: nextUsername,
      tiktokBotEnabled: nextBotEnabled,
      overlayPlatformMode: nextMode,
    },
  };

  await dbPool.execute(
    `INSERT INTO stream_widget_configs (stream_profile_id, widget_type, enabled, settings_json)
     VALUES (?, 'chat_overlay', ?, ?)
     ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)`,
    [profile.id, existingEnabled ? 1 : 0, JSON.stringify(nextSettings)]
  );

  // Encrypted TikTok Bot Session management (NEVER logged, NEVER returned to frontend)
  if (input.clearBotSession) {
    await dbPool.execute(
      `DELETE FROM stream_platform_connections WHERE stream_profile_id = ? AND platform = 'tiktok'`,
      [profile.id]
    );
  } else if (input.botSessionId && input.botSessionId.trim().length > 0) {
    const encrypted = encryptTikTokBotSession(input.botSessionId.trim());
    await dbPool.execute(
      `INSERT INTO stream_platform_connections (
         stream_profile_id, platform, access_token_encrypted, external_channel_title, scopes
       )
       VALUES (?, 'tiktok', ?, ?, 'tiktok_live_chat')
       ON DUPLICATE KEY UPDATE
         access_token_encrypted = VALUES(access_token_encrypted),
         external_channel_title = VALUES(external_channel_title)`,
      [profile.id, encrypted, nextUsername || 'TikTok Bot']
    );
    const activeWorker = tiktokWorkersByProfile.get(profile.id);
    if (activeWorker) {
      activeWorker.outboundQueue.resume();
      activeWorker.botStatus = 'ready';
    }
  }

  await recordActivityLog({
    actorUserId: userId,
    action: 'stream.tiktok_config.updated',
    category: 'stream',
    metadata: {
      tiktokEnabled: nextEnabled,
      tiktokUsername: nextUsername,
      tiktokBotEnabled: nextBotEnabled,
      overlayPlatformMode: nextMode,
    },
  });

  if (nextEnabled && nextUsername) {
    return connectTikTokLive(userId);
  }
  return disconnectTikTokLive(userId);
}

export function stopAllTikTokLiveWorkers(): void {
  for (const state of tiktokWorkersByProfile.values()) {
    stopTikTokWorkerInternal(state, 'disconnected', null);
  }
}
