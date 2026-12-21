import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ok } from '../lib/http.js';
import { parse } from '../lib/validate.js';
import { requirePerm, requireInternal } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { audit } from '../lib/audit.js';
import { forbidden } from '../lib/errors.js';
import { can } from '../lib/permissions.js';
import { companyReadFilter, orgFilter } from '../lib/scope.js';
import { taskScope } from './tasks.js';
import { buildCompanyWhere, LIST_SELECT } from './companies.js';
import { toCsv, toXlsx } from '../lib/export.js';
import { exportLimiter } from '../middleware/security.js';

const r = Router();
r.use(requireInternal, requirePerm('reports:read'));
const dateRange = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

r.get('/summary', wrap(async (req, res) => {
  const cf = companyReadFilter(req.user);
  const w = `${cf.sql} AND c.archived_at IS NULL`;
  const byStage = db.prepare(`SELECT c.stage, COUNT(*) n, COALESCE(SUM(c.pipeline_value),0) value FROM companies c WHERE ${w} GROUP BY c.stage`).all(...cf.params);
  const bySource = db.prepare(`SELECT c.lead_source source, COUNT(*) n, SUM(c.stage = 'Won') won FROM companies c WHERE ${w} GROUP BY c.lead_source ORDER BY n DESC`).all(...cf.params);
  const byOwner = db.prepare(`SELECT u.name owner, COUNT(*) n, SUM(c.stage = 'Won') won, COALESCE(SUM(c.pipeline_value),0) value FROM companies c JOIN users u ON u.id = c.owner_id WHERE ${w} GROUP BY u.id ORDER BY n DESC`).all(...cf.params);
  const byIndustry = db.prepare(`SELECT c.industry, COUNT(*) n FROM companies c WHERE ${w} GROUP BY c.industry ORDER BY n DESC LIMIT 10`).all(...cf.params);
  const pf = orgFilter(req.user, 'p.org_id');
  const projects = db.prepare(`SELECT p.status, p.health, COUNT(*) n FROM projects p WHERE ${pf.sql} GROUP BY p.status, p.health`).all(...pf.params);
  ok(res, { byStage, bySource, byOwner, byIndustry, projects });
}));

r.get('/activity', wrap(async (req, res) => {
  const q = parse(dateRange, req.query);
  const from = q.from || new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), to = (q.to || new Date().toISOString().slice(0, 10)) + 'T23:59:59.999Z';
  const cf = companyReadFilter(req.user);
  ok(res, db.prepare(`SELECT u.name owner, a.type, COUNT(*) n, SUM(a.direction='inbound') replies FROM activities a JOIN companies c ON c.id = a.company_id LEFT JOIN users u ON u.id = a.owner_id
    WHERE a.type IN ('email','call','linkedin','meeting') AND a.occurred_at >= ? AND a.occurred_at <= ? AND ${cf.sql} GROUP BY u.id, a.type ORDER BY n DESC`).all(from, to, ...cf.params));
}));

