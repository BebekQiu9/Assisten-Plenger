import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: backendEnvPath });

const WEAK_SECRET_PATTERNS = [
  'dev-session-secret-change-me',
  'change-me-to-a-long-random-secret',
  'changeme',
  'secret',
];

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    APP_URL: z.string().url().default('http://localhost:4000'),
    API_URL: z.string().url().default('http://localhost:4000'),
    FRONTEND_URL: z.string().url().default('http://localhost:4000'),
    CORS_EXTRA_ORIGINS: z.string().optional().default(''),
    ENABLE_INLINE_BOT: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),

    DATABASE_HOST: z.string().default('127.0.0.1'),
    DATABASE_PORT: z.coerce.number().int().positive().default(3306),
    DATABASE_NAME: z.string().default('assisten_plenger'),
    DATABASE_USER: z.string().default('root'),
    DATABASE_PASSWORD: z.string().default(''),
    DATABASE_POOL_LIMIT: z.coerce.number().int().min(1).max(100).default(10),

    DISCORD_CLIENT_ID: z.string().optional(),
    DISCORD_CLIENT_SECRET: z.string().optional(),
    DISCORD_BOT_TOKEN: z.string().optional(),
    DISCORD_REDIRECT_URI: z.string().optional(),

    YOUTUBE_API_KEY: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_REDIRECT_URI: z.string().optional(),
    YOUTUBE_BOT_REFRESH_TOKEN: z.string().optional().default(''),

    TWITCH_CLIENT_ID: z.string().optional(),
    TWITCH_CLIENT_SECRET: z.string().optional(),
    TWITCH_REDIRECT_URI: z.string().optional(),

    SESSION_SECRET: z.string().min(8).default('dev-session-secret-change-me'),
    SESSION_COOKIE_SAMESITE: z.enum(['auto', 'lax', 'none', 'strict']).default('auto'),
    SESSION_COOKIE_DOMAIN: z.string().trim().optional(),
    ENCRYPTION_KEY: z.string().optional(),
    DESKTOP_OVERLAY_DOWNLOAD_URL: z.string().trim().optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      const lowerSecret = data.SESSION_SECRET.trim().toLowerCase();
      if (
        data.SESSION_SECRET.length < 32 ||
        WEAK_SECRET_PATTERNS.some((p) => lowerSecret === p || lowerSecret.includes('change-me'))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message:
            'In production, SESSION_SECRET must be a strong random string of at least 32 characters (not a placeholder).',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export function getConfiguredAllowedOrigins(): Set<string> {
  const candidates = [
    env.FRONTEND_URL,
    env.API_URL,
    env.APP_URL,
    ...env.CORS_EXTRA_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  ];

  const origins = new Set<string>();
  for (const raw of candidates) {
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // ignore malformed URL
    }
  }
  return origins;
}
