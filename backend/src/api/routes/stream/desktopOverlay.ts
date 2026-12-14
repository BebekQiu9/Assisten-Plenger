import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type Request } from 'express';
import { env } from '../../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { getOrCreateStreamProfile } from '../../../services/stream/streamProfileService.js';
import {
  desktopChatOverlayConfigSchema,
  getDesktopChatOverlayConfig,
  getOrCreateOverlayToken,
  resolveProfileIdByOverlayToken,
  rotateOverlayToken,
  saveDesktopChatOverlayConfig,
} from '../../../services/stream/streamAlertsWidgetsService.js';
import { subscribeOverlayEvents } from '../../../services/stream/overlayEventBus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../../..');

function findLocalOverlayInstaller(): { filePath: string; fileName: string } | null {
  const candidateDirs = [
    path.join(REPO_ROOT, 'desktop-overlay', 'releases'),
    path.join(REPO_ROOT, 'desktop-overlay', 'src-tauri', 'target', 'release', 'bundle', 'nsis'),
    path.join(REPO_ROOT, 'desktop-overlay', 'src-tauri', 'target', 'release'),
  ];

  for (const dir of candidateDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      const entries = fs.readdirSync(dir);
      const exe = entries.find((name) => name.toLowerCase().endsWith('.exe'));
      if (exe) {
        return { filePath: path.join(dir, exe), fileName: exe };
      }
    } catch {
      // ignore unreadable directory
    }
  }
  return null;
}

function getDesktopOverlayDownloadInfo() {
  const externalUrl = env.DESKTOP_OVERLAY_DOWNLOAD_URL?.trim();
  if (externalUrl && /^https?:\/\//i.test(externalUrl)) {
    return {
      available: true,
      mode: 'external_url' as const,
      fileName: 'AssistenPlenger-Overlay-Setup.exe',
      downloadUrl: '/api/overlay/chat/download',
    };
  }

  const localExe = findLocalOverlayInstaller();
  if (localExe) {
    return {
      available: true,
      mode: 'local_file' as const,
      fileName: localExe.fileName,
      downloadUrl: '/api/overlay/chat/download',
    };
  }

  return {
    available: false,
    mode: 'not_built_yet' as const,
    fileName: null,
    downloadUrl: '/api/overlay/chat/download',
  };
}

