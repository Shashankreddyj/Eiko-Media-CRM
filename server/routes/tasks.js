import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, optDate, bool, id, pagination, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { notFound, badRequest, forbidden } from '../lib/errors.js';
import { PRIORITIES } from '../lib/constants.js';
import { assignedOrgIds, canAccessOrg } from '../lib/scope.js';
import { getCompanyOr404 } from '../lib/companies.js';
import { isAdmin } from '../lib/permissions.js';

const r = Router();
const STATUSES = ['open', 'in_progress', 'done', 'cancelled'];

/** Which tasks an internal user can see: admin all; others their own + tasks of orgs they can access. */
export function taskScope(user, alias = 't') {
  if (isAdmin(user)) return { sql: '1=1', params: [] };
  const ids = assignedOrgIds(user);
  const parts = [`${alias}.owner_id = ?`, `${alias}.created_by = ?`]; const params = [user.id, user.id];
  if (user.role === 'sales') parts.push(`${alias}.org_id IS NULL`);
  else if (ids?.length) { parts.push(`${alias}.org_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
  return { sql: `(${parts.join(' OR ')})`, params };
}

const SELECT = `SELECT t.*, u.name owner_name, c.name company_name, p.name project_name, o.name org_name, ct.name contact_name
  FROM tasks t LEFT JOIN users u ON u.id = t.owner_id LEFT JOIN companies c ON c.id = t.company_id LEFT JOIN projects p ON p.id = t.project_id
  LEFT JOIN organizations o ON o.id = t.org_id LEFT JOIN contacts ct ON ct.id = t.contact_id`;

const listQ = pagination.extend({ q: z.string().max(100).optional(), owner: z.string().optional(), status: z.string().optional(), priority: z.enum(PRIORITIES).optional(),
  due: z.enum(['overdue', 'today', 'week', 'none']).optional(), company: z.coerce.number().int().optional(), project: z.coerce.number().int().optional(),
  sort: z.enum(['due', 'priority', 'created', 'title']).default('due'), dir: z.enum(['asc', 'desc']).default('asc') });
const SORT = { due: "CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date", priority: "CASE t.priority WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END", created: 't.created_at', title: 't.title COLLATE NOCASE' };

r.get('/', requirePerm('tasks:read'), wrap(async (req, res) => {
  const q = parse(listQ, req.query);
  const sc = taskScope(req.user);
  const w = [sc.sql]; const p = [...sc.params];
  if (q.owner === 'me') { w.push('t.owner_id = ?'); p.push(req.user.id); } else if (q.owner && /^\d+$/.test(q.owner)) { w.push('t.owner_id = ?'); p.push(Number(q.owner)); }
  const st = q.status ? q.status.split(',').filter((s) => STATUSES.includes(s)) : [];
  if (st.length) { w.push(`t.status IN (${st.map(() => '?').join(',')})`); p.push(...st); }
  if (q.priority) { w.push('t.priority = ?'); p.push(q.priority); }
  if (q.company) { w.push('t.company_id = ?'); p.push(q.company); }
  if (q.project) { w.push('t.project_id = ?'); p.push(q.project); }
  if (q.q) { w.push("t.title LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q.q)}%`); }
  const today = new Date().toISOString().slice(0, 10);
  const open = "t.status IN ('open','in_progress')";
  if (q.due === 'overdue') { w.push(`${open} AND t.due_date < ?`); p.push(today); }
  if (q.due === 'today') { w.push('t.due_date = ?'); p.push(today); }
  if (q.due === 'week') { w.push('t.due_date BETWEEN ? AND ?'); p.push(today, new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)); }
  if (q.due === 'none') w.push('t.due_date IS NULL');
  const where = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM tasks t WHERE ${where}`).get(...p).n;
  const rows = db.prepare(`${SELECT} WHERE ${where} ORDER BY ${SORT[q.sort]} ${q.dir === 'desc' ? 'DESC' : 'ASC'}, t.id DESC LIMIT ? OFFSET ?`).all(...p, q.pageSize, (q.page - 1) * q.pageSize);
  const summary = db.prepare(`SELECT
    SUM(CASE WHEN ${open} AND t.due_date < ? THEN 1 ELSE 0 END) overdue,
    SUM(CASE WHEN ${open} AND t.due_date = ? THEN 1 ELSE 0 END) due_today,
    SUM(CASE WHEN ${open} THEN 1 ELSE 0 END) open FROM tasks t WHERE ${sc.sql}`).get(today, today, ...sc.params);
  res.json({ data: rows, meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)), summary } });
}));

const base = z.object({ title: reqStr(200), description: optStr(5000), owner_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()),
  due_date: optDate(), reminder_at: optDate(), priority: z.enum(PRIORITIES), status: z.enum(STATUSES),
  company_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()),
  contact_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()),
  project_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()), client_visible: bool() });
const createSchema = base.extend({ priority: base.shape.priority.default('Medium'), status: base.shape.status.default('open'), client_visible: bool().default(false), owner_id: base.shape.owner_id.default(null) })
  .partial({ description: true, due_date: true, reminder_at: true, company_id: true, contact_id: true, project_id: true });

function resolveLinks(user, d) {
  let org_id = null;
  if (d.company_id) getCompanyOr404(user, d.company_id);
  if (d.contact_id && !db.prepare('SELECT 1 FROM contacts WHERE id = ? AND (? IS NULL OR company_id = ?)').get(d.contact_id, d.company_id ?? null, d.company_id ?? null)) throw badRequest('Contact does not match the company');
  if (d.project_id) {
    const p = db.prepare('SELECT org_id FROM projects WHERE id = ?').get(d.project_id);
    if (!p || !canAccessOrg(user, p.org_id)) throw badRequest('Project not found');
    org_id = p.org_id;
  }
  if (d.owner_id && !db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id IS NULL AND status != 'deactivated'").get(d.owner_id)) throw badRequest('Owner must be an active Eiko user');
  if (d.client_visible && !org_id) throw badRequest('Only project tasks can be shared with a client');
  return org_id;
}

r.post('/', requirePerm('tasks:write'), wrap(async (req, res) => {
  const d = parse(createSchema, req.body);
  if (req.user.role === 'delivery' && d.company_id) { /* read access verified in resolveLinks */ }
  const org_id = resolveLinks(req.user, d);
  const owner = d.owner_id ?? req.user.id;
  const info = db.prepare(`INSERT INTO tasks (title, description, owner_id, due_date, reminder_at, priority, status, company_id, contact_id, project_id, org_id, client_visible, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.title, d.description ?? null, owner, d.due_date ?? null, d.reminder_at ?? null, d.priority, d.status, d.company_id ?? null, d.contact_id ?? null,
    d.project_id ?? null, org_id, d.client_visible ? 1 : 0, req.user.id);
  audit(req, 'task.create', 'task', Number(info.lastInsertRowid), { title: d.title, client_visible: !!d.client_visible });
  ok(res, db.prepare(`${SELECT} WHERE t.id = ?`).get(info.lastInsertRowid), 201);
}));

