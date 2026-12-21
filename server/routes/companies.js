import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, optUrl, optDate, optNum, id, pagination, normalizeDomain, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { conflict, notFound, badRequest } from '../lib/errors.js';
import { STAGES, RESEARCH_STATUSES, PRIORITIES, COMPANY_FIELDS } from '../lib/constants.js';
import { companyReadFilter } from '../lib/scope.js';
import { getCompanyOr404, setTags, logActivity, tagsFor } from '../lib/companies.js';

const r = Router();

const base = {
  name: reqStr(200), website: optUrl(), country: reqStr(80), industry: reqStr(80), lead_source: reqStr(80),
  company_size: optStr(40), business_model: optStr(80), advertising_status: optStr(120), tech_stack: optStr(500), crm_used: optStr(120),
  owner_id: id(), stage: z.enum(STAGES), research_status: z.enum(RESEARCH_STATUSES), priority: z.enum(PRIORITIES),
  qualification_score: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(0).max(100).nullable()),
  decision_maker_access: optStr(300), estimated_budget: optNum(), timing: optStr(200), next_action: optStr(300), next_followup_date: optDate(),
  disqualification_reason: optStr(500), pipeline_value: optNum(), notes: optStr(10000),
  tags: z.array(z.string().max(40)).max(20),
};
export const companyCreate = z.object({
  ...base, domain: reqStr(253),
  stage: base.stage.default('New'), research_status: base.research_status.default('Not started'), priority: base.priority.default('Medium'),
  tags: base.tags.default([]),
}).partial({ owner_id: true });
const companyUpdate = z.object({ ...base, domain: reqStr(253) }).partial();

const SORTS = { name: 'c.name COLLATE NOCASE', stage: 'c.stage', country: 'c.country', industry: 'c.industry', score: 'c.qualification_score',
  updated: 'c.updated_at', created: 'c.created_at', owner: 'owner_name', followup: 'c.next_followup_date', value: 'c.pipeline_value', priority: "CASE c.priority WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END" };

const listQuery = pagination.extend({
  q: z.string().max(100).optional(), stage: z.string().optional(), owner: z.coerce.number().int().optional(), country: z.string().max(80).optional(),
  industry: z.string().max(80).optional(), source: z.string().max(80).optional(), tag: z.string().max(40).optional(), priority: z.enum(PRIORITIES).optional(),
  research: z.enum(RESEARCH_STATUSES).optional(), archived: z.enum(['true', 'false']).default('false'),
  sort: z.enum(Object.keys(SORTS)).default('updated'), dir: z.enum(['asc', 'desc']).default('desc'),
  minScore: z.coerce.number().int().min(0).max(100).optional(), followup: z.enum(['overdue', 'today', 'week']).optional(),
});

export function buildCompanyWhere(user, q) {
  const f = companyReadFilter(user);
  const w = [f.sql]; const p = [...f.params];
  w.push(q.archived === 'true' ? 'c.archived_at IS NOT NULL' : 'c.archived_at IS NULL');
  if (q.q) {
    const l = `%${likeEscape(q.q)}%`;
    w.push(`(c.name LIKE ? ESCAPE '\\' OR c.domain LIKE ? ESCAPE '\\' OR c.industry LIKE ? ESCAPE '\\' OR c.country LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM contacts ct WHERE ct.company_id = c.id AND (ct.name LIKE ? ESCAPE '\\' OR ct.email LIKE ? ESCAPE '\\')))`);
    p.push(l, l, l, l, l, l);
  }
  if (q.stage) { const s = q.stage.split(',').filter((x) => STAGES.includes(x)); if (s.length) { w.push(`c.stage IN (${s.map(() => '?').join(',')})`); p.push(...s); } }
  if (q.owner) { w.push('c.owner_id = ?'); p.push(q.owner); }
  if (q.country) { w.push('c.country = ?'); p.push(q.country); }
  if (q.industry) { w.push('c.industry = ?'); p.push(q.industry); }
  if (q.source) { w.push('c.lead_source = ?'); p.push(q.source); }
  if (q.priority) { w.push('c.priority = ?'); p.push(q.priority); }
  if (q.research) { w.push('c.research_status = ?'); p.push(q.research); }
  if (q.minScore != null) { w.push('c.qualification_score >= ?'); p.push(q.minScore); }
  if (q.tag) { w.push('EXISTS (SELECT 1 FROM company_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.company_id = c.id AND t.name = ?)'); p.push(q.tag); }
  const today = new Date().toISOString().slice(0, 10);
  if (q.followup === 'overdue') { w.push('c.next_followup_date < ?'); p.push(today); }
  if (q.followup === 'today') { w.push('c.next_followup_date = ?'); p.push(today); }
  if (q.followup === 'week') { w.push('c.next_followup_date BETWEEN ? AND ?'); p.push(today, new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)); }
  return { where: w.join(' AND '), params: p };
}

