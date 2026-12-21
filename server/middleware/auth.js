import { db, now } from '../db/index.js';
import { config, sha256, randomToken } from '../config.js';
import { unauthorized, forbidden } from '../lib/errors.js';
import { can } from '../lib/permissions.js';

export const COOKIE = 'eiko_sid';

export function cookieOptions() {
  return { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', maxAge: config.sessionMaxHours * 3600 * 1000 };
}

export function createSession(req, res, user, { tokenMode = false } = {}) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const t = now();
  const exp = new Date(Date.now() + config.sessionMaxHours * 3600e3).toISOString();
  db.prepare('INSERT INTO sessions (id,user_id,csrf_token,ip,user_agent,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(sha256(token), user.id, csrf, req.ip, String(req.get('user-agent') || '').slice(0, 255), t, t, exp);
  if (!tokenMode) res.cookie(COOKIE, token, cookieOptions());
  return { csrf, token };
}

const bearer = (req) => { const h = req.get('authorization') || ''; return h.startsWith('Bearer ') ? h.slice(7).trim() : null; };

export function destroySession(req, res) {
  const token = bearer(req) || req.cookies?.[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
  res.clearCookie(COOKIE, { ...cookieOptions(), maxAge: undefined });
}

/** Loads req.user / req.session from the cookie (if valid). Does not reject. */
export function loadSession(req, _res, next) {
  const b = bearer(req);
  const token = b || req.cookies?.[COOKIE];
  if (!token) return next();
  const row = db.prepare(`SELECT s.id sid, s.csrf_token, s.last_seen_at, s.expires_at, u.id, u.email, u.name, u.role, u.org_id, u.status
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(sha256(token));
  if (!row) return next();
  const t = Date.now();
  const idleMs = config.sessionIdleMinutes * 60e3;
  if (row.expires_at < new Date(t).toISOString() || new Date(row.last_seen_at).getTime() + idleMs < t || row.status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.sid);
    return next();
  }
  // refresh activity at most once a minute
  if (t - new Date(row.last_seen_at).getTime() > 60e3) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now(), row.sid);
  req.user = { id: row.id, email: row.email, name: row.name, role: row.role, org_id: row.org_id };
  req.session = { id: row.sid, csrf: row.csrf_token, viaBearer: !!b };
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

export const requirePerm = (...perms) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!perms.some((p) => can(req.user, p))) return next(forbidden());
  next();
};

export function requireInternal(req, _res, next) {
  if (!req.user) return next(unauthorized());
  if (req.user.org_id) return next(forbidden());
  next();
}
export function requireClient(req, _res, next) {
  if (!req.user) return next(unauthorized());
  if (!req.user.org_id) return next(forbidden());
  next();
}

/** CSRF: state-changing requests must carry the session's token and a same-origin Origin header. */
export function csrfProtect(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.session?.viaBearer) return next(); // bearer tokens are not ambient credentials, so they cannot be forged cross-site
  const origin = req.get('origin');
  if (origin && origin !== config.appUrl && !config.corsOrigins.includes(origin) && !(!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
    return next(forbidden('Cross-origin request blocked'));
  }
  if (!req.session) return next(); // unauthenticated endpoints (login etc.) – protected by origin check + no ambient auth
  if (req.get('x-csrf-token') !== req.session.csrf) return next(forbidden('Invalid CSRF token'));
  next();
}
