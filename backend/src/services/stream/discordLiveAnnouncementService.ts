import crypto from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import {
  buildCustomNotificationEmbed,
  customNotificationEmbedSchema,
  embedPayloadSchema,
  renderEmbedVariables,
  sendDiscordChannelMessage,
  type CustomNotificationEmbed,
  type EmbedPayload,
} from '../discordMessagingService.js';
import { recordActivityLog } from '../activityLogService.js';
import { getServerSettings, isServerModuleEnabled } from '../discordModuleService.js';

export interface YouTubeLiveAnnouncementInput {
  userId: number;
  streamProfileId: number;
  videoId: string;
  liveTitle: string | null;
  channelTitle: string | null;
}

export interface YouTubeLiveAnnouncementResult {
  status: 'sent' | 'skipped_duplicate' | 'no_channel_configured' | 'failed';
  sentCount: number;
  failedCount: number;
  skippedCount: number;
}

interface LiveSubRow extends RowDataPacket {
  subscription_id: number;
  server_id: number;
  discord_guild_id: string;
  server_name: string;
  integration_name: string;
  destination_channel_id: string;
  filters_json: unknown;
  template_json: unknown;
}

interface FallbackChannelRow extends RowDataPacket {
  server_id: number;
  discord_guild_id: string;
  server_name: string;
  updates_channel_id: string;
}

const MAX_ANNOUNCED_CACHE = 500;
const announcedSessionKeys = new Set<string>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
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

function markSessionAnnounced(key: string): void {
  if (announcedSessionKeys.size >= MAX_ANNOUNCED_CACHE) {
    const oldest = announcedSessionKeys.values().next().value;
    if (oldest) announcedSessionKeys.delete(oldest);
  }
  announcedSessionKeys.add(key);
}

export function buildYouTubeLiveAnnouncementEmbed(params: {
  videoId: string;
  liveTitle: string | null;
  channelTitle: string | null;
  serverName: string;
  templateJson?: unknown;
  customEmbed?: CustomNotificationEmbed | unknown;
}): EmbedPayload {
  const streamUrl = `https://www.youtube.com/watch?v=${params.videoId}`;
  const title = (params.liveTitle || 'YouTube Live Stream Dimulai!').slice(0, 250);
  const author = (params.channelTitle || 'YouTube Channel').slice(0, 120);
  const thumbnail = `https://i.ytimg.com/vi/${params.videoId}/hqdefault.jpg`;

  const variables: Record<string, string> = {
    title,
    description: `${author} sedang LIVE sekarang di YouTube! Klik link untuk langsung menonton.`,
    url: streamUrl,
    author,
    channel: author,
    platform: 'YouTube',
    source: 'YouTube Live',
    thumbnail,
    category: 'YouTube Live',
    published_at: new Date().toISOString(),
    server_name: params.serverName,
  };

  if (params.customEmbed && typeof params.customEmbed === 'object') {
    const parsedCustom = customNotificationEmbedSchema.safeParse(params.customEmbed);
    if (parsedCustom.success && parsedCustom.data.enabled !== false) {
      return buildCustomNotificationEmbed({
        customEmbed: parsedCustom.data,
        variables,
        defaultTitle: `🔴 LIVE: ${title}`,
        defaultDescription: `**${author}** sedang live di **YouTube**!\n\nTonton sekarang: ${streamUrl}`,
        url: streamUrl,
        authorName: `${author} • YouTube Live`,
        imageUrl: thumbnail,
        footerText: 'ASSISTEN PLENGER • YouTube Live Announcement',
      });
    }
  }

  if (params.templateJson) {
    const raw = parseJsonObject(params.templateJson);
    const parsed = embedPayloadSchema.safeParse(raw);
    if (parsed.success) {
      return renderEmbedVariables(parsed.data, variables);
    }
  }

  return embedPayloadSchema.parse({
    title: `🔴 LIVE SEKARANG: ${title}`.slice(0, 256),
    description: `**${author}** sedang live di **YouTube**!\n\nTonton langsung di sini:\n${streamUrl}`,
    url: streamUrl,
    color: '#ef4444',
    authorName: `${author} · YouTube Live`,
    imageUrl: thumbnail,
    footerText: `ASSISTEN PLENGER · Live Announcement (${params.serverName})`,
    timestamp: true,
    fields: [
      { name: 'Platform', value: 'YouTube', inline: true },
      { name: 'Link Stream', value: `[Tonton Live](${streamUrl})`, inline: true },
    ],
  });
}

