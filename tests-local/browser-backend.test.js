// Runs the browser edition's backend (same route code, in-memory sql.js) inside Node.
import { describe, it, expect, beforeAll } from 'vitest';
const fs = process.getBuiltinModule('fs');
globalThis.__SQLJS_WASM_BINARY__ = fs.readFileSync('node_modules/sql.js/dist/sql-wasm.wasm');
const { localFetch, bootLocalBackend } = await import('../client/src/local/adapter.js');

const call = async (path, { method = 'GET', body, token, csrf, form } = {}) => {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await localFetch(`/api/v1${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  let json = null; try { json = await r.json(); } catch { /* binary */ }
  return { status: r.status, body: json, res: r };
};
const login = async (email, password = 'Demo!Passw0rd1') => { const r = await call('/auth/login', { method: 'POST', body: { email, password, tokenAuth: true } }); expect(r.status).toBe(200); return { token: r.body.data.token, csrf: r.body.data.csrfToken }; };

beforeAll(async () => { await bootLocalBackend(); });

describe('browser edition backend', () => {
  it('seeds demo data on first run and rejects bad logins', async () => {
    expect((await call('/auth/login', { method: 'POST', body: { email: 'admin@eiko-demo.test', password: 'nope' } })).status).toBe(401);
    const a = await login('admin@eiko-demo.test');
    const r = await call('/companies?pageSize=5', { ...a });
    expect(r.status).toBe(200); expect(r.body.meta.total).toBeGreaterThan(5);
  });
  it('requires authentication and enforces RBAC', async () => {
    expect((await call('/companies')).status).toBe(401);
    const s = await login('sales@eiko-demo.test');
    expect((await call('/users', { ...s })).status).toBe(403);
    const c = await login('admin@northwind.test');
    expect((await call('/companies', { ...c })).status).toBe(403);
  });
  it('creates a company, rejects duplicates, and persists changes', async () => {
    const s = await login('sales@eiko-demo.test');
    const body = { name: 'Browser Co', domain: 'browser-co.io', country: 'US', industry: 'SaaS', lead_source: 'Referral' };
    const ok = await call('/companies', { method: 'POST', body, ...s }); expect(ok.status).toBe(201);
    expect((await call('/companies', { method: 'POST', body, ...s })).status).toBe(409);
    const up = await call(`/companies/${ok.body.data.id}`, { method: 'PATCH', body: { stage: 'Qualified' }, ...s }); expect(up.body.data.stage).toBe('Qualified');
    const h = await call(`/companies/${ok.body.data.id}/history`, { ...s }); expect(h.body.data.length).toBeGreaterThan(0);
  });
  it('isolates client portal tenants', async () => {
    const nw = await login('admin@northwind.test');
    const d = await call('/portal/dashboard', { ...nw }); expect(d.body.data.organization.name).toBe('Northwind Retail');
    const list = await call('/portal/projects', { ...nw }); expect(list.body.data.length).toBeGreaterThan(0);
    const rec = await call('/portal/records', { ...nw }); expect(Object.keys(rec.body.data.companies[0])).not.toContain('notes');
    const co = await login('admin@contoso.test'); expect((await call(`/portal/projects/${list.body.data[0].id}`, { ...co })).status).toBe(404);
  });
  it('exports CSV and XLSX in the browser', async () => {
    const a = await login('admin@eiko-demo.test');
    const csv = await call('/reports/export/companies?format=csv', { ...a }); expect(csv.status).toBe(200);
    expect(new TextDecoder().decode(await (await csv.res.blob()).arrayBuffer())).toContain('Company');
    const x = await call('/reports/export/pipeline?format=xlsx', { ...a }); expect(x.status).toBe(200);
    expect(new Uint8Array(await (await x.res.blob()).arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
  });
  it('uploads and downloads a file through the in-browser store', async () => {
    const a = await login('admin@eiko-demo.test');
    const fd = new FormData(); fd.append('file', new Blob(['hello']), 'note.txt'); fd.append('client_visible', 'true');
    const pid = (await call('/projects', { ...a })).body.data[0].id;
    const up = await call(`/projects/${pid}/files`, { method: 'POST', form: fd, ...a }); expect(up.status).toBe(201);
    const dl = await call(`/files/${up.body.data.id}/download`, { ...a }); expect(dl.status).toBe(200);
    expect(await (await dl.res.blob()).text()).toBe('hello');
  });
  it('imports a CSV with the in-browser parser', async () => {
    const s = await login('sales@eiko-demo.test');
    const fd = new FormData(); fd.append('type', 'companies'); fd.append('file', new Blob(['Company,Website,Country,Sector,Source\nImp Browser,imp-browser.io,Spain,SaaS,Event']), 'x.csv');
    const prev = await call('/import/preview', { method: 'POST', form: fd, ...s }); expect(prev.status).toBe(200);
    const done = await call('/import/commit', { method: 'POST', body: { token: prev.body.data.token, mapping: prev.body.data.suggested }, ...s });
    expect(done.body.data.created).toBe(1);
  });
  it('invite → accept flow works with on-screen links', async () => {
    const a = await login('admin@eiko-demo.test');
    const inv = await call('/users', { method: 'POST', body: { email: 'x@y.test', name: 'X', role: 'sales' }, ...a });
    expect(inv.status).toBe(201); expect(inv.body.data.inviteUrl).toContain('#/accept/');
    const token = inv.body.data.inviteUrl.split('/accept/')[1];
    expect((await call(`/auth/token/accept/${token}`, { method: 'POST', body: { password: 'Brand-New-Pass1' } })).status).toBe(200);
    await login('x@y.test', 'Brand-New-Pass1');
  });
});
