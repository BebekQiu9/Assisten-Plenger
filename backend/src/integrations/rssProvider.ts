import { safeFetchExternalText } from '../utils/ssrf.js';
import type { NormalizedNotificationItem } from './types.js';

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

function stripHtmlTags(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagContent(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(':', '\\:');
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const match = block.match(regex);
    if (match && match[1]) {
      return decodeXmlEntities(match[1].trim());
    }
  }
  return '';
}

function extractAtomLink(block: string): string {
  const altMatch = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (altMatch?.[1]) return decodeXmlEntities(altMatch[1].trim());

  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch?.[1]) return decodeXmlEntities(hrefMatch[1].trim());

  return extractTagContent(block, ['link']);
}

function extractThumbnailUrl(block: string): string | undefined {
  const mediaThumb = block.match(/<media:thumbnail[^>]*url=["']([^"']+)["'][^>]*\/?>/i);
  if (mediaThumb?.[1]) return decodeXmlEntities(mediaThumb[1].trim());

  const mediaContent = block.match(
    /<media:content[^>]*url=["']([^"']+)["'][^>]*(?:medium=["']image["']|type=["']image\/)[^>]*\/?>/i
  );
  if (mediaContent?.[1]) return decodeXmlEntities(mediaContent[1].trim());

  const enclosure = block.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*type=["']image\/[^"']+["'][^>]*\/?>/i);
  if (enclosure?.[1]) return decodeXmlEntities(enclosure[1].trim());

  return undefined;
}

function normalizeDate(raw: string): string {
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export function parseRssOrAtomXml(xml: string, maxItems = 15): NormalizedNotificationItem[] {
  const items: NormalizedNotificationItem[] = [];

  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;

  const feedTitle = stripHtmlTags(extractTagContent(xml.slice(0, 2000), ['title']));

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1];
    const title = stripHtmlTags(extractTagContent(block, ['title'])) || 'Untitled Entry';
    const link = isAtom ? extractAtomLink(block) : extractTagContent(block, ['link', 'guid']);
    const rawId =
      extractTagContent(block, isAtom ? ['yt:videoId', 'id'] : ['guid', 'id']) ||
      link ||
      `${title}:${extractTagContent(block, ['pubDate', 'published', 'updated'])}`;

    const rawDesc = extractTagContent(block, [
      'media:description',
      'description',
      'summary',
      'content:encoded',
      'content',
    ]);
    const description = stripHtmlTags(rawDesc).slice(0, 600);
    const author =
      stripHtmlTags(extractTagContent(block, ['dc:creator', 'author', 'name'])) || feedTitle || undefined;
    const publishedAt = normalizeDate(
      extractTagContent(block, ['published', 'pubDate', 'updated', 'dc:date'])
    );
    const thumbnailUrl = extractThumbnailUrl(block);

    items.push({
      providerEventId: rawId.slice(0, 191),
      title: title.slice(0, 250),
      description,
      url: /^https?:\/\//i.test(link) ? link : '',
      author: author?.slice(0, 120),
      thumbnailUrl: thumbnailUrl && /^https?:\/\//i.test(thumbnailUrl) ? thumbnailUrl : undefined,
      publishedAt,
      rawPayload: {
        id: rawId.slice(0, 191),
        title: title.slice(0, 250),
        url: link,
        publishedAt,
      },
    });
  }

  return items;
}

export async function fetchRssFeedItems(feedUrl: string): Promise<NormalizedNotificationItem[]> {
  const result = await safeFetchExternalText(feedUrl, {
    timeoutMs: 10_000,
    maxBytes: 1_500_000,
    maxRedirects: 3,
  });

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Feed RSS mengembalikan status HTTP ${result.status}.`);
  }

  return parseRssOrAtomXml(result.text, 15);
}
