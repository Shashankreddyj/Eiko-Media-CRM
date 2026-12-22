const norm = (p) => p.replace(/\\/g, '/').replace(/\/+/g, '/');
export const join = (...a) => norm(a.filter(Boolean).join('/'));
export const resolve = (...a) => join(...a);
export const basename = (p) => norm(p).split('/').pop();
export const dirname = (p) => norm(p).split('/').slice(0, -1).join('/') || '/';
export const extname = (p) => { const b = basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
export default { join, resolve, basename, dirname, extname };
