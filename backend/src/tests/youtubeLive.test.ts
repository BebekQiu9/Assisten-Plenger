import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectNewSubscribers,
  extractYouTubeVideoId,
  mapYouTubeEventToAlert,
  type YouTubeLiveChatItem,
} from '../services/stream/youtubeLiveWorker.js';
import {
  buildYouTubeChatReplyPayload,
  buildYouTubeTimeoutPayload,
  decryptOAuthSecret,
  encryptOAuthSecret,
  parseYouTubeRecentSubscribers,
  resolveYouTubeBotTokenSource,
} from '../services/stream/youtubeOAuthService.js';
import { buildYouTubeLiveAnnouncementEmbed } from '../services/stream/discordLiveAnnouncementService.js';
import {
  renderAlertText,
  sanitizeAlertSettings,
  sanitizeDesktopChatConfig,
  sanitizeOverlayCss,
  sanitizeWidgetSettings,
} from '../services/stream/streamAlertsWidgetsService.js';
import {
  publishOverlayEvent,
  subscribeOverlayEvents,
  type OverlayBroadcastPayload,
} from '../services/stream/overlayEventBus.js';

test('YouTube Live: extractYouTubeVideoId parses raw IDs and all YouTube Live URL formats', () => {
  assert.equal(extractYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=10'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://studio.youtube.com/video/dQw4w9WgXcQ/livestreaming'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('invalid-short'), null);
});

test('YouTube Live: mapYouTubeEventToAlert maps Super Chat, Super Sticker, Member, Milestone, and Gift Sub', () => {
  const superChat: YouTubeLiveChatItem = {
    id: 'msg-1',
    snippet: {
      type: 'superChatEvent',
      superChatDetails: { amountDisplayString: 'Rp 50.000', userComment: 'Semangat live!' },
    },
    authorDetails: { displayName: 'Budi' },
  };
  const scRes = mapYouTubeEventToAlert(superChat);
  assert.equal(scRes?.eventType, 'super_chat');
  assert.equal(scRes?.actorName, 'Budi');
  assert.equal(scRes?.amountDisplay, 'Rp 50.000');
  assert.equal(scRes?.message, 'Semangat live!');

  const sticker: YouTubeLiveChatItem = {
    id: 'msg-2',
    snippet: {
      type: 'superStickerEvent',
      superStickerDetails: {
        amountDisplayString: 'Rp 20.000',
        superStickerMetadata: { altText: 'Hyped Cat' },
      },
    },
    authorDetails: { displayName: 'Siti' },
  };
  assert.equal(mapYouTubeEventToAlert(sticker)?.eventType, 'super_chat');

  const newMember: YouTubeLiveChatItem = {
    id: 'msg-3',
    snippet: { type: 'newSponsorEvent', newSponsorDetails: { memberLevelName: 'VIP Plenger' } },
    authorDetails: { displayName: 'Agus' },
  };
  assert.equal(mapYouTubeEventToAlert(newMember)?.eventType, 'member');

  const giftSub: YouTubeLiveChatItem = {
    id: 'msg-4',
    snippet: {
      type: 'membershipGiftingEvent',
      membershipGiftingDetails: { giftMembershipsCount: 5, giftMembershipsLevelName: 'Tier 1' },
    },
    authorDetails: { displayName: 'Sultan' },
  };
  const giftRes = mapYouTubeEventToAlert(giftSub);
  assert.equal(giftRes?.eventType, 'gifted_member');
  assert.equal(giftRes?.amountDisplay, '5x');

  const regularChat: YouTubeLiveChatItem = {
    id: 'msg-5',
    snippet: { type: 'textMessageEvent', textMessageDetails: { messageText: 'Halo semua' } },
    authorDetails: { displayName: 'Andi' },
  };
  assert.equal(mapYouTubeEventToAlert(regularChat), null);
});

