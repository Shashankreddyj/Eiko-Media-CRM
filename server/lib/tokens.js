import { db } from '../db/index.js';
import { config, randomToken, sha256 } from '../config.js';

/** Create a single-use token (invite / reset). Returns { token, url }. Older unused tokens of same purpose are revoked. */
export function issueToken(userId, purpose, hours) {
  db.prepare("UPDATE auth_tokens SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND purpose = ? AND used_at IS NULL").run(userId, purpose);
  const token = randomToken(32).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));
  db.prepare('INSERT INTO auth_tokens (user_id, token_hash, purpose, expires_at) VALUES (?,?,?,?)')
    .run(userId, sha256(token), purpose, new Date(Date.now() + hours * 3600e3).toISOString());
  const path = purpose === 'invite' ? 'accept' : 'reset';
  const base = config.frontendUrl || config.appUrl;
  const sep = config.frontendUrl ? '/#/' : '/';
  return { token, url: `${base}${sep}${path}/${token}` };
}

export function findToken(token, purpose) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const row = db.prepare(`SELECT t.id, t.user_id, u.email, u.name, u.status FROM auth_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.purpose = ? AND t.used_at IS NULL AND t.expires_at > ?`).get(sha256(token), purpose, new Date().toISOString());
  return row || null;
}