export const LIST_SELECT = `SELECT c.*, u.name AS owner_name,
  (SELECT COUNT(*) FROM contacts ct WHERE ct.company_id = c.id AND ct.archived_at IS NULL) AS contact_count,
  (SELECT MAX(a.occurred_at) FROM activities a WHERE a.company_id = c.id AND a.type != 'stage_change') AS last_activity_at,
  (SELECT GROUP_CONCAT(t.name, ',') FROM company_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.company_id = c.id) AS tag_list
  FROM companies c LEFT JOIN users u ON u.id = c.owner_id`;

function shape(row) {
  const { tag_list, ...rest } = row;
  return { ...rest, tags: tag_list ? tag_list.split(',') : [] };
}

r.get('/', requirePerm('companies:read'), wrap(async (req, res) => {
  const q = parse(listQuery, req.query);
  const { where, params } = buildCompanyWhere(req.user, q);
  const total = db.prepare(`SELECT COUNT(*) n FROM companies c WHERE ${where}`).get(...params).n;
  const rows = db.prepare(`${LIST_SELECT} WHERE ${where} ORDER BY ${SORTS[q.sort]} ${q.dir === 'asc' ? 'ASC' : 'DESC'}, c.id DESC LIMIT ? OFFSET ?`)
    .all(...params, q.pageSize, (q.page - 1) * q.pageSize).map(shape);
  page(res, rows, total, q.page, q.pageSize);
}));

r.get('/facets', requirePerm('companies:read'), wrap(async (req, res) => {
  const f = companyReadFilter(req.user);
  const col = (c) => db.prepare(`SELECT DISTINCT c.${c} v FROM companies c WHERE ${f.sql} AND c.archived_at IS NULL AND c.${c} IS NOT NULL AND c.${c} != '' ORDER BY 1`).all(...f.params).map((x) => x.v);
  ok(res, { countries: col('country'), industries: col('industry'), sources: col('lead_source'),
    tags: db.prepare('SELECT name FROM tags ORDER BY name').all().map((t) => t.name) });
}));

r.get('/check-duplicate', requirePerm('companies:read'), wrap(async (req, res) => {
  const domain = normalizeDomain(req.query.domain);
  if (!domain) return ok(res, { duplicates: [] });
  const dup = db.prepare('SELECT id, name, domain, stage, archived_at FROM companies WHERE domain = ? LIMIT 5').all(domain);
  const similar = db.prepare(`SELECT id, name, domain FROM companies WHERE name = ? COLLATE NOCASE AND domain != ? LIMIT 5`).all(String(req.query.name || ''), domain);
  ok(res, { duplicates: dup, similar });
}));

r.post('/', requirePerm('companies:write'), wrap(async (req, res) => {
  const d = parse(companyCreate, req.body);
  const domain = normalizeDomain(d.domain);
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw badRequest('Enter a valid domain such as example.com');
  const exist = db.prepare('SELECT id, name FROM companies WHERE domain = ? AND archived_at IS NULL').get(domain);
  if (exist) throw conflict(`A company with domain ${domain} already exists (${exist.name})`, { existingId: exist.id });
  const ownerId = d.owner_id ?? req.user.id;
  if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND status != 'deactivated' AND org_id IS NULL").get(ownerId)) throw badRequest('Owner must be an active Eiko user');
  const result = db.transaction(() => {
    const cols = COMPANY_FIELDS.filter((f) => f !== 'domain' && f !== 'owner_id');
    const info = db.prepare(`INSERT INTO companies (domain, owner_id, created_by, ${cols.join(',')}) VALUES (?,?,?,${cols.map(() => '?').join(',')})`)
      .run(domain, ownerId, req.user.id, ...cols.map((c) => d[c] ?? (c === 'stage' ? 'New' : null)));
    const cid = Number(info.lastInsertRowid);
    setTags(cid, d.tags);
    logActivity({ company_id: cid, type: 'system', summary: 'Company record created', owner_id: req.user.id });
    return cid;
  })();
  audit(req, 'company.create', 'company', result, { name: d.name, domain });
  ok(res, getCompanyOr404(req.user, result), 201);
}));

r.get('/:id', requirePerm('companies:read'), wrap(async (req, res) => {
  const c = getCompanyOr404(req.user, req.params.id);
  const org = db.prepare('SELECT id, name FROM organizations WHERE company_id = ?').get(c.id);
  const counts = db.prepare(`SELECT
    (SELECT COUNT(*) FROM contacts WHERE company_id = ? AND archived_at IS NULL) contacts,
    (SELECT COUNT(*) FROM research_items WHERE company_id = ?) research,
    (SELECT COUNT(*) FROM activities WHERE company_id = ? AND type != 'system') activities,
    (SELECT COUNT(*) FROM attachments WHERE company_id = ?) files,
    (SELECT COUNT(*) FROM tasks WHERE company_id = ? AND status IN ('open','in_progress')) tasks`).get(c.id, c.id, c.id, c.id, c.id);
  ok(res, { ...c, organization: org || null, counts });
}));

