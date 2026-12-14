import { ChannelType } from 'discord.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env.js';
import { dbPool } from '../database/pool.js';
import { getDiscordClient } from '../bot/client/discordClient.js';
import { getServerSettings } from './discordModuleService.js';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

export type StatsRange = 'today' | '7d' | '30d' | '90d';

export interface ServerGuildInfo {
  serverId: number;
  discordGuildId: string;
  name: string;
  iconUrl: string | null;
  botOnline: boolean;
  stats: {
    members: number;
    online: number;
    categories: number;
    textChannels: number;
    voiceChannels: number;
    roles: number;
  };
  roles: { id: string; name: string; color: string; managed: boolean }[];
}

export interface DailyStatPoint {
  date: string;
  memberCount: number;
  onlineCount: number;
  joins: number;
  leaves: number;
  netGrowth: number;
  messages: number;
  activeChatters: number;
  automodActions: number;
  modActions: number;
}

export interface ServerStatsResponse {
  serverId: number;
  range: StatsRange;
  timezone: string;
  trackingSince: string | null;
  excludesBots: true;
  compare: boolean;
  metrics: {
    members: { value: number; online: number; changePercent: number | null };
    joined: { value: number; changePercent: number | null };
    left: { value: number; changePercent: number | null };
    netGrowth: { value: number; changePercent: number | null };
    messages: { value: number; changePercent: number | null };
    avgDailyActiveChatters: { value: number; changePercent: number | null };
    automodActions: { value: number; changePercent: number | null };
    modActions: { value: number; changePercent: number | null };
  };
  series: DailyStatPoint[];
}

interface DailyStatRow extends RowDataPacket {
  stat_date: string | Date;
  member_count: number;
  online_count: number;
  joins_count: number;
  leaves_count: number;
  messages_count: number;
  active_chatters_count: number;
  automod_actions_count: number;
  mod_actions_count: number;
}

interface FirstDateRow extends RowDataPacket {
  first_date: string | Date | null;
}

export function formatDateInTimezone(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function toIsoDate(raw: string | Date): string {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).slice(0, 10);
}

function calcChangePercent(current: number, previous: number, compare: boolean): number | null {
  if (!compare) return null;
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export async function recordServerDailyMessage(
  serverId: number,
  userDiscordId: string,
  timezone: string,
  memberCount = 0,
  onlineCount = 0
): Promise<void> {
  const statDate = formatDateInTimezone(new Date(), timezone);
  try {
    const [chatterRes] = await dbPool.execute<ResultSetHeader>(
      `INSERT IGNORE INTO server_daily_chatters (server_id, stat_date, user_discord_id)
       VALUES (?, ?, ?)`,
      [serverId, statDate, userDiscordId]
    );
    const isNewChatter = chatterRes.affectedRows > 0 ? 1 : 0;

    await dbPool.execute(
      `INSERT INTO server_daily_stats (
         server_id, stat_date, member_count, online_count, messages_count, active_chatters_count
       )
       VALUES (?, ?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE
         member_count = IF(VALUES(member_count) > 0, VALUES(member_count), member_count),
         online_count = IF(VALUES(online_count) > 0, VALUES(online_count), online_count),
         messages_count = messages_count + 1,
         active_chatters_count = active_chatters_count + VALUES(active_chatters_count)`,
      [serverId, statDate, memberCount, onlineCount, isNewChatter]
    );
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ER_NO_SUCH_TABLE') {
      console.warn('[stats] Failed to record daily message:', (err as Error).message);
    }
  }
}

export async function recordServerDailyEvent(
  serverId: number,
  field: 'joins_count' | 'leaves_count' | 'automod_actions_count' | 'mod_actions_count',
  timezone: string,
  memberCount = 0,
  onlineCount = 0
): Promise<void> {
  const statDate = formatDateInTimezone(new Date(), timezone);
  try {
    await dbPool.execute(
      `INSERT INTO server_daily_stats (
         server_id, stat_date, member_count, online_count, ${field}
       )
       VALUES (?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         member_count = IF(VALUES(member_count) > 0, VALUES(member_count), member_count),
         online_count = IF(VALUES(online_count) > 0, VALUES(online_count), online_count),
         ${field} = ${field} + 1`,
      [serverId, statDate, memberCount, onlineCount]
    );
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ER_NO_SUCH_TABLE') {
      console.warn(`[stats] Failed to record ${field}:`, (err as Error).message);
    }
  }
}

