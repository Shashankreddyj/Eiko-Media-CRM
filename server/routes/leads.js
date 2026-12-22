import { Router } from 'express';
import { z } from 'zod';
import { db, now } from '../db/index.js';
import { config } from '../config.js';
import { ok, page } from '../lib/http.js';
import { parse, reqStr, optStr, optUrl, optEmail, id, pagination, likeEscape, normalizeDomain, normalizePhone, str } from '../lib/validate.js';
import { requirePerm } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit, diff } from '../lib/audit.js';
import { notFound, badRequest, conflict, forbidden, HttpError } from '../lib/errors.js';
import { isAdmin, can } from '../lib/permissions.js';
import { toCsv, toXlsx } from '../lib/export.js';
import { logActivity, setTags } from '../lib/companies.js';
import { providerStatus, usageThisMonth, getBudget, searchConfigured } from '../lib/leads/providers.js';
import { SERVICES, DEFAULT_SETTINGS, getScoringSettings, categorise, CRITERIA_LABELS } from '../lib/leads/scoring.js';
import { researchLead, findDuplicates, existsInCrm } from '../lib/leads/research.js';
import { startSearch, cancelSearch, isRunning, buildQueries } from '../lib/leads/jobs.js';
import { draftOutreach, insightsWithSources } from '../lib/leads/outreach.js';
import { lintEmail } from '../lib/leads/deliverability.js';
import { parseBrief } from '../lib/leads/brief.js';

const r = Router();
const CRM_STATUSES = ['New', 'Reviewed', 'Contacted', 'Meeting', 'Opportunity', 'Won', 'Lost'];
const QUALS = ['High Priority', 'Qualified', 'Research Needed', 'Low Fit'];
const j = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const requireCan = (req, p) => can(req.user, p);

// ---- per-user throttle for costly operations ----
const hits = new Map();
function throttle(req, limit = 30) {
  if (config.rateLimit.disabled) return;
  const k = req.user.id, t = Date.now(); const arr = (hits.get(k) || []).filter((x) => t - x < 3600e3);
  if (arr.length >= limit) throw new HttpError(429, 'rate_limited', 'Research request limit reached for this hour. Please try again later.');
  arr.push(t); hits.set(k, arr);
}

const list = z.array(str(80)).max(20).default([]);
const criteria = z.object({
  countries: list, cities: list, industries: list, models: list, sizes: list, services: list, roles: list, keywords: list, painPoints: list,
  countryCode: z.string().regex(/^[A-Za-z]{2}$/).optional().or(z.literal('').transform(() => undefined)),
  minScore: z.coerce.number().int().min(0).max(100).default(0), adActivity: z.enum(['any', 'active']).default('any'),
}).partial().transform((v) => ({ countries: [], cities: [], industries: [], models: [], sizes: [], services: [], roles: [], keywords: [], painPoints: [], minScore: 0, adActivity: 'any', ...v }));

// ---------- meta ----------
r.get('/status', requirePerm('leads:read'), wrap(async (req, res) => {
  ok(res, { providers: providerStatus(), usage: usageThisMonth(), services: SERVICES, scoring: getScoringSettings(), criteriaLabels: CRITERIA_LABELS, crmStatuses: CRM_STATUSES, qualifications: QUALS });
}));

r.get('/dashboard', requirePerm('leads:read'), wrap(async (req, res) => {
  const byQual = db.prepare('SELECT qualification k, COUNT(*) n FROM ld_leads GROUP BY qualification').all();
  const byCrm = db.prepare('SELECT crm_status k, COUNT(*) n FROM ld_leads GROUP BY crm_status').all();
  const totals = db.prepare("SELECT COUNT(*) total, ROUND(AVG(score),1) avg_score, SUM(CASE WHEN contact_verification='Verified' THEN 1 ELSE 0 END) verified, SUM(CASE WHEN company_id IS NOT NULL THEN 1 ELSE 0 END) in_crm, SUM(CASE WHEN flagged=1 THEN 1 ELSE 0 END) flagged, SUM(CASE WHEN last_researched_at < ? THEN 1 ELSE 0 END) stale FROM ld_leads")
    .get(new Date(Date.now() - 90 * 864e5).toISOString());
  const top = db.prepare('SELECT id, company_name, domain, score, qualification, contact_verification, crm_status FROM ld_leads WHERE score IS NOT NULL ORDER BY score DESC LIMIT 8').all();
  const searches = db.prepare('SELECT id, name, status, progress, created_at, finished_at FROM ld_searches ORDER BY id DESC LIMIT 6').all().map((s) => ({ ...s, progress: j(s.progress, {}) }));
  const services = {}; for (const l of db.prepare('SELECT recommended_services s FROM ld_leads').all()) for (const x of j(l.s, [])) services[x] = (services[x] || 0) + 1;
  ok(res, { totals, byQualification: byQual, byCrmStatus: byCrm, top, searches, services: Object.entries(services).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n), usage: usageThisMonth() });
}));

