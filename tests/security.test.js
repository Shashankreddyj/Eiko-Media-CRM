import { describe, it, expect } from 'vitest';
import supertest from 'supertest';
import { setup, login, api, db, DEMO_PASSWORD } from './helpers.js';
import { hashPassword } from '../server/lib/password.js';

const unauth = async () => supertest(await setup());

describe('authentication & sessions', () => {
  it('rejects unauthenticated API access', async () => {
    const r = await (await unauth()).get(`${api}/companies`);
    expect(r.status).toBe(401);
  });
  it('rejects bad credentials with a generic message', async () => {
    const a = await unauth();
    const bad = await a.post(`${api}/auth/login`).send({ email: 'admin@eiko-demo.test', password: 'wrong-password' });
    const unknown = await a.post(`${api}/auth/login`).send({ email: 'nobody@example.com', password: 'wrong-password' });
    expect(bad.status).toBe(401); expect(unknown.status).toBe(401);
    expect(bad.body.error.message).toBe(unknown.body.error.message);
  });
  it('sets an HttpOnly session cookie and never returns the password hash', async () => {
    const r = await (await unauth()).post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD });
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(JSON.stringify(r.body)).not.toMatch(/password_hash|\$2[aby]\$/);
  });
  it('locks the account after repeated failures', async () => {
    const a = await unauth();
    db.prepare("INSERT INTO users (email, name, password_hash, role, status) VALUES ('lock@eiko-demo.test','Lock','" + (await hashPassword(DEMO_PASSWORD)) + "','sales','active')").run();
    for (let i = 0; i < 5; i++) await a.post(`${api}/auth/login`).send({ email: 'lock@eiko-demo.test', password: 'nope-nope-nope' });
    const r = await a.post(`${api}/auth/login`).send({ email: 'lock@eiko-demo.test', password: DEMO_PASSWORD });
    expect(r.status).toBe(429);
  });
  it('requires a CSRF token on state-changing requests', async () => {
    const agent = supertest.agent(await setup());
    await agent.post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD });
    const r = await agent.post(`${api}/tasks`).send({ title: 'x' });
    expect(r.status).toBe(403);
    expect(r.body.error.message).toMatch(/CSRF/);
  });
  it('blocks cross-origin writes', async () => {
    const agent = supertest.agent(await setup());
    const l = await agent.post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD });
    const r = await agent.post(`${api}/tasks`).set('Origin', 'https://evil.example').set('X-CSRF-Token', l.body.data.csrfToken).send({ title: 'x' });
    expect(r.status).toBe(403);
  });
  it('invalidates the session on logout', async () => {
    const agent = supertest.agent(await setup());
    const l = await agent.post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD });
    await agent.post(`${api}/auth/logout`).set('X-CSRF-Token', l.body.data.csrfToken);
    expect((await agent.get(`${api}/auth/me`)).status).toBe(401);
  });
  it('sends security headers', async () => {
    const r = await (await unauth()).get('/healthz');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});

