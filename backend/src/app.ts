import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env, getConfiguredAllowedOrigins } from './config/env.js';
import { errorHandler, notFoundHandler } from './api/middleware/errorHandler.js';
import { createCsrfOriginMiddleware } from './api/middleware/csrfOrigin.js';
import { apiV1Router } from './api/routes/index.js';
import { desktopOverlayRouter } from './api/routes/stream/desktopOverlay.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FRONTEND_DIST_DIR = path.resolve(__dirname, '../../frontend/dist');
export const FRONTEND_INDEX_FILE = path.join(FRONTEND_DIST_DIR, 'index.html');

export function hasFrontendBuild(): boolean {
  return fs.existsSync(FRONTEND_INDEX_FILE);
}

export function createApp() {
  const app = express();
  const allowedOrigins = getConfiguredAllowedOrigins();
  const frontendAvailable = hasFrontendBuild();

  app.set('trust proxy', 1);

  const defaultCspDirectives = helmet.contentSecurityPolicy.getDefaultDirectives();
  const cspDirectives: Record<string, Iterable<string> | null> = {
    ...defaultCspDirectives,
    'img-src': ["'self'", 'data:', 'https:'],
    'connect-src': ["'self'", ...allowedOrigins],
    'frame-ancestors': [
      "'self'",
      'tauri://localhost',
      'http://tauri.localhost',
      'https://tauri.localhost',
    ],
  };

  if (env.NODE_ENV !== 'production') {
    cspDirectives['upgrade-insecure-requests'] = null;
  }

  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: {
        directives: cspDirectives,
      },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
  });

  app.use('/api/overlay', apiLimiter, desktopOverlayRouter);
  app.use('/api/v1/overlay', apiLimiter, desktopOverlayRouter);
  app.use('/api/v1', apiLimiter, createCsrfOriginMiddleware(allowedOrigins), apiV1Router);

  if (frontendAvailable) {
    app.use(express.static(FRONTEND_DIST_DIR));

    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }

      if (
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/assets/')
      ) {
        next();
        return;
      }

      res.sendFile(FRONTEND_INDEX_FILE);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
