import { describe, it, expect } from 'vitest';
import { login, api, db } from './helpers.js';

const co = (domain, extra = {}) => ({ name: `Co ${domain}`, domain, country: 'Germany', industry: 'SaaS', lead_source: 'LinkedIn', ...extra });

describe('company directory', () => {
  it('creates, normalizes the domain and rejects duplicates', async () => {
    const s = await login('sales@eiko-demo.test');
    const c = await s.post(`${api}/companies`).send(co('https://www.WorkflowOne.com/about'));
    expect(c.status).toBe(201); expect(c.body.data.domain).toBe('workflowone.com'); expect(c.body.data.stage).toBe('New');
    const dup = await s.post(`${api}/companies`).send(co('workflowone.com'));
    expect(dup.status).toBe(409); expect(dup.body.error.details.existingId).toBe(c.body.data.id);
  });
  it('validates required fields with field-level errors', async () => {
    const s = await login('sales@eiko-demo.test');
    const r = await s.post(`${api}/companies`).send({ name: '' });
    expect(r.status).toBe(422); expect(r.body.error.details.name).toBeTruthy(); expect(r.body.error.details.domain).toBeTruthy();
  });
  it('searches, filters, sorts and paginates', async () => {
    const s = await login('sales@eiko-demo.test');
    const p1 = await s.get(`${api}/companies`).query({ pageSize: 5, page: 1, sort: 'name', dir: 'asc' });
    expect(p1.body.data.length).toBe(5); expect(p1.body.meta.totalPages).toBeGreaterThan(1);
    const p2 = await s.get(`${api}/companies`).query({ pageSize: 5, page: 2, sort: 'name', dir: 'asc' });
    expect(p2.body.data[0].id).not.toBe(p1.body.data[0].id);
    const names = p1.body.data.map((c) => c.name.toLowerCase()); expect(names).toEqual([...names].sort());
    const f = await s.get(`${api}/companies`).query({ stage: 'Won' });
    expect(f.body.data.every((c) => c.stage === 'Won')).toBe(true);
    const q = await s.get(`${api}/companies`).query({ q: 'cloudloom' });
    expect(q.body.data.length).toBe(1);
  });
  it('records changes in history, archives and restores', async () => {
    const s = await login('sales@eiko-demo.test');
    const c = (await s.post(`${api}/companies`).send(co('history-test.com'))).body.data;
    const u = await s.patch(`${api}/companies/${c.id}`).send({ priority: 'High', stage: 'Qualified' });
    expect(u.status).toBe(200);
    const h = (await s.get(`${api}/companies/${c.id}/history`)).body.data;
    expect(h.some((x) => x.action === 'company.update' && x.details.stage.to === 'Qualified')).toBe(true);
    const acts = (await s.get(`${api}/companies/${c.id}/activities`)).body.data;
    expect(acts.some((a) => a.type === 'stage_change')).toBe(true);
    await s.post(`${api}/companies/${c.id}/archive`);
    expect((await s.get(`${api}/companies`).query({ q: 'history-test' })).body.data.length).toBe(0);
    expect((await s.patch(`${api}/companies/${c.id}`).send({ priority: 'Low' })).status).toBe(409);
    await s.post(`${api}/companies/${c.id}/restore`);
    expect((await s.get(`${api}/companies`).query({ q: 'history-test' })).body.data.length).toBe(1);
  });
  it('supports bulk stage changes', async () => {
    const s = await login('sales@eiko-demo.test');
    const a = (await s.post(`${api}/companies`).send(co('bulk-a.com'))).body.data;
    const b = (await s.post(`${api}/companies`).send(co('bulk-b.com'))).body.data;
    const r = await s.post(`${api}/companies/bulk`).send({ ids: [a.id, b.id], action: 'stage', stage: 'Nurture' });
    expect(r.body.data.updated).toBe(2);
    expect(db.prepare('SELECT stage FROM companies WHERE id = ?').get(b.id).stage).toBe('Nurture');
  });
});

