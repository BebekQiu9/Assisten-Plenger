import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';

const SERVER_LOOKUP_TTL_MS = 30_000;
const guildServerIdCache = new Map<string, { fetchedAt: number; serverId: number | null }>();

export async function resolveServerIdForGuild(discordGuildId: string): Promise<number | null> {
  const cached = guildServerIdCache.get(discordGuildId);
  if (cached && Date.now() - cached.fetchedAt < SERVER_LOOKUP_TTL_MS) {
    return cached.serverId;
  }

  if (guildServerIdCache.size > 2000) {
    guildServerIdCache.clear();
  }

  const [rows] = await dbPool.execute<(RowDataPacket & { id: number })[]>(
    'SELECT id FROM servers WHERE discord_guild_id = ? LIMIT 1',
    [discordGuildId]
  );

  const serverId = rows[0] ? Number(rows[0].id) : null;
  guildServerIdCache.set(discordGuildId, { fetchedAt: Date.now(), serverId });
  return serverId;
}

export function clearGuildLookupCache(): void {
  guildServerIdCache.clear();
}
