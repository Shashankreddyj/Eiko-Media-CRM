import { Router } from 'express';
import { db } from '../db/index.js';
import { ok } from '../lib/http.js';
import { requireInternal } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { companyReadFilter, orgFilter } from '../lib/scope.js';
import { taskScope } from './tasks.js';
import { STAGES } from '../lib/constants.js';

const r = Router();
r.get('/', requireInternal, wrap(async (req, res) => {
  const u = req.user, today = new Date().toISOString().slice(0, 10);
  const cf = companyReadFilter(u);
  const base = `FROM companies c WHERE ${cf.sql} AND c.archived_at IS NULL`;
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const row of db.prepare(`SELECT c.stage, COUNT(*) n, COALESCE(SUM(c.pipeline_value),0) v ${base} GROUP BY c.stage`).all(...cf.params)) byStage[row.stage] = row.n;
  const pipelineValue = db.prepare(`SELECT COALESCE(SUM(c.pipeline_value),0) v ${base} AND c.stage NOT IN ('Won','Lost','Nurture')`).get(...cf.params).v;
  const wonValue = db.prepare(`SELECT COALESCE(SUM(c.pipeline_value),0) v ${base} AND c.stage = 'Won'`).get(...cf.params).v;
  const highPriority = db.prepare(`SELECT c.id, c.name, c.stage, c.qualification_score, c.next_followup_date ${base} AND c.priority = 'High' AND c.stage NOT IN ('Won','Lost') ORDER BY c.updated_at DESC LIMIT 6`).all(...cf.params);
  const ts = taskScope(u);
  const open = "t.status IN ('open','in_progress')";
  const tc = db.prepare(`SELECT SUM(CASE WHEN ${open} AND t.due_date < ? THEN 1 ELSE 0 END) overdue, SUM(CASE WHEN ${open} AND t.due_date = ? THEN 1 ELSE 0 END) today FROM tasks t WHERE ${ts.sql}`).get(today, today, ...ts.params);
  const followups = db.prepare(`SELECT t.id, t.title, t.due_date, t.priority, c.name company_name, c.id company_id FROM tasks t LEFT JOIN companies c ON c.id = t.company_id
    WHERE ${open} AND t.due_date <= ? AND ${ts.sql} ORDER BY t.due_date LIMIT 8`).all(today, ...ts.params);
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const replies = u.role === 'delivery' ? [] : db.prepare(`SELECT a.id, a.type, a.subject, a.occurred_at, c.id company_id, c.name company_name FROM activities a JOIN companies c ON c.id = a.company_id
    WHERE a.direction = 'inbound' AND a.occurred_at >= ? AND ${cf.sql} ORDER BY a.occurred_at DESC LIMIT 6`).all(since, ...cf.params);
  const wk = new Date(Date.now() - 56 * 864e5).toISOString();
  const trend = u.role === 'delivery' ? [] : db.prepare(`SELECT strftime('%Y-%W', a.occurred_at) wk, MIN(substr(a.occurred_at,1,10)) start,
    SUM(a.direction = 'outbound') outbound, SUM(a.direction = 'inbound') inbound FROM activities a JOIN companies c ON c.id = a.company_id
    WHERE a.occurred_at >= ? AND a.type IN ('email','call','linkedin','meeting') AND ${cf.sql} GROUP BY wk ORDER BY wk`).all(wk, ...cf.params);
  const of = orgFilter(u, 'o.id'), pf = orgFilter(u, 'p.org_id');
  const activeClients = db.prepare(`SELECT COUNT(*) n FROM organizations o WHERE o.status = 'active' AND ${of.sql}`).get(...of.params).n;
  const alerts = db.prepare(`SELECT p.id, p.name, p.health, p.end_date, o.name org_name FROM projects p JOIN organizations o ON o.id = p.org_id
    WHERE p.status IN ('planning','active','on_hold') AND (p.health != 'on_track' OR (p.end_date IS NOT NULL AND p.end_date < ?)) AND ${pf.sql} ORDER BY p.end_date LIMIT 6`).all(today, ...pf.params);
  ok(res, { role: u.role, byStage, totalLeads: Object.values(byStage).reduce((a, b) => a + b, 0), pipelineValue, wonValue, highPriority,
    tasks: { overdue: tc.overdue || 0, today: tc.today || 0 }, followups, replies, trend, activeClients, alerts });
}));
export default r;
