import type { RowDataPacket } from 'mysql2/promise';
import { dbPool } from '../../database/pool.js';
import { acquireMySqlAdvisoryLock } from '../../database/advisoryLock.js';
import { getDiscordClient } from '../client/discordClient.js';
import { sendDiscordChannelMessage } from '../../services/discordMessagingService.js';
import { recordActivityLog } from '../../services/activityLogService.js';

interface DueTimerRow extends RowDataPacket {
  id: number;
  server_id: number;
  discord_guild_id: string;
  destination_channel_id: string;
  message: string;
  interval_seconds: number;
}

const SCHEDULER_INTERVAL_MS = 15_000;
const FAILURE_BACKOFF_MS = 120_000;
const DB_ADVISORY_LOCK_NAME = 'assisten_plenger_timers_scheduler';

let intervalHandle: NodeJS.Timeout | null = null;
let isTickRunning = false;
const timerFailureBackoff = new Map<number, number>();

export async function runTimersTick(): Promise<void> {
  if (isTickRunning) return;
  isTickRunning = true;

  const lock = await acquireMySqlAdvisoryLock(DB_ADVISORY_LOCK_NAME);
  if (!lock.acquired) {
    isTickRunning = false;
    return;
  }

  try {
    const client = getDiscordClient();
    const hasInlineBot = Boolean(client && client.isReady());

    const [rows] = await dbPool.execute<DueTimerRow[]>(
      `SELECT t.id, t.server_id, s.discord_guild_id, t.destination_channel_id, t.message, t.interval_seconds
       FROM timers t
       INNER JOIN servers s ON s.id = t.server_id
       WHERE t.enabled = 1
         AND t.interval_seconds >= 60
         AND (t.last_sent_at IS NULL OR TIMESTAMPDIFF(SECOND, t.last_sent_at, NOW()) >= GREATEST(t.interval_seconds, 60))
       ORDER BY t.last_sent_at ASC
       LIMIT 25`
    );

    const now = Date.now();
    for (const timer of rows) {
      const timerId = Number(timer.id);
      const retryAfter = timerFailureBackoff.get(timerId) ?? 0;
      if (retryAfter > now) {
        continue;
      }

      if (hasInlineBot && !client!.guilds.cache.has(timer.discord_guild_id)) {
        // Bot is not in this guild yet; back off quietly
        timerFailureBackoff.set(timerId, now + FAILURE_BACKOFF_MS);
        continue;
      }

      try {
        await sendDiscordChannelMessage(timer.destination_channel_id, {
          content: timer.message,
          expectedGuildId: timer.discord_guild_id,
        });

        await dbPool.execute('UPDATE timers SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?', [
          timerId,
        ]);
        timerFailureBackoff.delete(timerId);
      } catch (err) {
        timerFailureBackoff.set(timerId, now + FAILURE_BACKOFF_MS);
        const errMessage = err instanceof Error ? err.message : 'Unknown error';
        console.warn(`[timers] Failed sending timer #${timerId} to channel ${timer.destination_channel_id}: ${errMessage}`);

        await recordActivityLog({
          serverId: Number(timer.server_id),
          action: 'timer.delivery_failed',
          category: 'timers',
          metadata: {
            timerId,
            destinationChannelId: timer.destination_channel_id,
            error: errMessage.slice(0, 200),
          },
        });
      }
    }
  } catch (err) {
    console.error(
      `[timers] Scheduler tick error: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
  } finally {
    await lock.release();
    isTickRunning = false;
  }
}

export function startTimersScheduler(): void {
  if (intervalHandle) return;
  console.log(`[timers] Scheduler started (interval: ${SCHEDULER_INTERVAL_MS / 1000}s)`);

  // Kick off first check after a short warmup
  const warmup = setTimeout(() => {
    void runTimersTick();
  }, 5_000);
  warmup.unref();

  intervalHandle = setInterval(() => {
    void runTimersTick();
  }, SCHEDULER_INTERVAL_MS);
  intervalHandle.unref();
}

export function stopTimersScheduler(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
    timerFailureBackoff.clear();
    console.log('[timers] Scheduler stopped.');
  }
}

export function getTimersSchedulerStatus() {
  return {
    running: Boolean(intervalHandle),
    tickInProgress: isTickRunning,
  };
}
