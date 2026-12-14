import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Verifies Origin / Referer on state-changing cookie-authenticated API requests
 * to mitigate Cross-Site Request Forgery (CSRF), especially under SameSite=None.
 */
export function createCsrfOriginMiddleware(allowedOrigins: Set<string>) {
  return function csrfOriginGuard(req: Request, res: Response, next: NextFunction) {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    // Incoming webhooks authenticate via X-Webhook-Secret, not browser cookies
    if (req.path.startsWith('/webhooks/incoming')) {
      next();
      return;
    }

    const originHeader = extractOrigin(req.get('origin'));
    const refererOrigin = extractOrigin(req.get('referer'));
    const candidate = originHeader ?? refererOrigin;

    // Non-browser API clients (curl/server-to-server) have no Origin/Referer and no browser cookie auto-send
    if (!candidate) {
      next();
      return;
    }

    const host = req.get('host');
    const sameHostHttp = host ? `http://${host}` : null;
    const sameHostHttps = host ? `https://${host}` : null;

    if (
      allowedOrigins.has(candidate) ||
      candidate === sameHostHttp ||
      candidate === sameHostHttps
    ) {
      next();
      return;
    }

    res.status(403).json({
      error: 'CSRF_ORIGIN_REJECTED',
      message: 'Origin permintaan tidak diizinkan.',
    });
  };
}
