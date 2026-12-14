import { Client, Events, GatewayIntentBits } from 'discord.js';
import { env } from '../../config/env.js';
import { attachMessageRuntime, clearMessageRuntimeCaches } from '../runtime/messageHandler.js';
import { attachWelcomeRuntime } from '../runtime/welcomeEngine.js';
import { attachServerLoggingRuntime } from '../runtime/serverLoggingEngine.js';

let client: Client | null = null;
let messageContentEnabled = false;
let guildMembersEnabled = false;

export function getDiscordClient(): Client | null {
  return client;
}

export function getDiscordBotStatus() {
  if (!client) {
    return {
      status: env.DISCORD_BOT_TOKEN ? 'not_started' : 'unconfigured',
      tag: null,
      guilds: 0,
      messageContentIntent: false,
      guildMembersIntent: false,
    };
  }

  return {
    status: client.isReady() ? 'online' : 'connecting',
    tag: client.user?.tag ?? null,
    guilds: client.guilds.cache.size,
    messageContentIntent: messageContentEnabled,
    guildMembersIntent: guildMembersEnabled,
  };
}

function createDiscordClient(options: {
  includeMessageContent: boolean;
  includeGuildMembers: boolean;
}): Client {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildModeration,
  ];
  if (options.includeMessageContent) {
    intents.push(GatewayIntentBits.MessageContent);
  }
  if (options.includeGuildMembers) {
    intents.push(GatewayIntentBits.GuildMembers);
  }

  const instance = new Client({ intents });

  instance.once(Events.ClientReady, (readyClient) => {
    console.log(
      `[bot] Logged in as ${readyClient.user.tag} (${readyClient.guilds.cache.size} guilds, MessageContent=${
        options.includeMessageContent ? 'ON' : 'OFF'
      }, GuildMembers=${options.includeGuildMembers ? 'ON' : 'OFF'})`
    );
  });

  instance.on(Events.Error, (err) => {
    console.error('[bot] Client error:', err.message);
  });

  if (options.includeMessageContent) {
    attachMessageRuntime(instance);
  }
  if (options.includeGuildMembers) {
    attachWelcomeRuntime(instance);
  }
  attachServerLoggingRuntime(instance);

  return instance;
}

function isDisallowedIntentError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('disallowed intents') || msg.includes('4014');
}

export async function startDiscordBot(): Promise<Client | null> {
  if (!env.DISCORD_BOT_TOKEN) {
    console.warn('[bot] DISCORD_BOT_TOKEN is not set. Skipping Discord Gateway login.');
    return null;
  }

  if (client) {
    return client;
  }

  const attemptProfiles = [
    { includeMessageContent: true, includeGuildMembers: true },
    { includeMessageContent: true, includeGuildMembers: false },
    { includeMessageContent: false, includeGuildMembers: false },
  ];

  for (let i = 0; i < attemptProfiles.length; i++) {
    const profile = attemptProfiles[i];
    try {
      client = createDiscordClient(profile);
      messageContentEnabled = profile.includeMessageContent;
      guildMembersEnabled = profile.includeGuildMembers;
      await client.login(env.DISCORD_BOT_TOKEN);

      if (i === 1) {
        console.warn(
          '[bot] Privileged "Server Members Intent" is not enabled in Discord Developer Portal.\n' +
            '      Welcome/Goodbye, Auto-Role, and Member Join/Leave logs require enabling SERVER MEMBERS INTENT.'
        );
      } else if (i === 2) {
        console.warn(
          '[bot] Privileged intents (Message Content & Server Members) are not enabled in Discord Developer Portal.\n' +
            '      Falling back to basic intents so Timers & Notification Poller remain operational.'
        );
      }

      return client;
    } catch (err) {
      if (client) {
        await client.destroy().catch(() => undefined);
        client = null;
        messageContentEnabled = false;
        guildMembersEnabled = false;
      }

      if (isDisallowedIntentError(err) && i < attemptProfiles.length - 1) {
        continue;
      }

      throw err;
    }
  }

  return null;
}

export async function stopDiscordBot(): Promise<void> {
  clearMessageRuntimeCaches();
  messageContentEnabled = false;
  guildMembersEnabled = false;
  if (client) {
    await client.destroy();
    client = null;
  }
}
