// Minimal Express-compatible router used when the CRM backend runs inside the browser (GitHub Pages build).
const compile = (path, end) => {
  const keys = [];
  let src = path.replace(/\/+$/, '').replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === ':' ? c : '\\' + c)).replace(/:([A-Za-z_]\w*)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp(`^${src}${end ? '/?$' : '(?=/|$)'}`), keys };
};

class RouterImpl {
  constructor(opts = {}) { this.stack = []; this.mergeParams = !!opts.mergeParams; }
  use(...args) {
    const path = typeof args[0] === 'string' ? args.shift() : '/';
    for (const h of args.flat()) this.stack.push({ method: null, path, end: false, h, ...compile(path === '/' ? '' : path, false) });
    return this;
  }
  handle(req, res, done) {
    let i = 0; const baseUrl = req.url, baseParams = req._mount || {};
    const finish = (err) => { req.url = baseUrl; req._mount = baseParams; done(err); };
    const next = (err) => {
      req.url = baseUrl; req._mount = baseParams;
      const layer = this.stack[i++];
      if (!layer) return finish(err);
      if (layer.method && layer.method !== req.method) return next(err);
      const url = req.url.split('?')[0] || '/';
      const m = layer.re.exec(url === '/' ? '' : url) || (url === '/' && layer.re.exec('/')) || null;
      if (!m) return next(err);
      const params = {}; layer.keys.forEach((k, n) => { params[k] = decodeURIComponent(m[n + 1]); });
      const h = layer.h;
      try {
        if (h instanceof RouterImpl) {
          if (err) return next(err);
          req._mount = { ...baseParams, ...params };
          req.url = url.slice(m[0].length) || '/';
          return h.handle(req, res, (e) => { req.url = baseUrl; req._mount = baseParams; next(e); });
        }
        if (layer.method) req.params = { ...(this.mergeParams ? baseParams : {}), ...params };
        else req.params = { ...baseParams, ...params };
        if (err) { if (h.length === 4) return Promise.resolve(h(err, req, res, next)).catch(next); return next(err); }
        if (h.length === 4) return next();
        const r = h(req, res, next); if (r?.catch) r.catch(next);
      } catch (e) { next(e); }
    };
    next();
  }
}
for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
  RouterImpl.prototype[m] = function (path, ...hs) { for (const h of hs.flat()) this.stack.push({ method: m.toUpperCase(), path, end: true, h, ...compile(path === '/' ? '' : path, true) }); return this; };
}
export function Router(opts) { return new RouterImpl(opts); }
const express = () => { throw new Error('express() is not available in the browser build'); };
express.Router = Router;
export default express;
