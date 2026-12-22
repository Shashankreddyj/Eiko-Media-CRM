// fetch()-compatible adapter that executes API requests against the in-browser backend.
import api from './app.js';
import { initLocalDb, migrate, db, schedule, isFresh } from './db.js';
import { seedLookups } from '../../../server/bootstrap.js';
import { seedDemo } from '../../../server/scripts/demo-data.js';

let ready;
export function bootLocalBackend() {
  return (ready ??= (async () => {
    const { fresh } = await initLocalDb();
    migrate(); seedLookups();
    // Seed whenever there are no users (also repairs a half-seeded database left by an interrupted first run).
    if (!db.prepare('SELECT 1 AS x FROM users LIMIT 1').get()) {
      if (!fresh) {
        db.exec('PRAGMA foreign_keys = OFF');
        for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'").all()) db.exec(`DELETE FROM "${name}"`);
        db.exec('PRAGMA foreign_keys = ON');
        seedLookups();
      }
      await seedDemo();
    }
    schedule();
  })());
}

function makeRes(resolve) {
  const headers = {}; let status = 200; let done = false;
  const finish = (body) => { if (done) return; done = true; resolve({ status, headers, body }); };
  const res = {
    status(n) { status = n; return res; }, sendStatus(n) { status = n; finish(null); return res; },
    setHeader(k, v) { headers[k.toLowerCase()] = String(v); return res; }, set(k, v) { return res.setHeader(k, v); }, header(k, v) { return res.setHeader(k, v); },
    type(t) { headers['content-type'] = t; return res; }, cookie() { return res; }, clearCookie() { return res; },
    json(o) { headers['content-type'] = 'application/json'; finish(JSON.stringify(o)); return res; },
    send(b) { finish(b); return res; }, end(b) { finish(b ?? null); return res; },
  };
  return res;
}

export async function localFetch(url, { method = 'GET', headers = {}, body } = {}) {
  await bootLocalBackend();
  const [path, qs = ''] = url.replace(/^.*\/api\/v1/, '').split('?');
  const query = {}; for (const [k, v] of new URLSearchParams(qs)) query[k] = v;
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const req = { method, url: path || '/', query, headers: lower, params: {}, body: {}, ip: 'browser', get: (n) => lower[n.toLowerCase()] };
  if (body instanceof FormData) {
    for (const [k, v] of body.entries()) {
      if (v instanceof Blob) { const buf = new Uint8Array(await v.arrayBuffer()); req.file = { originalname: v.name || 'upload', buffer: buf, size: buf.length, mimetype: v.type }; } else req.body[k] = v;
    }
  } else if (typeof body === 'string' && body) { try { req.body = JSON.parse(body); } catch { return toResponse({ status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'bad_json', message: 'Malformed JSON body' } }) }); } }
  const out = await new Promise((resolve) => { const res = makeRes(resolve); api.handle(req, res, (err) => resolve({ status: err ? 500 : 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: err ? 'internal' : 'not_found', message: err ? 'Something went wrong' : 'Route not found' } }) })); });
  if (method !== 'GET') schedule();
  return toResponse(out);
}

function toResponse({ status, headers, body }) {
  const bytes = body == null ? new Uint8Array() : typeof body === 'string' ? new TextEncoder().encode(body) : body instanceof Uint8Array ? body : new TextEncoder().encode(String(body));
  return {
    ok: status >= 200 && status < 300, status,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => JSON.parse(new TextDecoder().decode(bytes)),
    blob: async () => new Blob([bytes], { type: headers['content-type'] || 'application/octet-stream' }),
  };
}
export { db, isFresh };
