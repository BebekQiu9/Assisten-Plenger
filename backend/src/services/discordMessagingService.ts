import { ChannelType, EmbedBuilder } from 'discord.js';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getDiscordClient } from '../bot/client/discordClient.js';
import { ServiceError } from '../utils/errors.js';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const CHANNEL_GUILD_CACHE_TTL_MS = 5 * 60_000;
const channelGuildCache = new Map<string, { guildId: string; cachedAt: number }>();

async function verifyRestChannelBelongsToGuild(channelId: string, expectedGuildId: string): Promise<void> {
  const cached = channelGuildCache.get(channelId);
  if (cached && Date.now() - cached.cachedAt < CHANNEL_GUILD_CACHE_TTL_MS) {
    if (cached.guildId !== expectedGuildId) {
      throw new ServiceError(
        403,
        'CHANNEL_GUILD_MISMATCH',
        'Channel tujuan tidak termasuk dalam server Discord ini.'
      );
    }
    return;
  }

  const res = await fetch(`${DISCORD_API_BASE}/channels/${channelId}`, {
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 403 || res.status === 404) {
    throw new ServiceError(
      res.status,
      res.status === 403 ? 'DISCORD_MISSING_PERMISSION' : 'CHANNEL_NOT_SENDABLE',
      'Channel Discord tidak ditemukan atau bot tidak memiliki akses ke channel tersebut.'
    );
  }

  if (!res.ok) {
    throw new ServiceError(
      502,
      'DISCORD_CHANNEL_VERIFY_FAILED',
      `Gagal memverifikasi kepemilikan channel Discord (HTTP ${res.status}).`
    );
  }

  const channelData = (await res.json()) as { guild_id?: string };
  if (!channelData.guild_id) {
    throw new ServiceError(403, 'CHANNEL_GUILD_MISMATCH', 'Channel tujuan bukan channel guild yang valid.');
  }

  if (channelGuildCache.size > 2000) {
    channelGuildCache.clear();
  }
  channelGuildCache.set(channelId, { guildId: channelData.guild_id, cachedAt: Date.now() });

  if (channelData.guild_id !== expectedGuildId) {
    throw new ServiceError(
      403,
      'CHANNEL_GUILD_MISMATCH',
      'Channel tujuan tidak termasuk dalam server Discord ini.'
    );
  }
}

const optionalHttpUrl = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL harus menggunakan protokol http:// atau https://' }
  )
  .optional()
  .or(z.literal(''));

export const embedFieldSchema = z.object({
  name: z.string().trim().min(1, 'Nama field wajib diisi').max(256, 'Maksimal 256 karakter'),
  value: z.string().trim().min(1, 'Nilai field wajib diisi').max(1024, 'Maksimal 1024 karakter'),
  inline: z.boolean().default(false),
});

