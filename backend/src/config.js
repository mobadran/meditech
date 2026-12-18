import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

function parseBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function normalizeDatabaseUrl(raw) {
  const fallback = 'postgresql://meditech:meditech_local@localhost:5432/meditech';
  const value = (raw || fallback).trim();
  return value.replace(/^postgresql\+psycopg:\/\//i, 'postgresql://');
}

export function getSettings(env = process.env) {
  const corsOrigins = env.CORS_ORIGINS ?? '';
  const r2AccountId = (env.R2_ACCOUNT_ID ?? '').trim();
  const r2Bucket = (env.R2_BUCKET ?? '').trim();
  const r2AccessKeyId = (env.R2_ACCESS_KEY_ID ?? '').trim();
  const r2SecretAccessKey = (env.R2_SECRET_ACCESS_KEY ?? '').trim();
  const r2Region = (env.R2_REGION ?? 'auto').trim() || 'auto';
  const r2EndpointUrl = (env.R2_ENDPOINT_URL ?? '').trim();
  const parsedMaxUpload = Number.parseInt(env.MAX_UPLOAD_BYTES ?? '104857600', 10);
  const parsedPort = Number.parseInt(env.PORT ?? '8000', 10);

  return {
    appEnv: (env.APP_ENV ?? 'development').trim(),
    appName: (env.APP_NAME ?? 'MediTech API').trim(),
    apiPrefix: (env.API_PREFIX ?? '/api/v1').trim(),
    host: (env.HOST ?? '0.0.0.0').trim(),
    port: Number.isFinite(parsedPort) ? parsedPort : 8000,
    databaseUrl: normalizeDatabaseUrl(env.DATABASE_URL),
    sessionTokenPepper: env.SESSION_TOKEN_PEPPER ?? '',
    adminBootstrapToken: env.ADMIN_BOOTSTRAP_TOKEN ?? '',
    cookieSecure: parseBool(env.COOKIE_SECURE, true),
    corsOrigins,
    corsOriginList: corsOrigins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    r2AccountId,
    r2Bucket,
    r2AccessKeyId,
    r2SecretAccessKey,
    r2Region,
    r2EndpointUrl,
    r2Configured: Boolean((r2EndpointUrl || r2AccountId) && r2Bucket && r2AccessKeyId && r2SecretAccessKey),
    maxUploadBytes: Number.isFinite(parsedMaxUpload) ? parsedMaxUpload : 104857600,
    aiProvider: (env.AI_PROVIDER ?? 'groq').trim(),
    aiModel: (env.AI_MODEL ?? 'openai/gpt-oss-20b').trim(),
    aiApiKey: (env.AI_API_KEY ?? '').trim(),
    aiBaseUrl: (env.AI_BASE_URL ?? '').trim(),
    hfToken: (env.HF_TOKEN ?? '').trim(),
    hfModel: (env.HF_MODEL ?? 'openai/gpt-oss-20b').trim(),
    groqApiKey: (env.GROQ_API_KEY ?? '').trim(),
    groqModel: (env.GROQ_MODEL ?? 'openai/gpt-oss-20b').trim(),
  };
}
