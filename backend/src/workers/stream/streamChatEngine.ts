import { dbPool } from '../../database/pool.js';
import type { StreamProfileDto } from '../../services/stream/streamProfileService.js';
import {
  getStreamModerationConfig,
  listStreamCommands,
  listStreamTimers,
  type StreamCommandPermission,
} from '../../services/stream/streamBotService.js';

/**
 * Strictly isolated Live Stream Chat Runtime Engine.
 * Never imports or shares state with Discord customCommandsEngine / timersScheduler / moderationEngine.
 */

const ROLE_RANK: Record<StreamCommandPermission, number> = {
  everyone: 0,
  member: 1,
  vip: 2,
  moderator: 3,
  broadcaster: 4,
};

const LINK_REGEX = /(?:https?:\/\/|www\.)[^\s]+/gi;
const EMOTE_REGEX = /(?::[a-zA-Z0-9_+-]+:|[\p{Extended_Pictographic}])/gu;

// Bounded in-memory stream cooldown & chat line counters per streamProfileId
const commandCooldowns = new Map<string, number>();
const chatLinesSinceLastTimer = new Map<number, number>();

export interface IncomingStreamChatMessage {
  authorName: string;
  authorRole: StreamCommandPermission;
  message: string;
}

export interface StreamChatEvaluationResult {
  moderation: {
    blocked: boolean;
    reason: string | null;
    rule: 'caps' | 'links' | 'emotes' | 'symbols' | 'bad_words' | null;
  };
  commandReply: string | null;
  triggeredTimers: { timerId: number; name: string; message: string }[];
  chatLinesCounter: number;
}

function formatUptime(startedAtIso: string | null): string {
  if (!startedAtIso) return 'Offline';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(startedAtIso).getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  return h > 0 ? `${h}j ${m}m` : `${m}m`;
}

function renderStreamTemplate(
  template: string,
  profile: StreamProfileDto,
  authorName: string,
  usageCount: number
): string {
  return template
    .replaceAll('{user}', authorName)
    .replaceAll('{channel}', profile.channelHandle || 'Channel')
    .replaceAll('{uptime}', formatUptime(profile.liveStartedAt))
    .replaceAll('{game}', profile.liveCategory || 'Just Chatting')
    .replaceAll('{title}', profile.liveTitle || 'Live Stream')
    .replaceAll('{count}', String(usageCount));
}