// ---- Exports ----
const ISO = (s) => (s ? String(s).slice(0, 10) : '');
const EXPORTS = {
  companies: { perm: 'companies:read', title: 'Companies', columns: [['name', 'Company'], ['domain', 'Domain'], ['website', 'Website'], ['country', 'Country'], ['industry', 'Industry'], ['company_size', 'Size'], ['business_model', 'Business model'],
    ['lead_source', 'Lead source'], ['owner_name', 'Owner'], ['stage', 'Stage'], ['research_status', 'Research status'], ['priority', 'Priority'], ['qualification_score', 'Score'], ['pipeline_value', 'Pipeline value'], ['next_followup_date', 'Next follow-up'], ['tags', 'Tags'], ['created_at', 'Created']],
    rows: (req, q) => { const { where, params } = buildCompanyWhere(req.user, parse(z.object({ q: z.string().max(100).optional(), stage: z.string().optional(), owner: z.coerce.number().optional(), country: z.string().optional(), industry: z.string().optional(), source: z.string().optional(), tag: z.string().optional(), priority: z.string().optional(), archived: z.string().default('false') }), q));
      return db.prepare(`${LIST_SELECT} WHERE ${where} ORDER BY c.name COLLATE NOCASE LIMIT 20000`).all(...params).map((c) => ({ ...c, tags: c.tag_list || '', created_at: ISO(c.created_at) })); } },
  contacts: { perm: 'contacts:read', title: 'Contacts', columns: [['name', 'Name'], ['job_title', 'Title'], ['company_name', 'Company'], ['email', 'Email'], ['email_status', 'Email status'], ['email_verified_at', 'Email verified on'], ['email_source_url', 'Email source'], ['phone', 'Phone'], ['phone_status', 'Phone status'], ['linkedin_url', 'LinkedIn'], ['preferred_method', 'Preferred contact'], ['opted_out', 'Opted out']],
    rows: (req) => { const f = companyReadFilter(req.user); return db.prepare(`SELECT ct.*, c.name company_name FROM contacts ct JOIN companies c ON c.id = ct.company_id WHERE ct.archived_at IS NULL AND ${f.sql} ORDER BY c.name, ct.name LIMIT 20000`).all(...f.params).map((x) => ({ ...x, opted_out: x.opted_out ? 'Yes' : 'No' })); } },
  pipeline: { perm: 'companies:read', title: 'Pipeline', columns: [['stage', 'Stage'], ['name', 'Company'], ['owner_name', 'Owner'], ['priority', 'Priority'], ['qualification_score', 'Score'], ['pipeline_value', 'Value'], ['next_action', 'Next action'], ['next_followup_date', 'Next follow-up']],
    rows: (req) => { const f = companyReadFilter(req.user); return db.prepare(`${LIST_SELECT} WHERE ${f.sql} AND c.archived_at IS NULL ORDER BY c.stage, c.name LIMIT 20000`).all(...f.params); } },
  activities: { perm: 'companies:read', title: 'Activity', columns: [['occurred_at', 'Date'], ['company_name', 'Company'], ['contact_name', 'Contact'], ['type', 'Type'], ['direction', 'Direction'], ['subject', 'Subject'], ['summary', 'Summary'], ['response', 'Response'], ['owner_name', 'Owner'], ['followup_date', 'Follow-up']],
    rows: (req, q) => { const p = parse(dateRange, q); const f = companyReadFilter(req.user);
      return db.prepare(`SELECT a.*, c.name company_name, ct.name contact_name, u.name owner_name FROM activities a JOIN companies c ON c.id = a.company_id LEFT JOIN contacts ct ON ct.id = a.contact_id LEFT JOIN users u ON u.id = a.owner_id
        WHERE a.type != 'system' AND a.occurred_at >= ? AND a.occurred_at <= ? AND ${f.sql} ORDER BY a.occurred_at DESC LIMIT 20000`).all((p.from || '1970-01-01'), (p.to || '2999-12-31') + 'T23:59:59Z', ...f.params).map((a) => ({ ...a, occurred_at: ISO(a.occurred_at) })); } },
  tasks: { perm: 'tasks:read', title: 'Tasks', columns: [['title', 'Task'], ['status', 'Status'], ['priority', 'Priority'], ['due_date', 'Due'], ['owner_name', 'Owner'], ['company_name', 'Company'], ['project_name', 'Project']],
    rows: (req) => { const s = taskScope(req.user); return db.prepare(`SELECT t.*, u.name owner_name, c.name company_name, p.name project_name FROM tasks t LEFT JOIN users u ON u.id = t.owner_id LEFT JOIN companies c ON c.id = t.company_id LEFT JOIN projects p ON p.id = t.project_id WHERE ${s.sql} ORDER BY t.due_date LIMIT 20000`).all(...s.params); } },
  projects: { perm: 'projects:read', title: 'Projects', columns: [['org_name', 'Client'], ['name', 'Project'], ['status', 'Status'], ['health', 'Health'], ['start_date', 'Start'], ['end_date', 'End'], ['open_tasks', 'Open tasks'], ['milestones', 'Milestones done']],
    rows: (req) => { const f = orgFilter(req.user, 'p.org_id'); return db.prepare(`SELECT p.*, o.name org_name, (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status IN ('open','in_progress')) open_tasks,
      (SELECT SUM(m.status='done') || '/' || COUNT(*) FROM milestones m WHERE m.project_id = p.id) milestones FROM projects p JOIN organizations o ON o.id = p.org_id WHERE ${f.sql} ORDER BY o.name, p.name LIMIT 20000`).all(...f.params); } },
  audit: { perm: 'audit:read', title: 'Audit log', columns: [['created_at', 'Time'], ['user_email', 'User'], ['action', 'Action'], ['entity_type', 'Entity'], ['entity_id', 'Entity ID'], ['org_id', 'Client org'], ['ip', 'IP'], ['details', 'Details']],
    rows: () => db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 20000').all() },
};

r.get('/export/:type', exportLimiter, wrap(async (req, res) => {
  const def = EXPORTS[req.params.type];
  if (!def || !can(req.user, 'export:run') || !can(req.user, def.perm) || (req.user.role === 'delivery' && !['projects', 'tasks'].includes(req.params.type))) throw forbidden('You are not allowed to export this data');
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const columns = def.columns.map(([key, header]) => ({ key, header }));
  const rows = def.rows(req, req.query);
  audit(req, 'export.run', req.params.type, null, { format, rows: rows.length, filters: req.query });
  const name = `eiko-${req.params.type}-${new Date().toISOString().slice(0, 10)}`;
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'xlsx') {
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return res.send(await toXlsx(columns, rows, def.title));
  }
  res.type('text/csv; charset=utf-8').setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send(toCsv(columns, rows));
}));

export default r;
