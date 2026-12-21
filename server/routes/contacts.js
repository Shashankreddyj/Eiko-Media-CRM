import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, optUrl, optDate, optEmail, bool, id, pagination, normalizePhone, likeEscape } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { conflict, notFound, badRequest } from '../lib/errors.js';
import { VERIFICATION } from '../lib/constants.js';
import { companyReadFilter } from '../lib/scope.js';
import { getCompanyOr404, touchCompany } from '../lib/companies.js';

const r = Router();
const FIELDS = ['company_id', 'name', 'job_title', 'email', 'email_status', 'email_verified_at', 'email_source_url', 'phone', 'phone_status', 'phone_verified_at',
  'whatsapp', 'linkedin_url', 'source_url', 'preferred_method', 'opted_out', 'lawful_basis', 'is_decision_maker', 'notes'];

const base = {
  company_id: id(), name: reqStr(150), job_title: optStr(150), email: optEmail(),
  email_status: z.enum(VERIFICATION), email_verified_at: optDate(), email_source_url: optUrl(),
  phone: optStr(40), phone_status: z.enum(VERIFICATION), phone_verified_at: optDate(), whatsapp: optStr(40),
  linkedin_url: optUrl(), source_url: optUrl(),
  preferred_method: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.enum(['email', 'phone', 'whatsapp', 'linkedin']).nullable()),
  opted_out: bool(), lawful_basis: optStr(300), is_decision_maker: bool(), notes: optStr(5000),
};
const createSchema = z.object({ ...base,
  email_status: base.email_status.default('unverified'), phone_status: base.phone_status.default('unverified'),
  opted_out: base.opted_out.default(false), is_decision_maker: base.is_decision_maker.default(false), allowDuplicate: bool().default(false) });
const updateSchema = z.object({ ...base, allowDuplicate: bool() }).partial();

/** Data-quality rule: nothing may be marked "verified" without source and verification date. */
function enforceVerification(d, existing = {}) {
  const m = { ...existing, ...d };
  if (m.email_status === 'verified') {
    if (!m.email) throw badRequest('Cannot mark a missing email as verified');
    if (!m.email_source_url) throw badRequest('A verified email needs a source URL');
    d.email_verified_at = m.email_verified_at || now().slice(0, 10);
  }
  if (m.phone_status === 'verified') {
    if (!m.phone) throw badRequest('Cannot mark a missing phone as verified');
    if (!m.source_url && !m.email_source_url) throw badRequest('A verified phone needs a source URL');
    d.phone_verified_at = m.phone_verified_at || now().slice(0, 10);
  }
}

export function findContactDuplicates(email, phoneNorm, excludeId = 0) {
  const out = [];
  if (email) out.push(...db.prepare(`SELECT ct.id, ct.name, ct.email, c.name company_name, c.id company_id, 'email' matched_on FROM contacts ct JOIN companies c ON c.id = ct.company_id WHERE ct.email = ? AND ct.id != ? AND ct.archived_at IS NULL LIMIT 5`).all(email, excludeId));
  if (phoneNorm) out.push(...db.prepare(`SELECT ct.id, ct.name, ct.phone, c.name company_name, c.id company_id, 'phone' matched_on FROM contacts ct JOIN companies c ON c.id = ct.company_id WHERE ct.phone_normalized = ? AND ct.id != ? AND ct.archived_at IS NULL LIMIT 5`).all(phoneNorm, excludeId));
  return out;
}

function getContact(user, cid) {
  const f = companyReadFilter(user);
  const row = db.prepare(`SELECT ct.*, c.name company_name FROM contacts ct JOIN companies c ON c.id = ct.company_id WHERE ct.id = ? AND ${f.sql}`).get(Number(cid), ...f.params);
  if (!row) throw notFound('Contact not found');
  return row;
}

const SORTS = { name: 'ct.name COLLATE NOCASE', company: 'c.name COLLATE NOCASE', updated: 'ct.updated_at', verified: 'ct.email_verified_at', status: 'ct.email_status' };
const listQ = pagination.extend({ q: z.string().max(100).optional(), company: z.coerce.number().int().optional(), status: z.enum(VERIFICATION).optional(),
  archived: z.enum(['true', 'false']).default('false'), sort: z.enum(Object.keys(SORTS)).default('updated'), dir: z.enum(['asc', 'desc']).default('desc') });

