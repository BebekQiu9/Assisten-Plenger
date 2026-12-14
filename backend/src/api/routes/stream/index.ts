import crypto from 'node:crypto';
import { Router } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { env } from '../../../config/env.js';
import { dbPool } from '../../../database/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import {
  connectTikTokLive,
  disconnectTikTokLive,
  getTikTokLiveStatus,
  updateTikTokConfigSchema,
  updateTikTokLiveConfig,
} from '../../../services/stream/tiktokLiveWorker.js';
import {
  buildGoogleOAuthUrl,
  disconnectYouTubeOAuth,
  exchangeGoogleCodeAndSave,
  exchangeGoogleCodeForBotToken,
  getYouTubeOAuthStatus,
} from '../../../services/stream/youtubeOAuthService.js';
import {
  getOrCreateStreamProfile,
  updateStreamProfile,
  updateStreamProfileSchema,
} from '../../../services/stream/streamProfileService.js';
import {
  createStreamCommand,
  createStreamCommandSchema,
  createStreamTimer,
  createStreamTimerSchema,
  deleteStreamCommand,
  deleteStreamTimer,
  getStreamModerationConfig,
  listStreamCommands,
  listStreamTimers,
  streamModerationSchema,
  updateStreamCommand,
  updateStreamCommandSchema,
  updateStreamModerationConfig,
  updateStreamTimer,
  updateStreamTimerSchema,
} from '../../../services/stream/streamBotService.js';
import { processStreamChatMessage } from '../../../workers/stream/streamChatEngine.js';
import {
  getOrCreateOverlayToken,
  listActivityFeedEvents,
  listAlertConfigs,
  listWidgetConfigs,
  overlayControlSchema,
  replayAlertEvent,
  rotateOverlayToken,
  testAlertSchema,
  testChatOverlaySchema,
  triggerTestAlert,
  triggerTestChatOverlay,
  updateAlertConfig,
  updateAlertConfigSchema,
  updateWidgetConfig,
  updateWidgetConfigSchema,
  type StreamAlertEventType,
  type StreamWidgetType,
} from '../../../services/stream/streamAlertsWidgetsService.js';
import { publishOverlayEvent } from '../../../services/stream/overlayEventBus.js';
import {
  connectYouTubeLive,
  disconnectYouTubeLive,
  getYouTubeLiveStatus,
} from '../../../services/stream/youtubeLiveWorker.js';

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const simulateChatSchema = z.object({
  authorName: z.string().trim().min(1).max(60).default('ViewerDemo'),
  authorRole: z
    .enum(['everyone', 'member', 'vip', 'moderator', 'broadcaster'])
    .default('everyone'),
  message: z.string().trim().min(1).max(500),
});

export const streamRouter = Router();
streamRouter.use(requireAuth);

// --- Stream Profile ---
streamRouter.get('/profile', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    res.json({
      profile,
      discordAccount: {
        discordId: req.user!.discordId,
        username: req.user!.username,
        globalName: req.user!.globalName,
      },
      platformStatus: {
        youtubeApiConfigured: Boolean(env.YOUTUBE_API_KEY),
        twitchApiConfigured: Boolean(env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET),
        kickAvailable: false,
        tiktokAvailable: false,
      },
    });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/profile', async (req, res, next) => {
  try {
    const body = updateStreamProfileSchema.parse(req.body);
    const profile = await updateStreamProfile(req.user!.id, body);
    res.json({ ok: true, profile });
  } catch (err) {
    next(err);
  }
});

// --- Stream Chat Bot: Moderation ---
streamRouter.get('/bot/moderation', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const config = await getStreamModerationConfig(profile.id);
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/bot/moderation', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = streamModerationSchema.partial().parse(req.body);
    const config = await updateStreamModerationConfig(profile.id, req.user!.id, body);
    res.json({ ok: true, config });
  } catch (err) {
    next(err);
  }
});

