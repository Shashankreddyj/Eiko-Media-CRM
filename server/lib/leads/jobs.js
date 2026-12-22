// Discovery jobs: search → candidate domains → dedupe against CRM/leads → research. Runs in-process with persisted progress.
import { db, now } from '../../db/index.js';
import { logger } from '../../logger.js';
import { config } from '../../config.js';
import { normalizeDomain } from '../validate.js';
import { isConfigured, searchConfigured, webSearch, askClaudeJson, usageThisMonth, ProviderError } from './providers.js';
import { researchLead, existsInCrm } from './research.js';
import { directoryCandidates } from './directories.js';
import { webSearchFree } from './websearch.js';

const BLOCK = /(^|\.)(linkedin|facebook|instagram|twitter|x|youtube|tiktok|pinterest|reddit|wikipedia|amazon|ebay|etsy|alibaba|aliexpress|yelp|trustpilot|g2|capterra|clutch|crunchbase|glassdoor|indeed|medium|forbes|techcrunch|bloomberg|reuters|bbc|cnn|nytimes|theguardian|shopify|wordpress|wixsite|blogspot|github|google|bing|yahoo|quora|producthunt|tripadvisor|zoominfo|dnb|apollo|rocketreach|similarweb|builtwith|semrush|ahrefs|hubspot|salesforce|sephora|ulta|nordstrom|walmart|target|boots|argos|ebay|macys|bestbuy|homedepot|lowes|costco|temu|shein|nytimes|cosmopolitan|vogue|healthline|webmd|wikihow|fandom|apple|microsoft)\.[a-z.]+$/i;
const LISTICLE = /\b(top|best)\s+\d+|\blist of\b|\bdirectory\b|\branking\b|\bcompanies in\b|\bvs\.?\b|\balternatives\b|\bguide\b|\bhow to\b/i;
export const rootDomain = (u) => { try { return normalizeDomain(new URL(u).hostname); } catch { return ''; } };

export function buildQueries(c) {
  const countries = c.countries?.length ? c.countries : [''], cities = c.cities?.length ? c.cities : [''];
  const inds = c.industries?.length ? c.industries : [''], models = c.models?.length ? c.models : [''];
  const kw = c.keywords?.length ? c.keywords : [''];
  const out = new Set();
  for (const ind of inds) for (const m of models) for (const city of cities) for (const co of countries) for (const k of kw) {
    const place = [city, co].filter(Boolean).join(', ');
    const modelHint = /ecommerce/i.test(m) ? 'online store' : /saas/i.test(m) ? 'software company' : /service/i.test(m) ? 'services company' : m;
    const q = [ind, modelHint, k, place ? `in ${place}` : ''].filter(Boolean).join(' ').trim();
    if (q) out.add(q);
    if (out.size >= 12) return [...out];
  }
  return [...out];
}

const running = new Map(); // searchId -> { cancel:boolean }
const upd = (id, patch) => {
  const row = db.prepare('SELECT progress FROM ld_searches WHERE id = ?').get(id); let p = {}; try { p = JSON.parse(row?.progress || '{}'); } catch { /* */ }
  p = { ...p, ...patch, log: [...(p.log || []), ...(patch.log ? [patch.log] : [])].slice(-30) };
  if (!patch.log) p.log = (p.log || []).slice(-30);
  db.prepare('UPDATE ld_searches SET progress = ? WHERE id = ?').run(JSON.stringify(p), id);
};

