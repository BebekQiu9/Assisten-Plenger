import crypto from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../database/pool.js';
import { acquireMySqlAdvisoryLock } from '../database/advisoryLock.js';
import { fetchRssFeedItems } from '../integrations/rssProvider.js';
import { fetchYouTubeItems } from '../integrations/youtubeProvider.js';
import { fetchTwitchLiveItems } from '../integrations/twitchProvider.js';
import type { NormalizedNotificationItem } from '../integrations/types.js';
import {
  buildCustomNotificationEmbed,
  customNotificationEmbedSchema,
  embedPayloadSchema,
  renderEmbedVariables,
  sendDiscordChannelMessage,
  type CustomNotificationEmbed,
  type EmbedPayload,
} from '../services/discordMessagingService.js';
import { recordActivityLog } from '../services/activityLogService.js';
import { ServiceError } from '../utils/errors.js';

type PollableProvider = 'rss' | 'youtube' | 'twitch';

interface ActiveSubscriptionRow extends RowDataPacket {
  id: number;
  server_id: number;
  discord_guild_id: string;
  server_name: string;
  integration_id: number;
  provider: PollableProvider;
  integration_name: string;
  integration_settings_json: unknown;
  destination_channel_id: string;
  event_type: string;
  template_json: unknown;
  filters_json: unknown;
  cooldown_seconds: number;
  last_checked_at: Date | null;
  last_sent_at: Date | null;
}

interface SubscriptionFilters {
  keywords?: string[];
  roleMentionId?: string;
  pollIntervalMinutes?: number;
  customEmbed?: CustomNotificationEmbed;
}

const POLLER_TICK_INTERVAL_MS = 60_000;
const MAX_DELIVERY_ATTEMPTS = 3;
const MAX_ITEMS_PER_REGULAR_CYCLE = 3;
const DB_ADVISORY_LOCK_NAME = 'assisten_plenger_notification_poller';

const PROVIDER_COLORS: Record<PollableProvider, string> = {
  rss: '#10b981',
  youtube: '#ef4444',
  twitch: '#9146ff',
};

let pollerInterval: NodeJS.Timeout | null = null;
let isPollRunning = false;
let stopRequested = false;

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

function defaultPollIntervalMinutes(provider: PollableProvider): number {
  return provider === 'twitch' ? 2 : 5;
}

function isDueForCheck(sub: ActiveSubscriptionRow, filters: SubscriptionFilters): boolean {
  if (!sub.last_checked_at) return true;
  const intervalMinutes = Math.max(
    1,
    Number(filters.pollIntervalMinutes) || defaultPollIntervalMinutes(sub.provider)
  );
  const elapsedMs = Date.now() - new Date(sub.last_checked_at).getTime();
  return elapsedMs >= intervalMinutes * 60_000;
}

function isInCooldown(sub: ActiveSubscriptionRow): boolean {
  const cooldown = Number(sub.cooldown_seconds) || 0;
  if (cooldown <= 0 || !sub.last_sent_at) return false;
  const elapsedSeconds = (Date.now() - new Date(sub.last_sent_at).getTime()) / 1000;
  return elapsedSeconds < cooldown;
}

function matchesKeywordFilter(item: NormalizedNotificationItem, keywords?: string[]): boolean {
  if (!keywords || keywords.length === 0) return true;
  const haystack = `${item.title} ${item.description} ${item.category ?? ''}`.toLowerCase();
  return keywords.some((kw) => kw.trim() && haystack.includes(kw.trim().toLowerCase()));
}