// --- Stream Chat Bot: Stream Custom Commands ---
streamRouter.get('/bot/commands', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const commands = await listStreamCommands(profile.id);
    res.json({ commands, total: commands.length });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/bot/commands', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = createStreamCommandSchema.parse(req.body);
    const command = await createStreamCommand(profile.id, req.user!.id, body);
    res.status(201).json({ command });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/bot/commands/:id', async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = updateStreamCommandSchema.parse(req.body);
    const command = await updateStreamCommand(profile.id, id, req.user!.id, body);
    res.json({ command });
  } catch (err) {
    next(err);
  }
});

streamRouter.delete('/bot/commands/:id', async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    await deleteStreamCommand(profile.id, id, req.user!.id);
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

// --- Stream Chat Bot: Stream Timers ---
streamRouter.get('/bot/timers', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const timers = await listStreamTimers(profile.id);
    res.json({ timers, total: timers.length });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/bot/timers', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = createStreamTimerSchema.parse(req.body);
    const timer = await createStreamTimer(profile.id, req.user!.id, body);
    res.status(201).json({ timer });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/bot/timers/:id', async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = updateStreamTimerSchema.parse(req.body);
    const timer = await updateStreamTimer(profile.id, id, req.user!.id, body);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
});

streamRouter.delete('/bot/timers/:id', async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    await deleteStreamTimer(profile.id, id, req.user!.id);
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

// --- Localhost Live Chat Simulator (tests Moderation + Stream Commands + Stream Timers) ---
streamRouter.post('/bot/simulate', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = simulateChatSchema.parse(req.body);
    const result = await processStreamChatMessage(profile, body);
    res.json({
      profileIsLive: profile.isLive,
      platform: profile.activePlatform,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

// --- Phase 4: Stream Alerts & Secure Browser Source Token ---
const eventTypeParamSchema = z.object({
  eventType: z.enum([
    'subscription',
    'super_chat',
    'tip',
    'member',
    'gifted_member',
    'jewels',
    'follow',
  ]),
});

const widgetTypeParamSchema = z.object({
  widgetType: z.enum([
    'activity_feed',
    'chat_overlay',
    'donation_goal',
    'emote_combo',
    'end_credits',
    'cloud_tts',
  ]),
});

streamRouter.get('/alerts', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const [tokenInfo, configs] = await Promise.all([
      getOrCreateOverlayToken(profile.id),
      listAlertConfigs(profile.id),
    ]);
    res.json({
      overlayToken: tokenInfo.token,
      tokenRotatedAt: tokenInfo.rotatedAt,
      configs,
    });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/alerts/:eventType', async (req, res, next) => {
  try {
    const { eventType } = eventTypeParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = updateAlertConfigSchema.parse(req.body);
    const config = await updateAlertConfig(
      profile.id,
      eventType as StreamAlertEventType,
      req.user!.id,
      body
    );
    res.json({ ok: true, config });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/alerts/test', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = testAlertSchema.parse(req.body);
    const event = await triggerTestAlert(profile.id, req.user!.id, body);
    res.status(201).json({ ok: true, event });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/alerts/token/rotate', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const rotated = await rotateOverlayToken(profile.id, req.user!.id);
    res.json({
      ok: true,
      overlayToken: rotated.token,
      tokenRotatedAt: rotated.rotatedAt,
    });
  } catch (err) {
    next(err);
  }
});

// --- Phase 4: Stream Widgets & Activity Feed ---
streamRouter.get('/widgets', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const [tokenInfo, widgets] = await Promise.all([
      getOrCreateOverlayToken(profile.id),
      listWidgetConfigs(profile.id),
    ]);
    res.json({
      overlayToken: tokenInfo.token,
      widgets,
    });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/widgets/:widgetType', async (req, res, next) => {
  try {
    const { widgetType } = widgetTypeParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = updateWidgetConfigSchema.parse(req.body);
    const widget = await updateWidgetConfig(
      profile.id,
      widgetType as StreamWidgetType,
      req.user!.id,
      body
    );
    res.json({ ok: true, widget });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/widgets/test-chat', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = testChatOverlaySchema.parse(req.body ?? {});
    const chat = triggerTestChatOverlay(profile.id, body);
    res.status(201).json({ ok: true, chat });
  } catch (err) {
    next(err);
  }
});

streamRouter.get('/widgets/activity-feed', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const events = await listActivityFeedEvents(profile.id, 30);
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/widgets/activity-feed/:id/replay', async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const result = await replayAlertEvent(profile.id, id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/widgets/activity-feed/control', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const { action } = overlayControlSchema.parse(req.body);
    publishOverlayEvent(profile.id, {
      kind: 'control',
      action,
      timestamp: new Date().toISOString(),
    });
    res.json({ ok: true, action });
  } catch (err) {
    next(err);
  }
});

