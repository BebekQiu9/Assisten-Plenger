import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

export function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function parseIpv6Groups(ip: string): number[] | null {
  const clean = ip.toLowerCase().split('%')[0] ?? '';
  if (!clean) return null;

  // Handle dotted-quad IPv4 suffix inside IPv6 (e.g. ::ffff:127.0.0.1)
  let normalized = clean;
  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.includes('.')) {
    const v4Part = clean.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) return null;
    const octets = v4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;

  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const groups: number[] = [];
  for (const part of full) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

export function isPrivateIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return true;

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const isAllZeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;

  // Unspecified ::/128 and loopback ::1/128
  if (isAllZeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
  // IPv4-mapped ::ffff:0:0/96 (both dotted-quad and WHATWG hex canonicalized ::ffff:7f00:1)
  if (isAllZeroPrefix && g5 === 0xffff) {
    const v4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isPrivateIpv4(v4);
  }
  // IPv4-compatible ::/96
  if (isAllZeroPrefix && g5 === 0) return true;
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true;
  // Discard-only 100::/64
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  // Teredo 2001::/32 and 6to4 2002::/16
  if (g0 === 0x2001 && g1 === 0x0000) return true;
  if (g0 === 0x2002) return true;
  // Unique local fc00::/7
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfe80) return true;
  // Multicast ff00::/8
  if ((g0 & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export function validateExternalHttpUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Format URL tidak valid.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Hanya protokol http:// atau https:// yang diizinkan.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL tidak boleh menyertakan kredensial (user:pass).' };
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { valid: false, reason: 'Hanya port standar HTTP (80) dan HTTPS (443) yang diizinkan.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { valid: false, reason: 'Hostname URL tidak valid.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    return { valid: false, reason: 'Hostname lokal atau internal diblokir demi proteksi SSRF.' };
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 && isPrivateIpv4(hostname)) {
    return { valid: false, reason: 'Alamat IP private/loopback/metadata diblokir demi proteksi SSRF.' };
  }
  if (ipVersion === 6 && isPrivateIpv6(hostname)) {
    return { valid: false, reason: 'Alamat IPv6 lokal/private diblokir demi proteksi SSRF.' };
  }

  return { valid: true, normalized: parsed.toString() };
}

export async function resolveAndVerifyPublicHost(hostname: string): Promise<{
  ok: boolean;
  reason?: string;
}> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const literalVersion = net.isIP(cleanHost);
  if (literalVersion !== 0) {
    if (isBlockedIp(cleanHost)) {
      return { ok: false, reason: 'Alamat IP tujuan diblokir demi proteksi SSRF.' };
    }
    return { ok: true };
  }

  try {
    const records = await dns.lookup(cleanHost, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: 'Hostname gagal di-resolve melalui DNS.' };
    }

    for (const record of records) {
      if (isBlockedIp(record.address)) {
        return {
          ok: false,
          reason: 'DNS hostname mengarah ke alamat IP private/loopback/metadata dan diblokir demi proteksi SSRF.',
        };
      }
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'Gagal melakukan DNS lookup untuk hostname tujuan.' };
  }
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  accept?: string;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  contentType: string;
  text: string;
}

export async function safeFetchExternalText(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 1_500_000; // 1.5 MB
  const maxRedirects = options.maxRedirects ?? 3;
  const accept = options.accept ?? 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.5';

  let currentUrl = rawUrl.trim();
  const deadline = Date.now() + timeoutMs;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount++) {
    const check = validateExternalHttpUrl(currentUrl);
    if (!check.valid || !check.normalized) {
      throw new Error(check.reason ?? 'URL eksternal tidak valid.');
    }

    const parsed = new URL(check.normalized);
    const dnsCheck = await resolveAndVerifyPublicHost(parsed.hostname);
    if (!dnsCheck.ok) {
      throw new Error(dnsCheck.reason ?? 'Hostname eksternal diblokir oleh proteksi SSRF.');
    }

    const remainingMs = Math.max(500, deadline - Date.now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);

    let res: Response;
    try {
      res = await fetch(check.normalized, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ASSISTEN-PLENGER/1.0 (+https://bot.blankboyz.xyz)',
          Accept: accept,
        },
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Permintaan eksternal melewati batas waktu (${timeoutMs}ms).`);
      }
      throw new Error(`Gagal menghubungi URL eksternal: ${err instanceof Error ? err.message : 'Network error'}`);
    }

    if (res.status >= 300 && res.status < 400) {
      clearTimeout(timer);
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect (HTTP ${res.status}) tanpa header Location.`);
      }
      if (redirectCount >= maxRedirects) {
        throw new Error(`Terlalu banyak redirect (maksimal ${maxRedirects}).`);
      }
      currentUrl = new URL(location, check.normalized).toString();
      continue;
    }

    try {
      const contentLengthHeader = res.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredSize = Number(contentLengthHeader);
        if (!Number.isNaN(declaredSize) && declaredSize > maxBytes) {
          throw new Error(`Ukuran response melebihi batas maksimal (${maxBytes} byte).`);
        }
      }

      if (!res.body) {
        return {
          url: check.normalized,
          status: res.status,
          contentType: res.headers.get('content-type') || '',
          text: '',
        };
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new Error(`Ukuran response melebihi batas maksimal (${maxBytes} byte).`);
          }
          chunks.push(value);
        }
      }

      const combined = Buffer.concat(chunks);
      return {
        url: check.normalized,
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        text: combined.toString('utf8'),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Terlalu banyak redirect (maksimal ${maxRedirects}).`);
}
