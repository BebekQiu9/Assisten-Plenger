import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env, getConfiguredAllowedOrigins } from '../../config/env.js';
import { dbPool } from '../../database/pool.js';
import { clearSessionCookie, setSessionCookie } from '../../auth/session.js';
import { requireAuth } from '../middleware/auth.js';
import { recordActivityLog } from '../../services/activityLogService.js';
import { classifyDatabaseError, extractErrorMessage } from '../../utils/errors.js';
import { hasFrontendBuild } from '../../app.js';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const PERM_ADMINISTRATOR = 0x8n;
const PERM_MANAGE_GUILD = 0x20n;
const RETURN_ORIGIN_COOKIE = 'oauth_return_origin';

interface DiscordTokenResponse {
  access_token: string;
  token_type: string;
}

interface DiscordUserResponse {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  email?: string | null;
}

interface DiscordGuildResponse {
  id: string;
  name: string;
  icon?: string | null;
  owner: boolean;
  permissions: string;
}

interface IdRow extends RowDataPacket {
  id: number;
}

function getAllowedRedirectOrigins(req: Request): Set<string> {
  const origins = getConfiguredAllowedOrigins();
  if (hasFrontendBuild()) {
    const host = req.get('host');
    if (host) {
      origins.add(`${req.protocol}://${host}`);
    }
  }
  return origins;
}

function resolveSafeRedirectOrigin(req: Request, candidate?: string | null): string {
  const allowed = getAllowedRedirectOrigins(req);
  if (candidate) {
    try {
      const parsed = new URL(candidate).origin;
      if (allowed.has(parsed)) {
        return parsed;
      }
    } catch {
      // ignore malformed origin
    }
  }
  if (hasFrontendBuild()) {
    return env.API_URL.replace(/\/$/, '');
  }
  return env.FRONTEND_URL.replace(/\/$/, '');
}

function respondCallbackError(
  req: Request,
  res: Response,
  redirectOrigin: string,
  statusCode: number,
  code: string,
  message: string
) {
  const acceptsHtml = req.accepts(['html', 'json']) === 'html';
  if (acceptsHtml) {
    const target = new URL('/servers', redirectOrigin);
    target.searchParams.set('authError', code);
    target.searchParams.set('authMessage', message);
    res.redirect(target.toString());
    return;
  }

  res.status(statusCode).json({
    error: code,
    message,
  });
}

export const authRouter = Router();

authRouter.get('/discord', (req, res) => {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_REDIRECT_URI) {
    console.warn('[auth] Discord OAuth2 requested but DISCORD_CLIENT_ID or DISCORD_REDIRECT_URI is missing.');
    res.status(503).json({
      error: 'OAUTH_NOT_CONFIGURED',
      message: 'Kredensial Discord OAuth2 (DISCORD_CLIENT_ID / DISCORD_REDIRECT_URI) belum dikonfigurasi di backend/.env.',
    });
    return;
  }

  const state = crypto.randomBytes(16).toString('hex');
  const isHttps =
    req.secure ||
    req.get('x-forwarded-proto') === 'https' ||
    env.API_URL.startsWith('https://') ||
    env.NODE_ENV === 'production';
  const cookieOpts = {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax' as const,
    maxAge: 10 * 60 * 1000,
    path: '/',
  };

  res.cookie('oauth_state', state, cookieOpts);

  const referer = req.get('referer');
  if (referer) {
    const safeOrigin = resolveSafeRedirectOrigin(req, referer);
    res.cookie(RETURN_ORIGIN_COOKIE, safeOrigin, cookieOpts);
  }

  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: env.DISCORD_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify guilds',
    state,
  });

  res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
});