export async function processStreamChatMessage(
  profile: StreamProfileDto,
  incoming: IncomingStreamChatMessage
): Promise<StreamChatEvaluationResult> {
  const text = incoming.message.trim();
  const isPrivileged =
    ROLE_RANK[incoming.authorRole] >= ROLE_RANK.moderator;

  // 1. Stream Chat Moderation (Caps, Links, Emotes, Symbols, Bad Words)
  if (!isPrivileged && text.length > 0) {
    const modCfg = await getStreamModerationConfig(profile.id);

    if (modCfg.badWordsEnabled && modCfg.badWordsList.length > 0) {
      const lower = text.toLowerCase();
      const matched = modCfg.badWordsList.find((w) => w && lower.includes(w.toLowerCase()));
      if (matched) {
        return {
          moderation: {
            blocked: true,
            rule: 'bad_words',
            reason: `Pesan diblokir karena mengandung kata terlarang.`,
          },
          commandReply: null,
          triggeredTimers: [],
          chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
        };
      }
    }

    if (modCfg.linksEnabled) {
      const urls = text.match(LINK_REGEX) ?? [];
      if (urls.length > 0) {
        const allowLower = modCfg.linksAllowList.map((d) => d.toLowerCase());
        const hasBlockedLink = urls.some(
          (u) => !allowLower.some((allowed) => u.toLowerCase().includes(allowed))
        );
        if (hasBlockedLink) {
          return {
            moderation: {
              blocked: true,
              rule: 'links',
              reason: 'Link tidak diizinkan di live chat.',
            },
            commandReply: null,
            triggeredTimers: [],
            chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
          };
        }
      }
    }

    if (modCfg.capsEnabled) {
      const letters = text.replace(/[^a-zA-Z]/g, '');
      if (letters.length >= modCfg.capsMinLength) {
        const upperCount = letters.replace(/[^A-Z]/g, '').length;
        const pct = Math.round((upperCount / letters.length) * 100);
        if (pct >= modCfg.capsMaxPercent) {
          return {
            moderation: {
              blocked: true,
              rule: 'caps',
              reason: `Terlalu banyak huruf kapital (${pct}%).`,
            },
            commandReply: null,
            triggeredTimers: [],
            chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
          };
        }
      }
    }

    if (modCfg.emotesEnabled) {
      const emoteCount = (text.match(EMOTE_REGEX) ?? []).length;
      if (emoteCount > modCfg.emotesMaxCount) {
        return {
          moderation: {
            blocked: true,
            rule: 'emotes',
            reason: `Terlalu banyak emote (${emoteCount} > ${modCfg.emotesMaxCount}).`,
          },
          commandReply: null,
          triggeredTimers: [],
          chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
        };
      }
    }

    if (modCfg.symbolsEnabled && text.length >= 6) {
      const nonSpace = text.replace(/\s+/g, '');
      const symbols = nonSpace.replace(/[a-zA-Z0-9]/g, '');
      const pct = nonSpace.length > 0 ? Math.round((symbols.length / nonSpace.length) * 100) : 0;
      if (pct >= modCfg.symbolsMaxPercent) {
        return {
          moderation: {
            blocked: true,
            rule: 'symbols',
            reason: `Terlalu banyak simbol (${pct}%).`,
          },
          commandReply: null,
          triggeredTimers: [],
          chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
        };
      }
    }
  }

  // Increment live chat activity counter (used by Stream Timers)
  const nextLines = (chatLinesSinceLastTimer.get(profile.id) ?? 0) + 1;
  chatLinesSinceLastTimer.set(profile.id, nextLines);

  // 2. Stream Custom Commands (plain text, stream variables, strict cooldown)
  let commandReply: string | null = null;
  const firstToken = text.split(/\s+/)[0]?.toLowerCase() ?? '';
  if (firstToken.startsWith('!')) {
    const commands = await listStreamCommands(profile.id);
    const matched = commands.find((c) => c.enabled && c.trigger === firstToken);
    if (matched) {
      const allowedLive = !matched.onlyWhenLive || profile.isLive;
      const allowedRole = ROLE_RANK[incoming.authorRole] >= ROLE_RANK[matched.permissionLevel];
      const cooldownKey = `${profile.id}:${matched.id}`;
      const now = Date.now();
      const cooldownUntil = commandCooldowns.get(cooldownKey) ?? 0;

      if (allowedLive && allowedRole && now >= cooldownUntil) {
        commandCooldowns.set(cooldownKey, now + Math.max(matched.cooldownSeconds, 3) * 1000);
        const nextCount = matched.usageCount + 1;
        await dbPool.execute('UPDATE stream_commands SET usage_count = usage_count + 1 WHERE id = ?', [
          matched.id,
        ]);
        commandReply = renderStreamTemplate(matched.response, profile, incoming.authorName, nextCount);
      }
    }
  }

  // 3. Stream Timers (only when stream is live AND minChatLines reached)
  const triggeredTimers: { timerId: number; name: string; message: string }[] = [];
  const timers = await listStreamTimers(profile.id);
  const nowMs = Date.now();
  for (const timer of timers) {
    if (!timer.enabled) continue;
    if (timer.onlyWhenLive && !profile.isLive) continue;
    if (nextLines < timer.minChatLines) continue;

    const lastSentMs = timer.lastSentAt ? new Date(timer.lastSentAt).getTime() : 0;
    if (nowMs - lastSentMs < timer.intervalSeconds * 1000) continue;

    await dbPool.execute('UPDATE stream_timers SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?', [
      timer.id,
    ]);
    triggeredTimers.push({
      timerId: timer.id,
      name: timer.name,
      message: renderStreamTemplate(timer.message, profile, incoming.authorName, 0),
    });
    chatLinesSinceLastTimer.set(profile.id, 0);
    break; // Trigger at most 1 timer per chat tick to avoid chat spam
  }

  return {
    moderation: { blocked: false, reason: null, rule: null },
    commandReply,
    triggeredTimers,
    chatLinesCounter: chatLinesSinceLastTimer.get(profile.id) ?? 0,
  };
}