// --- Phase 5: Live Stream Loyalty & Mini-Games ---
const loyaltyConfigSchema = z.object({
  enabled: z.boolean().default(true),
  currencyName: z.string().trim().min(2).max(64).default('PlengerCoins'),
  pointsPerMinute: z.coerce.number().int().min(0).max(1000).default(10),
  pointsPerChat: z.coerce.number().int().min(0).max(500).default(5),
  subMultiplier: z.coerce.number().int().min(1).max(10).default(2),
});

const adjustLoyaltySchema = z.object({
  viewerName: z.string().trim().min(1).max(120),
  delta: z.coerce.number().int().min(-100_000).max(100_000),
});

const minigameKeyParamSchema = z.object({
  gameKey: z.enum(['roulette', 'duel', 'slots', 'heist']),
});

const minigameUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  minBet: z.coerce.number().int().min(1).max(10_000).optional(),
  maxBet: z.coerce.number().int().min(10).max(100_000).optional(),
  cooldownSeconds: z.coerce.number().int().min(5).max(3600).optional(),
  winChancePercent: z.coerce.number().int().min(5).max(95).optional(),
});

const playMinigameSchema = z.object({
  gameKey: z.enum(['roulette', 'duel', 'slots', 'heist']),
  viewerName: z.string().trim().min(1).max(120),
  bet: z.coerce.number().int().min(1).max(100_000),
});

const DEFAULT_MINIGAMES: { key: 'roulette' | 'duel' | 'slots' | 'heist'; name: string; description: string }[] = [
  { key: 'roulette', name: 'Roulette', description: 'Tebak keberuntungan poin dengan risiko & hadiah seimbang.' },
  { key: 'duel', name: 'Duel', description: 'Tantang viewer lain di live chat untuk memperebutkan poin.' },
  { key: 'slots', name: 'Slots', description: 'Putar mesin slot teks di chat untuk jackpot poin.' },
  { key: 'heist', name: 'Heist', description: 'Mini-game kolaboratif viewer untuk merampok bank virtual.' },
];

