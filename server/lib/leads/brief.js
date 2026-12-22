// Turns a plain-English brief ("ecommerce skincare brands in Leeds, UK running Google Ads") into search criteria.
import { isConfigured, askClaudeJson } from './providers.js';
import { SERVICES } from './scoring.js';

const COUNTRIES = ['united kingdom', 'uk', 'united states', 'usa', 'us', 'canada', 'australia', 'india', 'uae', 'united arab emirates', 'germany', 'france', 'spain', 'italy', 'netherlands', 'ireland', 'singapore', 'sweden', 'new zealand', 'south africa', 'saudi arabia', 'denmark', 'norway', 'poland', 'brazil', 'mexico'];
const CODE = { 'united kingdom': 'GB', uk: 'GB', 'united states': 'US', usa: 'US', us: 'US', canada: 'CA', australia: 'AU', india: 'IN', uae: 'AE', 'united arab emirates': 'AE', germany: 'DE', france: 'FR', spain: 'ES', italy: 'IT', netherlands: 'NL', ireland: 'IE', singapore: 'SG', sweden: 'SE', 'new zealand': 'NZ', 'south africa': 'ZA', 'saudi arabia': 'SA', denmark: 'DK', norway: 'NO', poland: 'PL', brazil: 'BR', mexico: 'MX' };
const NOUN = /\b(companies|company|brands?|businesses|business|stores?|shops?|firms?|startups?|agencies|agency|clinics?|retailers?|merchants?|sellers?|studios?)\b/i;
const STOP = /\b(e-?commerce|online|shopify|dtc|d2c|saas|software|b2b|b2c|small|medium|large|growing|fast-growing|local|independent|that|which|who|running|using|with|spending|on|the|a|an|and|for|find|get|me|give|list|of|top|good|best|new|active|google|ads|ppc|paid|facebook|meta|marketing)\b/gi;
const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function parseBriefHeuristic(text) {
  const t = String(text || '').slice(0, 600); const c = { industries: [], models: [], countries: [], cities: [], keywords: [], services: [], roles: [], sizes: [], painPoints: [], minScore: 0 };
  if (/e-?commerce|online (store|shop|retail)|shopify|woocommerce|dtc|d2c/i.test(t)) c.models.push('Ecommerce');
  if (/saas|software/i.test(t)) c.models.push('SaaS'); if (/\bb2b\b/i.test(t)) c.models.push('B2B'); if (/\bb2c\b/i.test(t)) c.models.push('B2C');
  if (/agenc|clinic|service|consult|salon|restaurant/i.test(t)) c.models.push('Service business'); if (/lead[- ]?gen/i.test(t)) c.models.push('Lead generation');
  const loc = t.match(/\b(?:in|from|based in|across|around|near)\s+(?:the\s+)?([A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*)*(?:\s*,\s*[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*)*)*)/);
  if (loc) for (const part of loc[1].split(/\s*,\s*/)) { const k = part.toLowerCase(); if (COUNTRIES.includes(k)) { c.countries.push(k.length <= 3 ? k.toUpperCase() : title(k)); c.countryCode = CODE[k]; } else c.cities.push(part); }
  const rest = t.replace(loc?.[0] || '', ' ');
  const m = rest.match(new RegExp(`([\\w&/ -]{2,50}?)\\s+${NOUN.source}`, 'i'));
  const ind = (m ? m[1] : '').replace(STOP, ' ').replace(/[^\w&/ -]/g, ' ').replace(/\s+/g, ' ').trim();
  if (ind) c.industries.push(...ind.split(/\s*(?:,|&|\/| and )\s*/).filter(Boolean).slice(0, 3));
  if (/google ads|adwords|ppc|paid (search|media)/i.test(t)) { c.services.push('Google Ads management'); c.keywords.push('google ads'); }
  if (/track|analytics|ga4|gtm|attribution|conversion/i.test(t)) { c.services.push('GA4 / GTM audit', 'Conversion tracking'); c.painPoints.push('tracking'); }
  if (/performance max|pmax/i.test(t)) c.services.push('Performance Max');
  if (/server[- ]side/i.test(t)) c.services.push('Server-side tracking');
  if (/report/i.test(t)) c.services.push('Reporting & automation');
  c.services = [...new Set(c.services)]; c.models = [...new Set(c.models)];
  return c;
}

const SYS = `Convert a sales brief into search criteria for finding companies. Return ONLY JSON: {"industries":[],"models":[],"countries":[],"cities":[],"keywords":[],"services":[],"painPoints":[]}.
models only from: Ecommerce, SaaS, B2B, B2C, Service business, Lead generation. services only from: ${SERVICES.join('; ')}. Use short plain terms. Do not invent company names.`;
export async function parseBrief(text) {
  const base = parseBriefHeuristic(text);
  if (isConfigured('anthropic')) {
    try {
      const j = await askClaudeJson(SYS, `<brief>${String(text).slice(0, 600)}</brief>`, { maxTokens: 400 });
      const arr = (v, n = 8) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length < 60).slice(0, n) : []);
      return { criteria: { ...base, industries: arr(j.industries, 3), models: arr(j.models).filter((x) => ['Ecommerce', 'SaaS', 'B2B', 'B2C', 'Service business', 'Lead generation'].includes(x)), countries: arr(j.countries), cities: arr(j.cities), keywords: arr(j.keywords), services: arr(j.services).filter((x) => SERVICES.includes(x)), painPoints: arr(j.painPoints) }, by: 'ai' };
    } catch { /* fall back */ }
  }
  return { criteria: base, by: 'rules' };
}
