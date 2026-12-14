import { PermissionFlagsBits, type Message } from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';

interface AfkEntry {
  userDiscordId: string;
  username: string;
  reason: string;
  setAtMs: number;
}

interface AfkRow extends RowDataPacket {
  user_discord_id: string;
  username: string;
  reason: string;
  set_at: Date;
}

const AFK_CACHE_TTL_MS = 30_000;
const AFK_NOTICE_COOLDOWN_MS = 10_000;

const serverAfkCache = new Map<number, { fetchedAt: number; users: Map<string, AfkEntry> }>();
const noticeCooldownMap = new Map<string, number>();

async function getServerAfkMap(serverId: number): Promise<Map<string, AfkEntry>> {
  const cached = serverAfkCache.get(serverId);
  if (cached && Date.now() - cached.fetchedAt < AFK_CACHE_TTL_MS) {
    return cached.users;
  }

  const [rows] = await dbPool.execute<AfkRow[]>(
    'SELECT user_discord_id, username, reason, set_at FROM afk_statuses WHERE server_id = ?',
    [serverId]
  );

  const users = new Map<string, AfkEntry>();
  for (const row of rows) {
    users.set(row.user_discord_id, {
      userDiscordId: row.user_discord_id,
      username: row.username,
      reason: row.reason,
      setAtMs: new Date(row.set_at).getTime(),
    });
  }

  serverAfkCache.set(serverId, { fetchedAt: Date.now(), users });
  return users;
}

function formatRelativeDuration(fromMs: number): string {
  const seconds = Math.max(1, Math.floor((Date.now() - fromMs) / 1000));
  if (seconds < 60) return `${seconds} detik`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} menit`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.floor(hours / 24);
  return `${days} hari`;
}

function sanitizeAfkReason(raw: string): string {
  return raw.replace(/@(everyone|here)/gi, '@\u200b$1').trim().slice(0, 250) || 'AFK';
}

function canSendInChannel(message: Message<true>): boolean {
  const botMember = message.guild.members.me;
  return Boolean(botMember && message.channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages));
}

export function clearAfkCaches(): void {
  serverAfkCache.clear();
  noticeCooldownMap.clear();
}

export async function handleAfkSystem(
  serverId: number,
  message: Message<true>,
  prefix = '!'
): Promise<{ handledCommand: boolean }> {
  const trimmed = message.content.trim();
  const afkMap = await getServerAfkMap(serverId);
  const activePrefix = prefix || '!';
  const afkTrigger = `${activePrefix}afk`;

  // 1. Setting AFK via `<prefix>afk [alasan]`
  const lower = trimmed.toLowerCase();
  if (lower === afkTrigger.toLowerCase() || lower.startsWith(`${afkTrigger.toLowerCase()} `)) {
    const rawReason = trimmed.slice(afkTrigger.length).trim();
    const reason = sanitizeAfkReason(rawReason);

    await dbPool.execute(
      `INSERT INTO afk_statuses (server_id, user_discord_id, username, reason, set_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE
         username = VALUES(username),
         reason = VALUES(reason),
         set_at = CURRENT_TIMESTAMP`,
      [serverId, message.author.id, message.author.username, reason]
    );

    afkMap.set(message.author.id, {
      userDiscordId: message.author.id,
      username: message.author.username,
      reason,
      setAtMs: Date.now(),
    });

    if (canSendInChannel(message)) {
      await message.channel
        .send({
          content: `<@${message.author.id}> sekarang berstatus **AFK**: ${reason}`,
          allowedMentions: { users: [message.author.id] },
        })
        .catch(() => undefined);
    }

    return { handledCommand: true };
  }

  // 2. Returning from AFK when the user sends a message
  const selfAfk = afkMap.get(message.author.id);
  if (selfAfk) {
    afkMap.delete(message.author.id);
    await dbPool.execute(
      'DELETE FROM afk_statuses WHERE server_id = ? AND user_discord_id = ?',
      [serverId, message.author.id]
    );

    if (canSendInChannel(message)) {
      const duration = formatRelativeDuration(selfAfk.setAtMs);
      const reply = await message.channel
        .send({
          content: `Selamat datang kembali <@${message.author.id}>! Status AFK Anda telah dihapus (selama ${duration}).`,
          allowedMentions: { users: [message.author.id] },
        })
        .catch(() => null);
      if (reply) {
        setTimeout(() => void reply.delete().catch(() => undefined), 8_000).unref();
      }
    }
  }

  // 3. Notify sender if mentioning or replying to an AFK user
  if (afkMap.size === 0 || !canSendInChannel(message)) {
    return { handledCommand: false };
  }

  const targetIds = new Set<string>();
  for (const user of message.mentions.users.values()) {
    if (user.id !== message.author.id && !user.bot) {
      targetIds.add(user.id);
    }
  }

  if (message.reference?.messageId) {
    const replied = await message.fetchReference().catch(() => null);
    if (replied?.author && replied.author.id !== message.author.id && !replied.author.bot) {
      targetIds.add(replied.author.id);
    }
  }

  if (targetIds.size === 0) {
    return { handledCommand: false };
  }

  const now = Date.now();
  const notices: string[] = [];

  for (const targetId of targetIds) {
    const entry = afkMap.get(targetId);
    if (!entry) continue;

    const cdKey = `${message.channel.id}:${targetId}`;
    const lastNotified = noticeCooldownMap.get(cdKey) ?? 0;
    if (now - lastNotified < AFK_NOTICE_COOLDOWN_MS) continue;

    if (noticeCooldownMap.size > 5000) {
      noticeCooldownMap.clear();
    }
    noticeCooldownMap.set(cdKey, now);

    const ago = formatRelativeDuration(entry.setAtMs);
    notices.push(`**${entry.username}** sedang AFK (${ago} lalu): ${entry.reason}`);
  }

  if (notices.length > 0) {
    await message.channel
      .send({
        content: notices.slice(0, 3).join('\n'),
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
  }

  return { handledCommand: false };
}