function extractOverlayToken(req: Request): string {
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  const headerToken = req.header('x-overlay-token');
  if (headerToken && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

/**
 * Desktop Transparent Chat Overlay API:
 * - Public read-only endpoints authenticated strictly by overlay_token (?token= or X-Overlay-Token)
 * - Authenticated dashboard endpoints for managing config & rotating overlay_token
 */
export const desktopOverlayRouter = Router();

/**
 * GET /api/overlay/chat/config?token=<OVERLAY_TOKEN>
 * Public read-only config fetch for Desktop Overlay & Browser Source (no session cookie required).
 */
desktopOverlayRouter.get('/chat/config', async (req, res, next) => {
  try {
    const token = extractOverlayToken(req);
    const profileId = await resolveProfileIdByOverlayToken(token);
    if (!profileId) {
      res.status(401).json({
        error: 'INVALID_OVERLAY_TOKEN',
        message: 'Overlay token tidak valid atau sudah dirotasi.',
      });
      return;
    }

    const config = await getDesktopChatOverlayConfig(profileId);
    res.json({ ok: true, config });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/overlay/chat/stream?token=<OVERLAY_TOKEN>
 * Real-time SSE stream for live chat messages, alerts, and overlay:config_updated events.
 */
desktopOverlayRouter.get('/chat/stream', async (req, res, next) => {
  try {
    const token = extractOverlayToken(req);
    const profileId = await resolveProfileIdByOverlayToken(token);
    if (!profileId) {
      res.status(401).json({
        error: 'INVALID_OVERLAY_TOKEN',
        message: 'Overlay token tidak valid atau sudah dirotasi.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(
      `event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`
    );

    const unsubscribe = subscribeOverlayEvents(profileId, (payload) => {
      res.write(`event: ${payload.kind}\ndata: ${JSON.stringify(payload)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(`: ping ${Date.now()}\n\n`);
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/overlay/chat/manage (Authenticated Dashboard)
 * Returns current overlayToken + chatOverlayConfig for the Web Dashboard Customizer.
 */
desktopOverlayRouter.get('/chat/manage', requireAuth, async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const [tokenInfo, config] = await Promise.all([
      getOrCreateOverlayToken(profile.id),
      getDesktopChatOverlayConfig(profile.id),
    ]);

    res.json({
      ok: true,
      overlayToken: tokenInfo.token,
      tokenRotatedAt: tokenInfo.rotatedAt,
      config,
      downloadInfo: getDesktopOverlayDownloadInfo(),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/overlay/chat/token/regenerate (Authenticated Dashboard)
 * Generates a fresh overlay_token and immediately invalidates the previous token.
 */
desktopOverlayRouter.post('/chat/token/regenerate', requireAuth, async (req, res, next) => {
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

/**
 * GET /api/overlay/chat/download
 * Redirects to DESKTOP_OVERLAY_DOWNLOAD_URL, streams local built .exe,
 * or renders a clean build/release instruction page (never 404).
 */
desktopOverlayRouter.get('/chat/download', (_req, res) => {
  const externalUrl = env.DESKTOP_OVERLAY_DOWNLOAD_URL?.trim();
  if (externalUrl && /^https?:\/\//i.test(externalUrl)) {
    res.redirect(302, externalUrl);
    return;
  }

  const localExe = findLocalOverlayInstaller();
  if (localExe) {
    res.download(localExe.filePath, localExe.fileName);
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Download Assisten Plenger Desktop Overlay (.exe)</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070908;color:#f4f4f5;font-family:Inter,system-ui,sans-serif;padding:24px;}
    .card{max-width:560px;width:100%;background:#0c100e;border:1px solid rgba(46,139,87,.55);border-radius:16px;padding:24px;}
    h1{margin:0 0 8px;font-size:18px;color:#00ff00;font-family:ui-monospace,monospace;}
    p,li{font-size:13px;line-height:1.6;color:#a1a1aa;}
    code{background:#111814;border:1px solid #1f2d25;border-radius:6px;padding:2px 6px;color:#34d399;font-size:12px;}
    a{display:inline-block;margin-top:16px;background:#00ff00;color:#052e16;font-weight:700;font-size:12px;padding:9px 14px;border-radius:8px;text-decoration:none;}
  </style>
</head>
<body>
  <div class="card">
    <h1>Installer Desktop Overlay (.exe) Belum Di-build</h1>
    <p>File <code>.exe</code> belum tersedia di server ini. Untuk mengaktifkan unduhan langsung:</p>
    <ol>
      <li>Build aplikasi Tauri v2 di folder <code>desktop-overlay/</code> dengan <code>npm run tauri:build</code>, lalu letakkan file <code>.exe</code> ke folder <code>desktop-overlay/releases/</code>; <strong>atau</strong></li>
      <li>Set URL rilis installer pada variabel <code>DESKTOP_OVERLAY_DOWNLOAD_URL</code> di <code>backend/.env</code> lalu restart server.</li>
    </ol>
    <a href="/stream/desktop-chat">Kembali ke Desktop Chat Overlay</a>
  </div>
</body>
</html>`);
});

/**
 * PUT /api/overlay/chat/config (Authenticated Dashboard)
 * Saves chatOverlayConfig, optionally regenerates overlay_token, and broadcasts overlay:config_updated.
 */
desktopOverlayRouter.put('/chat/config', requireAuth, async (req, res, next) => {
  try {
    const profile = await getOrCreateStreamProfile(req.user!.id);
    const body = desktopChatOverlayConfigSchema.parse(req.body ?? {});

    let tokenInfo = await getOrCreateOverlayToken(profile.id);
    if (body.regenerateToken) {
      tokenInfo = await rotateOverlayToken(profile.id, req.user!.id);
    }

    const config = await saveDesktopChatOverlayConfig(profile.id, req.user!.id, body);

    res.json({
      ok: true,
      config,
      overlayToken: tokenInfo.token,
      tokenRotatedAt: tokenInfo.rotatedAt,
    });
  } catch (err) {
    next(err);
  }
});