export async function dispatchYouTubeLiveDiscordAnnouncement(
  input: YouTubeLiveAnnouncementInput
): Promise<YouTubeLiveAnnouncementResult> {
  const sessionKey = `${input.streamProfileId}:${input.videoId}`;
  if (announcedSessionKeys.has(sessionKey)) {
    return { status: 'skipped_duplicate', sentCount: 0, failedCount: 0, skippedCount: 1 };
  }

  const streamUrl = `https://www.youtube.com/watch?v=${input.videoId}`;
  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  try {
    // Priority 1: Active `youtube.live_start` notification subscriptions on servers managed by this user
    const [subs] = await dbPool.execute<LiveSubRow[]>(
      `SELECT
         ns.id AS subscription_id,
         ns.server_id,
         s.discord_guild_id,
         s.name AS server_name,
         i.display_name AS integration_name,
         ns.destination_channel_id,
         ns.filters_json,
         et.template_json
       FROM notification_subscriptions ns
       INNER JOIN integrations i ON i.id = ns.integration_id
       INNER JOIN servers s ON s.id = ns.server_id
       INNER JOIN server_memberships sm ON sm.server_id = s.id AND sm.user_id = ?
       LEFT JOIN embed_templates et ON et.id = ns.template_id
       WHERE ns.enabled = 1
         AND i.provider = 'youtube'
         AND i.status = 'active'
         AND ns.event_type = 'youtube.live_start'
         AND sm.role IN ('owner', 'administrator', 'moderator', 'editor')`,
      [input.userId]
    );

    if (subs.length > 0) {
      for (const sub of subs) {
        try {
          const notifEnabled = await isServerModuleEnabled(Number(sub.server_id), 'notifications');
          if (!notifEnabled) {
            skippedCount += 1;
            continue;
          }

          const fingerprint = sha256Hex(`youtube_live:${sub.subscription_id}:${input.videoId}`);
          const [evtRes] = await dbPool.execute<ResultSetHeader>(
            `INSERT IGNORE INTO notification_events (
               subscription_id, provider_event_id, fingerprint, payload_json, occurred_at
             )
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
            [
              sub.subscription_id,
              input.videoId,
              fingerprint,
              JSON.stringify({
                videoId: input.videoId,
                title: input.liveTitle,
                channelTitle: input.channelTitle,
                url: streamUrl,
                source: 'youtube_live_worker',
              }),
            ]
          );

          if (evtRes.affectedRows === 0) {
            // Already announced for this subscription & videoId
            skippedCount += 1;
            continue;
          }

          const eventId = Number(evtRes.insertId);
          const filters = parseJsonObject(sub.filters_json);
          const settings = await getServerSettings(Number(sub.server_id));
          const roleMentionId =
            settings.allowRoleMentions && typeof filters.roleMentionId === 'string' && /^\d{17,20}$/.test(filters.roleMentionId)
              ? filters.roleMentionId
              : null;

          const embed = buildYouTubeLiveAnnouncementEmbed({
            videoId: input.videoId,
            liveTitle: input.liveTitle,
            channelTitle: input.channelTitle || sub.integration_name,
            serverName: sub.server_name,
            templateJson: sub.template_json,
            customEmbed: filters.customEmbed,
          });

          try {
            await sendDiscordChannelMessage(sub.destination_channel_id, {
              expectedGuildId: sub.discord_guild_id,
              content: roleMentionId ? `<@&${roleMentionId}> 🔴 **${input.channelTitle || sub.integration_name}** sedang LIVE di YouTube!` : undefined,
              embed,
            });

            await dbPool.execute(
              `INSERT INTO notification_deliveries (event_id, destination_channel_id, status, attempts, sent_at)
               VALUES (?, ?, 'sent', 1, CURRENT_TIMESTAMP)`,
              [eventId, sub.destination_channel_id]
            );
            await dbPool.execute(
              'UPDATE notification_subscriptions SET last_sent_at = CURRENT_TIMESTAMP, last_checked_at = CURRENT_TIMESTAMP WHERE id = ?',
              [sub.subscription_id]
            );
            sentCount += 1;
          } catch (sendErr) {
            const errCode = (sendErr as { code?: string })?.code || 'DISCORD_SEND_FAILED';
            await dbPool.execute(
              `INSERT INTO notification_deliveries (event_id, destination_channel_id, status, attempts, error_code)
               VALUES (?, ?, 'failed', 1, ?)`,
              [eventId, sub.destination_channel_id, String(errCode).slice(0, 64)]
            );
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }
    } else {
      // Priority 2 Fallback: Servers managed by user with `server_settings.updates_channel_id` configured
      const [fallbackServers] = await dbPool.execute<FallbackChannelRow[]>(
        `SELECT
           ss.server_id,
           s.discord_guild_id,
           s.name AS server_name,
           ss.updates_channel_id
         FROM server_settings ss
         INNER JOIN servers s ON s.id = ss.server_id
         INNER JOIN server_memberships sm ON sm.server_id = s.id AND sm.user_id = ?
         WHERE ss.updates_channel_id IS NOT NULL
           AND ss.updates_channel_id != ''
           AND sm.role IN ('owner', 'administrator', 'moderator', 'editor')`,
        [input.userId]
      );

      if (fallbackServers.length === 0) {
        return { status: 'no_channel_configured', sentCount: 0, failedCount: 0, skippedCount: 0 };
      }

      for (const srv of fallbackServers) {
        try {
          // DB-level dedup check across restarts
          const [alreadyRows] = await dbPool.execute<RowDataPacket[]>(
            `SELECT id FROM activity_logs
             WHERE server_id = ?
               AND action = 'stream.youtube.discord_announced'
               AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.videoId')) = ?
             LIMIT 1`,
            [srv.server_id, input.videoId]
          );
          if (alreadyRows.length > 0) {
            skippedCount += 1;
            continue;
          }

          const embed = buildYouTubeLiveAnnouncementEmbed({
            videoId: input.videoId,
            liveTitle: input.liveTitle,
            channelTitle: input.channelTitle,
            serverName: srv.server_name,
          });

          await sendDiscordChannelMessage(srv.updates_channel_id, {
            expectedGuildId: srv.discord_guild_id,
            embed,
          });

          await recordActivityLog({
            serverId: Number(srv.server_id),
            actorUserId: input.userId,
            action: 'stream.youtube.discord_announced',
            category: 'notifications',
            metadata: {
              videoId: input.videoId,
              channelId: srv.updates_channel_id,
              liveTitle: input.liveTitle,
              via: 'updates_channel_fallback',
            },
          });
          sentCount += 1;
        } catch {
          failedCount += 1;
        }
      }
    }

    if (sentCount > 0 || skippedCount > 0) {
      markSessionAnnounced(sessionKey);
    }

    if (sentCount > 0) {
      return { status: 'sent', sentCount, failedCount, skippedCount };
    }
    if (skippedCount > 0) {
      return { status: 'skipped_duplicate', sentCount, failedCount, skippedCount };
    }
    return { status: 'failed', sentCount, failedCount, skippedCount };
  } catch (err) {
    console.warn(
      `[youtube-live] Discord live announcement error: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
    return { status: 'failed', sentCount, failedCount: failedCount + 1, skippedCount };
  }
}
