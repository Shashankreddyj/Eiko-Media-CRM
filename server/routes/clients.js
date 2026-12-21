import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, id, bool, pagination, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { notFound, badRequest, conflict } from '../lib/errors.js';
import { orgFilter } from '../lib/scope.js';
import { getOrgOr404 } from '../lib/projects.js';
import { getCompanyOr404 } from '../lib/companies.js';

const r = Router();
const STATUS = ['active', 'paused', 'closed'];

r.get('/', requirePerm('clients:read'), wrap(async (req, res) => {
  const q = parse(pagination.extend({ q: z.string().max(100).optional(), status: z.enum(STATUS).optional() }), req.query);
  const f = orgFilter(req.user, 'o.id');
  const w = [f.sql]; const p = [...f.params];
  if (q.q) { w.push("o.name LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q.q)}%`); }
  if (q.status) { w.push('o.status = ?'); p.push(q.status); }
  const where = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM organizations o WHERE ${where}`).get(...p).n;
  const rows = db.prepare(`SELECT o.*, c.name company_name,
    (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id AND u.status != 'deactivated') user_count,
    (SELECT COUNT(*) FROM projects pr WHERE pr.org_id = o.id AND pr.status IN ('planning','active','on_hold')) active_projects,
    (SELECT COUNT(*) FROM projects pr WHERE pr.org_id = o.id AND pr.health != 'on_track' AND pr.status IN ('planning','active','on_hold')) alerts
    FROM organizations o LEFT JOIN companies c ON c.id = o.company_id WHERE ${where} ORDER BY o.name COLLATE NOCASE LIMIT ? OFFSET ?`).all(...p, q.pageSize, (q.page - 1) * q.pageSize);
  page(res, rows, total, q.page, q.pageSize);
}));

r.post('/', requirePerm('clients:write'), wrap(async (req, res) => {
  const d = parse(z.object({ name: reqStr(150), company_id: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()).default(null),
    notes: optStr(5000), team: z.array(id()).max(50).default([]), markWon: bool().default(false) }), req.body);
  if (db.prepare('SELECT 1 FROM organizations WHERE name = ? COLLATE NOCASE').get(d.name)) throw conflict('A client with this name already exists');
  if (d.company_id) {
    getCompanyOr404(req.user, d.company_id);
    if (db.prepare('SELECT 1 FROM organizations WHERE company_id = ?').get(d.company_id)) throw conflict('This company already has a client account');
  }
  const oid = db.transaction(() => {
    const info = db.prepare('INSERT INTO organizations (name, company_id, notes) VALUES (?,?,?)').run(d.name, d.company_id, d.notes);
    const oid = Number(info.lastInsertRowid);
    for (const uid of d.team) {
      if (db.prepare("SELECT 1 FROM users WHERE id = ? AND role IN ('delivery','sales','admin') AND status != 'deactivated'").get(uid)) db.prepare('INSERT OR IGNORE INTO org_assignments (user_id, org_id) VALUES (?,?)').run(uid, oid);
    }
    if (d.company_id && d.markWon) {
      db.prepare("UPDATE companies SET stage = 'Won', updated_at = ? WHERE id = ?").run(now(), d.company_id);
      db.prepare("INSERT INTO activities (company_id, type, summary, occurred_at, owner_id) VALUES (?, 'stage_change', 'Won – client account created', ?, ?)").run(d.company_id, now(), req.user.id);
    }
    return oid;
  })();
  audit(req, 'client.create', 'organization', oid, { name: d.name });
  ok(res, db.prepare('SELECT * FROM organizations WHERE id = ?').get(oid), 201);
}));

r.get('/:id', requirePerm('clients:read'), wrap(async (req, res) => {
  const o = getOrgOr404(req.user, req.params.id);
  const users = db.prepare("SELECT id, name, email, role, status, last_login_at FROM users WHERE org_id = ? ORDER BY name COLLATE NOCASE").all(o.id);
  const team = db.prepare("SELECT u.id, u.name, u.email, u.role FROM org_assignments a JOIN users u ON u.id = a.user_id WHERE a.org_id = ? ORDER BY u.name").all(o.id);
  const projects = db.prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY created_at DESC').all(o.id);
  const shares = db.prepare(`SELECT s.id, s.entity_type, s.entity_id, s.can_edit, s.created_at,
    CASE s.entity_type WHEN 'company' THEN (SELECT name FROM companies WHERE id = s.entity_id) ELSE (SELECT name FROM contacts WHERE id = s.entity_id) END AS label
    FROM record_shares s WHERE s.org_id = ? ORDER BY s.created_at DESC`).all(o.id);
  const company = o.company_id ? db.prepare('SELECT id, name FROM companies WHERE id = ?').get(o.company_id) : null;
  ok(res, { ...o, company, users, team, projects, shares });
}));

r.patch('/:id', requirePerm('clients:write'), wrap(async (req, res) => {
  const o = getOrgOr404(req.user, req.params.id);
  const d = parse(z.object({ name: reqStr(150), notes: optStr(5000), status: z.enum(STATUS) }).partial(), req.body);
  if (d.name && db.prepare('SELECT 1 FROM organizations WHERE name = ? COLLATE NOCASE AND id != ?').get(d.name, o.id)) throw conflict('A client with this name already exists');
  const m = { ...o, ...d };
  db.prepare('UPDATE organizations SET name = ?, notes = ?, status = ?, updated_at = ? WHERE id = ?').run(m.name, m.notes, m.status, now(), o.id);
  if (d.status && d.status !== 'active') { /* pausing/closing a client blocks portal sign-in via the status check below */ }
  audit(req, 'client.update', 'organization', o.id, d);
  ok(res, db.prepare('SELECT * FROM organizations WHERE id = ?').get(o.id));
}));

r.put('/:id/team', requirePerm('clients:write'), wrap(async (req, res) => {
  const o = getOrgOr404(req.user, req.params.id);
  const { user_ids } = parse(z.object({ user_ids: z.array(id()).max(100) }), req.body);
  for (const uid of user_ids) if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id IS NULL AND status != 'deactivated'").get(uid)) throw badRequest('All team members must be active Eiko users');
  db.transaction(() => {
    db.prepare('DELETE FROM org_assignments WHERE org_id = ?').run(o.id);
    for (const uid of user_ids) db.prepare('INSERT OR IGNORE INTO org_assignments (user_id, org_id) VALUES (?,?)').run(uid, o.id);
  })();
  audit(req, 'client.team_updated', 'organization', o.id, { user_ids });
  ok(res, { updated: true });
}));

// ---- Explicit sharing of internal records with a client ----
r.post('/:id/shares', requirePerm('shares:manage'), wrap(async (req, res) => {
  const o = getOrgOr404(req.user, req.params.id);
  const d = parse(z.object({ entity_type: z.enum(['company', 'contact']), entity_id: id(), can_edit: bool().default(false) }), req.body);
  if (d.entity_type === 'company') getCompanyOr404(req.user, d.entity_id, { includeArchived: false });
  else if (!db.prepare('SELECT 1 FROM contacts WHERE id = ? AND archived_at IS NULL').get(d.entity_id)) throw notFound('Contact not found');
  db.prepare(`INSERT INTO record_shares (org_id, entity_type, entity_id, can_edit, shared_by) VALUES (?,?,?,?,?)
    ON CONFLICT (org_id, entity_type, entity_id) DO UPDATE SET can_edit = excluded.can_edit`).run(o.id, d.entity_type, d.entity_id, d.can_edit ? 1 : 0, req.user.id);
  audit(req, 'share.create', d.entity_type, d.entity_id, { org_id: o.id, can_edit: d.can_edit });
  ok(res, { shared: true }, 201);
}));
r.delete('/:id/shares/:sid', requirePerm('shares:manage'), wrap(async (req, res) => {
  const o = getOrgOr404(req.user, req.params.id);
  const s = db.prepare('SELECT * FROM record_shares WHERE id = ? AND org_id = ?').get(Number(req.params.sid), o.id);
  if (!s) throw notFound();
  db.prepare('DELETE FROM record_shares WHERE id = ?').run(s.id);
  audit(req, 'share.revoke', s.entity_type, s.entity_id, { org_id: o.id }); ok(res, { revoked: true });
}));

export default r;
