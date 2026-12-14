import crypto from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { env } from '../config/env.js';

export const SESSION_COOKIE_NAME = 'session';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface SessionPayload {
  userId: number;
  discordId: string;
  exp: number;
}

function getRegistrableSite(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function isCrossSiteDeployment(): boolean {
  try {
    const frontend = new URL(env.FRONTEND_URL);
    const api = new URL(env.API_URL);
    if (frontend.hostname === api.hostname) return false;
    return getRegistrableSite(frontend.hostname) !== getRegistrableSite(api.hostname);
  } catch {
    return false;
  }
}

export function getSessionCookieOptions(): CookieOptions {
  const usesHttps =
    env.NODE_ENV === 'production' ||
    env.API_URL.startsWith('https://') ||
    env.FRONTEND_URL.startsWith('https://');

  let sameSite: 'lax' | 'none' | 'strict' = 'lax';
  if (env.SESSION_COOKIE_SAMESITE !== 'auto') {
    sameSite = env.SESSION_COOKIE_SAMESITE;
  } else if (usesHttps && isCrossSiteDeployment()) {
    sameSite = 'none';
  }

  // SameSite=None requires Secure=true in all modern browsers
  const secure = sameSite === 'none' ? true : usesHttps;

  const options: CookieOptions = {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  };

  if (env.SESSION_COOKIE_DOMAIN) {
    options.domain = env.SESSION_COOKIE_DOMAIN;
  }

  return options;
}

function sign(data: string): string {
  return crypto
    .createHmac('sha256', env.SESSION_SECRET)
    .update(data)
    .digest('base64url');
}

export function createSessionToken(userId: number, discordId: string): string {
  const payload: SessionPayload = {
    userId,
    discordId,
    exp: Date.now() + SESSION_MAX_AGE_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = sign(encoded);
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = sign(encoded);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;

    if (
      typeof payload.userId !== 'number' ||
      typeof payload.discordId !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }

    if (Date.now() > payload.exp) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, userId: number, discordId: string): void {
  const token = createSessionToken(userId, discordId);
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...getSessionCookieOptions(),
    maxAge: SESSION_MAX_AGE_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions());
}

export function getSessionFromRequest(req: Request): SessionPayload | null {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token !== 'string' || !token) {
    return null;
  }
  return verifySessionToken(token);
}
