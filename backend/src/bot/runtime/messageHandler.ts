import { Events, type Client, type Message } from 'discord.js';
import { clearGuildLookupCache, resolveServerIdForGuild } from './guildLookup.js';
import { clearModerationCaches, evaluateModerationRules } from './moderationEngine.js';
import { clearCustomCommandsCaches, handleCustomCommand } from './customCommandsEngine.js';
import { handleModerationCommand } from './moderationCommandsEngine.js';
import { clearAfkCaches, handleAfkSystem } from './afkEngine.js';
import { clearWelcomeCache } from './welcomeEngine.js';
import { clearServerLoggingCache } from './serverLoggingEngine.js';
import { getServerModulesMap, getServerSettings } from '../../services/discordModuleService.js';
import { recordServerDailyEvent, recordServerDailyMessage } from '../../services/discordStatsService.js';

export function clearMessageRuntimeCaches(): void {
  clearGuildLookupCache();
  clearModerationCaches();
  clearCustomCommandsCaches();
  clearAfkCaches();
  clearWelcomeCache();
  clearServerLoggingCache();
}

export function attachMessageRuntime(client: Client): void {
  client.on(Events.MessageCreate, (message: Message) => {
    void processIncomingMessage(message);
  });
}

async function processIncomingMessage(message: Message): Promise<void> {
  if (message.author.bot || message.system || !message.inGuild()) {
    return;
  }

  if (!message.content || !message.content.trim()) {
    return;
  }

  try {
    const serverId = await resolveServerIdForGuild(message.guild.id);
    if (!serverId) {
      return;
    }

    const [settings, modules] = await Promise.all([
      getServerSettings(serverId),
      getServerModulesMap(serverId),
    ]);

    // Record non-bot message & unique daily chatter stat (fire-and-forget)
    void recordServerDailyMessage(
      serverId,
      message.author.id,
      settings.timezone,
      message.guild.memberCount,
      message.guild.approximatePresenceCount ?? 0
    );

    // 1. Auto-Moderation rules first
    if (modules.automod) {
      const modResult = await evaluateModerationRules(serverId, message);
      if (modResult.deleted) {
        void recordServerDailyEvent(
          serverId,
          'automod_actions_count',
          settings.timezone,
          message.guild.memberCount,
          message.guild.approximatePresenceCount ?? 0
        );
        return;
      }
    }

    // 2. AFK system (<prefix>afk, return notice, mention/reply alert)
    if (modules.afk) {
      const afkResult = await handleAfkSystem(serverId, message, settings.commandPrefix);
      if (afkResult.handledCommand) {
        return;
      }
    }

    // 3. Built-in Moderation Commands (<prefix>warn, timeout, kick, ban, purge)
    if (modules.moderation) {
      const handledModCmd = await handleModerationCommand(
        serverId,
        message,
        settings.commandPrefix
      );
      if (handledModCmd) {
        void recordServerDailyEvent(
          serverId,
          'mod_actions_count',
          settings.timezone,
          message.guild.memberCount,
          message.guild.approximatePresenceCount ?? 0
        );
        return;
      }
    }

    // 4. Custom Commands (Discord-only scope)
    if (modules.custom_commands) {
      await handleCustomCommand(serverId, message);
    }
  } catch (err) {
    console.error(
      `[bot-runtime] Error processing message in guild ${message.guild.id}: ${
        err instanceof Error ? err.message : 'Unknown error'
      }`
    );
  }
}
