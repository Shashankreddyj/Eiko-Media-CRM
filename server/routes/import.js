import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { ok } from '../lib/http.js';
import { parse, normalizeDomain, normalizePhone, id } from '../lib/validate.js';
import { requirePerm, requireInternal } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { randomToken } from '../config.js';
import { STAGES } from '../lib/constants.js';
import { logActivity, setTags } from '../lib/companies.js';

const r = Router();
r.use(requireInternal, requirePerm('import:run'));
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const MAX_ROWS = 5000;
const sessions = new Map(); // token -> { userId, type, headers, rows, expires }
setInterval(() => { for (const [k, v] of sessions) if (v.expires < Date.now()) sessions.delete(k); }, 60_000)?.unref?.();

const FIELDS = {
  companies: { name: 'Company name*', domain: 'Domain / website*', country: 'Country*', industry: 'Industry*', lead_source: 'Lead source*', stage: 'Stage', company_size: 'Size', business_model: 'Business model', notes: 'Notes', tags: 'Tags (comma separated)' },
  contacts: { name: 'Name*', company_domain: 'Company domain*', job_title: 'Job title', email: 'Email', phone: 'Phone', linkedin_url: 'LinkedIn URL', source_url: 'Source URL', notes: 'Notes' },
};
const cell = (v) => (v == null ? '' : typeof v === 'object' ? String(v.text ?? v.result ?? '') : String(v)).trim();

async function readRows(file) {
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.csv')) {
    const recs = parseCsv(new TextDecoder().decode(file.buffer).replace(/^\uFEFF/, ''), { skip_empty_lines: true, relax_column_count: true, bom: true });
    return recs.map((row) => row.map(cell));
  }
  if (name.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.buffer);
    const ws = wb.worksheets[0]; const out = [];
    ws?.eachRow({ includeEmpty: false }, (row) => out.push(row.values.slice(1).map(cell)));
    return out;
  }
  throw badRequest('Upload a .csv or .xlsx file');
}
const guess = (type, header) => {
  const h = header.toLowerCase().replace(/[^a-z]/g, '');
  const map = { name: ['name', 'company', 'companyname', 'contactname', 'fullname'], domain: ['domain', 'website', 'url', 'site'], company_domain: ['companydomain', 'domain', 'website', 'company'],
    country: ['country'], industry: ['industry', 'sector'], lead_source: ['leadsource', 'source'], stage: ['stage', 'status'], company_size: ['size', 'companysize', 'employees'],
    business_model: ['businessmodel', 'model'], notes: ['notes', 'note', 'comments'], tags: ['tags', 'tag'], job_title: ['title', 'jobtitle', 'role', 'position'], email: ['email', 'emailaddress', 'businessemail'],
    phone: ['phone', 'telephone', 'mobile'], linkedin_url: ['linkedin', 'linkedinurl'], source_url: ['sourceurl'] };
  return Object.keys(FIELDS[type]).find((f) => (map[f] || []).includes(h)) || '';
};

r.get('/fields/:type', (req, res) => { if (!FIELDS[req.params.type]) throw notFound(); ok(res, FIELDS[req.params.type]); });

r.post('/preview', up.single('file'), wrap(async (req, res) => {
  const type = req.body.type;
  if (!FIELDS[type]) throw badRequest('Choose what to import');
  if (!req.file) throw badRequest('Choose a file');
  if (type === 'companies' && !requirePermCheck(req, 'companies:write')) throw badRequest('Not permitted');
  const rows = await readRows(req.file);
  if (rows.length < 2) throw badRequest('The file needs a header row and at least one data row');
  if (rows.length - 1 > MAX_ROWS) throw badRequest(`Too many rows (max ${MAX_ROWS})`);
  const [headers, ...data] = rows;
  const token = randomToken(18).replace(/[^A-Za-z0-9]/g, 'x');
  sessions.set(token, { userId: req.user.id, type, headers, rows: data, expires: Date.now() + 30 * 60e3 });
  ok(res, { token, type, headers, sample: data.slice(0, 5), total: data.length, fields: FIELDS[type], suggested: Object.fromEntries(headers.map((h, i) => [i, guess(type, h)])) });
}));
const requirePermCheck = (req) => ['admin', 'sales'].includes(req.user.role);

function mapRow(row, mapping) { const o = {}; for (const [idx, field] of Object.entries(mapping)) if (field) o[field] = cell(row[idx]); return o; }

function validateCompany(o) {
  const e = [];
  for (const f of ['name', 'country', 'industry', 'lead_source']) if (!o[f]) e.push(`${f} is required`);
  const dom = normalizeDomain(o.domain);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom)) e.push('invalid domain');
  const stage = o.stage ? STAGES.find((s) => s.toLowerCase() === o.stage.toLowerCase()) : 'New';
  if (!stage) e.push(`unknown stage "${o.stage}"`);
  return { e, dom, stage };
}
function validateContact(o) {
  const e = [];
  if (!o.name) e.push('name is required');
  const dom = normalizeDomain(o.company_domain);
  const company = dom ? db.prepare('SELECT id FROM companies WHERE domain = ? AND archived_at IS NULL').get(dom) : null;
  if (!company) e.push(`no company with domain "${dom || ''}"`);
  const email = o.email ? o.email.toLowerCase() : null;
  if (email && !z.string().email().safeParse(email).success) e.push('invalid email');
  return { e, company, email };
}