function buildEmbedForItem(
  sub: ActiveSubscriptionRow,
  item: NormalizedNotificationItem,
  customEmbed?: CustomNotificationEmbed
): EmbedPayload {
  const platformName =
    sub.provider === 'youtube' ? 'YouTube' : sub.provider === 'twitch' ? 'Twitch' : sub.provider.toUpperCase();
  const channelName = item.author || sub.integration_name;
  const variables: Record<string, string> = {
    title: item.title,
    description: item.description,
    url: item.url,
    author: channelName,
    channel: channelName,
    platform: platformName,
    source: sub.integration_name,
    thumbnail: item.thumbnailUrl ?? '',
    category: item.category ?? sub.provider.toUpperCase(),
    published_at: item.publishedAt,
    server_name: sub.server_name,
  };

  if (customEmbed && customEmbed.enabled !== false) {
    const parsedCustom = customNotificationEmbedSchema.safeParse(customEmbed);
    if (parsedCustom.success) {
      return buildCustomNotificationEmbed({
        customEmbed: parsedCustom.data,
        variables,
        defaultTitle: item.title,
        defaultDescription: item.description || `Update terbaru dari ${channelName} di ${platformName}.`,
        url: item.url,
        authorName: channelName,
        thumbnailUrl: item.thumbnailUrl ?? '',
        imageUrl: item.imageUrl ?? '',
        footerText: `ASSISTEN PLENGER • ${sub.provider.toUpperCase()}`,
      });
    }
  }

  if (sub.template_json) {
    const parsedRaw = parseJsonObject(sub.template_json);
    const validated = embedPayloadSchema.safeParse(parsedRaw);
    if (validated.success) {
      const rendered = renderEmbedVariables(validated.data, variables);
      return {
        ...rendered,
        url: rendered.url || item.url,
        thumbnailUrl: rendered.thumbnailUrl || item.thumbnailUrl || '',
        imageUrl: rendered.imageUrl || item.imageUrl || '',
      };
    }
  }

  return embedPayloadSchema.parse({
    title: item.title,
    description: item.description || `Update terbaru dari ${sub.integration_name}.`,
    url: item.url,
    color: PROVIDER_COLORS[sub.provider],
    authorName: item.author || sub.integration_name,
    thumbnailUrl: item.thumbnailUrl ?? '',
    imageUrl: item.imageUrl ?? '',
    footerText: `ASSISTEN PLENGER • ${sub.provider.toUpperCase()}`,
    timestamp: true,
    fields: item.category
      ? [{ name: 'Kategori', value: item.category, inline: true }]
      : [],
  });
}

function isPermanentDeliveryError(err: unknown): boolean {
  if (!(err instanceof ServiceError)) return false;
  return (
    err.statusCode === 400 ||
    err.statusCode === 403 ||
    err.statusCode === 404 ||
    err.code === 'BOT_UNAVAILABLE' ||
    err.code === 'DISCORD_MISSING_PERMISSION' ||
    err.code === 'CHANNEL_NOT_SENDABLE' ||
    err.code === 'CHANNEL_GUILD_MISMATCH'
  );
}

