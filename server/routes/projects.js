import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, optDate, bool, id, pagination, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { notFound, badRequest } from '../lib/errors.js';
import { orgFilter } from '../lib/scope.js';
import { getProjectOr404, getOrgOr404 } from '../lib/projects.js';
import { upload, saveUploaded, removeStored } from '../lib/files.js';
import { optUrl } from '../lib/validate.js';

const r = Router();
const STATUS = ['planning', 'active', 'on_hold', 'completed', 'closed'];
const HEALTH = ['on_track', 'at_risk', 'blocked'];

r.get('/', requirePerm('projects:read'), wrap(async (req, res) => {
  const q = parse(pagination.extend({ q: z.string().max(100).optional(), status: z.enum(STATUS).optional(), org: z.coerce.number().int().optional(), health: z.enum(HEALTH).optional() }), req.query);
  const f = orgFilter(req.user, 'p.org_id');
  const w = [f.sql]; const p = [...f.params];
  if (q.q) { w.push("p.name LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q.q)}%`); }
  if (q.status) { w.push('p.status = ?'); p.push(q.status); }
  if (q.org) { w.push('p.org_id = ?'); p.push(q.org); }
  if (q.health) { w.push('p.health = ?'); p.push(q.health); }
  const where = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM projects p WHERE ${where}`).get(...p).n;
  const rows = db.prepare(`SELECT p.*, o.name org_name,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id) milestones_total,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.status = 'done') milestones_done,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status IN ('open','in_progress')) open_tasks
    FROM projects p JOIN organizations o ON o.id = p.org_id WHERE ${where} ORDER BY p.updated_at DESC LIMIT ? OFFSET ?`).all(...p, q.pageSize, (q.page - 1) * q.pageSize);
  page(res, rows, total, q.page, q.pageSize);
}));

const base = z.object({ org_id: id(), name: reqStr(200), summary: optStr(2000), scope: optStr(10000), status: z.enum(STATUS), health: z.enum(HEALTH), start_date: optDate(), end_date: optDate() });

r.post('/', requirePerm('projects:write'), wrap(async (req, res) => {
  const d = parse(base.extend({ status: base.shape.status.default('planning'), health: base.shape.health.default('on_track'), team: z.array(id()).max(50).default([]) }), req.body);
  getOrgOr404(req.user, d.org_id);
  const pid = db.transaction(() => {
    const info = db.prepare('INSERT INTO projects (org_id, name, summary, scope, status, health, start_date, end_date, created_by) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(d.org_id, d.name, d.summary, d.scope, d.status, d.health, d.start_date, d.end_date, req.user.id);
    const pid = Number(info.lastInsertRowid);
    const team = new Set([req.user.id, ...d.team]);
    for (const uid of team) if (db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id IS NULL AND status != 'deactivated'").get(uid)) db.prepare('INSERT OR IGNORE INTO project_team (project_id, user_id) VALUES (?,?)').run(pid, uid);
    return pid;
  })();
  audit(req, 'project.create', 'project', pid, { name: d.name, org_id: d.org_id });
  ok(res, getProjectOr404(req.user, pid), 201);
}));

r.get('/:id', requirePerm('projects:read'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const team = db.prepare('SELECT u.id, u.name, u.email FROM project_team t JOIN users u ON u.id = t.user_id WHERE t.project_id = ? ORDER BY u.name').all(p.id);
  const clientAccess = db.prepare('SELECT u.id, u.name, u.email, u.role FROM project_clients pc JOIN users u ON u.id = pc.user_id WHERE pc.project_id = ?').all(p.id);
  const orgUsers = db.prepare("SELECT id, name, email, role FROM users WHERE org_id = ? AND status != 'deactivated' ORDER BY name").all(p.org_id);
  const milestones = db.prepare('SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date, id').all(p.id);
  const updates = db.prepare('SELECT u.*, a.name author_name FROM project_updates u LEFT JOIN users a ON a.id = u.author_id WHERE u.project_id = ? ORDER BY u.created_at DESC').all(p.id);
  const files = db.prepare('SELECT id, kind, name, url, mime_type, size_bytes, client_visible, created_at FROM attachments WHERE project_id = ? ORDER BY created_at DESC').all(p.id);
  ok(res, { ...p, team, clientAccess, orgUsers, milestones, updates, files });
}));

r.patch('/:id', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const d = parse(base.omit({ org_id: true }).partial(), req.body);
  const fields = ['name', 'summary', 'scope', 'status', 'health', 'start_date', 'end_date'].filter((f) => f in d);
  if (!fields.length) return ok(res, p);
  const closed = d.status === 'closed' ? now() : (d.status && p.closed_at ? null : p.closed_at);
  db.prepare(`UPDATE projects SET ${fields.map((f) => `${f} = ?`).join(', ')}, closed_at = ?, updated_at = ? WHERE id = ?`).run(...fields.map((f) => d[f]), closed, now(), p.id);
  audit(req, d.status === 'closed' ? 'project.close' : 'project.update', 'project', p.id, diff(p, d, fields));
  ok(res, getProjectOr404(req.user, p.id));
}));

r.put('/:id/team', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const { user_ids } = parse(z.object({ user_ids: z.array(id()).max(100) }), req.body);
  for (const uid of user_ids) if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id IS NULL AND status != 'deactivated'").get(uid)) throw badRequest('Team members must be active Eiko users');
  db.transaction(() => {
    db.prepare('DELETE FROM project_team WHERE project_id = ?').run(p.id);
    for (const uid of user_ids) db.prepare('INSERT OR IGNORE INTO project_team (project_id, user_id) VALUES (?,?)').run(p.id, uid);
    // delivery staff on a project must also be assigned to the client
    for (const uid of user_ids) if (db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'delivery'").get(uid)) db.prepare('INSERT OR IGNORE INTO org_assignments (user_id, org_id) VALUES (?,?)').run(uid, p.org_id);
  })();
  audit(req, 'project.team_updated', 'project', p.id, { user_ids }); ok(res, { updated: true });
}));

r.put('/:id/client-access', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const { user_ids } = parse(z.object({ user_ids: z.array(id()).max(200) }), req.body);
  for (const uid of user_ids) if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id = ?").get(uid, p.org_id)) throw badRequest('Users must belong to this client organization');
  db.transaction(() => {
    db.prepare('DELETE FROM project_clients WHERE project_id = ?').run(p.id);
    for (const uid of user_ids) db.prepare('INSERT OR IGNORE INTO project_clients (project_id, user_id) VALUES (?,?)').run(p.id, uid);
  })();
  audit(req, 'project.client_access_updated', 'project', p.id, { user_ids }); ok(res, { updated: true });
}));

// ---- Milestones ----
const msSchema = z.object({ title: reqStr(200), description: optStr(2000), due_date: optDate(), status: z.enum(['pending', 'in_progress', 'done']), client_visible: bool() });
r.post('/:id/milestones', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const d = parse(msSchema.extend({ status: msSchema.shape.status.default('pending'), client_visible: bool().default(true) }), req.body);
  const info = db.prepare('INSERT INTO milestones (project_id, org_id, title, description, due_date, status, client_visible) VALUES (?,?,?,?,?,?,?)').run(p.id, p.org_id, d.title, d.description, d.due_date, d.status, d.client_visible ? 1 : 0);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), p.id);
  audit(req, 'milestone.create', 'project', p.id, { title: d.title, client_visible: d.client_visible });
  ok(res, db.prepare('SELECT * FROM milestones WHERE id = ?').get(info.lastInsertRowid), 201);
}));
r.patch('/:id/milestones/:mid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const m = db.prepare('SELECT * FROM milestones WHERE id = ? AND project_id = ?').get(Number(req.params.mid), p.id);
  if (!m) throw notFound();
  const d = parse(msSchema.partial(), req.body);
  const x = { ...m, ...d, client_visible: 'client_visible' in d ? (d.client_visible ? 1 : 0) : m.client_visible };
  db.prepare('UPDATE milestones SET title = ?, description = ?, due_date = ?, status = ?, client_visible = ? WHERE id = ?').run(x.title, x.description, x.due_date, x.status, x.client_visible, m.id);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), p.id);
  audit(req, 'milestone.update', 'project', p.id, diff(m, x, ['title', 'status', 'due_date', 'client_visible']));
  ok(res, db.prepare('SELECT * FROM milestones WHERE id = ?').get(m.id));
}));
r.delete('/:id/milestones/:mid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  if (!db.prepare('DELETE FROM milestones WHERE id = ? AND project_id = ?').run(Number(req.params.mid), p.id).changes) throw notFound();
  audit(req, 'milestone.delete', 'project', p.id, { id: Number(req.params.mid) }); ok(res, { deleted: true });
}));

// ---- Updates / reports / findings ----
const updSchema = z.object({ kind: z.enum(['update', 'report', 'finding']), title: reqStr(200), body: optStr(20000), client_visible: bool() });
r.post('/:id/updates', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const d = parse(updSchema.extend({ kind: updSchema.shape.kind.default('update'), client_visible: bool().default(false) }), req.body);
  const info = db.prepare('INSERT INTO project_updates (project_id, org_id, kind, title, body, client_visible, author_id) VALUES (?,?,?,?,?,?,?)').run(p.id, p.org_id, d.kind, d.title, d.body, d.client_visible ? 1 : 0, req.user.id);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), p.id);
  audit(req, d.client_visible ? 'update.share' : 'update.create', 'project', p.id, { title: d.title, kind: d.kind });
  ok(res, db.prepare('SELECT * FROM project_updates WHERE id = ?').get(info.lastInsertRowid), 201);
}));
r.patch('/:id/updates/:uid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const u = db.prepare('SELECT * FROM project_updates WHERE id = ? AND project_id = ?').get(Number(req.params.uid), p.id);
  if (!u) throw notFound();
  const d = parse(updSchema.partial(), req.body);
  const x = { ...u, ...d, client_visible: 'client_visible' in d ? (d.client_visible ? 1 : 0) : u.client_visible };
  db.prepare('UPDATE project_updates SET kind = ?, title = ?, body = ?, client_visible = ? WHERE id = ?').run(x.kind, x.title, x.body, x.client_visible, u.id);
  if (x.client_visible !== u.client_visible) audit(req, x.client_visible ? 'update.share' : 'update.unshare', 'project', p.id, { id: u.id, title: x.title });
  else audit(req, 'update.edit', 'project', p.id, { id: u.id });
  ok(res, db.prepare('SELECT * FROM project_updates WHERE id = ?').get(u.id));
}));
r.delete('/:id/updates/:uid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  if (!db.prepare('DELETE FROM project_updates WHERE id = ? AND project_id = ?').run(Number(req.params.uid), p.id).changes) throw notFound();
  audit(req, 'update.delete', 'project', p.id, { id: Number(req.params.uid) }); ok(res, { deleted: true });
}));

// ---- Project files & links ----
r.post('/:id/files', requirePerm('projects:write'), upload.single('file'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const meta = parse(z.object({ name: optStr(200), url: optUrl(), client_visible: bool().default(false) }), req.body);
  let row;
  if (req.file) { const f = saveUploaded(req.file); row = { kind: 'file', name: meta.name || f.original, url: null, ...f }; }
  else if (meta.url) row = { kind: 'link', name: meta.name || meta.url, url: meta.url, stored_name: null, mime_type: null, size_bytes: null };
  else throw badRequest('Provide a file or a link');
  const info = db.prepare('INSERT INTO attachments (kind, name, url, stored_name, mime_type, size_bytes, project_id, org_id, client_visible, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(row.kind, row.name, row.url, row.stored_name, row.mime_type, row.size_bytes, p.id, p.org_id, meta.client_visible ? 1 : 0, req.user.id);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), p.id);
  audit(req, meta.client_visible ? 'file.share' : 'file.upload', 'project', p.id, { name: row.name });
  ok(res, { id: Number(info.lastInsertRowid), name: row.name }, 201);
}));
r.patch('/:id/files/:fid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const f = db.prepare('SELECT * FROM attachments WHERE id = ? AND project_id = ?').get(Number(req.params.fid), p.id);
  if (!f) throw notFound();
  const d = parse(z.object({ client_visible: bool() }), req.body);
  db.prepare('UPDATE attachments SET client_visible = ? WHERE id = ?').run(d.client_visible ? 1 : 0, f.id);
  audit(req, d.client_visible ? 'file.share' : 'file.unshare', 'project', p.id, { name: f.name }); ok(res, { updated: true });
}));
r.delete('/:id/files/:fid', requirePerm('projects:write'), wrap(async (req, res) => {
  const p = getProjectOr404(req.user, req.params.id);
  const f = db.prepare('SELECT * FROM attachments WHERE id = ? AND project_id = ?').get(Number(req.params.fid), p.id);
  if (!f) throw notFound();
  db.prepare('DELETE FROM attachments WHERE id = ?').run(f.id); removeStored(f.stored_name);
  audit(req, 'file.delete', 'project', p.id, { name: f.name }); ok(res, { deleted: true });
}));

export default r;
