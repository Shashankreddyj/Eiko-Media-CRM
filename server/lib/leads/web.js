// Polite, SSRF-safe public web fetcher: robots.txt aware, size/time limited, no cookies, no login, no CAPTCHA handling.
import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch as ufetch } from 'undici';
import { config } from '../../config.js';

const L = config.leads;

export function isPrivateIp(ip) {
  if (!net.isIP(ip)) return true;
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::' || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb') || l.startsWith('fc') || l.startsWith('fd')) return true;
    const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? isPrivateIp(m[1]) : false;
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

// Validates the address at connect time (prevents DNS-rebinding between check and use).
const agent = new Agent({
  connect: {
    lookup(host, opts, cb) {
      dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
        if (err) return cb(err);
        const ok = addrs.filter((a) => L.allowPrivateNetworks || !isPrivateIp(a.address));
        if (!ok.length) return cb(new Error('Blocked: target resolves to a non-public address'));
        if (opts?.all) return cb(null, ok);
        cb(null, ok[0].address, ok[0].family);
      });
    },
  },
  headersTimeout: L.fetchTimeoutMs, bodyTimeout: L.fetchTimeoutMs,
});

export function assertPublicUrl(u) {
  let url; try { url = new URL(u); } catch { throw new Error('Invalid URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http(s) URLs are allowed');
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
  if (!L.allowPrivateNetworks) {
    if (url.port && !['80', '443'].includes(url.port)) throw new Error('Non-standard ports are not allowed');
    const h = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(h) ? isPrivateIp(h) : (h === 'localhost' || !h.includes('.') || /\.(local|internal|lan|home|corp)$/.test(h))) throw new Error('Blocked: non-public host');
  }
  return url;
}

let httpImpl = null; // test seam
export const setWebFetch = (fn) => { httpImpl = fn; };

async function rawGet(url, { accept = 'text/html,application/xhtml+xml', maxBytes = L.maxPageBytes } = {}) {
  let cur = assertPublicUrl(url).toString();
  for (let hop = 0; hop < 4; hop++) {
    const res = httpImpl ? await httpImpl(cur) : await ufetch(cur, {
      redirect: 'manual', dispatcher: agent, signal: AbortSignal.timeout(L.fetchTimeoutMs),
      headers: { 'user-agent': `${L.userAgent} (+${config.appUrl})`, accept, 'accept-language': 'en' },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location'); if (!loc) throw new Error('Redirect without location');
      cur = assertPublicUrl(new URL(loc, cur).toString()).toString(); continue;
    }
    const type = res.headers.get('content-type') || '';
    if (!httpImpl && res.status < 400 && !/text\/|json|xml/.test(type)) { res.body?.cancel?.(); return { status: res.status, url: cur, type, body: '' }; }
    let body = '';
    if (httpImpl) body = String(await res.text()).slice(0, maxBytes);
    else {
      const dec = new TextDecoder(); let n = 0;
      for await (const chunk of res.body) { n += chunk.length; body += dec.decode(chunk, { stream: true }); if (n >= maxBytes) { res.body.cancel?.(); break; } }
    }
    return { status: res.status, url: cur, type, body };
  }
  throw new Error('Too many redirects');
}

// ---- robots.txt ----
const robotsCache = new Map();
function parseRobots(txt) {
  const groups = []; let cur = null;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (k === 'user-agent') { if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); }
    else if ((k === 'allow' || k === 'disallow') && cur) cur.rules.push({ allow: k === 'allow', path: v });
  }
  return groups;
}
export function robotsAllows(groups, pathname) {
  const me = L.userAgent.split('/')[0].toLowerCase();
  const g = groups.find((x) => x.agents.some((a) => a !== '*' && me.includes(a))) || groups.find((x) => x.agents.includes('*'));
  if (!g) return true;
  let best = null;
  for (const r of g.rules) {
    if (!r.path) continue;
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(pathname) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}
async function robotsFor(origin) {
  const hit = robotsCache.get(origin); if (hit && Date.now() - hit.at < 3600e3) return hit.groups;
  let groups = [];
  try {
    const r = await rawGet(`${origin}/robots.txt`, { accept: 'text/plain', maxBytes: 200000 });
    if (r.status >= 500) groups = [{ agents: ['*'], rules: [{ allow: false, path: '/' }] }]; // be conservative when robots is unavailable
    else if (r.status < 400) groups = parseRobots(r.body);
  } catch { groups = []; }
  robotsCache.set(origin, { at: Date.now(), groups });
  return groups;
}
export const clearRobotsCache = () => robotsCache.clear();

/** Fetch a public page if robots.txt permits. Returns {ok, status, url, html, blocked, error}. */
export async function fetchPage(url) {
  try {
    const u = assertPublicUrl(url);
    const groups = await robotsFor(u.origin);
    if (!robotsAllows(groups, u.pathname + u.search)) return { ok: false, blocked: true, url, error: 'Disallowed by robots.txt' };
    const r = await rawGet(u.toString());
    if (r.status >= 400) return { ok: false, status: r.status, url: r.url, error: `HTTP ${r.status}` };
    if (!r.body) return { ok: false, status: r.status, url: r.url, error: 'Not an HTML page' };
    return { ok: true, status: r.status, url: r.url, html: r.body };
  } catch (e) { return { ok: false, url, error: String(e.message || e).slice(0, 200) }; }
}