async function deliverWithBoundedRetry(
  eventId: number,
  sub: ActiveSubscriptionRow,
  roleMentionId: string | undefined,
  embed: EmbedPayload
): Promise<'sent' | 'failed'> {
  const [delivRes] = await dbPool.execute<ResultSetHeader>(
    `INSERT INTO notification_deliveries (event_id, destination_channel_id, status, attempts)
     VALUES (?, ?, 'pending', 0)`,
    [eventId, sub.destination_channel_id]
  );
  const deliveryId = delivRes.insertId;

  const content = roleMentionId ? `<@&${roleMentionId}>` : undefined;
  let lastErrorCode = 'DELIVERY_FAILED';

  for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt++) {
    if (stopRequested) break;

    try {
      await sendDiscordChannelMessage(sub.destination_channel_id, {
        content,
        embed,
        expectedGuildId: sub.discord_guild_id,
      });

      await dbPool.execute(
        `UPDATE notification_deliveries
         SET status = 'sent', attempts = ?, error_code = NULL, sent_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [attempt, deliveryId]
      );

      await dbPool.execute(
        'UPDATE notification_subscriptions SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?',
        [sub.id]
      );

      return 'sent';
    } catch (err) {
      lastErrorCode = (err instanceof ServiceError ? err.code : 'DELIVERY_FAILED').slice(0, 64);
      const permanent = isPermanentDeliveryError(err);
      const isFinalAttempt = permanent || attempt >= MAX_DELIVERY_ATTEMPTS;

      await dbPool.execute(
        `UPDATE notification_deliveries
         SET status = ?, attempts = ?, error_code = ?
         WHERE id = ?`,
        [isFinalAttempt ? 'failed' : 'retrying', attempt, lastErrorCode, deliveryId]
      );

      if (isFinalAttempt) {
        await recordActivityLog({
          serverId: Number(sub.server_id),
          action: 'notification.delivery_failed',
          category: 'notifications',
          metadata: {
            subscriptionId: Number(sub.id),
            provider: sub.provider,
            channelId: sub.destination_channel_id,
            errorCode: lastErrorCode,
            attempts: attempt,
          },
        });
        return 'failed';
      }

      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }

  return 'failed';
}

async function fetchProviderItems(
  provider: PollableProvider,
  sourceTarget: string
): Promise<NormalizedNotificationItem[]> {
  switch (provider) {
    case 'rss':
      return fetchRssFeedItems(sourceTarget);
    case 'youtube':
      return fetchYouTubeItems(sourceTarget);
    case 'twitch':
      return fetchTwitchLiveItems(sourceTarget);
  }
}

async function processSubscription(sub: ActiveSubscriptionRow): Promise<void> {
  const filters = parseJsonObject(sub.filters_json) as SubscriptionFilters;
  const integrationSettings = parseJsonObject(sub.integration_settings_json);
  const sourceTarget =
    typeof integrationSettings.sourceTarget === 'string' ? integrationSettings.sourceTarget.trim() : '';

  if (!sourceTarget) {
    return;
  }

  if (!isDueForCheck(sub, filters)) {
    return;
  }

  let items: NormalizedNotificationItem[];
  try {
    items = await fetchProviderItems(sub.provider, sourceTarget);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown error';
    console.warn(`[poller] Failed polling ${sub.provider} subscription #${sub.id}: ${errMsg}`);
    await dbPool.execute(
      'UPDATE notification_subscriptions SET last_checked_at = CURRENT_TIMESTAMP WHERE id = ?',
      [sub.id]
    );
    await recordActivityLog({
      serverId: Number(sub.server_id),
      action: 'notification.poll_failed',
      category: 'notifications',
      metadata: {
        subscriptionId: Number(sub.id),
        provider: sub.provider,
        error: errMsg.slice(0, 200),
      },
    });
    return;
  }

  await dbPool.execute(
    'UPDATE notification_subscriptions SET last_checked_at = CURRENT_TIMESTAMP WHERE id = ?',
    [sub.id]
  );

  if (items.length === 0) {
    return;
  }

  const isInitialPoll = !sub.last_checked_at && sub.provider !== 'twitch';

  // On initial RSS/YouTube sync, seed older items silently so we never flood the Discord channel
  if (isInitialPoll && items.length > 1) {
    const historicalItems = items.slice(1);
    for (const oldItem of historicalItems) {
      const fp = sha256Hex(`${sub.id}:${oldItem.providerEventId}`);
      await dbPool.execute(
        `INSERT IGNORE INTO notification_events (subscription_id, provider_event_id, fingerprint, payload_json, occurred_at)
         VALUES (?, ?, ?, ?, ?)`,
        [sub.id, oldItem.providerEventId, fp, JSON.stringify(oldItem.rawPayload), new Date(oldItem.publishedAt)]
      );
    }
    items = items.slice(0, 1);
  } else if (items.length > MAX_ITEMS_PER_REGULAR_CYCLE) {
    items = items.slice(0, MAX_ITEMS_PER_REGULAR_CYCLE);
  }

  // Deliver oldest-first among the new batch so chronological order is preserved in Discord
  const chronological = [...items].reverse();

  for (const item of chronological) {
    if (stopRequested) break;

    if (!matchesKeywordFilter(item, filters.keywords)) {
      continue;
    }

    if (isInCooldown(sub)) {
      continue;
    }

    const fingerprint = sha256Hex(`${sub.id}:${item.providerEventId}`);
    const [evRes] = await dbPool.execute<ResultSetHeader>(
      `INSERT IGNORE INTO notification_events (subscription_id, provider_event_id, fingerprint, payload_json, occurred_at)
       VALUES (?, ?, ?, ?, ?)`,
      [sub.id, item.providerEventId, fingerprint, JSON.stringify(item.rawPayload), new Date(item.publishedAt)]
    );

    if (evRes.affectedRows === 0) {
      // Duplicate event already processed
      continue;
    }

    const eventId = evRes.insertId;
    const embed = buildEmbedForItem(sub, item, filters.customEmbed);
    const status = await deliverWithBoundedRetry(eventId, sub, filters.roleMentionId, embed);

    if (status === 'sent') {
      sub.last_sent_at = new Date();
      await recordActivityLog({
        serverId: Number(sub.server_id),
        action: 'notification.sent',
        category: 'notifications',
        metadata: {
          subscriptionId: Number(sub.id),
          provider: sub.provider,
          providerEventId: item.providerEventId,
          channelId: sub.destination_channel_id,
        },
      });
    }
  }
}

export async function runNotificationPollCycle(): Promise<void> {
  if (isPollRunning || stopRequested) return;
  isPollRunning = true;

  const lock = await acquireMySqlAdvisoryLock(DB_ADVISORY_LOCK_NAME);
  if (!lock.acquired) {
    isPollRunning = false;
    return;
  }

  try {
    const [rows] = await dbPool.execute<ActiveSubscriptionRow[]>(
      `SELECT
         ns.id,
         ns.server_id,
         s.discord_guild_id,
         s.name AS server_name,
         ns.integration_id,
         i.provider,
         i.display_name AS integration_name,
         i.settings_json AS integration_settings_json,
         ns.destination_channel_id,
         ns.event_type,
         et.template_json,
         ns.filters_json,
         ns.cooldown_seconds,
         ns.last_checked_at,
         ns.last_sent_at
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       INNER JOIN servers s ON s.id = ns.server_id
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ns.enabled = 1
         AND i.status != 'inactive'
         AND i.provider IN ('rss', 'youtube', 'twitch')
       ORDER BY ns.last_checked_at ASC
       LIMIT 50`
    );

    for (const sub of rows) {
      if (stopRequested) break;
      await processSubscription(sub);
    }
  } catch (err) {
    console.error(
      `[poller] Notification poll cycle error: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
  } finally {
    await lock.release();
    isPollRunning = false;
  }
}

async function recoverStaleDeliveries(): Promise<void> {
  try {
    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE notification_deliveries
       SET status = 'failed', error_code = COALESCE(error_code, 'WORKER_RESTART_INTERRUPTED')
       WHERE status IN ('pending', 'retrying')
         AND created_at < DATE_SUB(NOW(), INTERVAL 5 MINUTE)`
    );
    if (result.affectedRows > 0) {
      console.warn(`[poller] Recovered ${result.affectedRows} stale interrupted delivery record(s).`);
    }
  } catch {
    // Non-fatal if DB is temporarily unreachable at boot
  }
}

export function startNotificationPoller(): void {
  if (pollerInterval) return;
  stopRequested = false;
  console.log(`[poller] Background notification poller started (tick: ${POLLER_TICK_INTERVAL_MS / 1000}s)`);

  const warmup = setTimeout(() => {
    void recoverStaleDeliveries().then(() => runNotificationPollCycle());
  }, 8_000);
  warmup.unref();

  pollerInterval = setInterval(() => {
    void runNotificationPollCycle();
  }, POLLER_TICK_INTERVAL_MS);
  pollerInterval.unref();
}

export function stopNotificationPoller(): void {
  stopRequested = true;
  if (pollerInterval) {
    clearInterval(pollerInterval);
    pollerInterval = null;
    console.log('[poller] Background notification poller stopped.');
  }
}

export function getNotificationPollerStatus() {
  return {
    running: Boolean(pollerInterval),
    cycleInProgress: isPollRunning,
  };
}
