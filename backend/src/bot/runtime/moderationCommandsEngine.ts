import {
  ChannelType,
  PermissionFlagsBits,
  type GuildMember,
  type Message,
} from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import { recordActivityLog } from '../../services/activityLogService.js';

type ModCommandAction = 'warn' | 'timeout' | 'kick' | 'ban' | 'purge';

const MAX_TIMEOUT_SECONDS = 28 * 24 * 60 * 60; // Discord max: 28 days
const MIN_TIMEOUT_SECONDS = 10;

function parseDurationSeconds(token: string): number | null {
  const match = token.trim().toLowerCase().match(/^(\d+)(s|m|h|d)$/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const multiplier =
    unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400;
  const total = amount * multiplier;
  if (total < MIN_TIMEOUT_SECONDS || total > MAX_TIMEOUT_SECONDS) {
    return null;
  }
  return total;
}

function formatDuration(seconds: number): string {
  if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400} hari`;
  if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600} jam`;
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} menit`;
  return `${seconds} detik`;
}

async function resolveTargetMember(
  message: Message<true>,
  rawTargetToken?: string
): Promise<GuildMember | null> {
  const mentioned = message.mentions.members?.first();
  if (mentioned) return mentioned;

  if (!rawTargetToken) return null;
  const idMatch = rawTargetToken.match(/^<@!?(\d{17,20})>$|^(\d{17,20})$/);
  const userId = idMatch?.[1] || idMatch?.[2];
  if (!userId) return null;

  return (
    message.guild.members.cache.get(userId) ??
    (await message.guild.members.fetch(userId).catch(() => null))
  );
}

function checkHierarchy(
  moderator: GuildMember,
  botMember: GuildMember,
  target: GuildMember,
  action: 'warn' | 'timeout' | 'kick' | 'ban'
): { ok: boolean; error?: string } {
  const guildOwnerId = moderator.guild.ownerId;

  if (target.id === moderator.id) {
    return { ok: false, error: 'Anda tidak dapat menjalankan aksi moderasi terhadap diri sendiri.' };
  }

  if (target.id === botMember.id) {
    return { ok: false, error: 'Bot tidak dapat menjalankan aksi moderasi terhadap dirinya sendiri.' };
  }

  if (target.id === guildOwnerId) {
    return { ok: false, error: 'Pemilik server (Server Owner) tidak dapat dikenai aksi moderasi.' };
  }

  // Moderator role hierarchy check (Owner bypasses)
  if (
    moderator.id !== guildOwnerId &&
    moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0
  ) {
    return {
      ok: false,
      error: 'Role target berada di atas atau setara dengan role tertinggi Anda.',
    };
  }

  if (action === 'warn') {
    return { ok: true };
  }

  // Bot role hierarchy check for enforcement actions
  if (botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return {
      ok: false,
      error: 'Posisi role tertinggi bot berada di bawah atau setara dengan role target.',
    };
  }

  if (action === 'timeout' && !target.moderatable) {
    return { ok: false, error: 'Bot tidak memiliki hak untuk melakukan timeout pada member ini.' };
  }
  if (action === 'kick' && !target.kickable) {
    return { ok: false, error: 'Bot tidak memiliki hak untuk melakukan kick pada member ini.' };
  }
  if (action === 'ban' && !target.bannable) {
    return { ok: false, error: 'Bot tidak memiliki hak untuk melakukan ban pada member ini.' };
  }

  return { ok: true };
}

async function recordModerationCase(input: {
  serverId: number;
  action: ModCommandAction;
  targetDiscordId?: string | null;
  targetUsername?: string | null;
  moderatorDiscordId: string;
  moderatorUsername: string;
  reason?: string | null;
  durationSeconds?: number | null;
  channelId: string;
  metadata?: Record<string, unknown> | null;
}): Promise<number> {
  const conn = await dbPool.getConnection();
  let caseNumber = 1;
  try {
    await conn.beginTransaction();
    // Lock parent server row to serialize case_number assignment per server
    await conn.execute('SELECT id FROM servers WHERE id = ? FOR UPDATE', [input.serverId]);

    const [rows] = await conn.execute<(RowDataPacket & { next_num: number })[]>(
      'SELECT COALESCE(MAX(case_number), 0) + 1 AS next_num FROM moderation_cases WHERE server_id = ?',
      [input.serverId]
    );
    caseNumber = Number(rows[0]?.next_num ?? 1);

    await conn.execute(
      `INSERT INTO moderation_cases (
         server_id, case_number, action, target_discord_id, target_username,
         moderator_discord_id, moderator_username, reason, duration_seconds, channel_id, metadata_json
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.serverId,
        caseNumber,
        input.action,
        input.targetDiscordId ?? null,
        input.targetUsername ?? null,
        input.moderatorDiscordId,
        input.moderatorUsername,
        input.reason ?? null,
        input.durationSeconds ?? null,
        input.channelId,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }

  await recordActivityLog({
    serverId: input.serverId,
    action: `moderation.${input.action}`,
    category: 'moderation',
    metadata: {
      caseNumber,
      targetDiscordId: input.targetDiscordId ?? null,
      moderatorDiscordId: input.moderatorDiscordId,
      durationSeconds: input.durationSeconds ?? null,
      channelId: input.channelId,
      ...(input.metadata ?? {}),
    },
  });

  return caseNumber;
}