/** dryRun reports what would happen; commit performs it in one transaction. */
function run(sess, mapping, { dryRun, onDuplicate, ownerId, user }) {
  const required = sess.type === 'companies' ? ['name', 'domain', 'country', 'industry', 'lead_source'] : ['name', 'company_domain'];
  const mapped = new Set(Object.values(mapping));
  const missing = required.filter((f) => !mapped.has(f));
  if (missing.length) throw badRequest(`Map the required fields: ${missing.join(', ')}`);
  const res = { created: 0, updated: 0, skipped: 0, errors: [], duplicates: [] };
  const seen = new Set();
  const exec = () => sess.rows.forEach((row, i) => {
    const line = i + 2; const o = mapRow(row, mapping);
    if (sess.type === 'companies') {
      const { e, dom, stage } = validateCompany(o);
      if (e.length) return res.errors.push({ row: line, message: e.join('; ') });
      if (seen.has(dom)) { res.duplicates.push({ row: line, domain: dom, reason: 'duplicate within file' }); return res.skipped++; }
      seen.add(dom);
      const ex = db.prepare('SELECT id FROM companies WHERE domain = ? AND archived_at IS NULL').get(dom);
      if (ex) {
        res.duplicates.push({ row: line, domain: dom, reason: 'already in CRM' });
        if (onDuplicate !== 'update') return res.skipped++;
        if (!dryRun) db.prepare(`UPDATE companies SET name = ?, country = ?, industry = ?, company_size = COALESCE(?, company_size), business_model = COALESCE(?, business_model), updated_at = ? WHERE id = ?`)
          .run(o.name, o.country, o.industry, o.company_size || null, o.business_model || null, now(), ex.id);
        return res.updated++;
      }
      if (!dryRun) {
        const cid = Number(db.prepare(`INSERT INTO companies (name, domain, website, country, industry, lead_source, owner_id, stage, company_size, business_model, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(o.name.slice(0, 200), dom, /^https?:\/\//i.test(o.domain) ? o.domain.slice(0, 2048) : `https://${dom}`, o.country, o.industry, o.lead_source, ownerId, stage, o.company_size || null, o.business_model || null, o.notes || null, user.id).lastInsertRowid);
        if (o.tags) setTags(cid, o.tags.split(','));
        logActivity({ company_id: cid, type: 'system', summary: 'Imported from file', owner_id: user.id });
      }
      res.created++;
    } else {
      const { e, company, email } = validateContact(o);
      if (e.length) return res.errors.push({ row: line, message: e.join('; ') });
      const phoneNorm = normalizePhone(o.phone);
      const dup = (email && db.prepare('SELECT id FROM contacts WHERE email = ? AND archived_at IS NULL').get(email)) || (phoneNorm && db.prepare('SELECT id FROM contacts WHERE phone_normalized = ? AND archived_at IS NULL').get(phoneNorm));
      if (dup) { res.duplicates.push({ row: line, email: email || o.phone, reason: 'duplicate email/phone' }); return res.skipped++; }
      if (!dryRun) db.prepare(`INSERT INTO contacts (company_id, name, job_title, email, phone, phone_normalized, linkedin_url, source_url, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(company.id, o.name.slice(0, 150), o.job_title || null, email, o.phone || null, phoneNorm, o.linkedin_url || null, o.source_url || null, o.notes || null, user.id); // imported data is always 'unverified'
      res.created++;
    }
  });
  if (dryRun) exec(); else db.transaction(exec)();
  return res;
}

const commitSchema = z.object({ token: z.string().max(100), mapping: z.record(z.string(), z.string().max(40)), onDuplicate: z.enum(['skip', 'update']).default('skip'), dryRun: z.boolean().default(false), owner_id: id().optional() });
r.post('/commit', wrap(async (req, res) => {
  const d = parse(commitSchema, req.body);
  const s = sessions.get(d.token);
  if (!s || s.userId !== req.user.id || s.expires < Date.now()) throw notFound('Import session expired – upload the file again');
  const allowed = new Set(Object.keys(FIELDS[s.type]));
  for (const f of Object.values(d.mapping)) if (f && !allowed.has(f)) throw badRequest('Unknown field in mapping');
  const owner = d.owner_id ?? req.user.id;
  if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND org_id IS NULL AND status != 'deactivated'").get(owner)) throw badRequest('Invalid owner');
  const result = run(s, d.mapping, { dryRun: d.dryRun, onDuplicate: d.onDuplicate, ownerId: owner, user: req.user });
  if (!d.dryRun) { sessions.delete(d.token); audit(req, 'import.run', s.type, null, { created: result.created, updated: result.updated, skipped: result.skipped, errors: result.errors.length }); }
  ok(res, { ...result, errors: result.errors.slice(0, 100), duplicates: result.duplicates.slice(0, 100), dryRun: d.dryRun });
}));
export default r;
