import { db } from '../../db/index.js';

export const SERVICES = ['Google Ads management', 'GA4 / GTM audit', 'Conversion tracking', 'Performance Max', 'Server-side tracking', 'Reporting & automation', 'Lead-quality optimisation'];

export const DEFAULT_SETTINGS = {
  weights: { service_relevance: 20, acquisition_evidence: 20, measurement_need: 15, commercial_suitability: 10, growth_signals: 10, contact_availability: 10, source_quality: 8, research_confidence: 7 },
  thresholds: { high: 75, qualified: 55, research: 35 },
};
export const CRITERIA_LABELS = {
  service_relevance: 'Service relevance', acquisition_evidence: 'Advertising / customer-acquisition evidence', measurement_need: 'Potential tracking & measurement needs',
  commercial_suitability: 'Commercial suitability', growth_signals: 'Growth signals', contact_availability: 'Decision-maker contact availability', source_quality: 'Source quality', research_confidence: 'Research confidence',
};

export function getScoringSettings() {
  const row = db.prepare("SELECT value FROM ld_settings WHERE key = 'scoring'").get();
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  try { const v = JSON.parse(row.value); return { weights: { ...DEFAULT_SETTINGS.weights, ...v.weights }, thresholds: { ...DEFAULT_SETTINGS.thresholds, ...v.thresholds } }; } catch { return structuredClone(DEFAULT_SETTINGS); }
}

export function categorise(score, t, { capped = false } = {}) {
  let q = score >= t.high ? 'High Priority' : score >= t.qualified ? 'Qualified' : score >= t.research ? 'Research Needed' : 'Low Fit';
  if (capped && (q === 'High Priority' || q === 'Qualified')) q = 'Research Needed';
  return q;
}

/**
 * Score 0-100 from observable inputs only.
 * f = { tech:[ids], businessModel, ecommerce, formsPresent, insights:[{label,origin}], hiring:[...], contacts:[{contact_type,verification,email,phone}],
 *       pagesFetched, sourcesDistinct, siteOk, robotsBlocked, icp:{countries,models,industries}, country, industry, llm }
 */
export function scoreLead(f, settings = getScoringSettings()) {
  const has = (id) => f.tech.includes(id);
  const adIds = ['gads', 'meta', 'tiktok', 'linkedin', 'bing', 'pinterest'].filter(has);
  const parts = {}; const why = {};

  // service relevance: is this the kind of business Eiko serves and are there matching services?
  const svc = new Set(f.insights.map((i) => i.service).filter(Boolean));
  let sr = 0;
  if (f.ecommerce || /ecommerce|saas|lead/i.test(f.businessModel || '') || f.formsPresent) sr += 0.4;
  sr += Math.min(0.6, svc.size * 0.2);
  parts.service_relevance = sr; why.service_relevance = `${svc.size} matching Eiko service(s)${f.ecommerce ? '; ecommerce funnel observed' : ''}`;

  // advertising evidence
  let ae = 0; if (has('gads')) ae += 0.5; ae += Math.min(0.5, (adIds.length - (has('gads') ? 1 : 0)) * 0.25); if (has('gads') && adIds.length === 1) ae += 0;
  if (!adIds.length) ae = 0;
  parts.acquisition_evidence = Math.min(1, ae); why.acquisition_evidence = adIds.length ? `Ad tags observed: ${adIds.join(', ')}` : 'No advertising tags observed on fetched pages';

  // measurement need = strength of measurement-related insights
  const mi = f.insights.filter((i) => /tracking|ga4|gtm|conversion|report|attribution|measure|server/i.test(`${i.title} ${i.service}`));
  const m = mi.reduce((a, i) => Math.max(a, i.label === 'Evidence-backed' ? 1 : i.label === 'Probable' ? 0.7 : 0.35), 0);
  parts.measurement_need = m; why.measurement_need = mi.length ? `${mi.length} measurement-related insight(s), strongest: ${mi.sort((a, b) => 0)[0].label}` : 'No measurement gaps identified';

  // commercial suitability vs ICP
  let cs = f.siteOk ? 0.4 : 0; const icp = f.icp || {};
  const hit = (list, v) => !list?.length || (v && list.some((x) => String(v).toLowerCase().includes(String(x).toLowerCase())));
  if (hit(icp.countries, f.country)) cs += 0.2; if (hit(icp.models, f.businessModel)) cs += 0.2; if (hit(icp.industries, f.industry)) cs += 0.2;
  parts.commercial_suitability = Math.min(1, cs); why.commercial_suitability = f.siteOk ? 'Official website reachable; ICP match applied' : 'Official website could not be read';

  parts.growth_signals = Math.min(1, f.hiring.length ? 0.6 + Math.min(0.4, f.hiring.length * 0.1) : 0);
  why.growth_signals = f.hiring.length ? `Marketing/analytics openings mention: ${f.hiring.slice(0, 3).join(', ')}` : 'No growth signals found in sources checked';

  const direct = f.contacts.filter((c) => c.contact_type === 'direct');
  const cav = direct.some((c) => c.verification === 'Verified' && (c.email || c.phone)) ? 1 : direct.some((c) => c.email || c.phone || c.linkedin_url) ? 0.7 : f.contacts.some((c) => c.email || c.phone) ? 0.4 : 0;
  parts.contact_availability = cav; why.contact_availability = cav === 1 ? 'Verified direct contact' : cav === 0.7 ? 'Direct contact found but unverified' : cav === 0.4 ? 'Only generic public business contact' : 'No public contact found';

  parts.source_quality = Math.min(1, (f.siteOk ? 0.5 : 0) + Math.min(0.5, (f.sourcesDistinct || 0) * 0.15));
  why.source_quality = `${f.sourcesDistinct || 0} distinct source(s); ${f.pagesFetched || 0} page(s) read${f.robotsBlocked ? '; robots.txt restricted some pages' : ''}`;

  const obs = f.observableCount || 0, ins = f.insights.length || 1;
  parts.research_confidence = Math.min(1, (f.siteOk ? 0.4 : 0) + Math.min(0.4, obs * 0.05) + (f.insights.filter((i) => i.label !== 'Hypothesis to Validate').length / ins) * 0.2);
  why.research_confidence = `${obs} observable fact(s) retained as evidence`;

  const W = settings.weights; const wsum = Object.values(W).reduce((a, b) => a + b, 0) || 1;
  let total = 0; const breakdown = [];
  for (const k of Object.keys(W)) { const pts = (parts[k] ?? 0) * W[k]; total += pts; breakdown.push({ key: k, label: CRITERIA_LABELS[k], weight: W[k], value: Math.round((parts[k] ?? 0) * 100) / 100, points: Math.round(pts * 10) / 10, note: why[k] }); }
  const score = Math.max(0, Math.min(100, Math.round((total / wsum) * 100)));
  const confidence = Math.round(parts.research_confidence * 100);
  const capped = !f.siteOk || confidence < 30;
  return { score, breakdown, confidence, qualification: categorise(score, settings.thresholds, { capped }), capped };
}
