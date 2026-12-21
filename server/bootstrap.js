import { db } from './db/index.js';
import { config } from './config.js';
import { hashPassword, passwordProblem } from './lib/password.js';
import { logger } from './logger.js';

const DEFAULT_LOOKUPS = {
  lead_source: ['Website research', 'LinkedIn', 'Referral', 'Inbound enquiry', 'Event', 'Directory', 'Cold outreach'],
  industry: ['E-commerce', 'SaaS', 'Healthcare', 'Finance', 'Education', 'Real estate', 'Hospitality', 'Manufacturing', 'Professional services', 'Media'],
  company_size: ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'],
  business_model: ['B2B', 'B2C', 'B2B2C', 'Marketplace', 'Subscription', 'Agency'],
  email_template: ['Intro – value proposition', 'Follow-up #1', 'Follow-up #2', 'Meeting request', 'Proposal sent'],
};
export function seedLookups() {
  const ins = db.prepare('INSERT OR IGNORE INTO lookups (kind, value) VALUES (?, ?)');
  for (const [k, vs] of Object.entries(DEFAULT_LOOKUPS)) for (const v of vs) ins.run(k, v);
}

/** First-run: create the initial Super Admin from ADMIN_EMAIL / ADMIN_PASSWORD (only if no admin exists). */
export async function bootstrapAdmin() {
  if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) return;
  const { email, password, name } = config.bootstrap;
  if (!email || !password) { logger.warn('No admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD, or run `npm run create-admin`.'); return; }
  const p = passwordProblem(password);
  if (p) { logger.error(`ADMIN_PASSWORD rejected: ${p}`); return; }
  db.prepare("INSERT INTO users (email, name, password_hash, role, status) VALUES (?, ?, ?, 'admin', 'active')").run(email.toLowerCase(), name, await hashPassword(password));
  logger.info({ email }, 'initial admin created');
}

export function cleanupExpired() {
  const t = new Date().toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM auth_tokens WHERE expires_at < ? OR used_at IS NOT NULL AND used_at < ?').run(t, new Date(Date.now() - 7 * 864e5).toISOString());
}