async function safeReply(message: Message<true>, content: string): Promise<void> {
  const botMember = message.guild.members.me;
  if (!botMember || !message.channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) {
    return;
  }
  await message.channel
    .send({
      content,
      allowedMentions: { parse: ['users'] },
    })
    .catch(() => undefined);
}

export async function handleModerationCommand(
  serverId: number,
  message: Message<true>,
  prefix = '!'
): Promise<boolean> {
  const trimmed = message.content.trim();
  const activePrefix = prefix || '!';
  if (!trimmed.startsWith(activePrefix)) return false;

  const tokens = trimmed.split(/\s+/);
  const rawName = tokens[0].slice(activePrefix.length).toLowerCase();
  const cmd = `!${rawName}`;
  if (!['!warn', '!timeout', '!kick', '!ban', '!purge'].includes(cmd)) {
    return false;
  }

  const moderator = message.member;
  const botMember = message.guild.members.me;
  if (!moderator || !botMember) return true;

  // --- !purge <1..100> ---
  if (cmd === '!purge') {
    const modCanPurge =
      moderator.permissions.has(PermissionFlagsBits.Administrator) ||
      moderator.permissions.has(PermissionFlagsBits.ManageMessages);
    if (!modCanPurge) {
      await safeReply(message, 'Anda memerlukan izin **Manage Messages** untuk menggunakan `!purge`.');
      return true;
    }

    const channelPerms = message.channel.permissionsFor(botMember);
    if (!channelPerms?.has(PermissionFlagsBits.ManageMessages)) {
      await safeReply(message, 'Bot memerlukan izin **Manage Messages** pada channel ini untuk `!purge`.');
      return true;
    }

    const amount = Number(tokens[1]);
    if (!Number.isInteger(amount) || amount < 1 || amount > 100) {
      await safeReply(message, 'Format: `!purge <1-100>` (contoh: `!purge 20`).');
      return true;
    }

    if (
      message.channel.type !== ChannelType.GuildText &&
      message.channel.type !== ChannelType.GuildAnnouncement
    ) {
      await safeReply(message, '`!purge` hanya dapat digunakan pada channel teks/pengumuman.');
      return true;
    }

    try {
      await message.delete().catch(() => undefined);
      const deleted = await message.channel.bulkDelete(amount, true);
      const caseNum = await recordModerationCase({
        serverId,
        action: 'purge',
        moderatorDiscordId: message.author.id,
        moderatorUsername: message.author.username,
        reason: `Purge ${deleted.size} pesan`,
        channelId: message.channel.id,
        metadata: { requested: amount, deletedCount: deleted.size },
      });

      const notice = await message.channel
        .send(
          `Case #${caseNum}: Berhasil menghapus **${deleted.size}** pesan (pesan lebih dari 14 hari dilewati sesuai batas Discord).`
        )
        .catch(() => null);
      if (notice) {
        setTimeout(() => void notice.delete().catch(() => undefined), 5_000).unref();
      }
    } catch (err) {
      await safeReply(
        message,
        `Gagal menjalankan \`!purge\`: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    }
    return true;
  }

  // --- !warn / !timeout / !kick / !ban ---
  const action = cmd.slice(1) as 'warn' | 'timeout' | 'kick' | 'ban';
  const requiredModPerm =
    action === 'ban'
      ? PermissionFlagsBits.BanMembers
      : action === 'kick'
        ? PermissionFlagsBits.KickMembers
        : PermissionFlagsBits.ModerateMembers;

  const hasModPerm =
    moderator.permissions.has(PermissionFlagsBits.Administrator) ||
    moderator.permissions.has(requiredModPerm) ||
    (action === 'warn' && moderator.permissions.has(PermissionFlagsBits.ManageMessages));

  if (!hasModPerm) {
    await safeReply(message, `Anda tidak memiliki izin moderator yang cukup untuk perintah \`${cmd}\`.`);
    return true;
  }

  if (action !== 'warn' && !botMember.permissions.has(requiredModPerm)) {
    const permName =
      action === 'ban' ? 'Ban Members' : action === 'kick' ? 'Kick Members' : 'Moderate Members';
    await safeReply(message, `Bot tidak memiliki izin **${permName}** pada server ini.`);
    return true;
  }

  const target = await resolveTargetMember(message, tokens[1]);
  if (!target) {
    const usage =
      action === 'timeout'
        ? 'Format: `!timeout @user <durasi 10s/10m/1h/1d> [alasan]`'
        : `Format: \`${cmd} @user [alasan]\``;
    await safeReply(message, `Member target tidak ditemukan. ${usage}`);
    return true;
  }

  const hierarchy = checkHierarchy(moderator, botMember, target, action);
  if (!hierarchy.ok) {
    await safeReply(message, hierarchy.error ?? 'Aksi ditolak karena hirarki role Discord.');
    return true;
  }

  let durationSeconds: number | null = null;
  let reason = 'Tidak ada alasan diberikan.';

  if (action === 'timeout') {
    const durationToken = tokens[2];
    if (!durationToken) {
      await safeReply(message, 'Format: `!timeout @user <durasi: 10s, 5m, 2h, 1d (maks 28d)> [alasan]`');
      return true;
    }
    durationSeconds = parseDurationSeconds(durationToken);
    if (!durationSeconds) {
      await safeReply(
        message,
        'Durasi timeout tidak valid. Gunakan format `10s`, `5m`, `2h`, atau `1d` (minimal 10 detik, maksimal 28 hari).'
      );
      return true;
    }
    reason = tokens.slice(3).join(' ').trim() || reason;
  } else {
    reason = tokens.slice(2).join(' ').trim() || reason;
  }

  const auditReason = `[ASSISTEN PLENGER] ${action.toUpperCase()} oleh ${message.author.username}: ${reason}`.slice(
    0,
    512
  );

  // Attempt polite DM before kick/ban (best-effort)
  const dmNotice =
    action === 'warn'
      ? `Anda menerima peringatan di **${message.guild.name}**. Alasan: ${reason}`
      : action === 'timeout'
        ? `Anda diberi timeout selama **${formatDuration(durationSeconds!)}** di **${message.guild.name}**. Alasan: ${reason}`
        : action === 'kick'
          ? `Anda telah di-kick dari **${message.guild.name}**. Alasan: ${reason}`
          : `Anda telah di-ban dari **${message.guild.name}**. Alasan: ${reason}`;

  await target.send(dmNotice).catch(() => undefined);

  try {
    if (action === 'timeout') {
      await target.timeout(durationSeconds! * 1000, auditReason);
    } else if (action === 'kick') {
      await target.kick(auditReason);
    } else if (action === 'ban') {
      await target.ban({ reason: auditReason });
    }

    const caseNumber = await recordModerationCase({
      serverId,
      action,
      targetDiscordId: target.id,
      targetUsername: target.user.username,
      moderatorDiscordId: message.author.id,
      moderatorUsername: message.author.username,
      reason,
      durationSeconds,
      channelId: message.channel.id,
    });

    const summary =
      action === 'timeout'
        ? `**Case #${caseNumber}** — <@${target.id}> diberi **timeout (${formatDuration(durationSeconds!)})**. Alasan: ${reason}`
        : `**Case #${caseNumber}** — Aksi **${action.toUpperCase()}** diterapkan ke **${target.user.username}** (<@${target.id}>). Alasan: ${reason}`;

    await safeReply(message, summary);
  } catch (err) {
    await safeReply(
      message,
      `Gagal mengeksekusi \`${cmd}\`: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
  }

  return true;
}