// ---------- scoring settings (admin) ----------
r.get('/settings', requirePerm('leads:read'), wrap(async (req, res) => ok(res, { ...getScoringSettings(), defaults: DEFAULT_SETTINGS, monthlyCallBudget: getBudget(), labels: CRITERIA_LABELS })));
const settingsSchema = z.object({
  weights: z.object(Object.fromEntries(Object.keys(DEFAULT_SETTINGS.weights).map((k) => [k, z.coerce.number().min(0).max(100)]))),
  thresholds: z.object({ high: z.coerce.number().min(0).max(100), qualified: z.coerce.number().min(0).max(100), research: z.coerce.number().min(0).max(100) }).refine((t) => t.high > t.qualified && t.qualified > t.research, 'Thresholds must descend: High > Qualified > Research'),
  monthlyCallBudget: z.coerce.number().int().min(0).max(1e6).optional(),
});
r.put('/settings', requirePerm('leads:read'), wrap(async (req, res) => {
  if (!isAdmin(req.user)) throw forbidden('Only administrators can change scoring settings');
  const d = parse(settingsSchema, req.body);
  if (Object.values(d.weights).reduce((a, b) => a + b, 0) <= 0) throw badRequest('At least one weight must be above zero');
  db.prepare("INSERT INTO ld_settings (key, value) VALUES ('scoring', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ weights: d.weights, thresholds: d.thresholds }));
  if (d.monthlyCallBudget != null) db.prepare("INSERT INTO ld_settings (key, value) VALUES ('monthly_call_budget', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(d.monthlyCallBudget));
  audit(req, 'leads.settings_update', 'lead_settings', null, d);
  ok(res, { ...getScoringSettings(), monthlyCallBudget: getBudget() });
}));
/** Re-categorise all leads after thresholds change (no re-research needed). */
r.post('/settings/recategorise', requirePerm('leads:read'), wrap(async (req, res) => {
  if (!isAdmin(req.user)) throw forbidden('Only administrators can change scoring settings');
  const t = getScoringSettings().thresholds; let n = 0;
  for (const l of db.prepare('SELECT id, score, score_breakdown FROM ld_leads WHERE score IS NOT NULL').all()) {
    const capped = !!j(l.score_breakdown, {}).capped; db.prepare('UPDATE ld_leads SET qualification = ? WHERE id = ?').run(categorise(l.score, t, { capped }), l.id); n++;
  }
  audit(req, 'leads.recategorise', 'lead_settings', null, { leads: n }); ok(res, { updated: n });
}));

// ---------- ICPs ----------
const icpSchema = z.object({ name: reqStr(100), criteria, is_default: z.boolean().optional() });
r.get('/icps', requirePerm('leads:read'), wrap(async (req, res) => ok(res, db.prepare('SELECT * FROM ld_icps ORDER BY is_default DESC, name').all().map((i) => ({ ...i, criteria: j(i.criteria, {}) })))));
r.post('/icps', requirePerm('leads:write'), wrap(async (req, res) => {
  const d = parse(icpSchema, req.body);
  const rid = Number(db.prepare('INSERT INTO ld_icps (name, criteria, is_default, created_by) VALUES (?,?,?,?)').run(d.name, JSON.stringify(d.criteria), d.is_default ? 1 : 0, req.user.id).lastInsertRowid);
  if (d.is_default) db.prepare('UPDATE ld_icps SET is_default = 0 WHERE id != ?').run(rid);
  audit(req, 'leads.icp_create', 'ld_icp', rid, { name: d.name }); ok(res, { id: rid }, 201);
}));
r.put('/icps/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const iid = parse(z.object({ id: id() }), req.params).id; const d = parse(icpSchema, req.body);
  if (!db.prepare('SELECT 1 FROM ld_icps WHERE id = ?').get(iid)) throw notFound('ICP not found');
  db.prepare('UPDATE ld_icps SET name = ?, criteria = ?, is_default = ?, updated_at = ? WHERE id = ?').run(d.name, JSON.stringify(d.criteria), d.is_default ? 1 : 0, now(), iid);
  if (d.is_default) db.prepare('UPDATE ld_icps SET is_default = 0 WHERE id != ?').run(iid);
  audit(req, 'leads.icp_update', 'ld_icp', iid, { name: d.name }); ok(res, { id: iid });
}));
r.delete('/icps/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const iid = parse(z.object({ id: id() }), req.params).id;
  if (!db.prepare('DELETE FROM ld_icps WHERE id = ?').run(iid).changes) throw notFound('ICP not found');
  audit(req, 'leads.icp_delete', 'ld_icp', iid); ok(res, { deleted: true });
}));

// ---------- plain-English brief -> criteria ----------
r.post('/brief', requirePerm('leads:research'), wrap(async (req, res) => {
  const d = parse(z.object({ text: reqStr(600) }), req.body); ok(res, await parseBrief(d.text));
}));

