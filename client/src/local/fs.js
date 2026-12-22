// In-memory file store (persisted by db.js into IndexedDB) standing in for node:fs
export const files = new Map();
export const hooks = { onChange: () => {} };
const key = (p) => String(p).split('/').pop();
export const mkdirSync = () => {};
export const existsSync = (p) => files.has(key(p));
export const writeFileSync = (p, buf) => { files.set(key(p), new Uint8Array(buf)); hooks.onChange(); };
export const readFileSync = (p) => files.get(key(p));
export const rm = (p, _o, cb) => { files.delete(key(p)); hooks.onChange(); cb?.(); };
export const createReadStream = (p) => ({ pipe: (res) => res.end(files.get(key(p))) });
export default { mkdirSync, existsSync, writeFileSync, readFileSync, rm, createReadStream };
