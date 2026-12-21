import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok } from '../lib/http.js';
import { parse, reqStr, optStr, optUrl, optDate, id } from '../lib/validate.js';
import { requirePerm, requireClient } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { notFound, badRequest, forbidden } from '../lib/errors.js';
import { CLIENT_ROLES, can } from '../lib/permissions.js';
import { inviteUser, reinvite, revokeSessions, USER_COLS } from '../lib/users.js';

/**
 * CLIENT PORTAL API. Every query here is parameterised by req.user.org_id (taken from the session, never from the request)
 * and only touches rows that are explicitly client-visible. There is no code path that accepts an org id from the client.
 */
const r = Router();
r.use(requireClient, requirePerm('portal:read'), (req, _res, next) => {
  const o = db.prepare('SELECT status FROM organizations WHERE id = ?').get(req.user.org_id);
  if (!o || o.status === 'closed') return next(forbidden('This client workspace is closed'));
  next();
});

const orgId = (req) => req.user.org_id;
/** Project ids this client user can see. Client Admin: whole org. Others: explicitly assigned projects only. */
function projectScope(req, alias = 'p') {
  if (req.user.role === 'client_admin') return { sql: `${alias}.org_id = ?`, params: [orgId(req)] };
  return { sql: `${alias}.org_id = ? AND ${alias}.id IN (SELECT project_id FROM project_clients WHERE user_id = ?)`, params: [orgId(req), req.user.id] };
}
function getProject(req, pid) {
  const s = projectScope(req);
  const p = db.prepare(`SELECT p.id, p.name, p.summary, p.scope, p.status, p.health, p.start_date, p.end_date, p.closed_at, p.updated_at FROM projects p WHERE p.id = ? AND ${s.sql}`).get(Number(pid), ...s.params);
  if (!p) throw notFound('Project not found'); // identical response whether it exists in another org or not
  return p;
}

r.get('/dashboard', wrap(async (req, res) => {
  const s = projectScope(req);
  const today = new Date().toISOString().slice(0, 10);
  const org = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(orgId(req));
  const projects = db.prepare(`SELECT p.id, p.name, p.status, p.health, p.end_date,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.client_visible = 1) ms_total,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.client_visible = 1 AND m.status = 'done') ms_done
    FROM projects p WHERE ${s.sql} AND p.status != 'closed' ORDER BY p.updated_at DESC`).all(...s.params);
  const tasks = db.prepare(`SELECT COUNT(*) total, SUM(CASE WHEN t.due_date < ? THEN 1 ELSE 0 END) overdue FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE t.client_visible = 1 AND t.status IN ('open','in_progress') AND ${s.sql}`).get(today, ...s.params);
  const updates = db.prepare(`SELECT u.id, u.kind, u.title, u.created_at, p.name project_name, p.id project_id FROM project_updates u JOIN projects p ON p.id = u.project_id
    WHERE u.client_visible = 1 AND ${s.sql} ORDER BY u.created_at DESC LIMIT 6`).all(...s.params);
  const milestones = db.prepare(`SELECT m.id, m.title, m.due_date, m.status, p.name project_name FROM milestones m JOIN projects p ON p.id = m.project_id
    WHERE m.client_visible = 1 AND m.status != 'done' AND ${s.sql} ORDER BY m.due_date IS NULL, m.due_date LIMIT 6`).all(...s.params);
  const sharedRecords = db.prepare('SELECT COUNT(*) n FROM record_shares WHERE org_id = ?').get(orgId(req)).n;
  ok(res, { organization: org, projects, tasks: { total: tasks.total || 0, overdue: tasks.overdue || 0 }, updates, milestones, sharedRecords });
}));

// ---- Shared records (company / contact) – whitelisted columns only ----
r.get('/records', wrap(async (req, res) => {
  const companies = db.prepare(`SELECT c.id, c.name, c.domain, c.website, c.country, c.industry, c.company_size, c.business_model, s.can_edit
    FROM record_shares s JOIN companies c ON c.id = s.entity_id WHERE s.org_id = ? AND s.entity_type = 'company' AND c.archived_at IS NULL ORDER BY c.name COLLATE NOCASE`).all(orgId(req));
  const contacts = db.prepare(`SELECT ct.id, ct.name, ct.job_title, ct.email, ct.phone, ct.linkedin_url, c.name company_name, s.can_edit
    FROM record_shares s JOIN contacts ct ON ct.id = s.entity_id JOIN companies c ON c.id = ct.company_id WHERE s.org_id = ? AND s.entity_type = 'contact' AND ct.archived_at IS NULL ORDER BY ct.name COLLATE NOCASE`).all(orgId(req));
  audit(req, 'portal.view_records', 'organization', orgId(req));
  ok(res, { companies, contacts });
}));

