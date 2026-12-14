import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlockedIp,
  isPrivateIpv4,
  isPrivateIpv6,
  validateExternalHttpUrl,
} from '../utils/ssrf.js';
import { createSessionToken, verifySessionToken } from '../auth/session.js';
import { buildStatsCsv, formatDateInTimezone, type ServerStatsResponse } from '../services/discordStatsService.js';
import { publishOverlayEvent, subscribeOverlayEvents } from '../services/stream/overlayEventBus.js';

test('SSRF: blocks private, loopback, CGNAT, and cloud metadata IPv4 addresses', () => {
  assert.equal(isPrivateIpv4('127.0.0.1'), true);
  assert.equal(isPrivateIpv4('10.0.0.5'), true);
  assert.equal(isPrivateIpv4('169.254.169.254'), true);
  assert.equal(isPrivateIpv4('172.16.0.1'), true);
  assert.equal(isPrivateIpv4('192.168.1.1'), true);
  assert.equal(isPrivateIpv4('100.64.0.1'), true);
  assert.equal(isPrivateIpv4('8.8.8.8'), false);
});

test('SSRF: blocks IPv6 loopback, ULA, link-local, transition ranges, and hex IPv4-mapped bypasses', () => {
  assert.equal(isPrivateIpv6('::1'), true);
  assert.equal(isPrivateIpv6('0:0:0:0:0:0:0:1'), true);
  assert.equal(isPrivateIpv6('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpv6('::ffff:7f00:1'), true); // WHATWG canonicalized 127.0.0.1
  assert.equal(isPrivateIpv6('::ffff:a9fe:a9fe'), true); // WHATWG canonicalized 169.254.169.254
  assert.equal(isPrivateIpv6('64:ff9b::1'), true);
  assert.equal(isPrivateIpv6('2002:c000:0204::1'), true);
  assert.equal(isPrivateIpv6('fc00::1'), true);
  assert.equal(isPrivateIpv6('fe80::1'), true);
  assert.equal(isBlockedIp('2606:4700:4700::1111'), false);
});

test('SSRF: validateExternalHttpUrl blocks hex IPv6-mapped URLs and non-standard ports', () => {
  assert.equal(validateExternalHttpUrl('http://[::ffff:127.0.0.1]/admin').valid, false);
  assert.equal(validateExternalHttpUrl('http://[::ffff:169.254.169.254]/latest/meta-data/').valid, false);
  assert.equal(validateExternalHttpUrl('https://example.com:3306/feed').valid, false);
  assert.equal(validateExternalHttpUrl('file:///etc/passwd').valid, false);
  assert.equal(validateExternalHttpUrl('https://www.youtube.com/feeds/videos.xml').valid, true);
});

test('Session: creates, verifies, and rejects tampered HMAC session tokens', () => {
  const token = createSessionToken(42, '123456789012345678');
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 42);
  assert.equal(payload.discordId, '123456789012345678');

  const tampered = `${token.slice(0, -2)}aa`;
  assert.equal(verifySessionToken(tampered), null);
  assert.equal(verifySessionToken('invalid.token.value'), null);
});

test('Discord Stats: formats timezone date and exports valid CSV', () => {
  const iso = formatDateInTimezone(new Date('2026-12-04T00:00:00Z'), 'Asia/Jakarta');
  assert.equal(iso, '2026-12-04');

  const sample: ServerStatsResponse = {
    serverId: 1,
    range: 'today',
    timezone: 'Asia/Jakarta',
    trackingSince: '2026-12-04',
    excludesBots: true,
    compare: false,
    metrics: {
      members: { value: 105, online: 23, changePercent: null },
      joined: { value: 4, changePercent: null },
      left: { value: 1, changePercent: null },
      netGrowth: { value: 3, changePercent: null },
      messages: { value: 120, changePercent: null },
      avgDailyActiveChatters: { value: 18, changePercent: null },
      automodActions: { value: 2, changePercent: null },
      modActions: { value: 1, changePercent: null },
    },
    series: [
      {
        date: '2026-12-04',
        memberCount: 105,
        onlineCount: 23,
        joins: 4,
        leaves: 1,
        netGrowth: 3,
        messages: 120,
        activeChatters: 18,
        automodActions: 2,
        modActions: 1,
      },
    ],
  };

  const csv = buildStatsCsv(sample);
  assert.ok(csv.startsWith('date,member_count,online_count,joins,leaves,net_growth,messages'));
  assert.ok(csv.includes('2026-12-04,105,23,4,1,3,120,18,2,1'));
});

test('Overlay Event Bus: isolates broadcasts per streamProfileId and unsubscribes cleanly', () => {
  const receivedA: string[] = [];
  const receivedB: string[] = [];

  const unsubA = subscribeOverlayEvents(101, (p) => receivedA.push(p.kind));
  const unsubB = subscribeOverlayEvents(202, (p) => receivedB.push(p.kind));

  publishOverlayEvent(101, { kind: 'control', action: 'skip', timestamp: '2026-12-04T00:00:00Z' });
  assert.deepEqual(receivedA, ['control']);
  assert.deepEqual(receivedB, []);

  unsubA();
  publishOverlayEvent(101, { kind: 'control', action: 'mute', timestamp: '2026-12-04T00:00:01Z' });
  assert.deepEqual(receivedA, ['control']);

  unsubB();
});