export async function getServerGuildInfo(
  serverId: number,
  discordGuildId: string,
  serverName: string,
  iconUrl: string | null
): Promise<ServerGuildInfo> {
  const empty: ServerGuildInfo = {
    serverId,
    discordGuildId,
    name: serverName,
    iconUrl,
    botOnline: false,
    stats: {
      members: 0,
      online: 0,
      categories: 0,
      textChannels: 0,
      voiceChannels: 0,
      roles: 0,
    },
    roles: [],
  };

  const client = getDiscordClient();
  if (client && client.isReady()) {
    const guild =
      client.guilds.cache.get(discordGuildId) ??
      (await client.guilds.fetch(discordGuildId).catch(() => null));
    if (guild) {
      const channels = await guild.channels.fetch().catch(() => guild.channels.cache);
      const rolesCol = await guild.roles.fetch().catch(() => guild.roles.cache);

      let categories = 0;
      let textChannels = 0;
      let voiceChannels = 0;
      for (const ch of channels.values()) {
        if (!ch) continue;
        if (ch.type === ChannelType.GuildCategory) categories += 1;
        else if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)
          textChannels += 1;
        else if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice)
          voiceChannels += 1;
      }

      const roles = [...rolesCol.values()]
        .filter((r) => r.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.hexColor,
          managed: r.managed,
        }));

      const onlineCount = guild.approximatePresenceCount ?? 0;

      return {
        serverId,
        discordGuildId,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }) ?? iconUrl,
        botOnline: true,
        stats: {
          members: guild.memberCount,
          online: onlineCount,
          categories,
          textChannels,
          voiceChannels,
          roles: roles.length,
        },
        roles,
      };
    }
  }

  // Fallback to Discord REST API when bot runs in separate worker mode
  if (env.DISCORD_BOT_TOKEN) {
    try {
      const headers = { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` };
      const [guildRes, channelsRes, rolesRes] = await Promise.all([
        fetch(`${DISCORD_API_BASE}/guilds/${discordGuildId}?with_counts=true`, {
          headers,
          signal: AbortSignal.timeout(6000),
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${discordGuildId}/channels`, {
          headers,
          signal: AbortSignal.timeout(6000),
        }),
        fetch(`${DISCORD_API_BASE}/guilds/${discordGuildId}/roles`, {
          headers,
          signal: AbortSignal.timeout(6000),
        }),
      ]);

      if (guildRes.ok) {
        const g = (await guildRes.json()) as {
          name: string;
          approximate_member_count?: number;
          approximate_presence_count?: number;
        };
        const chs = channelsRes.ok
          ? ((await channelsRes.json()) as { type: number }[])
          : [];
        const rls = rolesRes.ok
          ? ((await rolesRes.json()) as {
              id: string;
              name: string;
              color: number;
              position: number;
              managed: boolean;
            }[])
          : [];

        let categories = 0;
        let textChannels = 0;
        let voiceChannels = 0;
        for (const ch of chs) {
          if (ch.type === ChannelType.GuildCategory) categories += 1;
          else if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)
            textChannels += 1;
          else if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice)
            voiceChannels += 1;
        }

        const roles = rls
          .filter((r) => r.id !== discordGuildId)
          .sort((a, b) => b.position - a.position)
          .map((r) => ({
            id: r.id,
            name: r.name,
            color: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : '#99aab5',
            managed: Boolean(r.managed),
          }));

        return {
          serverId,
          discordGuildId,
          name: g.name || serverName,
          iconUrl,
          botOnline: true,
          stats: {
            members: g.approximate_member_count ?? 0,
            online: g.approximate_presence_count ?? 0,
            categories,
            textChannels,
            voiceChannels,
            roles: roles.length,
          },
          roles,
        };
      }
    } catch {
      // Fall through to empty
    }
  }

  return empty;
}