r.patch('/:id', requirePerm('companies:write'), wrap(async (req, res) => {
  const before = getCompanyOr404(req.user, req.params.id);
  if (before.archived_at) throw conflict('Restore this company before editing it');
  const d = parse(companyUpdate, req.body);
  if (d.domain !== undefined) {
    d.domain = normalizeDomain(d.domain);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d.domain)) throw badRequest('Enter a valid domain such as example.com');
    const dup = db.prepare('SELECT id, name FROM companies WHERE domain = ? AND archived_at IS NULL AND id != ?').get(d.domain, before.id);
    if (dup) throw conflict(`Domain already used by ${dup.name}`, { existingId: dup.id });
  }
  if (d.owner_id && !db.prepare("SELECT 1 FROM users WHERE id = ? AND status != 'deactivated' AND org_id IS NULL").get(d.owner_id)) throw badRequest('Owner must be an active Eiko user');
  const fields = COMPANY_FIELDS.filter((f) => f in d);
  const changes = diff(before, d, fields);
  db.transaction(() => {
    if (fields.length) db.prepare(`UPDATE companies SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...fields.map((f) => d[f]), now(), before.id);
    if (d.tags) setTags(before.id, d.tags);
    if (changes.stage) logActivity({ company_id: before.id, type: 'stage_change', summary: `Stage changed from ${changes.stage.from} to ${changes.stage.to}`, owner_id: req.user.id });
  })();
  if (Object.keys(changes).length) audit(req, 'company.update', 'company', before.id, changes);
  ok(res, getCompanyOr404(req.user, before.id));
}));

r.post('/:id/archive', requirePerm('companies:write'), wrap(async (req, res) => {
  const c = getCompanyOr404(req.user, req.params.id);
  db.prepare('UPDATE companies SET archived_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), c.id);
  audit(req, 'company.archive', 'company', c.id, { name: c.name });
  ok(res, { archived: true });
}));

r.post('/:id/restore', requirePerm('companies:write'), wrap(async (req, res) => {
  const c = getCompanyOr404(req.user, req.params.id);
  const dup = db.prepare('SELECT id, name FROM companies WHERE domain = ? AND archived_at IS NULL AND id != ?').get(c.domain, c.id);
  if (dup) throw conflict(`Cannot restore: domain is now used by ${dup.name}`, { existingId: dup.id });
  db.prepare('UPDATE companies SET archived_at = NULL, updated_at = ? WHERE id = ?').run(now(), c.id);
  audit(req, 'company.restore', 'company', c.id, { name: c.name });
  ok(res, { restored: true });
}));

// ---- Bulk actions -------------------------------------------------------
r.post('/bulk', requirePerm('companies:write'), wrap(async (req, res) => {
  const b = parse(z.object({ ids: z.array(id()).min(1).max(200), action: z.enum(['stage', 'owner', 'archive', 'tag']),
    stage: z.enum(STAGES).optional(), owner_id: id().optional(), tag: z.string().max(40).optional() }), req.body);
  let n = 0;
  db.transaction(() => {
    for (const cid of b.ids) {
      const c = db.prepare('SELECT * FROM companies WHERE id = ?').get(cid); if (!c) continue;
      if (b.action === 'stage' && b.stage) {
        db.prepare('UPDATE companies SET stage = ?, updated_at = ? WHERE id = ?').run(b.stage, now(), cid);
        logActivity({ company_id: cid, type: 'stage_change', summary: `Stage changed from ${c.stage} to ${b.stage}`, owner_id: req.user.id });
      } else if (b.action === 'owner' && b.owner_id) {
        if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND status != 'deactivated' AND org_id IS NULL").get(b.owner_id)) throw badRequest('Invalid owner');
        db.prepare('UPDATE companies SET owner_id = ?, updated_at = ? WHERE id = ?').run(b.owner_id, now(), cid);
      } else if (b.action === 'archive') {
        db.prepare('UPDATE companies SET archived_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), cid);
      } else if (b.action === 'tag' && b.tag) {
        setTags(cid, [...tagsFor(cid), b.tag]);
      } else throw badRequest('Missing parameter for bulk action');
      n++;
    }
  })();
  audit(req, `company.bulk_${b.action}`, 'company', null, { ids: b.ids, stage: b.stage, owner_id: b.owner_id, tag: b.tag });
  ok(res, { updated: n });
}));

export default r;
