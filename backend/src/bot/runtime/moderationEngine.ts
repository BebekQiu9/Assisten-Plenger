import { PermissionFlagsBits, type Message } from 'discord.js';
import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import { recordActivityLog } from '../../services/activityLogService.js';

interface ModerationRuleConfig {
  action?: 'warn' | 'delete' | 'timeout';
  timeoutSeconds?: number;
  maxMessages?: number;
  windowSeconds?: number;
  maxCapsPercent?: number;
  minMessageLength?: number;
  blockedWords?: string[];
  allowedDomains?: string[];
  exemptRoleIds?: string[];
}

interface CachedModerationRule {
  id: number;
  ruleType: string;
  config: ModerationRuleConfig;
}

interface ModerationRuleRow extends RowDataPacket {
  id: number;
  rule_type: string;
  configuration_json: unknown;
}

const RULES_CACHE_TTL_MS = 15_000;
const MAX_TRACKED_SPAM_KEYS = 5_000;
const MAX_HISTORY_PER_USER = 30;
const URL_REGEX = /(?:https?:\/\/|www\.|discord\.gg\/|discord\.com\/invite\/)[^\s<>]+/gi;

const rulesCache = new Map<number, { fetchedAt: number; rules: CachedModerationRule[] }>();
const userMessageHistory = new Map<string, number[]>();

function parseConfig(raw: unknown): ModerationRuleConfig {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as ModerationRuleConfig;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as ModerationRuleConfig;
    } catch {
      return {};
    }
  }
  return {};
}

async function getActiveRules(serverId: number): Promise<CachedModerationRule[]> {
  const cached = rulesCache.get(serverId);
  if (cached && Date.now() - cached.fetchedAt < RULES_CACHE_TTL_MS) {
    return cached.rules;
  }

  const [rows] = await dbPool.execute<ModerationRuleRow[]>(
    `SELECT id, rule_type, configuration_json
     FROM moderation_rules
     WHERE server_id = ? AND platform = 'discord' AND enabled = 1
     ORDER BY id ASC`,
    [serverId]
  );

  const rules: CachedModerationRule[] = rows.map((row) => ({
    id: Number(row.id),
    ruleType: row.rule_type,
    config: parseConfig(row.configuration_json),
  }));

  rulesCache.set(serverId, { fetchedAt: Date.now(), rules });
  return rules;
}

function recordAndCountRecentMessages(
  guildId: string,
  userId: string,
  windowSeconds: number
): number {
  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;

  if (userMessageHistory.size > MAX_TRACKED_SPAM_KEYS) {
    for (const [k, timestamps] of userMessageHistory.entries()) {
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (now - latest > 120_000) {
        userMessageHistory.delete(k);
      }
    }
    if (userMessageHistory.size > MAX_TRACKED_SPAM_KEYS) {
      const firstKey = userMessageHistory.keys().next().value;
      if (firstKey) userMessageHistory.delete(firstKey);
    }
  }

  const list = (userMessageHistory.get(key) ?? []).filter((ts) => ts >= cutoff);
  list.push(now);
  if (list.length > MAX_HISTORY_PER_USER) {
    list.splice(0, list.length - MAX_HISTORY_PER_USER);
  }
  userMessageHistory.set(key, list);
  return list.length;
}

