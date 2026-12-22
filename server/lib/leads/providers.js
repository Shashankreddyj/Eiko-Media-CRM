// Provider connectors. Keys come only from the environment and never leave the server.
import { config } from '../../config.js';
import { db } from '../../db/index.js';
import { logger } from '../../logger.js';

const L = config.leads;
const HOSTS = { jina: 'https://s.jina.ai', brave: 'https://api.search.brave.com', hunter: 'https://api.hunter.io', anthropic: 'https://api.anthropic.com' };

export const providerKeys = () => ({ jina: L.jinaKey || '', brave: L.braveKey, hunter: L.hunterKey, anthropic: L.anthropicKey });
export const isConfigured = (p) => !!providerKeys()[p];
export const searchConfigured = () => isConfigured('brave') || isConfigured('jina');
const BROWSER = config.env === 'browser';

export function providerStatus() {
  return [
    { id: 'brave', name: 'Brave Search API', purpose: 'Web discovery of candidate companies and public LinkedIn listings', env: 'BRAVE_SEARCH_API_KEY', docs: 'https://api-dashboard.search.brave.com/', configured: isConfigured('brave') },
    { id: 'osm', name: 'OpenStreetMap business listings (no key)', purpose: 'Free key-free discovery by city and category when no search key is set', env: null, docs: null, configured: true, browserOnly: true },
    { id: 'jina', name: 'Jina Search (free key)', purpose: 'Web discovery in the browser edition (free key, no card) - used when Brave is not set', env: 'JINA_API_KEY', docs: 'https://jina.ai/?sui=apikey', configured: isConfigured('jina'), browserOnly: true },
    { id: 'hunter', name: 'Hunter', purpose: BROWSER ? 'Verified emails need the server deployment (Hunter blocks browser calls)' : 'Professional email discovery and deliverability verification for a domain', env: 'HUNTER_API_KEY', docs: 'https://hunter.io/api-documentation', configured: isConfigured('hunter') },
    { id: 'anthropic', name: 'Anthropic Claude', purpose: 'Company profiling, evidence-constrained pain-point synthesis and outreach drafting', env: 'ANTHROPIC_API_KEY', docs: 'https://docs.anthropic.com/', configured: isConfigured('anthropic') },
    { id: 'website', name: 'Public website research', purpose: BROWSER ? 'Pages are read through the free Jina Reader service (it sees the company domains you research); robots.txt is respected' : 'Built in: robots.txt-aware fetch of public pages, technology and contact detection', env: null, docs: null, configured: true },
  ];
}

// ---- budget & usage ----
const monthStart = () => new Date().toISOString().slice(0, 7) + '-01T00:00:00.000Z';
export function getBudget() {
  const row = db.prepare("SELECT value FROM ld_settings WHERE key = 'monthly_call_budget'").get();
  return row ? Number(row.value) : L.monthlyCallBudget;
}
export function usageThisMonth() {
  const rows = db.prepare('SELECT provider, COUNT(*) calls, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) failed, SUM(cost_cents) cost_cents FROM ld_usage WHERE at >= ? GROUP BY provider').all(monthStart());
  const total = rows.reduce((a, r) => a + r.calls, 0);
  return { providers: rows, total, budget: getBudget(), remaining: Math.max(0, getBudget() - total) };
}
export class ProviderError extends Error { constructor(provider, code, msg) { super(msg); this.provider = provider; this.code = code; } }
function track(provider, endpoint, ok, leadId) {
  db.prepare('INSERT INTO ld_usage (provider, endpoint, ok, cost_cents, lead_id) VALUES (?,?,?,?,?)').run(provider, endpoint, ok ? 1 : 0, L.costCents[provider] || 0, leadId ?? null);
}

let httpImpl = null; // test seam: (provider, url, init) => Response-like
export const setProviderHttp = (fn) => { httpImpl = fn; };

