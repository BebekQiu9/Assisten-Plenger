import { PermissionFlagsBits, type Message } from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';

interface CachedCommand {
  id: number;
  trigger: string;
  response: string;
  permissionLevel: 'everyone' | 'moderator' | 'administrator';
  cooldownSeconds: number;
}

interface CommandRow extends RowDataPacket {
  id: number;
  trigger: string;
  response: string;
  permission_level: 'everyone' | 'moderator' | 'administrator';
  cooldown_seconds: number;
}

const COMMANDS_CACHE_TTL_MS = 15_000;
const MAX_COOLDOWN_ENTRIES = 10_000;

const commandsCache = new Map<number, { fetchedAt: number; byTrigger: Map<string, CachedCommand> }>();
const cooldownExpiryMap = new Map<string, number>();

async function getServerCommands(serverId: number): Promise<Map<string, CachedCommand>> {
  const cached = commandsCache.get(serverId);
  if (cached && Date.now() - cached.fetchedAt < COMMANDS_CACHE_TTL_MS) {
    return cached.byTrigger;
  }

  const [rows] = await dbPool.execute<CommandRow[]>(
    `SELECT id, \`trigger\`, response, permission_level, cooldown_seconds
     FROM custom_commands
     WHERE server_id = ? AND enabled = 1`,
    [serverId]
  );

  const byTrigger = new Map<string, CachedCommand>();
  for (const row of rows) {
    byTrigger.set(row.trigger.toLowerCase(), {
      id: Number(row.id),
      trigger: row.trigger.toLowerCase(),
      response: row.response,
      permissionLevel: row.permission_level,
      cooldownSeconds: Number(row.cooldown_seconds),
    });
  }

  commandsCache.set(serverId, { fetchedAt: Date.now(), byTrigger });
  return byTrigger;
}

function hasCommandPermission(
  level: 'everyone' | 'moderator' | 'administrator',
  message: Message<true>
): boolean {
  if (level === 'everyone') return true;
  const member = message.member;
  if (!member) return false;

  if (level === 'administrator') {
    return (
      member.permissions.has(PermissionFlagsBits.Administrator) ||
      member.permissions.has(PermissionFlagsBits.ManageGuild)
    );
  }

  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.permissions.has(PermissionFlagsBits.KickMembers) ||
    member.permissions.has(PermissionFlagsBits.ModerateMembers)
  );
}

function checkAndApplyCooldown(
  serverId: number,
  commandId: number,
  userId: string,
  cooldownSeconds: number
): boolean {
  if (cooldownSeconds <= 0) return true;

  const now = Date.now();
  if (cooldownExpiryMap.size >= MAX_COOLDOWN_ENTRIES) {
    for (const [k, expiry] of cooldownExpiryMap.entries()) {
      if (expiry <= now) cooldownExpiryMap.delete(k);
    }
    if (cooldownExpiryMap.size >= MAX_COOLDOWN_ENTRIES) {
      const oldest = cooldownExpiryMap.keys().next().value;
      if (oldest) cooldownExpiryMap.delete(oldest);
    }
  }

  const key = `${serverId}:${commandId}:${userId}`;
  const expiresAt = cooldownExpiryMap.get(key) ?? 0;
  if (expiresAt > now) {
    return false;
  }

  cooldownExpiryMap.set(key, now + cooldownSeconds * 1000);
  return true;
}

function sanitizeArgs(rawArgs: string): string {
  // Neutralize mass-mention strings inside user-provided {args}
  return rawArgs.replace(/@(everyone|here)/gi, '@\u200b$1').slice(0, 500);
}

function renderCommandResponse(
  template: string,
  message: Message<true>,
  rawArgs: string
): string {
  const vars: Record<string, string> = {
    user: message.member?.displayName || message.author.username,
    'user.mention': `<@${message.author.id}>`,
    channel: `<#${message.channel.id}>`,
    guild: message.guild.name,
    args: sanitizeArgs(rawArgs),
  };

  const rendered = template.replace(/\{\{?\s*([a-zA-Z0-9_.]+)\s*\}?\}/g, (match, key: string) => {
    const lower = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(vars, lower) ? vars[lower] : match;
  });

  return rendered.slice(0, 2000);
}

export function clearCustomCommandsCaches(): void {
  commandsCache.clear();
  cooldownExpiryMap.clear();
}

export async function handleCustomCommand(
  serverId: number,
  message: Message<true>
): Promise<boolean> {
  const trimmed = message.content.trim();
  if (!trimmed) return false;

  const spaceIdx = trimmed.search(/\s/);
  const triggerToken = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const rawArgs = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  const commands = await getServerCommands(serverId);
  const command = commands.get(triggerToken);
  if (!command) return false;

  if (!hasCommandPermission(command.permissionLevel, message)) {
    return false;
  }

  if (!checkAndApplyCooldown(serverId, command.id, message.author.id, command.cooldownSeconds)) {
    return false;
  }

  const botMember = message.guild.members.me;
  const channelPerms = botMember ? message.channel.permissionsFor(botMember) : null;
  if (!channelPerms?.has(PermissionFlagsBits.SendMessages)) {
    console.warn(
      `[commands] Missing SendMessages permission in channel ${message.channel.id} (guild ${message.guild.id})`
    );
    return false;
  }

  const content = renderCommandResponse(command.response, message, rawArgs);
  if (!content.trim()) return false;

  try {
    await message.channel.send({
      content,
      allowedMentions: { parse: ['users'] },
    });
    return true;
  } catch (err) {
    console.warn(
      `[commands] Failed to send response for ${command.trigger} in guild ${message.guild.id}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
    return false;
  }
}