function extractHostnameFromCandidate(rawMatch: string): string | null {
  try {
    const withProto = /^https?:\/\//i.test(rawMatch) ? rawMatch : `https://${rawMatch}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function evaluateSingleRule(
  rule: CachedModerationRule,
  message: Message<true>
): { triggered: boolean; reason?: string } {
  const content = message.content;
  const cfg = rule.config;

  switch (rule.ruleType) {
    case 'blocked_words': {
      const words = (cfg.blockedWords ?? []).map((w) => w.trim().toLowerCase()).filter(Boolean);
      if (words.length === 0) return { triggered: false };
      const lower = content.toLowerCase();
      const matched = words.find((word) => lower.includes(word));
      return matched
        ? { triggered: true, reason: `Mengandung kata terlarang` }
        : { triggered: false };
    }

    case 'link_filter': {
      const matches = content.match(URL_REGEX);
      if (!matches || matches.length === 0) return { triggered: false };

      const allowed = (cfg.allowedDomains ?? [])
        .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
        .filter(Boolean);

      for (const rawLink of matches) {
        const host = extractHostnameFromCandidate(rawLink);
        if (!host) {
          return { triggered: true, reason: 'Tautan tidak diizinkan' };
        }
        const isAllowed = allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
        if (!isAllowed) {
          return { triggered: true, reason: `Domain tautan (${host}) tidak diizinkan` };
        }
      }
      return { triggered: false };
    }

    case 'caps_filter': {
      const minLen = cfg.minMessageLength ?? 10;
      const maxPct = cfg.maxCapsPercent ?? 75;
      const letters = content.replace(/[^a-zA-Z]/g, '');
      if (letters.length < minLen) return { triggered: false };

      let upperCount = 0;
      for (const ch of letters) {
        if (ch >= 'A' && ch <= 'Z') upperCount++;
      }
      const pct = Math.round((upperCount / letters.length) * 100);
      return pct >= maxPct
        ? { triggered: true, reason: `Penggunaan huruf kapital berlebihan (${pct}%)` }
        : { triggered: false };
    }

    case 'anti_spam':
    case 'flood_protection': {
      const maxMessages = cfg.maxMessages ?? 5;
      const windowSeconds = cfg.windowSeconds ?? 10;
      const count = recordAndCountRecentMessages(message.guild.id, message.author.id, windowSeconds);
      return count >= maxMessages
        ? { triggered: true, reason: `Terlalu banyak pesan (${count} pesan dalam ${windowSeconds} detik)` }
        : { triggered: false };
    }

    default:
      return { triggered: false };
  }
}

export function clearModerationCaches(): void {
  rulesCache.clear();
  userMessageHistory.clear();
}

export async function evaluateModerationRules(
  serverId: number,
  message: Message<true>
): Promise<{ moderated: boolean; deleted: boolean }> {
  const member = message.member;
  if (
    member &&
    (member.permissions.has(PermissionFlagsBits.Administrator) ||
      member.permissions.has(PermissionFlagsBits.ManageMessages))
  ) {
    return { moderated: false, deleted: false };
  }

  const rules = await getActiveRules(serverId);
  if (rules.length === 0) {
    return { moderated: false, deleted: false };
  }

  for (const rule of rules) {
    const exemptRoles = rule.config.exemptRoleIds ?? [];
    if (member && exemptRoles.some((roleId) => member.roles.cache.has(roleId))) {
      continue;
    }

    const result = evaluateSingleRule(rule, message);
    if (!result.triggered) continue;

    const action = rule.config.action ?? 'delete';
    const botMember = message.guild.members.me;
    const channelPerms = botMember ? message.channel.permissionsFor(botMember) : null;

    let deleted = false;
    let actionExecuted = false;
    let failureNote: string | null = null;

    try {
      if ((action === 'delete' || action === 'timeout') && channelPerms?.has(PermissionFlagsBits.ManageMessages)) {
        await message.delete();
        deleted = true;
        actionExecuted = true;
      } else if (action === 'delete') {
        failureNote = 'Bot tidak memiliki izin ManageMessages pada channel ini.';
      }

      if (action === 'timeout' && member && botMember?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
        const durationMs = Math.min(Math.max((rule.config.timeoutSeconds ?? 300) * 1000, 10_000), 86_400_000);
        if (member.moderatable) {
          await member.timeout(durationMs, `ASSISTEN PLENGER Moderation (${rule.ruleType})`);
          actionExecuted = true;
        } else {
          failureNote = 'Role target lebih tinggi atau setara dengan role bot.';
        }
      } else if (action === 'timeout' && !failureNote) {
        failureNote = 'Bot tidak memiliki izin ModerateMembers.';
      }

      if (channelPerms?.has(PermissionFlagsBits.SendMessages)) {
        const noticeText =
          action === 'warn'
            ? `<@${message.author.id}>, peringatan moderasi: ${result.reason}.`
            : `<@${message.author.id}>, pesan Anda ditindak otomatis (${result.reason}).`;

        const sentWarn = await message.channel.send({
          content: noticeText,
          allowedMentions: { users: [message.author.id] },
        });
        actionExecuted = true;

        // Auto-clean short moderation notice after 8s so chat stays tidy
        setTimeout(() => {
          void sentWarn.delete().catch(() => undefined);
        }, 8_000).unref();
      }
    } catch (err) {
      failureNote = err instanceof Error ? err.message : 'Gagal menjalankan tindakan moderasi.';
      console.warn(`[moderation] Failed executing ${action} for rule #${rule.id}: ${failureNote}`);
    }

    await recordActivityLog({
      serverId,
      action: 'moderation.triggered',
      category: 'moderation',
      metadata: {
        ruleId: rule.id,
        ruleType: rule.ruleType,
        configuredAction: action,
        executed: actionExecuted,
        deleted,
        channelId: message.channel.id,
        targetDiscordId: message.author.id,
        reason: result.reason,
        ...(failureNote ? { note: failureNote } : {}),
      },
    });

    return { moderated: true, deleted };
  }

  return { moderated: false, deleted: false };
}