r.get('/', requirePerm('contacts:read'), wrap(async (req, res) => {
  const q = parse(listQ, req.query);
  const f = companyReadFilter(req.user);
  const w = [f.sql, q.archived === 'true' ? 'ct.archived_at IS NOT NULL' : 'ct.archived_at IS NULL']; const p = [...f.params];
  if (q.q) { const l = `%${likeEscape(q.q)}%`; w.push(`(ct.name LIKE ? ESCAPE '\\' OR ct.email LIKE ? ESCAPE '\\' OR ct.job_title LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR ct.phone LIKE ? ESCAPE '\\')`); p.push(l, l, l, l, l); }
  if (q.company) { w.push('ct.company_id = ?'); p.push(q.company); }
  if (q.status) { w.push('ct.email_status = ?'); p.push(q.status); }
  const from = `FROM contacts ct JOIN companies c ON c.id = ct.company_id WHERE ${w.join(' AND ')}`;
  const total = db.prepare(`SELECT COUNT(*) n ${from}`).get(...p).n;
  const rows = db.prepare(`SELECT ct.*, c.name company_name ${from} ORDER BY ${SORTS[q.sort]} ${q.dir === 'asc' ? 'ASC' : 'DESC'}, ct.id DESC LIMIT ? OFFSET ?`).all(...p, q.pageSize, (q.page - 1) * q.pageSize);
  page(res, rows, total, q.page, q.pageSize);
}));

r.get('/check-duplicate', requirePerm('contacts:read'), wrap(async (req, res) => {
  const email = req.query.email ? String(req.query.email).toLowerCase() : null;
  ok(res, { duplicates: findContactDuplicates(email, normalizePhone(req.query.phone), Number(req.query.excludeId) || 0) });
}));

r.post('/', requirePerm('contacts:write'), wrap(async (req, res) => {
  const d = parse(createSchema, req.body);
  getCompanyOr404(req.user, d.company_id, { includeArchived: false });
  enforceVerification(d);
  const phoneNorm = normalizePhone(d.phone);
  if (!d.allowDuplicate) {
    const dups = findContactDuplicates(d.email, phoneNorm);
    if (dups.length) throw conflict('A contact with the same email or phone already exists', { duplicates: dups });
  }
  const info = db.prepare(`INSERT INTO contacts (${FIELDS.join(',')}, phone_normalized, created_by) VALUES (${FIELDS.map(() => '?').join(',')}, ?, ?)`)
    .run(...FIELDS.map((f) => (f === 'opted_out' || f === 'is_decision_maker' ? (d[f] ? 1 : 0) : d[f] ?? null)), phoneNorm, req.user.id);
  touchCompany(d.company_id);
  audit(req, 'contact.create', 'contact', Number(info.lastInsertRowid), { name: d.name, company_id: d.company_id });
  ok(res, getContact(req.user, info.lastInsertRowid), 201);
}));

r.get('/:id', requirePerm('contacts:read'), wrap(async (req, res) => ok(res, getContact(req.user, req.params.id))));

r.patch('/:id', requirePerm('contacts:write'), wrap(async (req, res) => {
  const before = getContact(req.user, req.params.id);
  const d = parse(updateSchema, req.body);
  if (d.company_id && d.company_id !== before.company_id) getCompanyOr404(req.user, d.company_id, { includeArchived: false });
  // changing the email invalidates earlier verification unless the caller re-verifies
  if (d.email !== undefined && d.email !== before.email && d.email_status === undefined) { d.email_status = 'unverified'; d.email_verified_at = null; }
  if (d.phone !== undefined && d.phone !== before.phone && d.phone_status === undefined) { d.phone_status = 'unverified'; d.phone_verified_at = null; }
  enforceVerification(d, before);
  const phoneNorm = d.phone !== undefined ? normalizePhone(d.phone) : before.phone_normalized;
  if (!d.allowDuplicate && (d.email !== undefined || d.phone !== undefined)) {
    const dups = findContactDuplicates(d.email !== undefined ? d.email : null, d.phone !== undefined ? phoneNorm : null, before.id);
    if (dups.length) throw conflict('A contact with the same email or phone already exists', { duplicates: dups });
  }
  const fields = FIELDS.filter((f) => f in d);
  const norm = { ...d }; for (const k of ['opted_out', 'is_decision_maker']) if (k in norm) norm[k] = norm[k] ? 1 : 0;
  const changes = diff(before, norm, fields);
  if (fields.length) {
    db.prepare(`UPDATE contacts SET ${fields.map((f) => `${f} = ?`).join(', ')}, phone_normalized = ?, updated_at = ? WHERE id = ?`)
      .run(...fields.map((f) => norm[f]), phoneNorm, now(), before.id);
    touchCompany(before.company_id);
  }
  if (Object.keys(changes).length) audit(req, 'contact.update', 'contact', before.id, changes);
  ok(res, getContact(req.user, before.id));
}));

r.post('/:id/archive', requirePerm('contacts:write'), wrap(async (req, res) => {
  const c = getContact(req.user, req.params.id);
  db.prepare('UPDATE contacts SET archived_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), c.id);
  audit(req, 'contact.archive', 'contact', c.id, { name: c.name }); ok(res, { archived: true });
}));
r.post('/:id/restore', requirePerm('contacts:write'), wrap(async (req, res) => {
  const c = getContact(req.user, req.params.id);
  db.prepare('UPDATE contacts SET archived_at = NULL, updated_at = ? WHERE id = ?').run(now(), c.id);
  audit(req, 'contact.restore', 'contact', c.id, { name: c.name }); ok(res, { restored: true });
}));

export default r;