export const embedPayloadSchema = z.object({
  title: z.string().trim().max(256, 'Judul maksimal 256 karakter').optional().default(''),
  description: z.string().trim().max(4096, 'Deskripsi maksimal 4096 karakter').optional().default(''),
  url: optionalHttpUrl.default(''),
  color: z
    .string()
    .trim()
    .regex(/^#?[0-9a-fA-F]{6}$/, 'Warna harus format hex 6 digit (contoh: #10b981)')
    .optional()
    .default('#10b981'),
  authorName: z.string().trim().max(256, 'Author maksimal 256 karakter').optional().default(''),
  authorIconUrl: optionalHttpUrl.default(''),
  thumbnailUrl: optionalHttpUrl.default(''),
  imageUrl: optionalHttpUrl.default(''),
  footerText: z.string().trim().max(2048, 'Footer maksimal 2048 karakter').optional().default(''),
  timestamp: z.boolean().optional().default(true),
  fields: z.array(embedFieldSchema).max(25, 'Maksimal 25 field pada Discord embed').optional().default([]),
});

export type EmbedPayload = z.infer<typeof embedPayloadSchema>;

function parseHexColor(color?: string): number {
  if (!color) return 0x10b981;
  const cleaned = color.replace(/^#/, '');
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isNaN(parsed) ? 0x10b981 : parsed;
}

export const customNotificationEmbedSchema = z.object({
  enabled: z.boolean().optional().default(true),
  title: z.string().trim().max(256).optional().default(''),
  description: z.string().trim().max(2000).optional().default(''),
  color: z
    .string()
    .trim()
    .regex(/^#?[0-9a-fA-F]{6}$/, 'Warna hex harus 6 digit (contoh: #10b981)')
    .optional()
    .default('#10b981'),
  showThumbnail: z.boolean().optional().default(true),
  showLink: z.boolean().optional().default(true),
  showTimestamp: z.boolean().optional().default(true),
});

export type CustomNotificationEmbed = z.infer<typeof customNotificationEmbedSchema>;

export function applyTemplateVariables(
  text: string | undefined,
  variables: Record<string, string>
): string {
  if (!text) return '';
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}|\{\s*([a-zA-Z0-9_]+)\s*\}/g, (match, k1?: string, k2?: string) => {
    const key = k1 || k2 || '';
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : match;
  });
}

export function buildCustomNotificationEmbed(params: {
  customEmbed: CustomNotificationEmbed;
  variables: Record<string, string>;
  defaultTitle: string;
  defaultDescription: string;
  url: string;
  authorName: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  footerText: string;
}): EmbedPayload {
  const { customEmbed, variables } = params;
  const rawTitle = customEmbed.title?.trim() || params.defaultTitle;
  const rawDesc = customEmbed.description?.trim() || params.defaultDescription;
  const renderedTitle = applyTemplateVariables(rawTitle, variables).slice(0, 256);
  const renderedDesc = applyTemplateVariables(rawDesc, variables).slice(0, 4096);
  const normalizedColor = customEmbed.color?.startsWith('#')
    ? customEmbed.color
    : `#${customEmbed.color || '10b981'}`;

  return embedPayloadSchema.parse({
    title: renderedTitle,
    description: renderedDesc,
    url: customEmbed.showLink !== false ? params.url : '',
    color: normalizedColor,
    authorName: params.authorName.slice(0, 256),
    thumbnailUrl: customEmbed.showThumbnail !== false ? params.thumbnailUrl || '' : '',
    imageUrl: customEmbed.showThumbnail !== false ? params.imageUrl || '' : '',
    footerText: params.footerText,
    timestamp: customEmbed.showTimestamp !== false,
    fields: [],
  });
}

export function renderEmbedVariables(
  embed: EmbedPayload,
  variables: Record<string, string>
): EmbedPayload {
  return {
    ...embed,
    title: applyTemplateVariables(embed.title, variables),
    description: applyTemplateVariables(embed.description, variables),
    authorName: applyTemplateVariables(embed.authorName, variables),
    footerText: applyTemplateVariables(embed.footerText, variables),
    fields: (embed.fields ?? []).map((f) => ({
      ...f,
      name: applyTemplateVariables(f.name, variables),
      value: applyTemplateVariables(f.value, variables),
    })),
  };
}

function buildRestEmbed(embed: EmbedPayload): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    color: parseHexColor(embed.color),
  };
  if (embed.title) payload.title = embed.title;
  if (embed.description) payload.description = embed.description;
  if (embed.url) payload.url = embed.url;
  if (embed.authorName) {
    payload.author = {
      name: embed.authorName,
      ...(embed.authorIconUrl ? { icon_url: embed.authorIconUrl } : {}),
    };
  }
  if (embed.thumbnailUrl) payload.thumbnail = { url: embed.thumbnailUrl };
  if (embed.imageUrl) payload.image = { url: embed.imageUrl };
  if (embed.footerText) payload.footer = { text: embed.footerText };
  if (embed.timestamp) payload.timestamp = new Date().toISOString();
  if (embed.fields && embed.fields.length > 0) {
    payload.fields = embed.fields.map((f) => ({
      name: f.name,
      value: f.value,
      inline: Boolean(f.inline),
    }));
  }
  return payload;
}

