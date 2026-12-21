import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok } from '../lib/http.js';
import { parse, reqStr, optStr, optUrl, optDate, id, bool } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { notFound, badRequest } from '../lib/errors.js';
import { ACTIVITY_TYPES } from '../lib/constants.js';
import { getCompanyOr404, logActivity, touchCompany } from '../lib/companies.js';
import { upload, saveUploaded, removeStored } from '../lib/files.js';

// Mounted at /companies/:companyId/...
const r = Router({ mergeParams: true });
const company = (req, { write = false } = {}) => {
  const c = getCompanyOr404(req.user, req.params.companyId);
  if (write && c.archived_at) throw badRequest('Restore this company before editing it');
  return c;
};

// ---- Contacts of a company ----
r.get('/contacts', requirePerm('contacts:read'), wrap(async (req, res) => {
  const c = company(req);
  ok(res, db.prepare('SELECT * FROM contacts WHERE company_id = ? AND archived_at IS NULL ORDER BY is_decision_maker DESC, name COLLATE NOCASE').all(c.id));
}));

// ---- Research & qualification ----
const researchSchema = z.object({ kind: z.enum(['fact', 'assumption', 'criterion']), title: reqStr(200), body: optStr(5000), source_url: optUrl(),
  rating: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(0).max(5).nullable()) });

r.get('/research', requirePerm('companies:read'), wrap(async (req, res) => {
  const c = company(req);
  ok(res, db.prepare(`SELECT r.*, u.name author_name FROM research_items r LEFT JOIN users u ON u.id = r.created_by WHERE r.company_id = ? ORDER BY r.created_at DESC`).all(c.id));
}));
r.post('/research', requirePerm('research:write'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const d = parse(researchSchema, req.body);
  if (d.kind === 'fact' && !d.source_url) throw badRequest('Facts need a source URL – record unsourced items as assumptions');
  if (d.kind === 'criterion' && d.rating == null) throw badRequest('Criteria need a rating (0–5)');
  const info = db.prepare('INSERT INTO research_items (company_id, kind, title, body, source_url, rating, created_by) VALUES (?,?,?,?,?,?,?)')
    .run(c.id, d.kind, d.title, d.body, d.source_url, d.kind === 'criterion' ? d.rating : null, req.user.id);
  touchCompany(c.id);
  audit(req, 'research.create', 'company', c.id, { kind: d.kind, title: d.title });
  ok(res, db.prepare('SELECT * FROM research_items WHERE id = ?').get(info.lastInsertRowid), 201);
}));
r.patch('/research/:rid', requirePerm('research:write'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const row = db.prepare('SELECT * FROM research_items WHERE id = ? AND company_id = ?').get(Number(req.params.rid), c.id);
  if (!row) throw notFound();
  const d = parse(researchSchema.partial(), req.body);
  const m = { ...row, ...d };
  if (m.kind === 'fact' && !m.source_url) throw badRequest('Facts need a source URL');
  db.prepare('UPDATE research_items SET kind = ?, title = ?, body = ?, source_url = ?, rating = ?, updated_at = ? WHERE id = ?')
    .run(m.kind, m.title, m.body, m.source_url, m.kind === 'criterion' ? m.rating : null, now(), row.id);
  touchCompany(c.id);
  audit(req, 'research.update', 'company', c.id, { id: row.id }); ok(res, db.prepare('SELECT * FROM research_items WHERE id = ?').get(row.id));
}));
r.delete('/research/:rid', requirePerm('research:write'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const n = db.prepare('DELETE FROM research_items WHERE id = ? AND company_id = ?').run(Number(req.params.rid), c.id).changes;
  if (!n) throw notFound();
  audit(req, 'research.delete', 'company', c.id, { id: Number(req.params.rid) }); ok(res, { deleted: true });
}));

// ---- Activity timeline ----
const activitySchema = z.object({ type: z.enum(ACTIVITY_TYPES), direction: z.preprocess((v) => (v === '' ? null : v), z.enum(['outbound', 'inbound']).nullable().default(null)),
  contact_id: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().int().positive().nullable()), subject: optStr(200), template_used: optStr(120),
  summary: optStr(5000), response: optStr(2000), occurred_at: z.string().max(40).optional(), followup_date: optDate(),
  create_task: bool().default(false), stage: z.string().optional() });

