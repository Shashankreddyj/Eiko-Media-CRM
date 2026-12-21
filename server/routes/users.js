import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, id, pagination, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { notFound, badRequest } from '../lib/errors.js';
import { INTERNAL_ROLES, CLIENT_ROLES } from '../lib/permissions.js';
import { inviteUser, reinvite, revokeSessions, activeAdminCount, USER_COLS } from '../lib/users.js';

const r = Router();
const ROLES = [...INTERNAL_ROLES, ...CLIENT_ROLES];

// lightweight list for owner / assignee pickers
r.get('/options', requirePerm('users:list'), wrap(async (_req, res) => {
  ok(res, db.prepare("SELECT id, name, role FROM users WHERE org_id IS NULL AND status != 'deactivated' ORDER BY name COLLATE NOCASE").all());
}));

r.get('/', requirePerm('users:manage'), wrap(async (req, res) => {
  const q = parse(pagination.extend({ q: z.string().max(100).optional(), role: z.enum(ROLES).optional(), org: z.coerce.number().int().optional(),
    status: z.enum(['invited', 'active', 'deactivated']).optional(), type: z.enum(['internal', 'client']).optional() }), req.query);
  const w = ['1=1']; const p = [];
  if (q.q) { const l = `%${likeEscape(q.q)}%`; w.push("(u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')"); p.push(l, l); }
  if (q.role) { w.push('u.role = ?'); p.push(q.role); }
  if (q.org) { w.push('u.org_id = ?'); p.push(q.org); }
  if (q.status) { w.push('u.status = ?'); p.push(q.status); }
  if (q.type) w.push(q.type === 'client' ? 'u.org_id IS NOT NULL' : 'u.org_id IS NULL');
  const where = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM users u WHERE ${where}`).get(...p).n;
  const rows = db.prepare(`SELECT ${USER_COLS}, o.name org_name FROM users u LEFT JOIN organizations o ON o.id = u.org_id WHERE ${where} ORDER BY u.name COLLATE NOCASE LIMIT ? OFFSET ?`)
    .all(...p, q.pageSize, (q.page - 1) * q.pageSize);
  page(res, rows, total, q.page, q.pageSize);
}));

r.post('/', requirePerm('users:manage'), wrap(async (req, res) => {
  const d = parse(z.object({ email: z.string().email().max(254), name: reqStr(120), role: z.enum(ROLES), org_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()).default(null) }), req.body);
  const isClient = CLIENT_ROLES.includes(d.role);
  if (isClient && !d.org_id) throw badRequest('Client users must be assigned to a client organization');
  if (!isClient && d.org_id) throw badRequest('Internal users cannot belong to a client organization');
  if (isClient && !db.prepare("SELECT 1 FROM organizations WHERE id = ? AND status != 'closed'").get(d.org_id)) throw badRequest('Client organization not found');
  const out = await inviteUser(req, d);
  ok(res, out, 201);
}));

r.get('/:id', requirePerm('users:manage'), wrap(async (req, res) => {
  const u = db.prepare(`SELECT ${USER_COLS}, o.name org_name FROM users u LEFT JOIN organizations o ON o.id = u.org_id WHERE u.id = ?`).get(Number(req.params.id));
  if (!u) throw notFound();
  const assignments = u.org_id ? [] : db.prepare('SELECT o.id, o.name FROM org_assignments a JOIN organizations o ON o.id = a.org_id WHERE a.user_id = ?').all(u.id);
  ok(res, { ...u, assignments });
}));

r.patch('/:id', requirePerm('users:manage'), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) throw notFound();
  const d = parse(z.object({ name: reqStr(120), role: z.enum(ROLES), org_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()),
    status: z.enum(['active', 'deactivated']) }).partial(), req.body);
  const next = { ...u, ...d };
  const isClient = CLIENT_ROLES.includes(next.role);
  if (d.role || 'org_id' in d) {
    if (isClient && !next.org_id) throw badRequest('Client users must belong to a client organization');
    if (!isClient) next.org_id = null;
    // a user may not switch between internal and client worlds (separate identity domains)
    if (CLIENT_ROLES.includes(u.role) !== isClient) throw badRequest('Cannot convert between internal and client users – create a new user instead');
  }
  if (u.id === req.user.id && (d.role || d.status === 'deactivated')) throw badRequest('You cannot change your own role or deactivate yourself');
  if (u.role === 'admin' && u.status === 'active' && ((d.role && d.role !== 'admin') || d.status === 'deactivated') && activeAdminCount(u.id) < 1) throw badRequest('At least one active admin is required');
  if (d.status === 'active' && u.status === 'invited') throw badRequest('Invited users become active when they accept the invitation');
  db.prepare('UPDATE users SET name = ?, role = ?, org_id = ?, status = ?, updated_at = ? WHERE id = ?').run(next.name, next.role, next.org_id, next.status, now(), u.id);
  if (d.role && d.role !== u.role || (d.status && d.status !== u.status) || ('org_id' in d && d.org_id !== u.org_id)) revokeSessions(u.id); // force re-auth on privilege change
  if (d.role && d.role !== u.role) audit(req, 'user.role_changed', 'user', u.id, { from: u.role, to: d.role, email: u.email });
  if (d.status && d.status !== u.status) audit(req, d.status === 'deactivated' ? 'user.deactivated' : 'user.reactivated', 'user', u.id, { email: u.email });
  if (d.name && d.name !== u.name) audit(req, 'user.update', 'user', u.id, { name: d.name });
  ok(res, db.prepare(`SELECT ${USER_COLS} FROM users u WHERE id = ?`).get(u.id));
}));

r.post('/:id/reset-link', requirePerm('users:manage'), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u || u.status === 'deactivated') throw notFound();
  ok(res, await reinvite(req, u));
}));

r.put('/:id/assignments', requirePerm('users:manage'), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND org_id IS NULL').get(Number(req.params.id));
  if (!u) throw notFound();
  const { org_ids } = parse(z.object({ org_ids: z.array(id()).max(500) }), req.body);
  db.transaction(() => {
    db.prepare('DELETE FROM org_assignments WHERE user_id = ?').run(u.id);
    for (const oid of org_ids) if (db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(oid)) db.prepare('INSERT OR IGNORE INTO org_assignments (user_id, org_id) VALUES (?,?)').run(u.id, oid);
  })();
  audit(req, 'user.assignments_updated', 'user', u.id, { org_ids }); ok(res, { updated: true });
}));

export default r;