test('YouTube OAuth: AES-256-GCM encrypts and decrypts OAuth tokens and rejects tampered ciphertext', () => {
  const sample = 'ya29.test-token-value-1234567890';
  const enc = encryptOAuthSecret(sample);
  assert.notEqual(enc, sample);
  assert.equal(decryptOAuthSecret(enc), sample);
  assert.equal(decryptOAuthSecret(`${enc.slice(0, -2)}xx`), null);
  assert.equal(decryptOAuthSecret('invalid'), null);
});

test('YouTube Nightbot: builds valid liveChat reply and temporary timeout payloads', () => {
  const reply = buildYouTubeChatReplyPayload('chat-123', 'Halo semua!'.repeat(30));
  assert.equal(reply.snippet.liveChatId, 'chat-123');
  assert.equal(reply.snippet.type, 'textMessageEvent');
  assert.ok(reply.snippet.textMessageDetails.messageText.length <= 200);

  const ban = buildYouTubeTimeoutPayload('chat-123', 'UCabc123', 120);
  assert.equal(ban.snippet.liveChatId, 'chat-123');
  assert.equal(ban.snippet.type, 'temporary');
  assert.equal(ban.snippet.banDurationSeconds, 120);
  assert.equal(ban.snippet.bannedUserDetails.channelId, 'UCabc123');
});