describe('contacts & data quality', () => {
  it('detects duplicate emails and phones, and requires a source for verified', async () => {
    const s = await login('sales@eiko-demo.test');
    const c = (await s.post(`${api}/companies`).send(co('contacts-test.com'))).body.data;
    const base = { company_id: c.id, name: 'Jane Doe', email: 'Jane@Contacts-Test.com', phone: '+49 30 1234567' };
    const ok1 = await s.post(`${api}/contacts`).send(base);
    expect(ok1.status).toBe(201); expect(ok1.body.data.email).toBe('jane@contacts-test.com'); expect(ok1.body.data.email_status).toBe('unverified');
    const dupMail = await s.post(`${api}/contacts`).send({ company_id: c.id, name: 'Other', email: 'jane@contacts-test.com' });
    expect(dupMail.status).toBe(409); expect(dupMail.body.error.details.duplicates[0].matched_on).toBe('email');
    const dupPhone = await s.post(`${api}/contacts`).send({ company_id: c.id, name: 'Other', phone: '0049 30-1234567'.replace('0049', '+49') });
    expect(dupPhone.status).toBe(409);
    const forced = await s.post(`${api}/contacts`).send({ company_id: c.id, name: 'Other', email: 'jane@contacts-test.com', allowDuplicate: true });
    expect(forced.status).toBe(201);
    const v = await s.patch(`${api}/contacts/${ok1.body.data.id}`).send({ email_status: 'verified' });
    expect(v.status).toBe(400);
    const v2 = await s.patch(`${api}/contacts/${ok1.body.data.id}`).send({ email_status: 'verified', email_source_url: 'https://contacts-test.com/team' });
    expect(v2.body.data.email_status).toBe('verified'); expect(v2.body.data.email_verified_at).toBeTruthy();
    // changing a verified email resets verification
    const v3 = await s.patch(`${api}/contacts/${ok1.body.data.id}`).send({ email: 'jane.new@contacts-test.com' });
    expect(v3.body.data.email_status).toBe('unverified');
  });
});

describe('research, outreach and follow-ups', () => {
  it('separates facts (sourced) from assumptions', async () => {
    const s = await login('sales@eiko-demo.test');
    const c = (await s.post(`${api}/companies`).send(co('research-test.com'))).body.data;
    expect((await s.post(`${api}/companies/${c.id}/research`).send({ kind: 'fact', title: 'Runs Google Ads' })).status).toBe(400);
    expect((await s.post(`${api}/companies/${c.id}/research`).send({ kind: 'fact', title: 'Runs Google Ads', source_url: 'https://ads.google.com/transparency' })).status).toBe(201);
    expect((await s.post(`${api}/companies/${c.id}/research`).send({ kind: 'assumption', title: 'Probably >$10k/mo spend' })).status).toBe(201);
    expect((await s.post(`${api}/companies/${c.id}/research`).send({ kind: 'criterion', title: 'ICP fit', rating: 4 })).status).toBe(201);
    expect((await s.get(`${api}/companies/${c.id}/research`)).body.data.length).toBe(3);
  });
  it('logs outreach, moves the stage, and schedules a follow-up task', async () => {
    const s = await login('sales@eiko-demo.test');
    const c = (await s.post(`${api}/companies`).send(co('outreach-test.com', { stage: 'Qualified' }))).body.data;
    const due = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const out = await s.post(`${api}/companies/${c.id}/activities`).send({ type: 'email', direction: 'outbound', subject: 'Intro', summary: 'Sent intro', followup_date: due });
    expect(out.status).toBe(201);
    let row = db.prepare('SELECT stage, next_followup_date FROM companies WHERE id = ?').get(c.id);
    expect(row.stage).toBe('Contacted'); expect(row.next_followup_date).toBe(due);
    const tasks = (await s.get(`${api}/tasks`).query({ company: c.id })).body.data;
    expect(tasks.length).toBe(1); expect(tasks[0].due_date).toBe(due);
    await s.post(`${api}/companies/${c.id}/activities`).send({ type: 'email', direction: 'inbound', subject: 'Re: Intro', response: 'Interested' });
    row = db.prepare('SELECT stage FROM companies WHERE id = ?').get(c.id);
    expect(row.stage).toBe('Replied');
  });
  it('shows overdue and due-today counts', async () => {
    const s = await login('sales@eiko-demo.test');
    const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10), t = new Date().toISOString().slice(0, 10);
    await s.post(`${api}/tasks`).send({ title: 'Overdue one', due_date: y });
    await s.post(`${api}/tasks`).send({ title: 'Today one', due_date: t });
    const r = await s.get(`${api}/tasks`).query({ due: 'overdue', owner: 'me' });
    expect(r.body.data.some((x) => x.title === 'Overdue one')).toBe(true);
    expect(r.body.meta.summary.overdue).toBeGreaterThan(0); expect(r.body.meta.summary.due_today).toBeGreaterThan(0);
  });
  it('a task can be completed and reopened', async () => {
    const s = await login('sales@eiko-demo.test');
    const t = (await s.post(`${api}/tasks`).send({ title: 'Cycle me' })).body.data;
    expect((await s.patch(`${api}/tasks/${t.id}`).send({ status: 'done' })).body.data.completed_at).toBeTruthy();
    expect((await s.patch(`${api}/tasks/${t.id}`).send({ status: 'open' })).body.data.completed_at).toBeNull();
  });
});