// ---------- searches ----------
const searchSchema = z.object({ name: reqStr(120).optional(), criteria, icp_id: id().optional(), maxLeads: z.coerce.number().int().min(1).max(config.leads.maxLeadsPerSearch).default(20), save: z.boolean().default(false) });
const withProgress = (s) => ({ ...s, criteria: j(s.criteria, {}), progress: j(s.progress, {}) });
const braveOn = () => true; // a key-free directory source is always available as a fallback
r.get('/searches', requirePerm('leads:read'), wrap(async (req, res) => {
  const saved = req.query.saved === '1';
  ok(res, db.prepare(`SELECT s.*, u.name created_by_name, (SELECT COUNT(*) FROM ld_leads l WHERE l.search_id = s.id) lead_count FROM ld_searches s LEFT JOIN users u ON u.id = s.created_by ${saved ? 'WHERE s.saved = 1' : ''} ORDER BY s.id DESC LIMIT 100`).all().map(withProgress));
}));
r.post('/searches', requirePerm('leads:research'), wrap(async (req, res) => {
  throttle(req, 20);
  const d = parse(searchSchema, req.body);
  if (!braveOn()) throw new HttpError(503, 'provider_not_configured', 'Lead discovery needs a search provider key (BRAVE_SEARCH_API_KEY on a server, or a free Jina key in the browser edition). You can still add companies by domain.');
  if (!buildQueries(d.criteria).length) throw badRequest('Add at least one industry, model, location or keyword');
  const name = d.name || [d.criteria.industries[0], d.criteria.models[0], d.criteria.countries[0] || d.criteria.cities[0]].filter(Boolean).join(' · ') || 'Discovery search';
  const sid = Number(db.prepare('INSERT INTO ld_searches (name, criteria, icp_id, saved, max_leads, created_by) VALUES (?,?,?,?,?,?)').run(name, JSON.stringify(d.criteria), d.icp_id ?? null, d.save ? 1 : 0, d.maxLeads, req.user.id).lastInsertRowid);
  audit(req, 'leads.search_start', 'ld_search', sid, { name, criteria: d.criteria, maxLeads: d.maxLeads });
  startSearch(sid, req.user.id);
  ok(res, withProgress(db.prepare('SELECT * FROM ld_searches WHERE id = ?').get(sid)), 202);
}));
r.get('/searches/:id', requirePerm('leads:read'), wrap(async (req, res) => {
  const sid = parse(z.object({ id: id() }), req.params).id; const s = db.prepare('SELECT * FROM ld_searches WHERE id = ?').get(sid); if (!s) throw notFound('Search not found');
  ok(res, { ...withProgress(s), running: isRunning(sid), leads: db.prepare('SELECT id, company_name, domain, score, qualification FROM ld_leads WHERE search_id = ? ORDER BY score DESC').all(sid) });
}));
r.patch('/searches/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const sid = parse(z.object({ id: id() }), req.params).id; const d = parse(z.object({ name: reqStr(120).optional(), saved: z.boolean().optional() }), req.body);
  if (!db.prepare('SELECT 1 FROM ld_searches WHERE id = ?').get(sid)) throw notFound('Search not found');
  if (d.name) db.prepare('UPDATE ld_searches SET name = ? WHERE id = ?').run(d.name, sid);
  if (d.saved != null) db.prepare('UPDATE ld_searches SET saved = ? WHERE id = ?').run(d.saved ? 1 : 0, sid);
  ok(res, { id: sid });
}));
r.post('/searches/:id/cancel', requirePerm('leads:research'), wrap(async (req, res) => {
  const sid = parse(z.object({ id: id() }), req.params).id; audit(req, 'leads.search_cancel', 'ld_search', sid); ok(res, { cancelled: cancelSearch(sid) });
}));
r.post('/searches/:id/rerun', requirePerm('leads:research'), wrap(async (req, res) => {
  throttle(req, 20);
  const sid = parse(z.object({ id: id() }), req.params).id; const s = db.prepare('SELECT * FROM ld_searches WHERE id = ?').get(sid); if (!s) throw notFound('Search not found');
  if (isRunning(sid)) throw conflict('This search is already running');
  if (!braveOn()) throw new HttpError(503, 'provider_not_configured', 'Add a search provider key to run discovery.');
  audit(req, 'leads.search_rerun', 'ld_search', sid); startSearch(sid, req.user.id); ok(res, { id: sid }, 202);
}));
r.delete('/searches/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const sid = parse(z.object({ id: id() }), req.params).id; if (isRunning(sid)) throw conflict('Cancel the search before deleting it');
  if (!db.prepare('DELETE FROM ld_searches WHERE id = ?').run(sid).changes) throw notFound('Search not found');
  audit(req, 'leads.search_delete', 'ld_search', sid); ok(res, { deleted: true });
}));

// ---------- history ----------
r.get('/history', requirePerm('leads:read'), wrap(async (req, res) => {
  const q = parse(pagination, req.query);
  const total = db.prepare('SELECT COUNT(*) n FROM ld_runs').get().n;
  const rows = db.prepare('SELECT r.*, l.company_name, l.domain, u.name user_name FROM ld_runs r LEFT JOIN ld_leads l ON l.id = r.lead_id LEFT JOIN users u ON u.id = r.user_id ORDER BY r.id DESC LIMIT ? OFFSET ?').all(q.pageSize, (q.page - 1) * q.pageSize).map((x) => ({ ...x, details: j(x.details, []) }));
  page(res, rows, total, q.page, q.pageSize);
}));

