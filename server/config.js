import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';

const env = process.env;
const isProd = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';
const root = path.resolve(import.meta.dirname, '..');

function int(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }

export const config = {
  env: env.NODE_ENV || 'development',
  isProd, isTest,
  port: int(env.PORT, 3000),
  appUrl: (env.APP_URL || `http://localhost:${int(env.PORT, 3000)}`).replace(/\/$/, ''),
  databasePath: path.resolve(root, env.DATABASE_PATH || './data/eiko-crm.db'),
  uploadDir: path.resolve(root, env.UPLOAD_DIR || './uploads'),
  backupDir: path.resolve(root, env.BACKUP_DIR || './backups'),
  backupRetain: int(env.BACKUP_RETAIN, 14),
  maxUploadMb: int(env.MAX_UPLOAD_MB, 15),
  bcryptRounds: isTest ? 4 : int(env.BCRYPT_ROUNDS, 12),
  sessionIdleMinutes: int(env.SESSION_IDLE_MINUTES, 120),
  sessionMaxHours: int(env.SESSION_MAX_HOURS, 24 * 7),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd,
  trustProxy: env.TRUST_PROXY ? int(env.TRUST_PROXY, 1) : (isProd ? 1 : 0),
  logLevel: env.LOG_LEVEL || (isTest ? 'silent' : 'info'),
  rateLimit: {
    loginMax: int(env.RATE_LIMIT_LOGIN_MAX, 10),
    apiMax: int(env.RATE_LIMIT_API_MAX, 600),
    disabled: isTest && env.RATE_LIMIT_ENABLED !== 'true',
  },
  bootstrap: {
    email: env.ADMIN_EMAIL || '',
    password: env.ADMIN_PASSWORD || '',
    name: env.ADMIN_NAME || 'Eiko Admin',
  },
  seedDemo: env.SEED_DEMO === 'true',
  smtp: {
    host: env.SMTP_HOST || '', port: int(env.SMTP_PORT, 587),
    user: env.SMTP_USER || '', pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || 'Eiko Media CRM <no-reply@example.com>',
  },
  corsOrigins: (env.CORS_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  frontendUrl: (env.FRONTEND_URL || '').replace(/\/$/, ''),
  clientDist: path.join(root, 'client', 'dist'),
  root,
};

if (isProd && !config.cookieSecure) {
  console.warn('[config] COOKIE_SECURE is false in production – sessions will not be marked Secure.');
}
if (isProd && !config.appUrl.startsWith('https://')) {
  console.warn('[config] APP_URL is not https in production.');
}
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