describe('role-based access control (server side)', () => {
  it('sales cannot manage users or read the audit log', async () => {
    const s = await login('sales@eiko-demo.test');
    expect((await s.get(`${api}/users`)).status).toBe(403);
    expect((await s.get(`${api}/settings/audit`)).status).toBe(403);
    expect((await s.post(`${api}/users`).send({ email: 'x@y.com', name: 'X', role: 'admin' })).status).toBe(403);
    expect((await s.post(`${api}/clients`).send({ name: 'Nope' })).status).toBe(403);
  });
  it('admin can read the audit log', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.get(`${api}/settings/audit`);
    expect(r.status).toBe(200);
    expect(r.body.data.some((e) => e.action === 'auth.login')).toBe(true);
  });
  it('delivery users only see assigned clients and cannot see unrelated companies', async () => {
    const d = await login('delivery@eiko-demo.test');
    const clients = await d.get(`${api}/clients`);
    expect(clients.body.data.map((c) => c.name)).toEqual(['Northwind Retail']);
    const other = db.prepare("SELECT id FROM organizations WHERE name = 'Contoso Health'").get().id;
    expect((await d.get(`${api}/clients/${other}`)).status).toBe(404);
    const companies = await d.get(`${api}/companies`);
    expect(companies.body.meta.total).toBe(1); // only the company linked to Northwind
    expect((await d.post(`${api}/companies`).send({ name: 'x' })).status).toBe(403);
    expect((await d.get(`${api}/reports/export/audit`)).status).toBe(403);
  });
  it('client users cannot reach any internal endpoint', async () => {
    const c = await login('admin@northwind.test');
    for (const p of ['/companies', '/contacts', '/tasks', '/clients', '/projects', '/users', '/dashboard', '/reports/summary', '/settings/audit']) {
      const r = await c.get(`${api}${p}`);
      expect([401, 403], p).toContain(r.status);
    }
  });
  it('internal users cannot call portal endpoints', async () => {
    const a = await login('admin@eiko-demo.test');
    expect((await a.get(`${api}/portal/dashboard`)).status).toBe(403);
  });
  it('role changes are audited and force re-authentication', async () => {
    const admin = await login('admin@eiko-demo.test');
    const t = await login('sales@eiko-demo.test');
    const sid = db.prepare("SELECT id FROM users WHERE email = 'sales@eiko-demo.test'").get().id;
    const r = await admin.patch(`${api}/users/${sid}`).send({ role: 'delivery' });
    expect(r.status).toBe(200);
    expect((await t.get(`${api}/auth/me`)).status).toBe(401);
    expect(db.prepare("SELECT 1 FROM audit_logs WHERE action = 'user.role_changed' AND entity_id = ?").get(sid)).toBeTruthy();
    await admin.patch(`${api}/users/${sid}`).send({ role: 'sales' });
  });
  it('cannot convert an internal user into a client user or vice versa', async () => {
    const admin = await login('admin@eiko-demo.test');
    const sid = db.prepare("SELECT id FROM users WHERE email = 'sales@eiko-demo.test'").get().id;
    expect((await admin.patch(`${api}/users/${sid}`).send({ role: 'client_admin' })).status).toBe(400);
  });
  it('admin cannot lock themselves out', async () => {
    const admin = await login('admin@eiko-demo.test');
    const me = db.prepare("SELECT id FROM users WHERE email = 'admin@eiko-demo.test'").get().id;
    expect((await admin.patch(`${api}/users/${me}`).send({ status: 'deactivated' })).status).toBe(400);
  });
});

