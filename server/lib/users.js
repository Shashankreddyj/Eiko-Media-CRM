import { db, now } from '../db/index.js';
import { conflict, badRequest, notFound } from './errors.js';
import { issueToken } from './tokens.js';
import { sendMail, mailEnabled } from './mailer.js';
import { config } from '../config.js';
import { audit } from './audit.js';

export const USER_COLS = 'u.id, u.email, u.name, u.role, u.org_id, u.status, u.last_login_at, u.created_at';

/** Creates a user in 'invited' state and issues an invite link (emailed if SMTP is configured). */
export async function inviteUser(req, { email, name, role, org_id = null }) {
  email = email.toLowerCase();
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw conflict('A user with this email already exists');
  const info = db.prepare("INSERT INTO users (email, name, role, org_id, status) VALUES (?,?,?,?, 'invited')").run(email, name, role, org_id);
  const uid = Number(info.lastInsertRowid);
  const { url } = issueToken(uid, 'invite', 72);
  const emailed = await sendMail({ to: email, subject: 'You have been invited to Eiko Media CRM',
    text: `Hello ${name},\n\nYou have been invited to Eiko Media CRM. Set your password (link valid for 72 hours):\n${url}\n` });
  audit(req, 'user.invite', 'user', uid, { email, role, org_id });
  return { id: uid, inviteUrl: emailed ? undefined : url, emailed };
}

export async function reinvite(req, user) {
  const purpose = user.status === 'invited' ? 'invite' : 'reset';
  const { url } = issueToken(user.id, purpose, purpose === 'invite' ? 72 : 1);
  const emailed = await sendMail({ to: user.email, subject: purpose === 'invite' ? 'Your Eiko Media CRM invitation' : 'Reset your Eiko CRM password', text: `Open this link:\n${url}\n` });
  audit(req, purpose === 'invite' ? 'user.reinvite' : 'user.reset_issued', 'user', user.id, { email: user.email });
  return { inviteUrl: emailed ? undefined : url, emailed, purpose };
}

export function revokeSessions(userId) { db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); }
export function activeAdminCount(excludeId = 0) {
  return db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND status = 'active' AND id != ?").get(excludeId).n;
}