r.get('/activities', requirePerm('companies:read'), wrap(async (req, res) => {
  const c = company(req);
  ok(res, db.prepare(`SELECT a.*, u.name owner_name, ct.name contact_name FROM activities a LEFT JOIN users u ON u.id = a.owner_id LEFT JOIN contacts ct ON ct.id = a.contact_id
    WHERE a.company_id = ? ORDER BY a.occurred_at DESC, a.id DESC LIMIT 300`).all(c.id));
}));
r.post('/activities', requirePerm('activities:write'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const d = parse(activitySchema, req.body);
  if (d.contact_id && !db.prepare('SELECT 1 FROM contacts WHERE id = ? AND company_id = ?').get(d.contact_id, c.id)) throw badRequest('Contact does not belong to this company');
  const occurred = d.occurred_at && !Number.isNaN(Date.parse(d.occurred_at)) ? new Date(d.occurred_at).toISOString() : now();
  const aid = db.transaction(() => {
    const aid = logActivity({ company_id: c.id, contact_id: d.contact_id, type: d.type, direction: d.direction, subject: d.subject, template_used: d.template_used,
      summary: d.summary, response: d.response, occurred_at: occurred, followup_date: d.followup_date, owner_id: req.user.id });
    if (d.followup_date) {
      db.prepare('UPDATE companies SET next_followup_date = ?, updated_at = ? WHERE id = ?').run(d.followup_date, now(), c.id);
      db.prepare(`INSERT INTO tasks (title, owner_id, due_date, priority, company_id, contact_id, created_by) VALUES (?,?,?,?,?,?,?)`)
        .run(`Follow up: ${d.subject || d.type} with ${c.name}`.slice(0, 200), c.owner_id || req.user.id, d.followup_date, c.priority, c.id, d.contact_id, req.user.id);
    } else touchCompany(c.id);
    // a reply moves a contacted lead forward automatically
    if (d.direction === 'inbound' && ['email', 'linkedin', 'call'].includes(d.type) && ['New', 'Researching', 'Qualified', 'Contacted'].includes(c.stage)) {
      db.prepare("UPDATE companies SET stage = 'Replied', updated_at = ? WHERE id = ?").run(now(), c.id);
      logActivity({ company_id: c.id, type: 'stage_change', summary: `Stage changed from ${c.stage} to Replied`, owner_id: req.user.id });
    }
    if (d.direction === 'outbound' && ['New', 'Researching', 'Qualified'].includes(c.stage) && d.type !== 'note') {
      db.prepare("UPDATE companies SET stage = 'Contacted', updated_at = ? WHERE id = ?").run(now(), c.id);
      logActivity({ company_id: c.id, type: 'stage_change', summary: `Stage changed from ${c.stage} to Contacted`, owner_id: req.user.id });
    }
    return aid;
  })();
  audit(req, 'activity.create', 'company', c.id, { type: d.type, id: aid });
  ok(res, db.prepare('SELECT * FROM activities WHERE id = ?').get(aid), 201);
}));

// ---- Change history (important edits) ----
r.get('/history', requirePerm('companies:read'), wrap(async (req, res) => {
  const c = company(req);
  const rows = db.prepare(`SELECT id, user_email, action, details, created_at FROM audit_logs WHERE (entity_type = 'company' AND entity_id = ?) ORDER BY id DESC LIMIT 100`).all(c.id);
  ok(res, rows.map((x) => ({ ...x, details: x.details ? JSON.parse(x.details) : null })));
}));

// ---- Files & links ----
r.get('/files', requirePerm('companies:read'), wrap(async (req, res) => {
  const c = company(req);
  ok(res, db.prepare('SELECT a.id, a.kind, a.name, a.url, a.mime_type, a.size_bytes, a.client_visible, a.created_at, u.name uploaded_by_name FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by WHERE a.company_id = ? ORDER BY a.created_at DESC').all(c.id));
}));
r.post('/files', requirePerm('companies:write'), upload.single('file'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const meta = parse(z.object({ name: optStr(200), url: optUrl() }), req.body);
  let row;
  if (req.file) { const f = saveUploaded(req.file); row = { kind: 'file', name: meta.name || f.original, url: null, ...f }; }
  else if (meta.url) row = { kind: 'link', name: meta.name || meta.url, url: meta.url, stored_name: null, mime_type: null, size_bytes: null };
  else throw badRequest('Provide a file or a link');
  const info = db.prepare('INSERT INTO attachments (kind, name, url, stored_name, mime_type, size_bytes, company_id, client_visible, uploaded_by) VALUES (?,?,?,?,?,?,?,0,?)')
    .run(row.kind, row.name, row.url, row.stored_name, row.mime_type, row.size_bytes, c.id, req.user.id);
  touchCompany(c.id);
  audit(req, 'file.upload', 'company', c.id, { name: row.name, kind: row.kind });
  ok(res, { id: Number(info.lastInsertRowid), name: row.name, kind: row.kind }, 201);
}));
r.delete('/files/:fid', requirePerm('companies:write'), wrap(async (req, res) => {
  const c = company(req, { write: true });
  const f = db.prepare('SELECT * FROM attachments WHERE id = ? AND company_id = ?').get(Number(req.params.fid), c.id);
  if (!f) throw notFound();
  db.prepare('DELETE FROM attachments WHERE id = ?').run(f.id);
  removeStored(f.stored_name);
  audit(req, 'file.delete', 'company', c.id, { name: f.name }); ok(res, { deleted: true });
}));

export default r;