describe('client portal tenant isolation', () => {
  const contoso = () => db.prepare("SELECT id FROM organizations WHERE name = 'Contoso Health'").get().id;
  const northwind = () => db.prepare("SELECT id FROM organizations WHERE name = 'Northwind Retail'").get().id;

  it('client admin sees only their own organization data', async () => {
    const admin = await login('admin@eiko-demo.test');
    const p = await admin.post(`${api}/projects`).send({ org_id: contoso(), name: 'Contoso secret project' });
    expect(p.status).toBe(201);
    const nw = await login('admin@northwind.test');
    const list = await nw.get(`${api}/portal/projects`);
    expect(list.body.data.map((x) => x.name)).not.toContain('Contoso secret project');
    const direct = await nw.get(`${api}/portal/projects/${p.body.data.id}`);
    expect(direct.status).toBe(404); // indistinguishable from "does not exist"
  });
  it('never exposes internal-only updates, tasks, milestones or files', async () => {
    const nw = await login('admin@northwind.test');
    const proj = (await nw.get(`${api}/portal/projects`)).body.data[0];
    const d = (await nw.get(`${api}/portal/projects/${proj.id}`)).body.data;
    expect(JSON.stringify(d)).not.toMatch(/budget|Internal note/);
    expect(d.updates.every((u) => u.title !== 'Internal note')).toBe(true);
  });
  it('shared records expose only whitelisted columns', async () => {
    const nw = await login('admin@northwind.test');
    const r = await nw.get(`${api}/portal/records`);
    expect(r.body.data.companies.length).toBe(1);
    const keys = Object.keys(r.body.data.companies[0]);
    for (const forbidden of ['notes', 'owner_id', 'qualification_score', 'pipeline_value', 'stage', 'estimated_budget', 'lead_source']) expect(keys).not.toContain(forbidden);
  });
  it('client members only see projects explicitly assigned to them', async () => {
    const admin = await login('admin@eiko-demo.test');
    const hidden = await admin.post(`${api}/projects`).send({ org_id: northwind(), name: 'Unassigned Northwind project' });
    const member = await login('member@northwind.test');
    expect((await member.get(`${api}/portal/projects`)).body.data.map((p) => p.name)).not.toContain('Unassigned Northwind project');
    expect((await member.get(`${api}/portal/projects/${hidden.body.data.id}`)).status).toBe(404);
  });
  it('viewers are read-only and members cannot manage users', async () => {
    const viewer = await login('viewer@northwind.test');
    const tasks = (await viewer.get(`${api}/portal/tasks`)).body.data;
    // viewer isn't on the project, so it sees nothing – and certainly can't write
    expect((await viewer.patch(`${api}/portal/tasks/1`).send({ status: 'done' })).status).toBe(403);
    expect((await viewer.post(`${api}/portal/team`).send({ email: 'a@b.co', name: 'A', role: 'client_admin' })).status).toBe(403);
    expect(Array.isArray(tasks)).toBe(true);
    const member = await login('member@northwind.test');
    expect((await member.get(`${api}/portal/team`)).status).toBe(403);
  });
  it('a client member can update the status of a shared task, nothing else', async () => {
    const member = await login('member@northwind.test');
    const t = (await member.get(`${api}/portal/tasks`)).body.data[0];
    expect(t).toBeTruthy();
    expect((await member.patch(`${api}/portal/tasks/${t.id}`).send({ status: 'in_progress', title: 'hacked', owner_id: 1 })).status).toBe(200);
    const after = db.prepare('SELECT title, owner_id, status FROM tasks WHERE id = ?').get(t.id);
    expect(after.status).toBe('in_progress'); expect(after.title).not.toBe('hacked');
  });
  it('client admin cannot touch users of another organization', async () => {
    const nw = await login('admin@northwind.test');
    const other = db.prepare("SELECT id FROM users WHERE email = 'admin@contoso.test'").get().id;
    expect((await nw.patch(`${api}/portal/team/${other}`).send({ status: 'deactivated' })).status).toBe(404);
    expect((await nw.post(`${api}/portal/team/${other}/reset-link`)).status).toBe(404);
  });
  it('client admin cannot escalate beyond client roles', async () => {
    const nw = await login('admin@northwind.test');
    expect((await nw.post(`${api}/portal/team`).send({ email: 'esc@northwind.test', name: 'Esc', role: 'admin' })).status).toBe(422);
  });
  it('ignores an org_id supplied by the client', async () => {
    const nw = await login('admin@northwind.test');
    const r = await nw.get(`${api}/portal/dashboard?org_id=${contoso()}`);
    expect(r.body.data.organization.name).toBe('Northwind Retail');
  });
  it('client file downloads are isolated per organization', async () => {
    const admin = await login('admin@eiko-demo.test');
    const pid = db.prepare("SELECT id FROM projects WHERE name = 'Q1 Paid Media Audit'").get().id;
    const up = await admin.post(`${api}/projects/${pid}/files`).field('client_visible', 'true').attach('file', Buffer.from('hello'), 'report.txt');
    expect(up.status).toBe(201);
    const fid = up.body.data.id;
    expect((await (await login('admin@northwind.test')).get(`${api}/files/${fid}/download`)).status).toBe(200);
    expect((await (await login('admin@contoso.test')).get(`${api}/files/${fid}/download`)).status).toBe(404);
    await admin.patch(`${api}/projects/${pid}/files/${fid}`).send({ client_visible: false });
    expect((await (await login('admin@northwind.test')).get(`${api}/files/${fid}/download`)).status).toBe(404);
  });
  it('rejects dangerous upload types', async () => {
    const admin = await login('admin@eiko-demo.test');
    const pid = db.prepare("SELECT id FROM projects WHERE name = 'Q1 Paid Media Audit'").get().id;
    const r = await admin.post(`${api}/projects/${pid}/files`).attach('file', Buffer.from('<script>'), 'evil.html');
    expect(r.status).toBe(400);
  });
  it('deactivated client users lose access immediately', async () => {
    const admin = await login('admin@eiko-demo.test');
    const v = await login('viewer@northwind.test');
    const id = db.prepare("SELECT id FROM users WHERE email = 'viewer@northwind.test'").get().id;
    await admin.patch(`${api}/users/${id}`).send({ status: 'deactivated' });
    expect((await v.get(`${api}/portal/dashboard`)).status).toBe(401);
    await admin.patch(`${api}/users/${id}`).send({ status: 'active' });
  });
});

