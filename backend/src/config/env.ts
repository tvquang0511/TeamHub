import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

// Ensure we always load `backend/.env` regardless of process CWD.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),

  // Redis Connection (TCP / TLS for BullMQ & ioredis)
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  // Upstash Redis HTTP REST API (Optional for Serverless HTTP calls)
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  // Cache (Redis)
  CACHE_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  CACHE_PREFIX: z.string().min(1).default('cache:v1'),
  CACHE_ANALYTICS_TTL_SEC: z.coerce.number().int().positive().default(600),
  CACHE_MEMBERSHIP_TTL_SEC: z.coerce.number().int().positive().default(60),
  CACHE_BOARD_VIEW_TTL_SEC: z.coerce.number().int().positive().default(120),
  CACHE_CARD_DETAIL_TTL_SEC: z.coerce.number().int().positive().default(60),

  // Cache logging
  CACHE_LOG_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  CACHE_LOG_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.0),
  CACHE_LOG_KEYS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // Rate limiting (Redis)
  RATE_LIMIT_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  RATE_LIMIT_PREFIX: z.string().min(1).default('rl:v1'),

  RATE_LIMIT_API_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_API_MAX: z.coerce.number().int().positive().default(600),

  RATE_LIMIT_WORKSPACES_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_WORKSPACES_MAX: z.coerce.number().int().positive().default(60),

  RATE_LIMIT_INVITES_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_INVITES_MAX: z.coerce.number().int().positive().default(30),

  RATE_LIMIT_BOARDS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_BOARDS_MAX: z.coerce.number().int().positive().default(120),

  RATE_LIMIT_BOARD_VIEW_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_BOARD_VIEW_MAX: z.coerce.number().int().positive().default(30),

  RATE_LIMIT_CHAT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_CHAT_MAX: z.coerce.number().int().positive().default(90),

  RATE_LIMIT_LISTS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_LISTS_MAX: z.coerce.number().int().positive().default(120),

  RATE_LIMIT_CARDS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_CARDS_MAX: z.coerce.number().int().positive().default(180),

  RATE_LIMIT_CARD_DETAIL_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_CARD_DETAIL_MAX: z.coerce.number().int().positive().default(90),

  RATE_LIMIT_USERS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_USERS_MAX: z.coerce.number().int().positive().default(60),

  RATE_LIMIT_ATTACHMENTS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_ATTACHMENTS_MAX: z.coerce.number().int().positive().default(30),

  RATE_LIMIT_LABELS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_LABELS_MAX: z.coerce.number().int().positive().default(90),

  RATE_LIMIT_CHECKLISTS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_CHECKLISTS_MAX: z.coerce.number().int().positive().default(90),

  RATE_LIMIT_ASSIGNEES_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_ASSIGNEES_MAX: z.coerce.number().int().positive().default(90),

  RATE_LIMIT_COMMENTS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_COMMENTS_MAX: z.coerce.number().int().positive().default(120),

  RATE_LIMIT_ANALYTICS_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_ANALYTICS_MAX: z.coerce.number().int().positive().default(30),

  RATE_LIMIT_AUTH_WINDOW_SEC: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_PASSWORD_WINDOW_SEC: z.coerce.number().int().positive().default(3600),
  RATE_LIMIT_PASSWORD_MAX: z.coerce.number().int().positive().default(5),

  CORS_ORIGIN: z.string().optional(),

  SOCKET_ADMIN_UI_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SOCKET_ADMIN_UI_ORIGIN: z.string().optional(),
  SOCKET_ADMIN_UI_USERNAME: z.string().min(1).default('admin'),
  SOCKET_ADMIN_UI_PASSWORD: z.string().min(1).default('admin'),

  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  APP_WEB_URL: z.string().min(1).default('https://team-hub-blond.vercel.app'),
  APP_TIMEZONE: z.string().min(1).default('UTC'),
  ACTIVITY_RETENTION_DAYS: z.coerce.number().int().positive().default(90),

  ANALYTICS_SEED_DAYS: z.coerce.number().int().positive().default(30),
  ANALYTICS_SEED_BOARD_NAME: z.string().min(1).default('Analytics Seed Board'),
  SEED_ANALYTICS_BACKFILL: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .default('1')
    .transform((v) => v === 'true' || v === '1'),
  SEED_ANALYTICS_RESET: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .default('0')
    .transform((v) => v === 'true' || v === '1'),

  BLOB_SWEEP_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  BLOB_SWEEP_CRON: z.string().min(1).default('30 1 * * *'),
  BLOB_SWEEP_TZ: z.string().min(1).default('UTC'),
  BLOB_DELETE_DELAY_MS: z.coerce.number().int().nonnegative().default(60_000),

  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().min(1).default('15m'),
  JWT_REFRESH_TTL: z.string().min(1).default('7d'),

  AUTH_COOKIE_NAME: z.string().min(1).default('teamhub_refresh'),
  AUTH_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  AUTH_COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

  BCRYPT_ROUNDS: z.coerce.number().int().min(8).max(15).default(10),

  // AI Services & Flexible Providers
  AI_PROVIDER: z.enum(['auto', 'fitai', 'gemini', 'groq', 'openai', 'openrouter', 'deepseek', 'together']).default('auto'),
  AI_MODEL: z.string().optional(),
  FITAI_API_KEY: z.string().optional(),
  FITAI_BASE_URL: z.string().default('https://api-fit.hcmus.edu.vn/v1'),
  FITAI_MODEL: z.string().default('Qwen-27B'),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),
  TOGETHER_API_KEY: z.string().optional(),

  // Provider-agnostic S3 Object Storage
  STORAGE_PROVIDER: z.enum(['s3', 'minio', 'cloudflare_r2', 'supabase']).default('minio'),
  STORAGE_ENDPOINT: z.string().min(1).default('http://localhost:9000'),
  STORAGE_ACCESS_KEY: z.string().min(1).default('teamhub'),
  STORAGE_SECRET_KEY: z.string().min(1).default('teamhub-secret'),
  STORAGE_REGION: z.string().min(1).default('us-east-1'),
  STORAGE_BUCKET: z.string().min(1).default('teamhub'),
  STORAGE_BUCKET_PUBLIC: z.string().min(1).default('teamhub-public'),

  // Email Delivery Configuration
  EMAIL_DELIVERY_MODE: z.enum(['backend', 'worker']).default('worker'),
  RESEND_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const env = envSchema.parse(process.env);

export const PORT = env.PORT;
export const DATABASE_URL = env.DATABASE_URL;
export const REDIS_URL = env.REDIS_URL;

export default env;