function getTask(user, tid) {
  const sc = taskScope(user);
  const t = db.prepare(`${SELECT} WHERE t.id = ? AND ${sc.sql}`).get(Number(tid), ...sc.params);
  if (!t) throw notFound('Task not found');
  return t;
}
r.get('/:id', requirePerm('tasks:read'), wrap(async (req, res) => ok(res, getTask(req.user, req.params.id))));

r.patch('/:id', requirePerm('tasks:write'), wrap(async (req, res) => {
  const before = getTask(req.user, req.params.id);
  const d = parse(base.partial(), req.body);
  const merged = { ...before, ...d };
  const org_id = resolveLinks(req.user, merged);
  const fields = ['title', 'description', 'owner_id', 'due_date', 'reminder_at', 'priority', 'status', 'company_id', 'contact_id', 'project_id', 'client_visible'].filter((f) => f in d);
  const norm = { ...d }; if ('client_visible' in norm) norm.client_visible = norm.client_visible ? 1 : 0;
  const completed = 'status' in d ? (d.status === 'done' ? (before.completed_at || now()) : null) : before.completed_at;
  db.prepare(`UPDATE tasks SET ${fields.map((f) => `${f} = ?`).join(', ')}${fields.length ? ',' : ''} org_id = ?, completed_at = ?, updated_at = ? WHERE id = ?`)
    .run(...fields.map((f) => norm[f]), org_id, completed, now(), before.id);
  const ch = diff(before, norm, fields);
  if (Object.keys(ch).length) audit(req, 'task.update', 'task', before.id, ch);
  ok(res, getTask(req.user, before.id));
}));

r.delete('/:id', requirePerm('tasks:write'), wrap(async (req, res) => {
  const t = getTask(req.user, req.params.id);
  if (!isAdmin(req.user) && t.created_by !== req.user.id && t.owner_id !== req.user.id) throw forbidden();
  db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);
  audit(req, 'task.delete', 'task', t.id, { title: t.title }); ok(res, { deleted: true });
}));

export default r;