streamRouter.get('/loyalty', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const [cfgRows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT * FROM stream_loyalty_configs WHERE stream_profile_id = ? LIMIT 1',
      [profile.id]
    );
    const [boardRows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT viewer_name, points, updated_at FROM stream_loyalty_balances WHERE stream_profile_id = ? ORDER BY points DESC LIMIT 50',
      [profile.id]
    );

    const r = cfgRows[0];
    res.json({
      config: r
        ? {
            enabled: Boolean(r.enabled),
            currencyName: String(r.currency_name),
            pointsPerMinute: Number(r.points_per_minute),
            pointsPerChat: Number(r.points_per_chat),
            subMultiplier: Number(r.sub_multiplier),
          }
        : loyaltyConfigSchema.parse({}),
      leaderboard: boardRows.map((b) => ({
        viewerName: String(b.viewer_name),
        points: Number(b.points),
        updatedAt: new Date(b.updated_at).toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/loyalty', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = loyaltyConfigSchema.parse(req.body);

    await dbPool.execute(
      `INSERT INTO stream_loyalty_configs (
         stream_profile_id, enabled, currency_name, points_per_minute, points_per_chat, sub_multiplier
       )
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         currency_name = VALUES(currency_name),
         points_per_minute = VALUES(points_per_minute),
         points_per_chat = VALUES(points_per_chat),
         sub_multiplier = VALUES(sub_multiplier)`,
      [
        profile.id,
        body.enabled ? 1 : 0,
        body.currencyName,
        body.pointsPerMinute,
        body.pointsPerChat,
        body.subMultiplier,
      ]
    );

    res.json({ ok: true, config: body });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/loyalty/adjust', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const { viewerName, delta } = adjustLoyaltySchema.parse(req.body);

    await dbPool.execute(
      `INSERT INTO stream_loyalty_balances (stream_profile_id, viewer_name, points)
       VALUES (?, ?, GREATEST(0, ?))
       ON DUPLICATE KEY UPDATE points = GREATEST(0, points + ?)`,
      [profile.id, viewerName, delta, delta]
    );

    const [rows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT points FROM stream_loyalty_balances WHERE stream_profile_id = ? AND viewer_name = ? LIMIT 1',
      [profile.id, viewerName]
    );
    res.json({ ok: true, viewerName, points: Number(rows[0]?.points ?? 0) });
  } catch (err) {
    next(err);
  }
});

streamRouter.get('/minigames', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const [rows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT * FROM stream_minigame_configs WHERE stream_profile_id = ?',
      [profile.id]
    );
    const byKey = new Map(rows.map((r) => [String(r.game_key), r]));

    res.json({
      minigames: DEFAULT_MINIGAMES.map((g) => {
        const r = byKey.get(g.key);
        return {
          gameKey: g.key,
          name: g.name,
          description: g.description,
          enabled: r ? Boolean(r.enabled) : true,
          minBet: r ? Number(r.min_bet) : 10,
          maxBet: r ? Number(r.max_bet) : 1000,
          cooldownSeconds: r ? Number(r.cooldown_seconds) : 30,
          winChancePercent: r ? Number(r.win_chance_percent) : 45,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

streamRouter.patch('/minigames/:gameKey', async (req, res, next) => {
  try {
    const { gameKey } = minigameKeyParamSchema.parse(req.params);
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = minigameUpdateSchema.parse(req.body);

    await dbPool.execute(
      `INSERT INTO stream_minigame_configs (
         stream_profile_id, game_key, enabled, min_bet, max_bet, cooldown_seconds, win_chance_percent
       )
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = COALESCE(?, enabled),
         min_bet = COALESCE(?, min_bet),
         max_bet = COALESCE(?, max_bet),
         cooldown_seconds = COALESCE(?, cooldown_seconds),
         win_chance_percent = COALESCE(?, win_chance_percent)`,
      [
        profile.id,
        gameKey,
        body.enabled !== undefined ? (body.enabled ? 1 : 0) : 1,
        body.minBet ?? 10,
        body.maxBet ?? 1000,
        body.cooldownSeconds ?? 30,
        body.winChancePercent ?? 45,
        body.enabled !== undefined ? (body.enabled ? 1 : 0) : null,
        body.minBet ?? null,
        body.maxBet ?? null,
        body.cooldownSeconds ?? null,
        body.winChancePercent ?? null,
      ]
    );

    res.json({ ok: true, gameKey });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/minigames/play', async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const { gameKey, viewerName, bet } = playMinigameSchema.parse(req.body);

    const [cfgRows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT * FROM stream_minigame_configs WHERE stream_profile_id = ? AND game_key = ? LIMIT 1',
      [profile.id, gameKey]
    );
    const winChance = cfgRows[0] ? Number(cfgRows[0].win_chance_percent) : 45;
    const won = Math.random() * 100 < winChance;
    const delta = won ? bet : -bet;

    await dbPool.execute(
      `INSERT INTO stream_loyalty_balances (stream_profile_id, viewer_name, points)
       VALUES (?, ?, GREATEST(0, ?))
       ON DUPLICATE KEY UPDATE points = GREATEST(0, points + ?)`,
      [profile.id, viewerName, Math.max(0, 100 + delta), delta]
    );

    const [balRows] = await dbPool.execute<RowDataPacket[]>(
      'SELECT points FROM stream_loyalty_balances WHERE stream_profile_id = ? AND viewer_name = ? LIMIT 1',
      [profile.id, viewerName]
    );

    res.json({
      ok: true,
      gameKey,
      viewerName,
      won,
      delta,
      newBalance: Number(balRows[0]?.points ?? 0),
    });
  } catch (err) {
    next(err);
  }
});

// --- Sprint 2: YouTube Live Read-Only Connection Control ---
const connectLiveSchema = z.object({
  videoUrl: z.string().trim().max(500).optional(),
  videoId: z.string().trim().max(120).optional(),
});

streamRouter.get('/live/status', async (req, res, next) => {
  try {
    const live = await getYouTubeLiveStatus(req.user!.id);
    res.json(live);
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/live/connect', async (req, res, next) => {
  try {
    const body = connectLiveSchema.parse(req.body ?? {});
    const rawInput = body.videoUrl || body.videoId || null;
    const live = await connectYouTubeLive(req.user!.id, rawInput);
    res.json({ ok: true, live });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/live/disconnect', async (req, res, next) => {
  try {
    const live = await disconnectYouTubeLive(req.user!.id);
    res.json({ ok: true, live });
  } catch (err) {
    next(err);
  }
});

// --- Sprint 3: Google / YouTube OAuth 2.0 (Nightbot Mode) ---
const GOOGLE_STATE_COOKIE = 'google_oauth_state';

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

streamRouter.get('/auth/google/status', async (req, res, next) => {
  try {
    const status = await getYouTubeOAuthStatus(req.user!.id);
    res.json(status);
  } catch (err) {
    next(err);
  }
});

streamRouter.get('/auth/google/url', (_req, res, next) => {
  try {
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
    });
    const url = buildGoogleOAuthUrl(state);
    res.json({ url });
  } catch (err) {
    next(err);
  }
});

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

streamRouter.get('/auth/google/bot-url', (req, res, next) => {
  try {
    const state = `bot_token:${crypto.randomBytes(16).toString('hex')}`;
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
    });
    const url = buildGoogleOAuthUrl(state);
    if (req.query.redirect === '1' || req.query.redirect === 'true') {
      res.redirect(url);
      return;
    }
    res.json({ url, mode: 'bot_token' });
  } catch (err) {
    next(err);
  }
});

streamRouter.get('/auth/google/connect', (_req, res, next) => {
  try {
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
    });
    const url = buildGoogleOAuthUrl(state);
    res.redirect(url);
  } catch (err) {
    next(err);
  }
});

streamRouter.get('/auth/google/callback', async (req, res) => {
  const redirectBase = `${env.FRONTEND_URL.replace(/\/$/, '')}/stream/profile`;
  const { state, code, error: oauthErr } = req.query;
  const savedState = req.cookies?.[GOOGLE_STATE_COOKIE];

  res.clearCookie(GOOGLE_STATE_COOKIE, { path: '/' });

  if (oauthErr) {
    res.redirect(`${redirectBase}?ytAuth=denied`);
    return;
  }

  if (
    typeof state !== 'string' ||
    typeof savedState !== 'string' ||
    !state ||
    !savedState ||
    !timingSafeStringEqual(state, savedState)
  ) {
    res.redirect(`${redirectBase}?ytAuth=invalid_state`);
    return;
  }

  if (typeof code !== 'string' || !code) {
    res.redirect(`${redirectBase}?ytAuth=missing_code`);
    return;
  }

  try {
    if (state.startsWith('bot_token:')) {
      const botData = await exchangeGoogleCodeForBotToken(code);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');

      const channelName = escapeHtml(botData.channelTitle || 'Akun Bot YouTube');
      const tokenLine = botData.refreshToken
        ? escapeHtml(`YOUTUBE_BOT_REFRESH_TOKEN=${botData.refreshToken}`)
        : '';
      const safeDashboardUrl = escapeHtml(redirectBase);

      res.send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Setup Global YouTube Bot — ASSISTEN PLENGER</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0b;color:#f4f4f5;font-family:Inter,system-ui,sans-serif;padding:24px;}
    .card{max-width:640px;width:100%;background:#141417;border:1px solid #27272a;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.5);}
    h1{margin:0 0 8px;font-size:20px;color:#10b981;}
    p{margin:0 0 14px;font-size:13px;line-height:1.6;color:#a1a1aa;}
    .box{width:100%;box-sizing:border-box;background:#09090b;border:1px solid #27272a;border-radius:10px;padding:12px;color:#34d399;font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;}
    .warn{background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.35);color:#fde68a;border-radius:10px;padding:10px 12px;font-size:12px;margin:14px 0;}
    .row{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;}
    button,a{display:inline-flex;align-items:center;justify-content:center;padding:9px 14px;border-radius:10px;font-size:12px;font-weight:600;text-decoration:none;cursor:pointer;border:none;}
    .primary{background:#10b981;color:#052e16;}
    .secondary{background:#18181b;color:#e4e4e7;border:1px solid #27272a;}
  </style>
</head>
<body>
  <div class="card">
    <h1>Setup Akun Bot YouTube Permanen</h1>
    <p>Otorisasi berhasil untuk akun <strong>${channelName}</strong>. Token ini <strong>tidak disimpan ke database</strong> dan <strong>tidak dicetak ke log server</strong>.</p>
    ${
      tokenLine
        ? `<textarea id="tok" class="box" rows="3" readonly>${tokenLine}</textarea>
           <div class="warn"><strong>Langkah Terakhir:</strong> Salin baris di atas lalu tempel ke file <code>backend/.env</code> Anda, kemudian restart server. Setelah itu tambahkan akun <strong>${channelName}</strong> sebagai <strong>Moderator</strong> di YouTube Studio.</div>
           <div class="row">
             <button class="primary" type="button" onclick="navigator.clipboard.writeText(document.getElementById('tok').value);this.textContent='Berhasil Disalin!'">Salin ke Clipboard</button>
             <a class="secondary" href="${safeDashboardUrl}">Kembali ke Stream Profile</a>
           </div>`
        : `<div class="warn">Google tidak mengembalikan <code>refresh_token</code> baru (akun mungkin sudah pernah memberi izin sebelumnya). Cabut akses aplikasi di Google Account Security lalu ulangi proses ini.</div>
           <div class="row"><a class="secondary" href="${safeDashboardUrl}">Kembali ke Stream Profile</a></div>`
    }
  </div>
</body>
</html>`);
      return;
    }

    await exchangeGoogleCodeAndSave(req.user!.id, code);
    res.redirect(`${redirectBase}?ytAuth=connected`);
  } catch {
    res.redirect(`${redirectBase}?ytAuth=failed`);
  }
});

streamRouter.post('/auth/google/disconnect', async (req, res, next) => {
  try {
    await disconnectYouTubeOAuth(req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- TikTok Live Reader & Safe Bot Sender ---
streamRouter.get('/tiktok/status', async (req, res, next) => {
  try {
    const tiktok = await getTikTokLiveStatus(req.user!.id);
    res.json(tiktok);
  } catch (err) {
    next(err);
  }
});

streamRouter.put('/tiktok/config', async (req, res, next) => {
  try {
    const body = updateTikTokConfigSchema.parse(req.body ?? {});
    const tiktok = await updateTikTokLiveConfig(req.user!.id, body);
    res.json({ ok: true, tiktok });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/tiktok/connect', async (req, res, next) => {
  try {
    const tiktok = await connectTikTokLive(req.user!.id);
    res.json({ ok: true, tiktok });
  } catch (err) {
    next(err);
  }
});

streamRouter.post('/tiktok/disconnect', async (req, res, next) => {
  try {
    const tiktok = await disconnectTikTokLive(req.user!.id);
    res.json({ ok: true, tiktok });
  } catch (err) {
    next(err);
  }
});
