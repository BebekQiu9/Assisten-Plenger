import { startDiscordBot, stopDiscordBot } from '../client/discordClient.js';
import {
  getTimersSchedulerStatus,
  startTimersScheduler,
  stopTimersScheduler,
} from './timersScheduler.js';
import {
  getNotificationPollerStatus,
  startNotificationPoller,
  stopNotificationPoller,
} from '../../workers/notificationPoller.js';
import {
  acquireMySqlAdvisoryLock,
  type AdvisoryLockHandle,
  type AdvisoryLockStatus,
} from '../../database/advisoryLock.js';

const BOT_LEADER_LOCK_NAME = 'assisten_plenger_bot_runtime_leader';

let runtimeStarted = false;
let leaderLock: AdvisoryLockHandle | null = null;
let leaderLockStatus: AdvisoryLockStatus | 'idle' = 'idle';

export async function startBotRuntime(): Promise<void> {
  if (runtimeStarted) return;

  const lock = await acquireMySqlAdvisoryLock(BOT_LEADER_LOCK_NAME);
  leaderLockStatus = lock.status;

  if (lock.status === 'held_by_other') {
    console.warn(
      '[bot-runtime] Another ASSISTEN PLENGER worker/inline instance already holds the bot leader lock.\n' +
        '              Skipping duplicate Discord Gateway login & schedulers to prevent double responses/polling.\n' +
        '              Ensure ENABLE_INLINE_BOT=false on the API server when running "node start.js bot" separately.'
    );
    return;
  }

  if (lock.status === 'acquired') {
    leaderLock = lock;
  }

  runtimeStarted = true;

  try {
    await startDiscordBot();
  } catch (err) {
    console.error(
      `[bot-runtime] Discord Gateway login failed: ${err instanceof Error ? err.message : 'Unknown error'}`
    );
  }

  startTimersScheduler();
  startNotificationPoller();
}

export async function stopBotRuntime(): Promise<void> {
  if (runtimeStarted) {
    runtimeStarted = false;
    stopNotificationPoller();
    stopTimersScheduler();
    await stopDiscordBot();
  }

  if (leaderLock) {
    await leaderLock.release();
    leaderLock = null;
  }
  leaderLockStatus = 'idle';
}

export function getBotRuntimeStatus() {
  return {
    started: runtimeStarted,
    leaderLock: leaderLockStatus,
    timers: getTimersSchedulerStatus(),
    notificationPoller: getNotificationPollerStatus(),
  };
}