function buildDiscordJsEmbed(embed: EmbedPayload): EmbedBuilder {
  const builder = new EmbedBuilder().setColor(parseHexColor(embed.color));
  if (embed.title) builder.setTitle(embed.title);
  if (embed.description) builder.setDescription(embed.description);
  if (embed.url) builder.setURL(embed.url);
  if (embed.authorName) {
    builder.setAuthor({
      name: embed.authorName,
      iconURL: embed.authorIconUrl || undefined,
    });
  }
  if (embed.thumbnailUrl) builder.setThumbnail(embed.thumbnailUrl);
  if (embed.imageUrl) builder.setImage(embed.imageUrl);
  if (embed.footerText) builder.setFooter({ text: embed.footerText });
  if (embed.timestamp) builder.setTimestamp();
  if (embed.fields && embed.fields.length > 0) {
    builder.addFields(
      embed.fields.map((f) => ({
        name: f.name,
        value: f.value,
        inline: Boolean(f.inline),
      }))
    );
  }
  return builder;
}

export function hasEmbedContent(embed?: EmbedPayload | null): boolean {
  if (!embed) return false;
  return Boolean(
    embed.title ||
      embed.description ||
      embed.authorName ||
      embed.footerText ||
      embed.imageUrl ||
      embed.thumbnailUrl ||
      (embed.fields && embed.fields.length > 0)
  );
}

export async function sendDiscordChannelMessage(
  channelId: string,
  options: {
    content?: string;
    embed?: EmbedPayload | null;
    expectedGuildId?: string;
  }
): Promise<{ delivered: true; mode: 'inline' | 'rest'; messageId: string }> {
  const content = options.content?.trim() || undefined;
  const includeEmbed = hasEmbedContent(options.embed);

  if (!content && !includeEmbed) {
    throw new ServiceError(
      400,
      'EMPTY_MESSAGE',
      'Pesan teks atau isi embed tidak boleh kosong bersamaan.'
    );
  }

  const client = getDiscordClient();
  if (client && client.isReady()) {
    try {
      const channel = await client.channels.fetch(channelId);
      if (
        !channel ||
        (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)
      ) {
        throw new ServiceError(
          404,
          'CHANNEL_NOT_SENDABLE',
          'Channel Discord tidak ditemukan atau bukan channel teks/pengumuman.'
        );
      }

      if (options.expectedGuildId && channel.guildId !== options.expectedGuildId) {
        throw new ServiceError(
          403,
          'CHANNEL_GUILD_MISMATCH',
          'Channel tujuan tidak termasuk dalam server Discord ini.'
        );
      }

      const sent = await channel.send({
        content,
        embeds: includeEmbed && options.embed ? [buildDiscordJsEmbed(options.embed)] : undefined,
      });

      return {
        delivered: true,
        mode: 'inline',
        messageId: sent.id,
      };
    } catch (err) {
      if (err instanceof ServiceError) throw err;
      throw new ServiceError(
        502,
        'DISCORD_SEND_FAILED',
        `Gagal mengirim pesan ke Discord: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    }
  }

  if (env.DISCORD_BOT_TOKEN) {
    if (options.expectedGuildId) {
      await verifyRestChannelBelongsToGuild(channelId, options.expectedGuildId);
    }

    const body: Record<string, unknown> = {};
    if (content) body.content = content;
    if (includeEmbed && options.embed) body.embeds = [buildRestEmbed(options.embed)];

    const res = await fetch(`${DISCORD_API_BASE}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => null)) as { message?: string; code?: number } | null;
      const status = res.status === 403 ? 403 : res.status === 404 ? 404 : 502;
      throw new ServiceError(
        status,
        res.status === 403 ? 'DISCORD_MISSING_PERMISSION' : 'DISCORD_REST_SEND_FAILED',
        errData?.message
          ? `Discord API menolak pengiriman (${res.status}): ${errData.message}`
          : `Discord API gagal mengirim pesan (HTTP ${res.status}).`
      );
    }

    const data = (await res.json()) as { id?: string };
    return {
      delivered: true,
      mode: 'rest',
      messageId: data.id ?? 'unknown',
    };
  }

  throw new ServiceError(
    503,
    'BOT_UNAVAILABLE',
    'Discord Bot sedang offline dan DISCORD_BOT_TOKEN belum dikonfigurasi di backend/.env.'
  );
}