export async function getServerStats(
  serverId: number,
  discordGuildId: string,
  serverName: string,
  range: StatsRange,
  compare: boolean
): Promise<ServerStatsResponse> {
  const settings = await getServerSettings(serverId);
  const timezone = settings.timezone || 'Asia/Jakarta';
  const todayIso = formatDateInTimezone(new Date(), timezone);
  const days = range === 'today' ? 1 : range === '7d' ? 7 : range === '30d' ? 30 : 90;

  const currentStart = addDaysIso(todayIso, -(days - 1));
  const prevEnd = addDaysIso(currentStart, -1);
  const prevStart = addDaysIso(prevEnd, -(days - 1));

  let currentRows: DailyStatRow[] = [];
  let prevRows: DailyStatRow[] = [];
  let trackingSince: string | null = null;

  try {
    const [curRes, prevRes, firstRes] = await Promise.all([
      dbPool.execute<DailyStatRow[]>(
        `SELECT stat_date, member_count, online_count, joins_count, leaves_count,
                messages_count, active_chatters_count, automod_actions_count, mod_actions_count
         FROM server_daily_stats
         WHERE server_id = ? AND stat_date BETWEEN ? AND ?
         ORDER BY stat_date ASC`,
        [serverId, currentStart, todayIso]
      ),
      compare
        ? dbPool.execute<DailyStatRow[]>(
            `SELECT stat_date, member_count, online_count, joins_count, leaves_count,
                    messages_count, active_chatters_count, automod_actions_count, mod_actions_count
             FROM server_daily_stats
             WHERE server_id = ? AND stat_date BETWEEN ? AND ?
             ORDER BY stat_date ASC`,
            [serverId, prevStart, prevEnd]
          )
        : Promise.resolve([[] as DailyStatRow[], []]),
      dbPool.execute<FirstDateRow[]>(
        'SELECT MIN(stat_date) AS first_date FROM server_daily_stats WHERE server_id = ?',
        [serverId]
      ),
    ]);

    currentRows = curRes[0];
    prevRows = prevRes[0];
    trackingSince = firstRes[0][0]?.first_date ? toIsoDate(firstRes[0][0].first_date) : null;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  const guildInfo = await getServerGuildInfo(serverId, discordGuildId, serverName, null);

  const rowMap = new Map<string, DailyStatRow>();
  for (const r of currentRows) {
    rowMap.set(toIsoDate(r.stat_date), r);
  }

  const series: DailyStatPoint[] = [];
  let lastKnownMembers = guildInfo.stats.members;
  for (let i = 0; i < days; i += 1) {
    const d = addDaysIso(currentStart, i);
    const r = rowMap.get(d);
    const memberCount = r && r.member_count > 0 ? Number(r.member_count) : lastKnownMembers;
    if (r && r.member_count > 0) lastKnownMembers = Number(r.member_count);

    const joins = Number(r?.joins_count ?? 0);
    const leaves = Number(r?.leaves_count ?? 0);
    series.push({
      date: d,
      memberCount,
      onlineCount: Number(r?.online_count ?? (d === todayIso ? guildInfo.stats.online : 0)),
      joins,
      leaves,
      netGrowth: joins - leaves,
      messages: Number(r?.messages_count ?? 0),
      activeChatters: Number(r?.active_chatters_count ?? 0),
      automodActions: Number(r?.automod_actions_count ?? 0),
      modActions: Number(r?.mod_actions_count ?? 0),
    });
  }

  const sumCurrent = series.reduce(
    (acc, p) => {
      acc.joins += p.joins;
      acc.leaves += p.leaves;
      acc.messages += p.messages;
      acc.chatters += p.activeChatters;
      acc.automod += p.automodActions;
      acc.mod += p.modActions;
      return acc;
    },
    { joins: 0, leaves: 0, messages: 0, chatters: 0, automod: 0, mod: 0 }
  );

  const sumPrev = prevRows.reduce(
    (acc, r) => {
      acc.joins += Number(r.joins_count ?? 0);
      acc.leaves += Number(r.leaves_count ?? 0);
      acc.messages += Number(r.messages_count ?? 0);
      acc.chatters += Number(r.active_chatters_count ?? 0);
      acc.automod += Number(r.automod_actions_count ?? 0);
      acc.mod += Number(r.mod_actions_count ?? 0);
      if (Number(r.member_count) > 0) acc.lastMembers = Number(r.member_count);
      return acc;
    },
    { joins: 0, leaves: 0, messages: 0, chatters: 0, automod: 0, mod: 0, lastMembers: 0 }
  );

  const currentMembers = guildInfo.stats.members || series[series.length - 1]?.memberCount || 0;
  const currentOnline = guildInfo.stats.online || series[series.length - 1]?.onlineCount || 0;
  const avgChatters = Math.round((sumCurrent.chatters / days) * 10) / 10;
  const prevAvgChatters = Math.round((sumPrev.chatters / days) * 10) / 10;
  const netGrowth = sumCurrent.joins - sumCurrent.leaves;
  const prevNetGrowth = sumPrev.joins - sumPrev.leaves;

  return {
    serverId,
    range,
    timezone,
    trackingSince,
    excludesBots: true,
    compare,
    metrics: {
      members: {
        value: currentMembers,
        online: currentOnline,
        changePercent: calcChangePercent(currentMembers, sumPrev.lastMembers, compare),
      },
      joined: {
        value: sumCurrent.joins,
        changePercent: calcChangePercent(sumCurrent.joins, sumPrev.joins, compare),
      },
      left: {
        value: sumCurrent.leaves,
        changePercent: calcChangePercent(sumCurrent.leaves, sumPrev.leaves, compare),
      },
      netGrowth: {
        value: netGrowth,
        changePercent: calcChangePercent(netGrowth, prevNetGrowth, compare),
      },
      messages: {
        value: sumCurrent.messages,
        changePercent: calcChangePercent(sumCurrent.messages, sumPrev.messages, compare),
      },
      avgDailyActiveChatters: {
        value: avgChatters,
        changePercent: calcChangePercent(avgChatters, prevAvgChatters, compare),
      },
      automodActions: {
        value: sumCurrent.automod,
        changePercent: calcChangePercent(sumCurrent.automod, sumPrev.automod, compare),
      },
      modActions: {
        value: sumCurrent.mod,
        changePercent: calcChangePercent(sumCurrent.mod, sumPrev.mod, compare),
      },
    },
    series,
  };
}

export function buildStatsCsv(stats: ServerStatsResponse): string {
  const header = [
    'date',
    'member_count',
    'online_count',
    'joins',
    'leaves',
    'net_growth',
    'messages',
    'active_chatters',
    'automod_actions',
    'mod_actions',
  ].join(',');

  const lines = stats.series.map((p) =>
    [
      p.date,
      p.memberCount,
      p.onlineCount,
      p.joins,
      p.leaves,
      p.netGrowth,
      p.messages,
      p.activeChatters,
      p.automodActions,
      p.modActions,
    ].join(',')
  );

  return [header, ...lines].join('\r\n');
}
