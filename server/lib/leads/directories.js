// Key-free discovery from OpenStreetMap business listings (ODbL). Works by city + category and returns real businesses
// that publish a website. Used when no search-provider key is configured. Be gentle: few, small requests.
import { config } from '../../config.js';
import { ProviderError } from './providers.js';

const UA = `${config.leads.userAgent} (+${config.appUrl})`;
const CATEGORIES = [
  [/apparel|fashion|cloth|garment|wear/i, ['shop~"clothes|shoes|boutique|bag"']], [/beauty|skin|cosmetic|salon|hair/i, ['shop~"beauty|cosmetics|hairdresser|perfumery"']],
  [/furniture|home|interior|decor/i, ['shop~"furniture|interior_decoration|houseware|bed"']], [/electronic|computer|mobile|gadget/i, ['shop~"electronics|computer|mobile_phone"']],
  [/jewel|watch/i, ['shop~"jewelry|watches"']], [/sport|fitness|gym|outdoor/i, ['shop~"sports|outdoor|bicycle"', 'leisure~"fitness_centre"']],
  [/food|grocery|bakery|coffee|restaurant|cafe/i, ['shop~"bakery|coffee|deli|food|confectionery"', 'amenity~"restaurant|cafe"']], [/health|dental|clinic|medical|wellness/i, ['amenity~"dentist|clinic|doctors|pharmacy"', 'healthcare']],
  [/real estate|property/i, ['office~"estate_agent"']], [/law|legal|account|consult/i, ['office~"lawyer|accountant|consulting"']], [/market|agency|advertis|design|software|saas|it\b|tech/i, ['office~"advertising_agency|it|company|consulting"', 'craft~"web_design"']],
  [/auto|car|vehicle/i, ['shop~"car|car_repair|car_parts"']], [/pet|vet/i, ['shop~"pet"', 'amenity~"veterinary"']], [/book|stationery|gift|toy/i, ['shop~"books|stationery|gift|toys"']],
];
const GENERIC = ['shop', 'office~"company|consulting|advertising_agency"'];

export function categoryFilters(industries = [], keywords = []) {
  const text = [...industries, ...keywords].join(' ');
  const out = new Set();
  for (const [re, f] of CATEGORIES) if (re.test(text)) f.forEach((x) => out.add(x));
  return out.size ? [...out] : GENERIC;
}
export const rootOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
let httpImpl = null; export const setDirectoryHttp = (fn) => { httpImpl = fn; };
const get = (url, init) => (httpImpl ? httpImpl(url, init) : fetch(url, { ...init, signal: AbortSignal.timeout(40000) }));

/** Returns [{domain,title,url,email,phone,city}] for the criteria, or throws ProviderError with a user-friendly message. */
export async function directoryCandidates(c, limit = 60) {
  const places = [...(c.cities?.length ? c.cities.map((x) => [x, c.countries?.[0]]) : [])].slice(0, 2);
  if (!places.length) throw new ProviderError('osm', 'not_configured', 'Without a search key, discovery uses OpenStreetMap business listings and needs at least one city (for example "Manchester"). Add a city, or add a free search key.');
  const filters = categoryFilters(c.industries, c.keywords); const out = new Map();
  for (const [city, country] of places) {
    const g = await get(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: [city, country].filter(Boolean).join(', '), format: 'json', limit: '1' })}`, { headers: { Accept: 'application/json', ...(typeof window === 'undefined' ? { 'User-Agent': UA } : {}) } });
    if (!g.ok) throw new ProviderError('osm', 'provider_unavailable', 'The OpenStreetMap place lookup is unavailable right now. Try again shortly.');
    const hit = (await g.json())[0]; if (!hit) continue;
    const lat = Number(hit.lat), lon = Number(hit.lon);
    const scope = hit.osm_type === 'relation' ? `area(id:${3600000000 + Number(hit.osm_id)})->.a;` : '';
    const where = hit.osm_type === 'relation' ? '(area.a)' : `(around:9000,${lat},${lon})`;
    if (!scope && !(Number.isFinite(lat) && Number.isFinite(lon))) continue;
    const q = `[out:json][timeout:30];${scope}(${filters.map((f) => `nwr["website"][${f}]${where};`).join('')});out tags ${Math.min(limit * 2, 150)};`;
    let data = null;
    for (let i = 0; i < 4 && !data; i++) {
      try {
        const r = await get(MIRRORS[i % MIRRORS.length], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*', ...(typeof window === 'undefined' ? { 'User-Agent': UA } : {}) }, body: `data=${encodeURIComponent(q)}` });
        if (r.ok) { const j = JSON.parse(await r.text()); if (Array.isArray(j.elements) && !j.remark) data = j; }
      } catch { /* try next mirror */ }
      if (!data && !httpImpl) await new Promise((x) => setTimeout(x, 1500 * (i + 1)));
    }
    if (!data) throw new ProviderError('osm', 'provider_unavailable', 'The OpenStreetMap business directory is busy. Try again in a minute.');
    for (const e of data.elements || []) {
      const t = e.tags || {}; const site = t.website || t['contact:website']; const d = rootOf(site || ''); if (!d || !t.name) continue;
      if (!out.has(d)) out.set(d, { domain: d, title: t.name, url: site, email: t.email || t['contact:email'] || null, phone: t.phone || t['contact:phone'] || null, city });
    }
  }
  return [...out.values()].slice(0, limit);
}
