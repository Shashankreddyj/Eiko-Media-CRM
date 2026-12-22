// Key-free web search: reads DuckDuckGo's HTML results through the free Jina page reader (CORS-friendly, so it also works in the browser edition).
const READER = 'https://r.jina.ai/';
let httpImpl = null; export const setSearchHttp = (fn) => { httpImpl = fn; };
const get = (url, init) => (httpImpl ? httpImpl(url, init) : fetch(url, { ...init, signal: AbortSignal.timeout(45000) }));
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Pure: pulls [{url,title}] out of a DuckDuckGo HTML results page. */
export function parseDdg(html) {
  const out = [];
  for (const m of html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url = decode(m[1]);
    const u = /[?&]uddg=([^&]+)/.exec(url);
    if (u) { try { url = decodeURIComponent(u[1]); } catch { continue; } }
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({ url, title: decode(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

export async function webSearchFree(q) {
  const r = await get(`${READER}https://html.duckduckgo.com/html/?${new URLSearchParams({ q })}`, { headers: { 'X-Return-Format': 'html', Accept: 'text/html' } });
  if (!r.ok) throw new Error(`search reader returned ${r.status}`);
  return parseDdg(await r.text());
}