export async function runSearch(searchId, userId) {
  const s = db.prepare('SELECT * FROM ld_searches WHERE id = ?').get(searchId); if (!s) return;
  const state = { cancel: false }; running.set(searchId, state);
  const c = JSON.parse(s.criteria || '{}'); const max = Math.min(s.max_leads, config.leads.maxLeadsPerSearch);
  db.prepare("UPDATE ld_searches SET status = 'running', started_at = ?, error = NULL, progress = ? WHERE id = ?").run(now(), JSON.stringify({ step: 'Planning queries', candidates: 0, researched: 0, qualified: 0, skippedExisting: 0, failed: 0, log: [] }), searchId);
  try {
    const candidates = new Map();
    if (searchConfigured()) {
      let queries = buildQueries(c);
      if (isConfigured('anthropic') && (c.keywords?.length || c.painPoints?.length || c.services?.length)) {
        try {
          const j = await askClaudeJson('You write web-search queries that find real company websites. Return ONLY JSON {"queries":[string,...]} with up to 3 additional concise queries. No company names you are not sure exist.', JSON.stringify({ criteria: c, existing: queries }), { maxTokens: 400 });
          for (const q of (Array.isArray(j.queries) ? j.queries : []).slice(0, 3)) if (typeof q === 'string' && q.length < 160) queries.push(q);
        } catch (e) { upd(s.id, { log: `AI query expansion skipped: ${e.message}` }); }
      }
      upd(s.id, { step: 'Searching', queries: queries.length });
      for (const q of queries) {
        if (state.cancel) break;
        let res; try { res = await webSearch(q, { count: 15, country: c.countryCode }); } catch (e) { if (e.code === 'budget_exceeded' || e.code === 'unauthorized') throw e; upd(s.id, { log: `Search failed (${q}): ${e.message}` }); continue; }
        for (const r of res) {
          const d = rootDomain(r.url); if (!d || BLOCK.test(d) || LISTICLE.test(r.title)) continue;
          if (!candidates.has(d)) candidates.set(d, { domain: d, title: r.title, url: r.url });
        }
        upd(s.id, { candidates: candidates.size });
        if (candidates.size >= max * 3) break;
      }
    } else {
      // No key: search the web through the free page reader, then add OpenStreetMap listings if a city was given.
      const queries = buildQueries(c).slice(0, 5);
      upd(s.id, { step: 'Searching the web', queries: queries.length });
      let webErr = '';
      for (const q of queries) {
        if (state.cancel) break;
        try { for (const r of await webSearchFree(q)) { const d = rootDomain(r.url); if (!d || BLOCK.test(d) || LISTICLE.test(r.title)) continue; if (!candidates.has(d)) candidates.set(d, { domain: d, title: r.title, url: r.url }); } }
        catch (e) { webErr = e.message; upd(s.id, { log: `Web search failed (${q}): ${e.message}` }); }
        upd(s.id, { candidates: candidates.size });
        if (candidates.size >= max * 3) break;
      }
      if (candidates.size < max && c.cities?.length && !state.cancel) {
        upd(s.id, { step: 'Searching OpenStreetMap business listings' });
        try { for (const d of await directoryCandidates(c, max * 3)) if (!BLOCK.test(d.domain) && !candidates.has(d.domain)) candidates.set(d.domain, d); }
        catch (e) { upd(s.id, { log: `OpenStreetMap lookup skipped: ${e.message}` }); }
        upd(s.id, { candidates: candidates.size });
      }
      if (!candidates.size && !state.cancel) throw new ProviderError('web', 'no_results', webErr ? `The free web search could not be reached (${webErr}). Try again in a minute.` : 'No companies were found for this brief. Try a broader industry or a different city.');
    }
    // exclude what we already hold
    const todo = []; let skipped = 0;
    for (const cand of candidates.values()) {
      if (existsInCrm(cand.domain) || db.prepare('SELECT 1 FROM ld_leads WHERE domain = ?').get(cand.domain)) { skipped++; continue; }
      todo.push(cand); if (todo.length >= max) break;
    }
    upd(s.id, { step: 'Researching', skippedExisting: skipped, toResearch: todo.length });
    let done = 0, failed = 0, qualified = 0; let i = 0;
    const worker = async () => {
      while (i < todo.length && !state.cancel) {
        const cand = todo[i++];
        if (usageThisMonth().remaining <= 0) { state.cancel = true; upd(s.id, { log: 'Stopped: monthly provider-call budget reached' }); break; }
        const nm = cand.title.split(/[|\-–—:]/)[0].trim().slice(0, 120);
        const lead = await researchLead({ domain: cand.domain, name: nm, hint: { country: c.countries?.[0] }, icp: c, searchId: s.id, userId, action: 'research' });
        done++; if (lead.research_state === 'failed') failed++; else if (['High Priority', 'Qualified'].includes(lead.qualification)) qualified++;
        upd(s.id, { researched: done, failed, qualified, log: `${lead.company_name}: ${lead.score ?? '–'}/100 ${lead.qualification}` });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, config.leads.concurrency) }, worker));
    db.prepare('UPDATE ld_searches SET status = ?, finished_at = ? WHERE id = ?').run(state.cancel ? 'cancelled' : 'completed', now(), s.id);
    upd(s.id, { step: state.cancel ? 'Stopped' : 'Done' });
  } catch (e) {
    logger.warn({ err: e, searchId }, 'lead search failed');
    db.prepare("UPDATE ld_searches SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(String(e.message).slice(0, 300), now(), s.id);
    upd(s.id, { step: 'Failed' });
  } finally { running.delete(searchId); }
}
export const startSearch = (id, userId) => { (globalThis.setImmediate || ((f) => setTimeout(f, 0)))(() => runSearch(id, userId).catch((e) => logger.error({ err: e }, 'search crashed'))); };
export const cancelSearch = (id) => { const s = running.get(id); if (s) { s.cancel = true; return true; } return false; };
export const isRunning = (id) => running.has(id);
export function markInterrupted() { db.prepare("UPDATE ld_searches SET status = 'interrupted' WHERE status IN ('running','queued')").run(); db.prepare("UPDATE ld_leads SET research_state = 'failed', research_error = 'Interrupted by restart' WHERE research_state = 'running'").run(); }