// ---------- leads list / export ----------
const filters = pagination.extend({
  q: z.string().max(100).optional(), qualification: z.string().optional(), crm_status: z.string().optional(), verification: z.enum(['Verified', 'Unverified', 'Not Found']).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(), maxScore: z.coerce.number().int().min(0).max(100).optional(), country: z.string().max(80).optional(), industry: z.string().max(80).optional(),
  service: z.string().max(80).optional(), search_id: z.coerce.number().int().optional(), assigned: z.string().optional(), flagged: z.enum(['1']).optional(), inCrm: z.enum(['yes', 'no']).optional(),
  sort: z.enum(['score', 'company', 'researched', 'created', 'status']).default('score'), dir: z.enum(['asc', 'desc']).default('desc'),
});
const SORT = { score: 'l.score', company: 'l.company_name COLLATE NOCASE', researched: 'l.last_researched_at', created: 'l.created_at', status: 'l.crm_status' };
function where(q) {
  const w = ['1=1']; const p = [];
  if (q.q) { const like = `%${likeEscape(q.q)}%`; w.push("(l.company_name LIKE ? ESCAPE '\\' OR l.domain LIKE ? ESCAPE '\\' OR l.industry LIKE ? ESCAPE '\\' OR l.overview LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM ld_contacts c WHERE c.lead_id = l.id AND (c.full_name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\')))"); p.push(like, like, like, like, like, like); }
  const inList = (col, v, allowed) => { const a = String(v).split(',').filter((x) => !allowed || allowed.includes(x)); if (a.length) { w.push(`${col} IN (${a.map(() => '?').join(',')})`); p.push(...a); } };
  if (q.qualification) inList('l.qualification', q.qualification, QUALS);
  if (q.crm_status) inList('l.crm_status', q.crm_status, CRM_STATUSES);
  if (q.verification) { w.push('l.contact_verification = ?'); p.push(q.verification); }
  if (q.minScore != null) { w.push('l.score >= ?'); p.push(q.minScore); }
  if (q.maxScore != null) { w.push('l.score <= ?'); p.push(q.maxScore); }
  if (q.country) { w.push('l.country = ? COLLATE NOCASE'); p.push(q.country); }
  if (q.industry) { w.push("l.industry LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q.industry)}%`); }
  if (q.service) { w.push("l.recommended_services LIKE ? ESCAPE '\\'"); p.push(`%${likeEscape(q.service)}%`); }
  if (q.search_id) { w.push('l.search_id = ?'); p.push(q.search_id); }
  if (q.flagged) w.push('l.flagged = 1');
  if (q.inCrm === 'yes') w.push('l.company_id IS NOT NULL');
  if (q.inCrm === 'no') w.push('l.company_id IS NULL');
  return { sql: w.join(' AND '), p };
}
const BEST = (col, extra = '') => `(SELECT ${col} FROM ld_contacts c WHERE c.lead_id = l.id AND c.opted_out = 0 ${extra} ORDER BY c.priority_rank, c.id LIMIT 1)`;
const LEAD_SELECT = `SELECT l.*, u.name assigned_name,
  ${BEST('full_name')} dm_name, ${BEST('job_title')} dm_title,
  ${BEST('email', 'AND c.email IS NOT NULL')} dm_email, ${BEST('verification', 'AND c.email IS NOT NULL')} dm_email_verification, ${BEST('contact_type', 'AND c.email IS NOT NULL')} dm_email_type,
  ${BEST('phone', 'AND c.phone IS NOT NULL')} dm_phone, ${BEST('linkedin_url', 'AND c.linkedin_url IS NOT NULL')} dm_linkedin,
  (SELECT title FROM ld_insights i WHERE i.lead_id = l.id AND i.review != 'rejected' ORDER BY CASE i.label WHEN 'Evidence-backed' THEN 0 WHEN 'Probable' THEN 1 ELSE 2 END, i.id LIMIT 1) top_insight,
  (SELECT COUNT(*) FROM ld_insights i WHERE i.lead_id = l.id AND i.review != 'rejected') insight_count
  FROM ld_leads l LEFT JOIN users u ON u.id = l.assigned_to`;
const shape = (l) => ({ ...l, recommended_services: j(l.recommended_services, []), tech: j(l.tech, []), score_breakdown: undefined });

r.get('/', requirePerm('leads:read'), wrap(async (req, res) => {
  const q = parse(filters, req.query); const w = where(q);
  if (q.assigned === 'me') { w.sql += ' AND l.assigned_to = ?'; w.p.push(req.user.id); } else if (/^\d+$/.test(q.assigned || '')) { w.sql += ' AND l.assigned_to = ?'; w.p.push(Number(q.assigned)); } else if (q.assigned === 'none') w.sql += ' AND l.assigned_to IS NULL';
  const total = db.prepare(`SELECT COUNT(*) n FROM ld_leads l WHERE ${w.sql}`).get(...w.p).n;
  const rows = db.prepare(`${LEAD_SELECT} WHERE ${w.sql} ORDER BY ${SORT[q.sort]} ${q.dir === 'asc' ? 'ASC' : 'DESC'}, l.id DESC LIMIT ? OFFSET ?`).all(...w.p, q.pageSize, (q.page - 1) * q.pageSize).map(shape);
  page(res, rows, total, q.page, q.pageSize);
}));

const EXPORT_COLS = [['company_name', 'Company Name'], ['industry', 'Industry'], ['category', 'Business Category'], ['website', 'Website'], ['country', 'Country'], ['target_market', 'Target Market'], ['overview', 'Company Overview'],
  ['dm_name', 'Decision Maker'], ['dm_title', 'Job Title'], ['dm_email', 'Email'], ['dm_email_status', 'Email Status'], ['dm_phone', 'Phone'], ['dm_linkedin', 'LinkedIn'], ['pain_points', 'Potential Pain Points'], ['evidence', 'Evidence (source URLs)'],
  ['services', 'Recommended Eiko Service'], ['score', 'Lead Score'], ['qualification', 'Qualification Status'], ['contact_verification', 'Contact Verification'], ['sources', 'Source References'], ['last_researched_at', 'Last Researched'], ['crm_status', 'CRM Status']];
r.get('/export', requirePerm('leads:export'), wrap(async (req, res) => {
  const fmt = req.query.format === 'xlsx' ? 'xlsx' : 'csv'; const q = parse(filters, { ...req.query, page: 1, pageSize: 1 }); const w = where(q);
  const ids = req.query.ids ? String(req.query.ids).split(',').map(Number).filter(Number.isInteger).slice(0, 1000) : null;
  if (ids?.length) { w.sql += ` AND l.id IN (${ids.map(() => '?').join(',')})`; w.p.push(...ids); }
  const rows = db.prepare(`${LEAD_SELECT} WHERE ${w.sql} ORDER BY l.score DESC LIMIT 5000`).all(...w.p);
  const out = rows.map((l) => {
    const ins = insightsWithSources(l.id).filter((i) => i.review !== 'rejected');
    const src = db.prepare('SELECT DISTINCT source_url FROM ld_evidence WHERE lead_id = ? AND source_url IS NOT NULL LIMIT 10').all(l.id).map((x) => x.source_url);
    return { ...l, dm_email_status: l.dm_email ? `${l.dm_email_verification}${l.dm_email_type === 'generic' ? ' (generic inbox)' : ''}` : '',
      pain_points: ins.map((i) => `[${i.label}] ${i.title}`).join(' | '), evidence: ins.map((i) => i.sources.join(' ')).filter(Boolean).join(' | '), services: j(l.recommended_services, []).join(', '), sources: src.join(' ') };
  });
  const cols = EXPORT_COLS.map(([key, header]) => ({ key, header }));
  audit(req, 'leads.export', 'ld_lead', null, { format: fmt, rows: out.length });
  const stamp = new Date().toISOString().slice(0, 10);
  if (fmt === 'xlsx') { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="eiko-leads-${stamp}.xlsx"`); return res.send(await toXlsx(cols, out, 'Leads')); }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="eiko-leads-${stamp}.csv"`); res.send(toCsv(cols, out));
}));

// ---------- add a company directly ----------
r.post('/research', requirePerm('leads:research'), wrap(async (req, res) => {
  throttle(req, 30);
  const d = parse(z.object({ domain: reqStr(253), name: optStr(200) }), req.body);
  const domain = normalizeDomain(d.domain);
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain) || /\.\d+$/.test(domain)) throw badRequest('Enter a valid website domain, e.g. example.com');
  const existing = db.prepare('SELECT id FROM ld_leads WHERE domain = ?').get(domain);
  if (existing) throw conflict('This company is already in Lead Intelligence', { leadId: existing.id });
  if (existsInCrm(domain)) throw conflict('This company already exists in the CRM', { crm: true });
  audit(req, 'leads.research', 'ld_lead', null, { domain });
  const lead = await researchLead({ domain, name: d.name, userId: req.user.id });
  ok(res, shape(db.prepare(`${LEAD_SELECT} WHERE l.id = ?`).get(lead.id)), 201);
}));