r.patch('/records/company/:cid', requirePerm('portal:edit'), wrap(async (req, res) => {
  const row = db.prepare("SELECT s.can_edit, c.* FROM record_shares s JOIN companies c ON c.id = s.entity_id WHERE s.org_id = ? AND s.entity_type = 'company' AND c.id = ? AND c.archived_at IS NULL").get(orgId(req), Number(req.params.cid));
  if (!row) throw notFound();
  if (!row.can_edit) throw forbidden('This record is shared read-only');
  const d = parse(z.object({ website: optUrl(), company_size: optStr(40), business_model: optStr(80) }).partial(), req.body);
  const f = Object.keys(d);
  if (f.length) {
    db.prepare(`UPDATE companies SET ${f.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...f.map((k) => d[k]), now(), row.id);
    audit(req, 'portal.edit_record', 'company', row.id, diff(row, d, f));
  }
  ok(res, { updated: true });
}));
r.patch('/records/contact/:cid', requirePerm('portal:edit'), wrap(async (req, res) => {
  const row = db.prepare("SELECT s.can_edit, ct.* FROM record_shares s JOIN contacts ct ON ct.id = s.entity_id WHERE s.org_id = ? AND s.entity_type = 'contact' AND ct.id = ? AND ct.archived_at IS NULL").get(orgId(req), Number(req.params.cid));
  if (!row) throw notFound();
  if (!row.can_edit) throw forbidden('This record is shared read-only');
  const d = parse(z.object({ job_title: optStr(150), phone: optStr(40), linkedin_url: optUrl() }).partial(), req.body);
  const f = Object.keys(d);
  if (f.length) {
    db.prepare(`UPDATE contacts SET ${f.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...f.map((k) => d[k]), now(), row.id);
    audit(req, 'portal.edit_record', 'contact', row.id, diff(row, d, f));
  }
  ok(res, { updated: true });
}));

// ---- Projects ----
r.get('/projects', wrap(async (req, res) => {
  const s = projectScope(req);
  ok(res, db.prepare(`SELECT p.id, p.name, p.summary, p.status, p.health, p.start_date, p.end_date, p.updated_at,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.client_visible = 1) ms_total,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.client_visible = 1 AND m.status = 'done') ms_done,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.client_visible = 1 AND t.status IN ('open','in_progress')) open_tasks
    FROM projects p WHERE ${s.sql} ORDER BY p.status = 'closed', p.updated_at DESC`).all(...s.params));
}));

r.get('/projects/:id', wrap(async (req, res) => {
  const p = getProject(req, req.params.id);
  const milestones = db.prepare('SELECT id, title, description, due_date, status FROM milestones WHERE project_id = ? AND org_id = ? AND client_visible = 1 ORDER BY due_date IS NULL, due_date, id').all(p.id, orgId(req));
  const tasks = db.prepare(`SELECT t.id, t.title, t.description, t.due_date, t.priority, t.status, u.name owner_name FROM tasks t LEFT JOIN users u ON u.id = t.owner_id
    WHERE t.project_id = ? AND t.org_id = ? AND t.client_visible = 1 ORDER BY t.status IN ('done','cancelled'), t.due_date IS NULL, t.due_date`).all(p.id, orgId(req));
  const updates = db.prepare(`SELECT u.id, u.kind, u.title, u.body, u.created_at, a.name author_name FROM project_updates u LEFT JOIN users a ON a.id = u.author_id
    WHERE u.project_id = ? AND u.org_id = ? AND u.client_visible = 1 ORDER BY u.created_at DESC`).all(p.id, orgId(req));
  const files = db.prepare('SELECT id, kind, name, url, mime_type, size_bytes, created_at FROM attachments WHERE project_id = ? AND org_id = ? AND client_visible = 1 ORDER BY created_at DESC').all(p.id, orgId(req));
  const team = db.prepare("SELECT u.name, u.email FROM project_team t JOIN users u ON u.id = t.user_id WHERE t.project_id = ? AND u.status = 'active'").all(p.id);
  audit(req, 'portal.view_project', 'project', p.id);
  ok(res, { ...p, milestones, tasks, updates, files, team });
}));

// ---- Tasks (client-visible only) ----
r.get('/tasks', wrap(async (req, res) => {
  const s = projectScope(req);
  ok(res, db.prepare(`SELECT t.id, t.title, t.description, t.due_date, t.priority, t.status, p.name project_name, p.id project_id, u.name owner_name
    FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.owner_id
    WHERE t.client_visible = 1 AND t.org_id = ? AND ${s.sql} ORDER BY t.status IN ('done','cancelled'), t.due_date IS NULL, t.due_date LIMIT 500`).all(orgId(req), ...s.params));
}));
r.patch('/tasks/:id', requirePerm('portal:tasks'), wrap(async (req, res) => {
  const s = projectScope(req);
  const t = db.prepare(`SELECT t.* FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ? AND t.client_visible = 1 AND t.org_id = ? AND ${s.sql}`).get(Number(req.params.id), orgId(req), ...s.params);
  if (!t) throw notFound();
  const { status } = parse(z.object({ status: z.enum(['open', 'in_progress', 'done']) }), req.body); // limited edit: status only
  db.prepare('UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?').run(status, status === 'done' ? now() : null, now(), t.id);
  audit(req, 'portal.task_status', 'task', t.id, { from: t.status, to: status });
  ok(res, { updated: true });
}));
r.post('/tasks', requirePerm('portal:edit'), wrap(async (req, res) => {
  const d = parse(z.object({ project_id: id(), title: reqStr(200), description: optStr(2000), due_date: optDate() }), req.body);
  const p = getProject(req, d.project_id);
  const info = db.prepare("INSERT INTO tasks (title, description, due_date, project_id, org_id, client_visible, created_by) VALUES (?,?,?,?,?,1,?)").run(d.title, d.description, d.due_date, p.id, orgId(req), req.user.id);
  audit(req, 'portal.task_created', 'task', Number(info.lastInsertRowid), { title: d.title }); ok(res, { id: Number(info.lastInsertRowid) }, 201);
}));

// ---- Reports ----
r.get('/reports', wrap(async (req, res) => {
  const s = projectScope(req);
  ok(res, db.prepare(`SELECT u.id, u.kind, u.title, u.body, u.created_at, p.name project_name, p.id project_id FROM project_updates u JOIN projects p ON p.id = u.project_id
    WHERE u.client_visible = 1 AND u.kind IN ('report','finding') AND u.org_id = ? AND ${s.sql} ORDER BY u.created_at DESC LIMIT 200`).all(orgId(req), ...s.params));
}));

// ---- Client team management (Client Admin only, own org only) ----
r.get('/team', requirePerm('portal:users'), wrap(async (req, res) => {
  ok(res, db.prepare(`SELECT ${USER_COLS} FROM users u WHERE u.org_id = ? ORDER BY u.name COLLATE NOCASE`).all(orgId(req)));
}));
r.post('/team', requirePerm('portal:users'), wrap(async (req, res) => {
  const d = parse(z.object({ email: z.string().email().max(254), name: reqStr(120), role: z.enum(CLIENT_ROLES) }), req.body);
  ok(res, await inviteUser(req, { ...d, org_id: orgId(req) }), 201);
}));
r.patch('/team/:uid', requirePerm('portal:users'), wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND org_id = ?').get(Number(req.params.uid), orgId(req));
  if (!u) throw notFound();
  if (u.id === req.user.id) throw badRequest('You cannot change your own access');
  const d = parse(z.object({ role: z.enum(CLIENT_ROLES), status: z.enum(['active', 'deactivated']), project_ids: z.array(id()).max(200) }).partial(), req.body);
  const next = { ...u, ...d };
  db.prepare('UPDATE users SET role = ?, status = ?, updated_at = ? WHERE id = ?').run(next.role, d.status === 'active' && u.status === 'invited' ? 'invited' : next.status, now(), u.id);
  if (d.role && d.role !== u.role) { revokeSessions(u.id); audit(req, 'user.role_changed', 'user', u.id, { from: u.role, to: d.role, email: u.email }); }
  if (d.status && d.status !== u.status) { revokeSessions(u.id); audit(req, d.status === 'deactivated' ? 'user.deactivated' : 'user.reactivated', 'user', u.id, { email: u.email }); }
  if (d.project_ids) {
    db.transaction(() => {
      db.prepare('DELETE FROM project_clients WHERE user_id = ?').run(u.id);
      for (const pid of d.project_ids) if (db.prepare('SELECT 1 FROM projects WHERE id = ? AND org_id = ?').get(pid, orgId(req))) db.prepare('INSERT OR IGNORE INTO project_clients (project_id, user_id) VALUES (?,?)').run(pid, u.id);
    })();
    audit(req, 'portal.project_access_updated', 'user', u.id, { project_ids: d.project_ids });
  }
  ok(res, { updated: true });
}));
r.get('/team/:uid/projects', requirePerm('portal:users'), wrap(async (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE id = ? AND org_id = ?').get(Number(req.params.uid), orgId(req));
  if (!u) throw notFound();
  ok(res, db.prepare('SELECT project_id FROM project_clients WHERE user_id = ?').all(u.id).map((x) => x.project_id));
}));
r.post('/team/:uid/reset-link', requirePerm('portal:users'), wrap(async (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id = ? AND org_id = ? AND status != 'deactivated'").get(Number(req.params.uid), orgId(req));
  if (!u) throw notFound();
  ok(res, await reinvite(req, u));
}));

export default r;