authRouter.get('/callback', async (req, res) => {
  const { state, code, error: oauthError, error_description: oauthErrorDesc } = req.query;
  const savedState = req.cookies?.oauth_state;
  const savedReturnOrigin = typeof req.cookies?.[RETURN_ORIGIN_COOKIE] === 'string'
    ? req.cookies[RETURN_ORIGIN_COOKIE]
    : null;
  const redirectOrigin = resolveSafeRedirectOrigin(req, savedReturnOrigin);

  res.clearCookie('oauth_state', { path: '/' });
  res.clearCookie(RETURN_ORIGIN_COOKIE, { path: '/' });

  if (typeof oauthError === 'string' && oauthError) {
    const desc = typeof oauthErrorDesc === 'string' ? oauthErrorDesc : 'Login Discord dibatalkan atau ditolak.';
    console.warn(`[auth] Discord OAuth2 returned error=${oauthError}: ${desc}`);
    respondCallbackError(req, res, redirectOrigin, 400, 'OAUTH_DENIED', desc);
    return;
  }

  if (!state || !savedState || state !== savedState) {
    console.warn('[auth] OAuth2 callback rejected: invalid or expired oauth_state cookie.');
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      400,
      'INVALID_OAUTH_STATE',
      'State OAuth2 tidak valid atau sudah kedaluwarsa. Silakan coba login ulang.'
    );
    return;
  }

  if (typeof code !== 'string' || !code) {
    console.warn('[auth] OAuth2 callback rejected: missing authorization code.');
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      400,
      'MISSING_CODE',
      'Kode otorisasi Discord tidak ditemukan pada callback.'
    );
    return;
  }

  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.DISCORD_REDIRECT_URI) {
    console.error('[auth] OAuth2 callback failed: missing DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, or DISCORD_REDIRECT_URI.');
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      503,
      'OAUTH_NOT_CONFIGURED',
      'Kredensial Discord OAuth2 belum lengkap di backend/.env.'
    );
    return;
  }

  let tokenData: DiscordTokenResponse;
  try {
    const tokenRes = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        client_secret: env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: env.DISCORD_REDIRECT_URI,
      }),
    });

    if (!tokenRes.ok) {
      const errBody = (await tokenRes.json().catch(() => null)) as
        | { error?: string; error_description?: string }
        | null;
      console.error(
        `[auth] Discord token exchange failed (HTTP ${tokenRes.status}): ${errBody?.error ?? 'unknown'} - ${errBody?.error_description ?? 'no description'}`
      );
      respondCallbackError(
        req,
        res,
        redirectOrigin,
        502,
        'DISCORD_TOKEN_EXCHANGE_FAILED',
        'Gagal menukar kode otorisasi dengan Discord. Pastikan DISCORD_REDIRECT_URI dan DISCORD_CLIENT_SECRET cocok dengan Discord Developer Portal.'
      );
      return;
    }

    tokenData = (await tokenRes.json()) as DiscordTokenResponse;
  } catch (err) {
    console.error(`[auth] Network error during Discord token exchange: ${extractErrorMessage(err)}`);
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      502,
      'DISCORD_UNREACHABLE',
      'Tidak dapat menghubungi server Discord untuk verifikasi login.'
    );
    return;
  }

  let discordUser: DiscordUserResponse;
  let discordGuilds: DiscordGuildResponse[] = [];
  try {
    const authHeaders = { Authorization: `Bearer ${tokenData.access_token}` };
    const [userRes, guildsRes] = await Promise.all([
      fetch(`${DISCORD_API_BASE}/users/@me`, { headers: authHeaders }),
      fetch(`${DISCORD_API_BASE}/users/@me/guilds`, { headers: authHeaders }),
    ]);

    if (!userRes.ok) {
      console.error(`[auth] Discord /users/@me failed with HTTP ${userRes.status}`);
      respondCallbackError(
        req,
        res,
        redirectOrigin,
        502,
        'DISCORD_USER_FETCH_FAILED',
        'Gagal mengambil profil pengguna dari Discord.'
      );
      return;
    }

    discordUser = (await userRes.json()) as DiscordUserResponse;
    if (guildsRes.ok) {
      discordGuilds = (await guildsRes.json()) as DiscordGuildResponse[];
    } else {
      console.warn(`[auth] Discord /users/@me/guilds returned HTTP ${guildsRes.status}; continuing with empty guild sync.`);
    }
  } catch (err) {
    console.error(`[auth] Network error fetching Discord profile/guilds: ${extractErrorMessage(err)}`);
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      502,
      'DISCORD_UNREACHABLE',
      'Gagal mengambil data profil/server dari Discord API.'
    );
    return;
  }

  try {
    await dbPool.execute<ResultSetHeader>(
      `INSERT INTO users (discord_id, username, global_name, avatar, email)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         username = VALUES(username),
         global_name = VALUES(global_name),
         avatar = VALUES(avatar),
         email = COALESCE(VALUES(email), email)`,
      [
        discordUser.id,
        discordUser.username,
        discordUser.global_name ?? null,
        discordUser.avatar ?? null,
        discordUser.email ?? null,
      ]
    );

    const [userRows] = await dbPool.execute<IdRow[]>(
      'SELECT id FROM users WHERE discord_id = ? LIMIT 1',
      [discordUser.id]
    );

    if (!userRows[0]) {
      throw new Error('User record not found immediately after upsert.');
    }

    const userId = Number(userRows[0].id);

    for (const guild of discordGuilds) {
      let perms = 0n;
      try {
        perms = BigInt(guild.permissions || '0');
      } catch {
        perms = 0n;
      }

      const canManage =
        guild.owner ||
        (perms & PERM_ADMINISTRATOR) === PERM_ADMINISTRATOR ||
        (perms & PERM_MANAGE_GUILD) === PERM_MANAGE_GUILD;

      if (!canManage) continue;

      await dbPool.execute<ResultSetHeader>(
        `INSERT INTO servers (discord_guild_id, name, icon, owner_discord_id, bot_present)
         VALUES (?, ?, ?, ?, 0)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           icon = VALUES(icon)`,
        [
          guild.id,
          guild.name,
          guild.icon ?? null,
          guild.owner ? discordUser.id : '0',
        ]
      );

      const [serverRows] = await dbPool.execute<IdRow[]>(
        'SELECT id FROM servers WHERE discord_guild_id = ? LIMIT 1',
        [guild.id]
      );

      if (!serverRows[0]) continue;
      const serverId = Number(serverRows[0].id);
      const role = guild.owner ? 'owner' : 'administrator';

      await dbPool.execute<ResultSetHeader>(
        `INSERT INTO server_memberships (user_id, server_id, permission_snapshot, role)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           permission_snapshot = VALUES(permission_snapshot),
           role = VALUES(role)`,
        [userId, serverId, guild.permissions || '0', role]
      );
    }

    await recordActivityLog({
      actorUserId: userId,
      action: 'auth.login',
      category: 'auth',
      metadata: { discordId: discordUser.id, syncedGuilds: discordGuilds.length },
    });

    setSessionCookie(res, userId, discordUser.id);
    res.redirect(`${redirectOrigin}/servers`);
  } catch (err) {
    const dbInfo = classifyDatabaseError(err);
    console.error(
      `[auth] Database sync failed during OAuth2 callback (${dbInfo.rawCode ?? 'UNKNOWN'}): ${extractErrorMessage(err)}`
    );
    respondCallbackError(
      req,
      res,
      redirectOrigin,
      dbInfo.isDatabaseError ? dbInfo.statusCode : 500,
      dbInfo.isDatabaseError ? dbInfo.code : 'AUTH_CALLBACK_FAILED',
      dbInfo.isDatabaseError
        ? dbInfo.message
        : 'Gagal menyimpan sesi login ke database. Periksa log backend untuk detailnya.'
    );
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    user: req.user,
  });
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});
