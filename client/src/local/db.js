// Browser replacement for server/db/index.js: SQLite (sql.js / WebAssembly) persisted to IndexedDB.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { files, hooks } from './fs.js';

const migrations = import.meta.glob('../../../server/db/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const hasIDB = typeof indexedDB !== 'undefined';
const DB_NAME = 'eiko-crm-local';

const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB_NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kv = async (mode, fn) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv', mode); const out = fn(t.objectStore('kv')); t.oncomplete = () => { d.close(); res(out.result); }; t.onerror = () => rej(t.error); }); };
export const resetLocalData = async () => { if (hasIDB) await new Promise((r) => { const q = indexedDB.deleteDatabase(DB_NAME); q.onsuccess = q.onerror = q.onblocked = () => r(); }); };

let sql;       // sql.js database
let fresh = true;
let depth = 0;

export async function initLocalDb() {
  const SQL = await initSqlJs(globalThis.__SQLJS_WASM_BINARY__ ? { wasmBinary: globalThis.__SQLJS_WASM_BINARY__ } : { locateFile: () => wasmUrl });
  let saved = null;
  if (hasIDB) {
    saved = await kv('readonly', (s) => s.get('db'));
    const stored = await kv('readonly', (s) => s.getAll()), keys = await kv('readonly', (s) => s.getAllKeys());
    keys.forEach((k, i) => { if (String(k).startsWith('file:')) files.set(String(k).slice(5), stored[i]); });
  }
  sql = saved ? new SQL.Database(saved) : new SQL.Database();
  fresh = !saved;
  sql.run('PRAGMA foreign_keys = ON');
  hooks.onChange = schedule;
  return { fresh };
}

let timer = null;
export function schedule() { if (!hasIDB) return; clearTimeout(timer); timer = setTimeout(persist, 400); }
export async function persist() {
  if (!sql || depth) return schedule();
  const data = sql.export(); sql.run('PRAGMA foreign_keys = ON'); // export() resets pragmas
  const d = await idb();
  await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); const s = t.objectStore('kv'); s.put(data, 'db'); s.getAllKeys().onsuccess = (e) => { for (const k of e.target.result) if (String(k).startsWith('file:') && !files.has(String(k).slice(5))) s.delete(k); }; for (const [n, b] of files) s.put(b, `file:${n}`); t.oncomplete = res; t.onerror = () => rej(t.error); });
  d.close();
}

const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
function stmt(text) {
  const run = (params, fn) => { const s = sql.prepare(text); try { s.bind(norm(params)); return fn(s); } finally { s.free(); } };
  return {
    get: (...p) => run(p, (s) => (s.step() ? s.getAsObject() : undefined)),
    all: (...p) => run(p, (s) => { const out = []; while (s.step()) out.push(s.getAsObject()); return out; }),
    run: (...p) => run(p, (s) => { s.step(); const changes = sql.getRowsModified(); const id = sql.exec('SELECT last_insert_rowid()')[0].values[0][0]; return { changes, lastInsertRowid: id }; }),
  };
}

export const db = {
  prepare: stmt,
  exec: (text) => { sql.exec(text); },
  pragma: () => {},
  close: () => {},
  transaction(fn) {
    return (...args) => {
      const sp = `sp${depth}`; depth === 0 ? sql.run('BEGIN') : sql.run(`SAVEPOINT ${sp}`); depth++;
      try { const r = fn(...args); depth--; depth === 0 ? sql.run('COMMIT') : sql.run(`RELEASE ${sp}`); return r; }
      catch (e) { depth--; depth === 0 ? sql.run('ROLLBACK') : (sql.run(`ROLLBACK TO ${sp}`), sql.run(`RELEASE ${sp}`)); throw e; }
    };
  },
};
export const now = () => new Date().toISOString();
export const tx = (fn) => db.transaction(fn);

export function migrate() {
  sql.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const done = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  for (const path of Object.keys(migrations).sort()) {
    const name = path.split('/').pop(); if (done.has(name)) continue;
    sql.exec('BEGIN'); try { sql.exec(migrations[path]); db.prepare('INSERT INTO schema_migrations(name) VALUES (?)').run(name); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; }
  }
}
export { fresh as isFresh };