// ---------- bulk ----------
r.post('/bulk', requirePerm('leads:write'), wrap(async (req, res) => {
  const d = parse(z.object({ ids: z.array(id()).min(1).max(100), action: z.enum(['assign', 'status', 'add_crm', 'delete', 'reresearch']), value: z.any().optional() }), req.body);
  let done = 0; const failed = [];
  for (const i of d.ids) {
    try {
      const l = db.prepare(`${LEAD_SELECT} WHERE l.id = ?`).get(i); if (!l) { failed.push({ id: i, reason: 'not found' }); continue; }
      if (d.action === 'assign') { const uid = Number(d.value); if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND status != 'deactivated' AND org_id IS NULL").get(uid)) throw badRequest('Invalid assignee'); db.prepare('UPDATE ld_leads SET assigned_to = ?, updated_at = ? WHERE id = ?').run(uid, now(), i); }
      else if (d.action === 'status') { if (!CRM_STATUSES.includes(d.value)) throw badRequest('Invalid status'); db.prepare('UPDATE ld_leads SET crm_status = ?, updated_at = ? WHERE id = ?').run(d.value, now(), i); }
      else if (d.action === 'add_crm') { if (!requireCan(req, 'companies:write')) throw forbidden(); addToCrm(req, l, null); }
      else if (d.action === 'delete') db.prepare('DELETE FROM ld_leads WHERE id = ?').run(i);
      else if (d.action === 'reresearch') { if (!requireCan(req, 'leads:research')) throw forbidden(); throttle(req, 60); await researchLead({ domain: l.domain, name: l.company_name, userId: req.user.id, action: 'reresearch' }); }
      done++;
    } catch (e) { failed.push({ id: i, reason: e.message }); }
  }
  audit(req, 'leads.bulk', 'ld_lead', null, { action: d.action, ids: d.ids, done, failed: failed.length }); ok(res, { done, failed });
}));

// ---------- lead detail ----------
function leadOr404(lid) { const l = db.prepare(`${LEAD_SELECT} WHERE l.id = ?`).get(lid); if (!l) throw notFound('Lead not found'); return l; }
const lid = (req) => parse(z.object({ id: id() }), req.params).id;
r.get('/:id', requirePerm('leads:read'), wrap(async (req, res) => {
  const l = leadOr404(lid(req));
  const evidence = db.prepare('SELECT * FROM ld_evidence WHERE lead_id = ? ORDER BY id').all(l.id);
  const contacts = db.prepare('SELECT * FROM ld_contacts WHERE lead_id = ? ORDER BY opted_out, priority_rank, id').all(l.id);
  const dups = findDuplicates({ domain: l.domain, name: l.company_name, leadId: l.id, emails: contacts.map((c) => c.email).filter(Boolean) });
  const freshDays = l.last_researched_at ? Math.floor((Date.now() - Date.parse(l.last_researched_at)) / 864e5) : null;
  ok(res, { lead: { ...shape(l), score_breakdown: j(l.score_breakdown, { breakdown: [] }) }, evidence, contacts, insights: insightsWithSources(l.id), duplicates: dups, freshnessDays: freshDays,
    outreach: db.prepare('SELECT o.*, u.name created_by_name FROM ld_outreach o LEFT JOIN users u ON u.id = o.created_by WHERE o.lead_id = ? ORDER BY o.id DESC').all(l.id).map((o) => ({ ...o, lint: lintEmail(o, o.contact_id ? contacts.find((c) => c.id === o.contact_id) : null), to: (o.contact_id && contacts.find((c) => c.id === o.contact_id)?.email) || null })),
    runs: db.prepare('SELECT * FROM ld_runs WHERE lead_id = ? ORDER BY id DESC LIMIT 20').all(l.id).map((x) => ({ ...x, details: j(x.details, []) })) });
}));

const patchSchema = z.object({ company_name: reqStr(200), industry: optStr(80), category: optStr(80), country: optStr(80), city: optStr(80), target_market: optStr(120), business_model: optStr(60), overview: optStr(600),
  crm_status: z.enum(CRM_STATUSES), approved: z.boolean(), assigned_to: z.union([id(), z.null()]) }).partial();
r.patch('/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(patchSchema, req.body);
  if (d.assigned_to != null && !db.prepare("SELECT 1 FROM users WHERE id = ? AND status != 'deactivated' AND org_id IS NULL").get(d.assigned_to)) throw badRequest('Assignee must be an active Eiko user');
  const sets = [], p = [];
  for (const [k, v] of Object.entries(d)) { if (v === undefined) continue; sets.push(`${k} = ?`); p.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); }
  if (d.overview != null) sets.push("overview_source = 'manual'");
  if (!sets.length) return ok(res, shape(l));
  db.prepare(`UPDATE ld_leads SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...p, now(), l.id);
  audit(req, 'leads.update', 'ld_lead', l.id, diff(l, d, Object.keys(d)));
  ok(res, shape(leadOr404(l.id)));
}));
r.delete('/:id', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); db.prepare('DELETE FROM ld_leads WHERE id = ?').run(l.id); audit(req, 'leads.delete', 'ld_lead', l.id, { domain: l.domain }); ok(res, { deleted: true });
}));
r.post('/:id/reresearch', requirePerm('leads:research'), wrap(async (req, res) => {
  throttle(req, 30); const l = leadOr404(lid(req)); audit(req, 'leads.reresearch', 'ld_lead', l.id, { domain: l.domain });
  await researchLead({ domain: l.domain, name: l.company_name, userId: req.user.id, action: 'reresearch', icp: {} });
  db.prepare('UPDATE ld_leads SET flagged = 0, flag_note = NULL WHERE id = ?').run(l.id);
  ok(res, shape(leadOr404(l.id)));
}));
r.post('/:id/flag', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(z.object({ note: reqStr(500) }), req.body);
  db.prepare('UPDATE ld_leads SET flagged = 1, flag_note = ?, updated_at = ? WHERE id = ?').run(d.note, now(), l.id);
  audit(req, 'leads.flag_incorrect', 'ld_lead', l.id, { note: d.note }); ok(res, shape(leadOr404(l.id)));
}));

// insights (review / edit / add)
r.patch('/:id/insights/:iid', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const iid = parse(z.object({ iid: id() }), req.params).iid;
  if (!db.prepare('SELECT 1 FROM ld_insights WHERE id = ? AND lead_id = ?').get(iid, l.id)) throw notFound('Insight not found');
  const d = parse(z.object({ review: z.enum(['pending', 'approved', 'rejected']), title: reqStr(160), explanation: reqStr(600), service: z.enum(SERVICES) }).partial(), req.body);
  const sets = [], p = []; for (const [k, v] of Object.entries(d)) { sets.push(`${k} = ?`); p.push(v); }
  if (d.title || d.explanation) sets.push('edited = 1');
  if (sets.length) db.prepare(`UPDATE ld_insights SET ${sets.join(', ')} WHERE id = ?`).run(...p, iid);
  audit(req, 'leads.insight_review', 'ld_insight', iid, d); ok(res, insightsWithSources(l.id).find((i) => i.id === iid));
}));
r.post('/:id/insights', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(z.object({ title: reqStr(160), explanation: reqStr(600), service: z.enum(SERVICES).optional(), label: z.enum(['Probable', 'Hypothesis to Validate']).default('Hypothesis to Validate'), sourceUrl: optUrl() }), req.body);
  let evid = [];
  if (d.sourceUrl) evid = [Number(db.prepare("INSERT INTO ld_evidence (lead_id, kind, topic, summary, source_url, source_type) VALUES (?,?,?,?,?,?)").run(l.id, 'observable', 'manual.note', d.title, d.sourceUrl, 'manual').lastInsertRowid)];
  const label = evid.length ? d.label : 'Hypothesis to Validate';
  const iid = Number(db.prepare("INSERT INTO ld_insights (lead_id, title, explanation, label, service, evidence_ids, origin, review) VALUES (?,?,?,?,?,?,'manual','approved')").run(l.id, d.title, d.explanation, label, d.service ?? null, JSON.stringify(evid)).lastInsertRowid);
  audit(req, 'leads.insight_add', 'ld_insight', iid, { title: d.title }); ok(res, { id: iid }, 201);
}));

// contacts
const contactSchema = z.object({ full_name: optStr(120), job_title: optStr(100), email: optEmail(), phone: optStr(40), whatsapp: optStr(40), linkedin_url: optUrl(), source_url: optUrl(), contact_type: z.enum(['direct', 'generic']).default('direct') });
function refreshVerification(leadId) {
  const cs = db.prepare('SELECT * FROM ld_contacts WHERE lead_id = ? AND opted_out = 0').all(leadId);
  const v = cs.some((c) => c.contact_type === 'direct' && c.verification === 'Verified') ? 'Verified' : cs.some((c) => c.email || c.phone || c.whatsapp || c.linkedin_url) ? 'Unverified' : 'Not Found';
  db.prepare('UPDATE ld_leads SET contact_verification = ?, updated_at = ? WHERE id = ?').run(v, now(), leadId);
}
r.post('/:id/contacts', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(contactSchema, req.body);
  if (!d.email && !d.phone && !d.whatsapp && !d.linkedin_url) throw badRequest('Provide an email, phone, WhatsApp or LinkedIn URL');
  if (d.linkedin_url && !/linkedin\.com\//i.test(d.linkedin_url)) throw badRequest('LinkedIn URL must be on linkedin.com');
  const cid = Number(db.prepare('INSERT INTO ld_contacts (lead_id, full_name, job_title, contact_type, email, phone, whatsapp, linkedin_url, verification, source_url, source_type, priority_rank) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(l.id, d.full_name, d.job_title, d.contact_type, d.email, d.phone, d.whatsapp, d.linkedin_url, 'Unverified', d.source_url, 'manual', d.contact_type === 'direct' ? 3 : 9).lastInsertRowid);
  refreshVerification(l.id); audit(req, 'leads.contact_add', 'ld_contact', cid, { lead: l.id });
  ok(res, db.prepare('SELECT * FROM ld_contacts WHERE id = ?').get(cid), 201);
}));
r.patch('/:id/contacts/:cid', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const cid = parse(z.object({ cid: id() }), req.params).cid;
  const cur = db.prepare('SELECT * FROM ld_contacts WHERE id = ? AND lead_id = ?').get(cid, l.id); if (!cur) throw notFound('Contact not found');
  const d = parse(contactSchema.partial().extend({ opted_out: z.boolean().optional() }), req.body);
  const sets = [], p = []; for (const [k, v] of Object.entries(d)) { if (v === undefined) continue; sets.push(`${k} = ?`); p.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); }
  // an edited address loses any earlier verification – a "verified" label is never carried onto changed data
  if (('email' in d && d.email !== cur.email) || ('phone' in d && d.phone !== cur.phone)) sets.push("verification = 'Unverified'", 'verified_at = NULL', 'verified_by = NULL', "source_type = 'manual'");
  if (sets.length) db.prepare(`UPDATE ld_contacts SET ${sets.join(', ')} WHERE id = ?`).run(...p, cid);
  refreshVerification(l.id); audit(req, 'leads.contact_update', 'ld_contact', cid, d); ok(res, db.prepare('SELECT * FROM ld_contacts WHERE id = ?').get(cid));
}));
r.delete('/:id/contacts/:cid', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const cid = parse(z.object({ cid: id() }), req.params).cid;
  if (!db.prepare('DELETE FROM ld_contacts WHERE id = ? AND lead_id = ?').run(cid, l.id).changes) throw notFound('Contact not found');
  refreshVerification(l.id); audit(req, 'leads.contact_delete', 'ld_contact', cid, { lead: l.id }); ok(res, { deleted: true });
}));

// outreach
r.post('/:id/outreach', requirePerm('leads:write'), wrap(async (req, res) => {
  throttle(req, 60); const l = leadOr404(lid(req)); const d = parse(z.object({ contact_id: id().optional() }), req.body);
  const contact = d.contact_id ? db.prepare('SELECT * FROM ld_contacts WHERE id = ? AND lead_id = ?').get(d.contact_id, l.id) : db.prepare('SELECT * FROM ld_contacts WHERE lead_id = ? AND opted_out = 0 ORDER BY priority_rank LIMIT 1').get(l.id);
  if (contact?.opted_out) throw badRequest('This contact has opted out');
  const draft = await draftOutreach(l, contact, insightsWithSources(l.id));
  const oid = Number(db.prepare('INSERT INTO ld_outreach (lead_id, contact_id, subject, body, generated_by, created_by) VALUES (?,?,?,?,?,?)').run(l.id, contact?.id ?? null, draft.subject, draft.body, draft.generated_by, req.user.id).lastInsertRowid);
  audit(req, 'leads.outreach_generate', 'ld_outreach', oid, { lead: l.id, by: draft.generated_by });
  ok(res, db.prepare('SELECT * FROM ld_outreach WHERE id = ?').get(oid), 201);
}));
r.put('/:id/outreach/:oid', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const oid = parse(z.object({ oid: id() }), req.params).oid; const d = parse(z.object({ subject: reqStr(200), body: reqStr(4000) }), req.body);
  if (!db.prepare('UPDATE ld_outreach SET subject = ?, body = ? WHERE id = ? AND lead_id = ?').run(d.subject, d.body, oid, l.id).changes) throw notFound('Draft not found');
  ok(res, { id: oid });
}));

// follow-up task (tracked in the CRM task list)
r.post('/:id/followup', requirePerm('leads:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(z.object({ title: reqStr(200), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.body);
  if (!l.company_id) throw badRequest('Add this lead to the CRM first so follow-ups are tracked against the company');
  const tid = Number(db.prepare('INSERT INTO tasks (title, owner_id, due_date, priority, company_id, created_by) VALUES (?,?,?,?,?,?)').run(d.title, l.assigned_to || req.user.id, d.due_date, l.qualification === 'High Priority' ? 'High' : 'Medium', l.company_id, req.user.id).lastInsertRowid);
  audit(req, 'leads.followup_create', 'task', tid, { lead: l.id }); ok(res, { id: tid }, 201);
}));

// CRM integration
function addToCrm(req, l, ownerId) {
  if (l.company_id) throw conflict('Already added to the CRM', { companyId: l.company_id });
  if (existsInCrm(l.domain)) throw conflict('A company with this domain already exists in the CRM');
  const owner = ownerId || l.assigned_to || req.user.id;
  const tech = j(l.tech, []);
  return db.transaction(() => {
    const cid = Number(db.prepare(`INSERT INTO companies (name, domain, website, country, industry, business_model, lead_source, owner_id, stage, research_status, qualification_score, priority, advertising_status, tech_stack, notes, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(l.company_name, l.domain, l.website, l.country || 'Unknown', l.industry || 'Unclassified', l.business_model, 'Website research', owner, 'New', 'Completed', l.score,
      l.qualification === 'High Priority' ? 'High' : l.qualification === 'Low Fit' ? 'Low' : 'Medium',
      tech.filter((t) => t.cat === 'advertising').map((t) => t.name).join(', ') || null, tech.map((t) => t.name).join(', ') || null,
      `Imported from Lead Intelligence (score ${l.score}/100, ${l.qualification}). ${l.overview || ''}`.slice(0, 1000), req.user.id).lastInsertRowid);
    setTags(cid, ['lead-intelligence']);
    for (const c of db.prepare('SELECT * FROM ld_contacts WHERE lead_id = ? AND opted_out = 0 ORDER BY priority_rank').all(l.id)) {
      db.prepare(`INSERT INTO contacts (company_id, name, job_title, email, email_status, email_verified_at, email_source_url, phone, phone_normalized, whatsapp, linkedin_url, source_url, lawful_basis, is_decision_maker, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(cid, c.full_name || 'General enquiries', c.job_title, c.email, c.verification === 'Verified' ? 'verified' : 'unverified', c.verified_at, c.email ? c.source_url : null, c.phone, normalizePhone(c.phone), c.whatsapp, c.linkedin_url, c.source_url,
        'Legitimate interest - publicly available business contact', c.contact_type === 'direct' ? 1 : 0, req.user.id);
    }
    const srcs = db.prepare('SELECT DISTINCT source_url FROM ld_evidence WHERE lead_id = ? AND source_url IS NOT NULL LIMIT 8').all(l.id).map((x) => x.source_url);
    logActivity({ company_id: cid, type: 'note', subject: 'Added from Lead Intelligence', summary: `Score ${l.score}/100 (${l.qualification}). Findings: ${insightsWithSources(l.id).filter((i) => i.review !== 'rejected').map((i) => `${i.title} [${i.label}]`).join('; ') || 'none'}. Sources: ${srcs.join(' ')}`.slice(0, 1800), owner_id: req.user.id });
    db.prepare("UPDATE ld_leads SET company_id = ?, crm_status = CASE WHEN crm_status = 'New' THEN 'Reviewed' ELSE crm_status END, assigned_to = COALESCE(assigned_to, ?), approved = 1, updated_at = ? WHERE id = ?").run(cid, owner, now(), l.id);
    return cid;
  })();
}
r.post('/:id/crm', requirePerm('leads:write'), requirePerm('companies:write'), wrap(async (req, res) => {
  const l = leadOr404(lid(req)); const d = parse(z.object({ owner_id: id().optional() }), req.body);
  const cid = addToCrm(req, l, d.owner_id); audit(req, 'leads.add_to_crm', 'ld_lead', l.id, { companyId: cid }); ok(res, { companyId: cid }, 201);
}));

export default r;