test('YouTube Live Discord Announcement: builds default and custom template embeds with stream URL', () => {
  const defaultEmbed = buildYouTubeLiveAnnouncementEmbed({
    videoId: 'dQw4w9WgXcQ',
    liveTitle: 'Mabar Malam Minggu',
    channelTitle: 'BlankBoyz Live',
    serverName: 'Matias VS Everybody',
  });
  assert.ok(defaultEmbed.title.includes('Mabar Malam Minggu'));
  assert.equal(defaultEmbed.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.ok(defaultEmbed.description.includes('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
  assert.equal(defaultEmbed.imageUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

  const customEmbed = buildYouTubeLiveAnnouncementEmbed({
    videoId: 'dQw4w9WgXcQ',
    liveTitle: 'Mabar Malam Minggu',
    channelTitle: 'BlankBoyz Live',
    serverName: 'Matias VS Everybody',
    templateJson: {
      title: 'LIVE: {{title}}',
      description: 'Tonton {{author}} di {{url}}',
      color: '#10b981',
    },
  });
  assert.equal(customEmbed.title, 'LIVE: Mabar Malam Minggu');
  assert.equal(customEmbed.description, 'Tonton BlankBoyz Live di https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});

test('YouTube Subscribers: parses subscriptions.list and separates baseline from newly detected subscribers', () => {
  const apiResponse = {
    items: [
      {
        subscriberSnippet: {
          channelId: 'UC_OLD_1',
          title: 'OldSub1',
          thumbnails: { default: { url: 'https://yt3.ggpht.com/old1.jpg' } },
        },
      },
      {
        subscriberSnippet: {
          channelId: 'UC_OLD_2',
          title: 'OldSub2',
        },
      },
      {
        // duplicate channelId should be ignored by parser
        subscriberSnippet: {
          channelId: 'UC_OLD_1',
          title: 'OldSub1 Dup',
        },
      },
    ],
  };

  const parsedBaseline = parseYouTubeRecentSubscribers(apiResponse);
  assert.equal(parsedBaseline.length, 2);
  assert.equal(parsedBaseline[0].channelId, 'UC_OLD_1');
  assert.equal(parsedBaseline[0].thumbnailUrl, 'https://yt3.ggpht.com/old1.jpg');

  const seen = new Set<string>();
  // First poll (baseline) must NOT trigger alerts
  const baselineAlerts = detectNewSubscribers(parsedBaseline, seen, true);
  assert.equal(baselineAlerts.length, 0);
  assert.equal(seen.size, 2);

  // Second poll with 1 new subscriber + 1 old subscriber
  const secondPoll = parseYouTubeRecentSubscribers({
    items: [
      { subscriberSnippet: { channelId: 'UC_NEW_99', title: 'RakaNewSub' } },
      { subscriberSnippet: { channelId: 'UC_OLD_1', title: 'OldSub1' } },
    ],
  });
  const newAlerts = detectNewSubscribers(secondPoll, seen, false);
  assert.equal(newAlerts.length, 1);
  assert.equal(newAlerts[0].channelId, 'UC_NEW_99');
  assert.equal(newAlerts[0].title, 'RakaNewSub');

  // Third poll with same UC_NEW_99 must be deduplicated
  const repeatAlerts = detectNewSubscribers(secondPoll, seen, false);
  assert.equal(repeatAlerts.length, 0);
});

test('OBS Overlay Sanitization: strips XSS/dangerous CSS & unsafe media URLs while keeping valid visual settings', () => {
  const maliciousCss = `
    </style><script>alert(1)</script>
    @import url("https://evil.test/x.css");
    .overlay-alert-card {
      background: expression(alert(1));
      behavior: url(xss.htc);
      border-radius: 20px;
      background-image: url("javascript:alert(1)");
    }
  `;
  const cleanCss = sanitizeOverlayCss(maliciousCss);
  assert.ok(!cleanCss.includes('<script'));
  assert.ok(!cleanCss.includes('</style'));
  assert.ok(!cleanCss.includes('@import'));
  assert.ok(!cleanCss.includes('expression('));
  assert.ok(!cleanCss.includes('javascript:'));
  assert.ok(!cleanCss.includes('behavior:'));
  assert.ok(cleanCss.includes('border-radius: 20px;'));

  const alertCfg = sanitizeAlertSettings({
    accentColor: '#10b981',
    textColor: 'not-a-color',
    fontSize: 99,
    soundVolume: 150,
    imageUrl: 'javascript:alert(1)',
    soundUrl: 'https://cdn.example.com/sfx.mp3',
    cardStyle: 'neon',
    animationIn: 'bounce',
    customCss: '<script>x()</script>.overlay-alert-card { color: red; }',
  });
  assert.equal(alertCfg.accentColor, '#10b981');
  assert.equal(alertCfg.textColor, '#ffffff');
  assert.equal(alertCfg.fontSize, 40);
  assert.equal(alertCfg.soundVolume, 100);
  assert.equal(alertCfg.imageUrl, '');
  assert.equal(alertCfg.soundUrl, 'https://cdn.example.com/sfx.mp3');
  assert.equal(alertCfg.cardStyle, 'neon');
  assert.equal(alertCfg.animationIn, 'bounce');
  assert.ok(!String(alertCfg.customCss).includes('<script'));

  const chatCfg = sanitizeWidgetSettings('chat_overlay', {
    themePreset: 'dark_terminal',
    fontSize: 18,
    direction: 'top_down',
    maxMessages: 20,
    hideAfterSeconds: 45,
    showAvatar: false,
    showPlatformBadge: true,
    customCss: '@import "evil.css"; .overlay-chat-item { opacity: 0.95; }',
  });
  assert.equal(chatCfg.themePreset, 'dark_terminal');
  assert.equal(chatCfg.fontSize, 18);
  assert.equal(chatCfg.direction, 'top_down');
  assert.equal(chatCfg.maxMessages, 20);
  assert.equal(chatCfg.hideAfterSeconds, 45);
  assert.equal(chatCfg.showAvatar, false);
  assert.ok(!String(chatCfg.customCss).includes('@import'));
  assert.ok(String(chatCfg.customCss).includes('opacity: 0.95'));
});

test('YouTube Bot Identity: prioritizes global YOUTUBE_BOT_REFRESH_TOKEN over streamer fallback', () => {
  // Global bot token present -> always global_bot even if streamer is also connected
  assert.equal(resolveYouTubeBotTokenSource('1//dummy-refresh-token', true), 'global_bot');
  assert.equal(resolveYouTubeBotTokenSource('1//dummy-refresh-token', false), 'global_bot');

  // Empty/whitespace global bot token -> falls back to streamer OAuth only if connected
  assert.equal(resolveYouTubeBotTokenSource('', true), 'streamer_fallback');
  assert.equal(resolveYouTubeBotTokenSource('   ', true), 'streamer_fallback');
  assert.equal(resolveYouTubeBotTokenSource(undefined, true), 'streamer_fallback');

  // Neither configured -> none (read-only API key mode)
  assert.equal(resolveYouTubeBotTokenSource('', false), 'none');
  assert.equal(resolveYouTubeBotTokenSource(undefined, false), 'none');
});

test('Alert Message Formatting: substitutes {user}, {amount}, {message}, {tier}, and {platform}', () => {
  const rendered = renderAlertText(
    '{user} mengirim {amount} ({tier}) di {platform}: {message}',
    'SultanMabar',
    'Super Chat',
    'Rp 50.000',
    'Semangat live bang!',
    'YouTube'
  );
  assert.equal(
    rendered,
    'SultanMabar mengirim Rp 50.000 (Rp 50.000) di YouTube: Semangat live bang!'
  );

  // Legacy {actor} placeholder remains supported
  const legacy = renderAlertText('{actor} baru saja subscribe!', 'RakaGamerID', 'Subscription', null);
  assert.equal(legacy, 'RakaGamerID baru saja subscribe!');
});

test('Discord Custom Embed: renders {title}, {url}, {channel}, {platform} and respects visibility toggles', () => {
  const custom = buildYouTubeLiveAnnouncementEmbed({
    videoId: 'dQw4w9WgXcQ',
    liveTitle: 'Push Rank Malam Minggu',
    channelTitle: 'BlankBoyz Live',
    serverName: 'Matias VS Everybody',
    customEmbed: {
      enabled: true,
      title: '🔥 {channel} LIVE: {title}',
      description: 'Tonton di {platform}: {url}',
      color: '#00ff00',
      showThumbnail: false,
      showLink: false,
      showTimestamp: false,
    },
  });

  assert.equal(custom.title, '🔥 BlankBoyz Live LIVE: Push Rank Malam Minggu');
  assert.equal(custom.description, 'Tonton di YouTube: https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(custom.color, '#00ff00');
  assert.equal(custom.imageUrl, '');
  assert.equal(custom.url, '');
  assert.equal(custom.timestamp, false);
});

test('Desktop Transparent Chat Overlay: sanitizes config & broadcasts overlay:config_updated in real-time', () => {
  const cfg = sanitizeDesktopChatConfig({
    fontFamily: 'JetBrains Mono',
    fontSize: 18,
    textColor: '#FFFFFF',
    authorColor: '#00FF00',
    badgeColors: { owner: '#f59e0b', moderator: '#38bdf8', member: '#10b981', donator: '#ec4899' },
    backgroundColor: 'rgba(0, 0, 0, 0)',
    borderRadius: 12,
    maxMessages: 30,
    autoFadeSeconds: 20,
    chatDirection: 'top',
    showTimestamps: true,
    showAvatars: false,
    customCss: '<script>alert(1)</script>.desktop-chat-item { backdrop-filter: blur(4px); }',
  });

  assert.equal(cfg.fontFamily, 'JetBrains Mono');
  assert.equal(cfg.backgroundColor, 'rgba(0, 0, 0, 0)');
  assert.equal(cfg.autoFadeSeconds, 20);
  assert.equal(cfg.chatDirection, 'top');
  assert.equal(cfg.showTimestamps, true);
  assert.equal(cfg.showAvatars, false);
  assert.ok(!cfg.customCss.includes('<script'));
  assert.ok(cfg.customCss.includes('backdrop-filter: blur(4px);'));

  const received: OverlayBroadcastPayload[] = [];
  const unsub = subscribeOverlayEvents(9991, (ev) => received.push(ev));
  publishOverlayEvent(9991, {
    kind: 'overlay:config_updated',
    config: cfg as unknown as Record<string, unknown>,
    timestamp: new Date().toISOString(),
  });
  unsub();

  assert.equal(received.length, 1);
  assert.equal(received[0].kind, 'overlay:config_updated');
});