describe('invitations', () => {
  it('invite → accept → sign in works, and the token is single-use', async () => {
    const admin = await login('admin@eiko-demo.test');
    const org = db.prepare("SELECT id FROM organizations WHERE name = 'Northwind Retail'").get().id;
    const inv = await admin.post(`${api}/users`).send({ email: 'new.client@northwind.test', name: 'New Client', role: 'client_member', org_id: org });
    expect(inv.status).toBe(201);
    const token = inv.body.data.inviteUrl.split('/accept/')[1];
    const a = await unauth();
    expect((await a.post(`${api}/auth/token/accept/${token}`).send({ password: 'weak' })).status).toBe(400);
    expect((await a.post(`${api}/auth/token/accept/${token}`).send({ password: 'Brand-New-Pass1' })).status).toBe(200);
    expect((await a.post(`${api}/auth/token/accept/${token}`).send({ password: 'Another-Pass-2x' })).status).toBe(410);
    const l = await a.post(`${api}/auth/login`).send({ email: 'new.client@northwind.test', password: 'Brand-New-Pass1' });
    expect(l.status).toBe(200); expect(l.body.data.user.org_id).toBe(org);
  });
  it('rejects client users without an organization', async () => {
    const admin = await login('admin@eiko-demo.test');
    expect((await admin.post(`${api}/users`).send({ email: 'orphan@x.com', name: 'O', role: 'client_admin' })).status).toBe(400);
  });
});

describe('injection resistance', () => {
  it('treats SQL metacharacters in search as data', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.get(`${api}/companies`).query({ q: "' OR 1=1 --", sort: 'updated' });
    expect(r.status).toBe(200); expect(r.body.data.length).toBe(0);
    const bad = await a.get(`${api}/companies`).query({ sort: 'name; DROP TABLE companies' });
    expect(bad.status).toBe(422);
    expect(db.prepare('SELECT COUNT(*) n FROM companies').get().n).toBeGreaterThan(0);
  });
  it('stores script payloads inertly (output escaping is done by React) and strips control chars', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.post(`${api}/companies`).send({ name: '<img src=x onerror=alert(1)>\u0000', domain: 'xss-test.com', country: 'US', industry: 'SaaS', lead_source: 'Referral' });
    expect(r.status).toBe(201);
    expect(r.body.data.name).toBe('<img src=x onerror=alert(1)>');
  });
  it('does not leak internals in errors', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.get(`${api}/companies/abc`);
    expect(JSON.stringify(r.body)).not.toMatch(/SQLITE|node_modules|at .*\.js/);
  });
});