describe('won → client → project → portal workflow', () => {
  it('runs the full conversion flow end to end', async () => {
    const admin = await login('admin@eiko-demo.test');
    const c = (await admin.post(`${api}/companies`).send(co('e2e-client.com', { name: 'E2E Client' }))).body.data;
    const org = await admin.post(`${api}/clients`).send({ name: 'E2E Client', company_id: c.id, markWon: true });
    expect(org.status).toBe(201);
    expect(db.prepare('SELECT stage FROM companies WHERE id = ?').get(c.id).stage).toBe('Won');
    const proj = (await admin.post(`${api}/projects`).send({ org_id: org.body.data.id, name: 'E2E Project' })).body.data;
    const inv = await admin.post(`${api}/users`).send({ email: 'e2e@client.test', name: 'E2E Admin', role: 'client_admin', org_id: org.body.data.id });
    const token = inv.body.data.inviteUrl.split('/accept/')[1];
    const request = (await import('supertest')).default;
    const { setup } = await import('./helpers.js');
    await request(await setup()).post(`${api}/auth/token/accept/${token}`).send({ password: 'E2E-Passw0rd-x' });
    await admin.post(`${api}/projects/${proj.id}/milestones`).send({ title: 'Visible MS', client_visible: true });
    await admin.post(`${api}/projects/${proj.id}/milestones`).send({ title: 'Hidden MS', client_visible: false });
    await admin.post(`${api}/projects/${proj.id}/updates`).send({ title: 'Shared report', kind: 'report', body: 'Findings', client_visible: true });
    const priv = await admin.post(`${api}/projects/${proj.id}/updates`).send({ title: 'Private note', body: 'internal', client_visible: false });
    await admin.post(`${api}/tasks`).send({ title: 'Client-facing task', project_id: proj.id, client_visible: true });
    await admin.post(`${api}/tasks`).send({ title: 'Internal task', project_id: proj.id, client_visible: false });
    const cl = await login('e2e@client.test', 'E2E-Passw0rd-x');
    const d = (await cl.get(`${api}/portal/projects/${proj.id}`)).body.data;
    expect(d.milestones.map((m) => m.title)).toEqual(['Visible MS']);
    expect(d.updates.map((u) => u.title)).toEqual(['Shared report']);
    expect(d.tasks.map((t) => t.title)).toEqual(['Client-facing task']);
    expect((await cl.get(`${api}/portal/reports`)).body.data.map((r) => r.title)).toContain('Shared report');
    // share the update later – and unshare again
    await admin.patch(`${api}/projects/${proj.id}/updates/${priv.body.data.id}`).send({ client_visible: true });
    expect((await cl.get(`${api}/portal/projects/${proj.id}`)).body.data.updates.length).toBe(2);
    // closing the project retains history
    await admin.patch(`${api}/projects/${proj.id}`).send({ status: 'closed' });
    expect((await cl.get(`${api}/portal/projects/${proj.id}`)).body.data.status).toBe('closed');
    // client admin invites a colleague; audit has the trail
    const team = await cl.post(`${api}/portal/team`).send({ email: 'colleague@client.test', name: 'Colleague', role: 'client_viewer' });
    expect(team.status).toBe(201);
    expect(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'portal.view_project'").get()).toBeTruthy();
    // pausing -> closing the org blocks the portal
    await admin.patch(`${api}/clients/${org.body.data.id}`).send({ status: 'closed' });
    expect((await cl.get(`${api}/portal/dashboard`)).status).toBe(403);
  });
  it('lets a client admin edit a shared record only when granted', async () => {
    const admin = await login('admin@eiko-demo.test');
    const nw = db.prepare("SELECT id, company_id FROM organizations WHERE name = 'Northwind Retail'").get();
    const cl = await login('admin@northwind.test');
    expect((await cl.patch(`${api}/portal/records/company/${nw.company_id}`).send({ company_size: '201-500' })).status).toBe(403);
    await admin.post(`${api}/clients/${nw.id}/shares`).send({ entity_type: 'company', entity_id: nw.company_id, can_edit: true });
    expect((await cl.patch(`${api}/portal/records/company/${nw.company_id}`).send({ company_size: '201-500' })).status).toBe(200);
    expect(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'portal.edit_record'").get()).toBeTruthy();
    // unrelated company is not editable
    const other = db.prepare('SELECT id FROM companies WHERE id != ? LIMIT 1').get(nw.company_id).id;
    expect((await cl.patch(`${api}/portal/records/company/${other}`).send({ company_size: '1-10' })).status).toBe(404);
    const share = db.prepare("SELECT id FROM record_shares WHERE org_id = ? AND entity_id = ?").get(nw.id, nw.company_id).id;
    await admin.delete(`${api}/clients/${nw.id}/shares/${share}`);
    expect((await cl.get(`${api}/portal/records`)).body.data.companies.length).toBe(0);
  });
});

describe('exports and imports', () => {
  it('exports CSV for sales, neutralises formulas and writes an audit entry', async () => {
    const s = await login('sales@eiko-demo.test');
    await s.post(`${api}/companies`).send(co('csv-inject.com', { name: '=cmd|calc' }));
    const r = await s.get(`${api}/reports/export/companies`).query({ format: 'csv' });
    expect(r.status).toBe(200); expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text).toContain("'=cmd|calc");
    expect(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'export.run' AND entity_type = 'companies'").get()).toBeTruthy();
  });
  it('exports XLSX', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.get(`${api}/reports/export/pipeline`).query({ format: 'xlsx' }).buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200); expect(r.body.slice(0, 2).toString()).toBe('PK');
  });
  it('limits export types by role', async () => {
    const d = await login('delivery@eiko-demo.test');
    expect((await d.get(`${api}/reports/export/companies`)).status).toBe(403);
    expect((await d.get(`${api}/reports/export/contacts`)).status).toBe(403);
    expect((await d.get(`${api}/reports/export/projects`)).status).toBe(200);
    const s = await login('sales@eiko-demo.test');
    expect((await s.get(`${api}/reports/export/audit`)).status).toBe(403);
  });
  it('imports a CSV with mapping, duplicate detection and validation', async () => {
    const s = await login('sales@eiko-demo.test');
    const csv = ['Company,Website,Country,Sector,Source', 'Imp One,https://imp-one.io,Spain,SaaS,Event', 'Imp Dup,imp-one.io,Spain,SaaS,Event', 'Bad Row,not a domain,Spain,SaaS,Event', 'Cloudloom,cloudloom.io,Germany,SaaS,Event'].join('\n');
    const prev = await s.post(`${api}/import/preview`).field('type', 'companies').attach('file', Buffer.from(csv), 'leads.csv');
    expect(prev.status).toBe(200); expect(prev.body.data.total).toBe(4);
    const map = prev.body.data.suggested; expect(Object.values(map)).toContain('domain');
    const dry = await s.post(`${api}/import/commit`).send({ token: prev.body.data.token, mapping: map, dryRun: true });
    expect(dry.body.data.created).toBe(1); expect(dry.body.data.errors.length).toBe(1); expect(dry.body.data.skipped).toBe(2);
    expect(db.prepare("SELECT 1 FROM companies WHERE domain = 'imp-one.io'").get()).toBeFalsy(); // dry run wrote nothing
    const real = await s.post(`${api}/import/commit`).send({ token: prev.body.data.token, mapping: map });
    expect(real.body.data.created).toBe(1);
    expect(db.prepare("SELECT 1 FROM companies WHERE domain = 'imp-one.io'").get()).toBeTruthy();
    expect((await s.post(`${api}/import/commit`).send({ token: prev.body.data.token, mapping: map })).status).toBe(404); // token is consumed
  });
  it('delivery users cannot import', async () => {
    const d = await login('delivery@eiko-demo.test');
    expect((await d.post(`${api}/import/preview`).field('type', 'companies').attach('file', Buffer.from('a,b\n1,2'), 'x.csv')).status).toBe(403);
  });
});

describe('dashboard & reports', () => {
  it('returns stage counts and follow-ups', async () => {
    const s = await login('sales@eiko-demo.test');
    const d = (await s.get(`${api}/dashboard`)).body.data;
    expect(d.totalLeads).toBeGreaterThan(5); expect(Object.keys(d.byStage)).toContain('Negotiation'); expect(d.activeClients).toBeGreaterThan(0);
    const rep = (await s.get(`${api}/reports/summary`)).body.data;
    expect(rep.byStage.length).toBeGreaterThan(0);
  });
  it('health endpoints respond', async () => {
    const supertest = (await import('supertest')).default; const { setup } = await import('./helpers.js');
    const app = await setup();
    expect((await supertest(app).get('/healthz')).body.status).toBe('ok');
    expect((await supertest(app).get('/readyz')).body.status).toBe('ready');
  });
});
