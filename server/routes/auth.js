import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { config } from '../config.js';
import { ok } from '../lib/http.js';
import { parse, reqStr } from '../lib/validate.js';
import { hashPassword, verifyPassword, passwordProblem } from '../lib/password.js';
import { createSession, destroySession, requireAuth } from '../middleware/auth.js';
import { authLimiter } from '../middleware/security.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { HttpError, badRequest, unauthorized } from '../lib/errors.js';
import { issueToken, findToken } from '../lib/tokens.js';
import { sendMail } from '../lib/mailer.js';
import { permissionsFor } from '../lib/permissions.js';

const r = Router();
const MAX_FAILS = 5, LOCK_MIN = 15;

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, org_id: u.org_id, permissions: permissionsFor(u.role) };
}

r.post('/login', authLimiter, wrap(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200), tokenAuth: z.boolean().optional() }), req.body);
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  const generic = () => new HttpError(401, 'invalid_credentials', 'Invalid email or password');

  if (u?.locked_until && u.locked_until > now()) {
    audit(req, 'auth.login_locked', 'user', u.id, null, { id: u.id, email: u.email, org_id: u.org_id });
    throw new HttpError(429, 'account_locked', 'Account temporarily locked after repeated failures. Try again later.');
  }
  const valid = await verifyPassword(password, u?.password_hash); // constant-ish time even for unknown users
  if (!u || !valid || u.status !== 'active') {
    if (u) {
      const fails = u.failed_attempts + 1;
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
        .run(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60e3).toISOString() : null, u.id);
    }
    audit(req, 'auth.login_failed', 'user', u?.id ?? null, { email });
    throw generic();
  }
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').run(now(), u.id);
  // session fixation defence: drop any pre-existing session cookie
  if (req.session) db.prepare('DELETE FROM sessions WHERE id = ?').run(req.session.id);
  const tokenMode = req.body?.tokenAuth === true; // cross-origin SPA (e.g. GitHub Pages) authenticates with a bearer token
  const { csrf, token } = createSession(req, res, u, { tokenMode });
  audit(req, 'auth.login', 'user', u.id, null, u);
  ok(res, { user: publicUser(u), csrfToken: csrf, ...(tokenMode ? { token } : {}) });
}));

r.post('/logout', wrap(async (req, res) => {
  if (req.user) audit(req, 'auth.logout', 'user', req.user.id);
  destroySession(req, res);
  ok(res, { loggedOut: true });
}));

r.get('/me', wrap(async (req, res) => {
  if (!req.user) throw unauthorized();
  const org = req.user.org_id ? db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(req.user.org_id) : null;
  ok(res, { user: publicUser(req.user), organization: org, csrfToken: req.session.csrf });
}));

r.post('/change-password', requireAuth, authLimiter, wrap(async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().max(200), newPassword: z.string().max(200) }), req.body);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!(await verifyPassword(body.currentPassword, u.password_hash))) throw new HttpError(400, 'invalid_credentials', 'Current password is incorrect');
  const p = passwordProblem(body.newPassword); if (p) throw badRequest(p);
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(await hashPassword(body.newPassword), now(), u.id);
  // revoke other sessions
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(u.id, req.session.id);
  audit(req, 'auth.password_changed', 'user', u.id);
  ok(res, { changed: true });
}));

// Always answers the same way so account existence is not revealed.
r.post('/forgot-password', authLimiter, wrap(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().email().max(254) }), req.body);
  const u = db.prepare("SELECT * FROM users WHERE email = ? AND status = 'active'").get(email.toLowerCase());
  if (u) {
    const { url } = issueToken(u.id, 'reset', 1);
    audit(req, 'auth.reset_requested', 'user', u.id, null, u);
    const sent = await sendMail({ to: u.email, subject: 'Reset your Eiko CRM password', text: `Use this link within 1 hour to reset your password:\n${url}` });
    if (!sent && !config.isProd) console.log(`[dev] password reset link for ${u.email}: ${url}`);
  }
  ok(res, { message: 'If that account exists, a reset link has been sent.' });
}));

r.get('/token/:purpose/:token', authLimiter, wrap(async (req, res) => {
  const purpose = req.params.purpose === 'accept' ? 'invite' : req.params.purpose === 'reset' ? 'reset' : null;
  if (!purpose) throw badRequest();
  const t = findToken(req.params.token, purpose);
  if (!t) throw new HttpError(410, 'token_invalid', 'This link is invalid or has expired');
  ok(res, { email: t.email, name: t.name });
}));

r.post('/token/:purpose/:token', authLimiter, wrap(async (req, res) => {
  const purpose = req.params.purpose === 'accept' ? 'invite' : req.params.purpose === 'reset' ? 'reset' : null;
  if (!purpose) throw badRequest();
  const { password } = parse(z.object({ password: z.string().max(200) }), req.body);
  const p = passwordProblem(password); if (p) throw badRequest(p);
  const t = findToken(req.params.token, purpose);
  if (!t) throw new HttpError(410, 'token_invalid', 'This link is invalid or has expired');
  const hash = await hashPassword(password);
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, status = 'active', failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ? AND status != 'deactivated'").run(hash, now(), t.user_id);
    db.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(now(), t.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(t.user_id);
  })();
  audit(req, purpose === 'invite' ? 'auth.invite_accepted' : 'auth.password_reset', 'user', t.user_id, null, { id: t.user_id, email: t.email });
  ok(res, { done: true });
}));

export default r;
