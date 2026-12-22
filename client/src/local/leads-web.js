// Browser replacement for server/lib/leads/web.js. Browsers cannot fetch other sites directly (CORS), so public pages are read
// through the free Jina Reader service, which returns the page's HTML. robots.txt is checked first and respected.
import { config } from './config.js';
import { hostLooksPublic, isPrivateIp, parseRobots, robotsAllows } from '../../../server/lib/leads/robots.js';
export { isPrivateIp, robotsAllows };
const L = config.leads;

export function assertPublicUrl(u) {
  let url; try { url = new URL(u); } catch { throw new Error('Invalid URL'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http(s) URLs are allowed');
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
  if (!hostLooksPublic(url.hostname)) throw new Error('Blocked: non-public host');
  return url;
}
let httpImpl = null;
export const setWebFetch = (fn) => { httpImpl = fn; };

async function read(url, { html = true, timeout = L.fetchTimeoutMs } = {}) {
  const headers = { Accept: 'text/plain' };
  if (html) headers['X-Return-Format'] = 'html';
  if (L.jinaKey) headers.Authorization = `Bearer ${L.jinaKey}`;
  const res = httpImpl ? await httpImpl(url) : await fetch(`https://r.jina.ai/${url}`, { headers, signal: AbortSignal.timeout(timeout) });
  const body = String(await res.text()).slice(0, L.maxPageBytes);
  return { status: res.status, body };
}

const robotsCache = new Map();
async function robotsFor(origin) {
  const hit = robotsCache.get(origin); if (hit && Date.now() - hit.at < 3600e3) return hit.groups;
  let groups = [];
  try { const r = await read(`${origin}/robots.txt`, { html: false, timeout: 6000 }); if (r.status < 400) groups = parseRobots(r.body); } catch { groups = []; }
  robotsCache.set(origin, { at: Date.now(), groups }); return groups;
}
export const clearRobotsCache = () => robotsCache.clear();

export async function fetchPage(url) {
  try {
    const u = assertPublicUrl(url);
    if (!robotsAllows(await robotsFor(u.origin), u.pathname + u.search)) return { ok: false, blocked: true, url, error: 'Disallowed by robots.txt' };
    const r = await read(u.toString());
    if (r.status >= 400 || !/<(html|head|body|title)/i.test(r.body)) return { ok: false, status: r.status, url, error: r.status >= 400 ? `HTTP ${r.status}` : 'Page could not be read' };
    return { ok: true, status: r.status, url: u.toString(), html: r.body };
  } catch (e) { return { ok: false, url, error: String(e.message || e).slice(0, 200) }; }
}
