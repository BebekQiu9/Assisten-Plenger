import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TikTokOutboundQueue,
  decryptTikTokBotSession,
  encryptTikTokBotSession,
  normalizeTikTokChatEvent,
  normalizeTikTokGiftEvent,
  normalizeTikTokUsername,
} from '../services/stream/tiktokLiveWorker.js';
import { sanitizeDesktopChatConfig } from '../services/stream/streamAlertsWidgetsService.js';
import {
  publishOverlayEvent,
  subscribeOverlayEvents,
  type OverlayBroadcastPayload,
} from '../services/stream/overlayEventBus.js';

test('TikTok Bot Session: encrypts & decrypts with AES-256-GCM and rejects tampered ciphertext', () => {
  const secret = 'sessionid=demo_secret_token_987654321';
  const encrypted = encryptTikTokBotSession(secret);
  assert.notEqual(encrypted, secret);
  assert.ok(!encrypted.includes('demo_secret_token'));
  assert.equal(decryptTikTokBotSession(encrypted), secret);

  const tampered = `${encrypted.slice(0, -4)}AAAA`;
  assert.equal(decryptTikTokBotSession(tampered), null);
  assert.equal(normalizeTikTokUsername('  @@BlankBoyz.Live! '), 'BlankBoyz.Live');
});

test('TikTok Events: normalizes chat & gift and isolates overlayEventBus per streamProfileId', () => {
  const chat = normalizeTikTokChatEvent({
    msgId: 'tt-msg-1',
    comment: '!discord halo bang!',
    nickname: 'RakaTikTok',
    isModerator: true,
  });
  assert.ok(chat);
  assert.equal(chat.platform, 'tiktok');
  assert.equal(chat.authorName, 'RakaTikTok');
  assert.equal(chat.authorRole, 'moderator');
  assert.equal(chat.message, '!discord halo bang!');

  const gift = normalizeTikTokGiftEvent({
    nickname: 'SultanTT',
    giftName: 'Rose',
    repeatCount: 5,
    diamondCount: 1,
  });
  assert.ok(gift);
  assert.equal(gift.senderName, 'SultanTT');
  assert.equal(gift.diamondCount, 5);
  assert.ok(gift.amountDisplay.includes('5x Rose'));

  const profileAEvents: OverlayBroadcastPayload[] = [];
  const profileBEvents: OverlayBroadcastPayload[] = [];
  const unsubA = subscribeOverlayEvents(7001, (ev) => profileAEvents.push(ev));
  const unsubB = subscribeOverlayEvents(7002, (ev) => profileBEvents.push(ev));

  publishOverlayEvent(7001, { kind: 'chat_message', chat });
  unsubA();
  unsubB();

  assert.equal(profileAEvents.length, 1);
  assert.equal(profileBEvents.length, 0);
  assert.equal(
    profileAEvents[0].kind === 'chat_message' ? profileAEvents[0].chat.platform : null,
    'tiktok'
  );
});

test('TikTok Outbound Queue & Platform Filter: enforces cooldowns, rate-limit gap, pause, and overlay filter', () => {
  const queue = new TikTokOutboundQueue(3000, 15000, 180000);
  const t0 = 1_000_000;

  // Command enqueue succeeds first time, blocked within 15s cooldown
  assert.equal(queue.enqueue({ kind: 'command', commandKey: '!discord', text: 'Join Discord!' }, t0), true);
  assert.equal(queue.enqueue({ kind: 'command', commandKey: '!discord', text: 'Join Discord!' }, t0 + 5000), false);
  // Different command is allowed
  assert.equal(queue.enqueue({ kind: 'command', commandKey: '!rules', text: 'Be nice!' }, t0 + 5000), true);

  // Timer blocked when room has < 2 incoming chats
  assert.equal(queue.enqueue({ kind: 'timer', text: 'Follow channel!' }, t0 + 200_000), false);
  queue.recordIncomingChat();
  queue.recordIncomingChat();
  assert.equal(queue.enqueue({ kind: 'timer', text: 'Follow channel!' }, t0 + 200_000), true);

  // Dequeue respects 3000ms min gap
  const first = queue.dequeueReady(t0 + 200_000);
  assert.equal(first?.text, 'Join Discord!');
  assert.equal(queue.dequeueReady(t0 + 201_000), null);
  const second = queue.dequeueReady(t0 + 203_500);
  assert.equal(second?.text, 'Be nice!');

  // Pause clears & blocks queue on session_expired
  queue.pause('session_expired');
  assert.equal(queue.size(), 0);
  assert.equal(queue.enqueue({ kind: 'command', commandKey: '!hi', text: 'Halo' }, t0 + 250_000), false);

  // Overlay platformFilter sanitization
  assert.equal(sanitizeDesktopChatConfig({ platformFilter: 'tiktok', showPlatformBadge: true }).platformFilter, 'tiktok');
  assert.equal(sanitizeDesktopChatConfig({ platformFilter: 'youtube' }).platformFilter, 'youtube');
  assert.equal(sanitizeDesktopChatConfig({ platformFilter: 'invalid' }).platformFilter, 'all');
});
