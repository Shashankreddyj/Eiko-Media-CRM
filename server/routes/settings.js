import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, pagination, likeEscape } from '../lib/validate.js';
import { requirePerm, requireInternal } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';

const r = Router();
r.use(requireInternal);
const KINDS = ['lead_source', 'industry', 'company_size', 'business_model', 'email_template'];

r.get('/lookups', requirePerm('lookups:read'), wrap(async (_req, res) => {
  const out = Object.fromEntries(KINDS.map((k) => [k, []]));
  for (const l of db.prepare('SELECT id, kind, value FROM lookups ORDER BY value COLLATE NOCASE').all()) out[l.kind].push({ id: l.id, value: l.value });
  ok(res, out);
}));
r.post('/lookups', requirePerm('lookups:write'), wrap(async (req, res) => {
  const d = parse(z.object({ kind: z.enum(KINDS), value: reqStr(120) }), req.body);
  db.prepare('INSERT OR IGNORE INTO lookups (kind, value) VALUES (?, ?)').run(d.kind, d.value);
  audit(req, 'settings.lookup_add', 'lookup', null, d); ok(res, { added: true }, 201);
}));
r.delete('/lookups/:id', requirePerm('lookups:write'), wrap(async (req, res) => {
  const l = db.prepare('SELECT * FROM lookups WHERE id = ?').get(Number(req.params.id));
  if (!l) throw notFound();
  db.prepare('DELETE FROM lookups WHERE id = ?').run(l.id); audit(req, 'settings.lookup_remove', 'lookup', l.id, { kind: l.kind, value: l.value }); ok(res, { deleted: true });
}));

r.get('/audit', requirePerm('audit:read'), wrap(async (req, res) => {
  const q = parse(pagination.extend({ q: z.string().max(100).optional(), action: z.string().max(60).optional(), user: z.coerce.number().int().optional(), org: z.coerce.number().int().optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), entity: z.string().max(40).optional(), entityId: z.coerce.number().int().optional() }), req.query);
  const w = ['1=1']; const p = [];
  if (q.q) { const l = `%${likeEscape(q.q)}%`; w.push("(user_email LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR details LIKE ? ESCAPE '\\')"); p.push(l, l, l); }
  if (q.action) { w.push("action LIKE ? ESCAPE '\\'"); p.push(`${likeEscape(q.action)}%`); }
  if (q.user) { w.push('user_id = ?'); p.push(q.user); }
  if (q.org) { w.push('org_id = ?'); p.push(q.org); }
  if (q.entity) { w.push('entity_type = ?'); p.push(q.entity); }
  if (q.entityId) { w.push('entity_id = ?'); p.push(q.entityId); }
  if (q.from) { w.push('created_at >= ?'); p.push(q.from); }
  if (q.to) { w.push('created_at <= ?'); p.push(q.to + 'T23:59:59.999Z'); }
  const where = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE ${where}`).get(...p).n;
  const rows = db.prepare(`SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...p, q.pageSize, (q.page - 1) * q.pageSize)
    .map((a) => ({ ...a, details: a.details ? safeJson(a.details) : null }));
  page(res, rows, total, q.page, q.pageSize);
}));
const safeJson = (s) => { try { return JSON.parse(s); } catch { return s; } };

// Record-level history for a company (any user with access to the company)
export default r;