async function call(provider, path, init = {}, { leadId, retries = 2 } = {}) {
  if (!isConfigured(provider)) throw new ProviderError(provider, 'not_configured', `${provider} is not configured`);
  if (usageThisMonth().remaining <= 0) throw new ProviderError(provider, 'budget_exceeded', 'Monthly provider-call budget reached');
  const url = HOSTS[provider] + path;
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = httpImpl ? await httpImpl(provider, url, init) : await fetch(url, { ...init, signal: AbortSignal.timeout(provider === 'anthropic' ? 60000 : 15000) });
      if (res.status === 429 || res.status >= 500) { lastErr = new ProviderError(provider, 'provider_unavailable', `${provider} returned ${res.status}`); await new Promise((r) => setTimeout(r, config.isTest ? 1 : 600 * (i + 1))); continue; }
      if (res.status === 401 || res.status === 403) { track(provider, path, false, leadId); throw new ProviderError(provider, 'unauthorized', `${provider} rejected the API key`); }
      if (!res.ok) { track(provider, path, false, leadId); throw new ProviderError(provider, 'bad_response', `${provider} returned ${res.status}`); }
      const json = await res.json(); track(provider, path, true, leadId); return json;
    } catch (e) { if (e instanceof ProviderError && e.code !== 'provider_unavailable') throw e; lastErr = e; }
  }
  track(provider, path, false, leadId);
  logger.warn({ provider, err: String(lastErr?.message) }, 'provider call failed');
  throw lastErr instanceof ProviderError ? lastErr : new ProviderError(provider, 'provider_unavailable', `${provider} is unavailable`);
}

/** Web search via Brave (server) or Jina Search (browser edition). Returns [{title,url,description}]. */
export async function webSearch(query, { count = 10, country, leadId } = {}) {
  if (!isConfigured('brave') && isConfigured('jina')) {
    const j = await call('jina', `/?q=${encodeURIComponent(query)}`, { headers: { Authorization: `Bearer ${L.jinaKey}`, Accept: 'application/json', 'X-Respond-With': 'no-content' } }, { leadId });
    return (j.data || []).slice(0, count).map((r) => ({ title: r.title || '', url: r.url, description: r.description || '' }));
  }
  const qs = new URLSearchParams({ q: query, count: String(Math.min(20, count)), safesearch: 'moderate' });
  if (country && /^[A-Za-z]{2}$/.test(country)) qs.set('country', country.toUpperCase());
  const j = await call('brave', `/res/v1/web/search?${qs}`, { headers: { 'x-subscription-token': L.braveKey, accept: 'application/json' } }, { leadId });
  return (j.web?.results || []).map((r) => ({ title: r.title || '', url: r.url, description: r.description || '' }));
}

/** Hunter domain search → public professional emails with provider verification. */
export async function domainEmails(domain, { leadId } = {}) {
  const qs = new URLSearchParams({ domain, limit: '10' });
  const j = await call('hunter', `/v2/domain-search?${qs}`, { headers: { 'x-api-key': L.hunterKey, accept: 'application/json' } }, { leadId });
  const d = j.data || {};
  return { organization: d.organization || null, emails: (d.emails || []).map((e) => ({
    email: e.value, type: e.type, first_name: e.first_name, last_name: e.last_name, position: e.position, department: e.department, seniority: e.seniority,
    phone: e.phone_number || null, linkedin: e.linkedin || null,
    verification: e.verification?.status || null, verified_date: e.verification?.date || null,
    sources: (e.sources || []).map((s) => s.uri).filter(Boolean).slice(0, 3),
  })) };
}

/** Claude call returning parsed JSON (the prompt demands JSON only). */
export async function askClaudeJson(system, user, { leadId, maxTokens = 2500 } = {}) {
  const j = await call('anthropic', '/v1/messages', {
    method: 'POST', headers: { 'x-api-key': L.anthropicKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' },
    body: JSON.stringify({ model: L.anthropicModel, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  }, { leadId, retries: 1 });
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new ProviderError('anthropic', 'bad_response', 'Model did not return JSON');
  try { return JSON.parse(m[0]); } catch { throw new ProviderError('anthropic', 'bad_response', 'Model returned malformed JSON'); }
}
