import { describe, it, expect, beforeAll, vi } from 'vitest';
import { login, db, setup } from './helpers.js';
import { setWebFetch, robotsAllows, isPrivateIp, assertPublicUrl, clearRobotsCache } from '../server/lib/leads/web.js';
import { setProviderHttp } from '../server/lib/leads/providers.js';
import { extractPage, parseLinkedinListing } from '../server/lib/leads/extract.js';
import { scoreLead, DEFAULT_SETTINGS } from '../server/lib/leads/scoring.js';
import { validateAiOutput } from '../server/lib/leads/research.js';
import { buildQueries } from '../server/lib/leads/jobs.js';
import { parseBriefHeuristic } from '../server/lib/leads/brief.js';
import { lintEmail } from '../server/lib/leads/deliverability.js';
import { directoryCandidates, setDirectoryHttp, categoryFilters } from '../server/lib/leads/directories.js';

// Test doubles for the network. They stand in for third-party servers only inside tests; nothing here ships to users.
const SITES = {
  'shop.brandco.com': `<html lang="en"><head><title>BrandCo | Running shoes</title><meta name="description" content="BrandCo sells running shoes online.">
    <script src="https://cdn.shopify.com/s/files/x.js"></script><script>fbq('init','1');gtag('config','AW-123456');</script></head>
    <body><a href="/pages/contact">Contact</a><a href="/pages/careers">Careers</a><a href="mailto:hello@brandco.com">mail</a><a href="tel:+44 20 7946 0958">tel</a><form></form>
    <a href="https://linkedin.com/company/brandco">in</a></body></html>`,
  'shop.brandco.com/pages/contact': '<html><body>Contact <a href="mailto:hello@brandco.com">hello@brandco.com</a></body></html>',
  'shop.brandco.com/pages/careers': '<html><body><h1>Careers</h1>Performance Marketing Manager - apply now</body></html>',
  'plain.example.org': '<html><head><title>Plain Co</title></head><body>Hello</body></html>',
  'blocked.example.net': '<html><title>Blocked</title></html>',
};
const ROBOTS = { 'blocked.example.net': 'User-agent: *\nDisallow: /' };
const res = (status, body, headers = { 'content-type': 'text/html' }) => ({ status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, text: async () => body, json: async () => JSON.parse(body), ok: status < 400 });

let braveResults = [];
let hunterBody = { data: { organization: 'BrandCo', emails: [] } };
let claudeBody = { overview: 'x', insights: [] };
let claudeCalls = 0;

beforeAll(async () => {
  await setup();
  setWebFetch(async (url) => {
    const u = new URL(url);
    if (u.pathname === '/robots.txt') return ROBOTS[u.hostname] ? res(200, ROBOTS[u.hostname], { 'content-type': 'text/plain' }) : res(404, '');
    const key = u.hostname + (u.pathname === '/' ? '' : u.pathname);
    return SITES[key] ? res(200, SITES[key]) : res(404, 'nope');
  });
  setProviderHttp(async (provider) => {
    if (provider === 'brave') return res(200, JSON.stringify({ web: { results: braveResults } }), { 'content-type': 'application/json' });
    if (provider === 'hunter') return res(200, JSON.stringify(hunterBody), { 'content-type': 'application/json' });
    claudeCalls++; return res(200, JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(claudeBody) }] }), { 'content-type': 'application/json' });
  });
});

describe('web safety', () => {
  it('blocks private and non-public targets', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) expect(isPrivateIp(ip)).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    for (const u of ['http://localhost/', 'http://127.0.0.1/', 'http://intranet/', 'ftp://example.com/', 'http://user:pw@example.com/', 'https://example.com:8443/', 'http://printer.local/']) expect(() => assertPublicUrl(u)).toThrow();
    expect(() => assertPublicUrl('https://example.com/')).not.toThrow();
  });
  it('parses robots.txt with longest-match allow/disallow', () => {
    const g = [{ agents: ['*'], rules: [{ allow: false, path: '/private' }, { allow: true, path: '/private/open' }] }];
    expect(robotsAllows(g, '/private/x')).toBe(false); expect(robotsAllows(g, '/private/open/y')).toBe(true); expect(robotsAllows(g, '/public')).toBe(true);
  });
});

describe('extraction & scoring', () => {
  it('detects technology and public contacts only from the markup', () => {
    const e = extractPage(SITES['shop.brandco.com'], 'https://shop.brandco.com/');
    expect(e.tech.map((t) => t.id)).toEqual(expect.arrayContaining(['shopify', 'meta', 'gads']));
    expect(e.tech.some((t) => t.id === 'ga4')).toBe(false);
    expect(e.emails).toEqual(['hello@brandco.com']); expect(e.linkedinCompany).toContain('linkedin.com/company/brandco');
  });
  it('only accepts LinkedIn listings that name the company and a decision-maker role', () => {
    expect(parseLinkedinListing('Jane Doe - Head of Growth - BrandCo | LinkedIn', 'https://uk.linkedin.com/in/jane', 'BrandCo')?.title).toBe('Head of Growth');
    expect(parseLinkedinListing('Jane Doe - Head of Growth - OtherCo | LinkedIn', 'https://linkedin.com/in/jane', 'BrandCo')).toBeNull();
    expect(parseLinkedinListing('Jane Doe - Intern - BrandCo | LinkedIn', 'https://linkedin.com/in/jane', 'BrandCo')).toBeNull();
  });
  it('scores 0-100, honours weights and never rates an unreadable site as qualified', () => {
    const base = { tech: ['gads', 'meta'], businessModel: 'Ecommerce', ecommerce: true, formsPresent: false, insights: [{ title: 'Conversion tracking gap', service: 'Conversion tracking', label: 'Probable' }], hiring: [], contacts: [], pagesFetched: 2, sourcesDistinct: 3, siteOk: true, icp: {}, observableCount: 6 };
    const a = scoreLead(base, DEFAULT_SETTINGS); expect(a.score).toBeGreaterThan(0); expect(a.score).toBeLessThanOrEqual(100);
    const dead = scoreLead({ ...base, siteOk: false, pagesFetched: 0, tech: [], contacts: [], observableCount: 0 }, DEFAULT_SETTINGS);
    expect(['High Priority', 'Qualified']).not.toContain(dead.qualification);
    const hw = scoreLead(base, { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights, acquisition_evidence: 100 } });
    expect(hw.score).not.toBe(a.score);
  });
  it('downgrades AI claims that cite no real evidence', () => {
    const v = validateAiOutput({ insights: [
      { title: 'A', explanation: 'x', label: 'Evidence-backed', evidence_ids: [999], service: 'GA4 / GTM audit' },
      { title: 'B', explanation: 'y', label: 'Evidence-backed', evidence_ids: [5], service: 'Not a service' }] }, [5], []);
    expect(v.insights[0].label).toBe('Hypothesis to Validate'); expect(v.insights[0].evidence_ids).toEqual([]);
    expect(v.insights[1].label).toBe('Evidence-backed'); expect(v.insights[1].service).toBeNull();
  });
  it('builds queries from ICP criteria', () => { expect(buildQueries({ industries: ['apparel'], models: ['Ecommerce'], countries: ['United Kingdom'] })[0]).toContain('online store'); });
});

describe('brief parsing and email deliverability checks', () => {
  it('understands a plain-English brief', () => {
    const c = parseBriefHeuristic('ecommerce skincare brands in Leeds, UK running Google Ads');
    expect(c).toMatchObject({ industries: ['skincare'], models: ['Ecommerce'], cities: ['Leeds'], countryCode: 'GB' }); expect(c.services).toContain('Google Ads management');
  });
  it('flags spammy, link-heavy emails without an opt-out and passes a clean one', () => {
    const bad = lintEmail({ subject: 'FREE AUDIT!!! Act now', body: 'Click here https://a.com https://b.com' });
    expect(bad.rating).toBe('High spam risk'); expect(bad.issues.join(' ')).toMatch(/opt out/i);
    const good = lintEmail({ subject: 'A note on BrandCo tracking', body: 'Hi Jane,\n\nI looked at your public website and noticed the Meta pixel runs without GA4. Worth checking whether conversions line up? Eiko Media helps teams with conversion tracking and reporting and I am happy to share a short review.\n\nIf this is not relevant, just let me know and I will not follow up.\n\nBest,\nEiko Media' }, { contact_type: 'direct', verification: 'Verified' });
    expect(good.rating).toBe('Good');
  });
});

describe('key-free directory discovery', () => {
  it('maps industries to OSM filters and returns only named businesses with websites', async () => {
    expect(categoryFilters(['apparel']).join()).toContain('clothes');
    setDirectoryHttp(async (url) => (String(url).includes('nominatim') ? res(200, JSON.stringify([{ osm_type: 'relation', osm_id: 1 }])) : res(200, JSON.stringify({ elements: [{ tags: { name: 'Shoe Hub', website: 'https://www.shoehub.co.uk/store' } }, { tags: { website: 'https://noname.com' } }, { tags: { name: 'No Site' } }] }))));
    const r = await directoryCandidates({ industries: ['apparel'], cities: ['Leeds'], countries: ['United Kingdom'] }, 10);
    expect(r).toEqual([expect.objectContaining({ domain: 'shoehub.co.uk', title: 'Shoe Hub' })]);
    await expect(directoryCandidates({ industries: ['apparel'] })).rejects.toThrow(/city/);
  });
});

describe('lead intelligence API', () => {
  let admin, sales, delivery, leadId;
  beforeAll(async () => { admin = await login('admin@eiko-demo.test'); sales = await login('sales@eiko-demo.test'); delivery = await login('delivery@eiko-demo.test'); });

  it('enforces RBAC: delivery and client users are denied', async () => {
    expect((await delivery.get('/api/v1/leads')).status).toBe(403);
    const client = await login('admin@northwind.test'); expect((await client.get('/api/v1/leads')).status).toBe(403);
    expect((await sales.get('/api/v1/leads')).status).toBe(200);
  });
  it('researches a real-looking site and stores evidence-backed findings', async () => {
    braveResults = []; hunterBody = { data: { organization: 'BrandCo', emails: [{ value: 'Jane@BrandCo.com', type: 'personal', first_name: 'Jane', last_name: 'Doe', position: 'Head of Growth', seniority: 'senior', department: 'marketing', verification: { status: 'valid', date: '2026-01-02' }, sources: [{ uri: 'https://brandco.com/team' }] }] } };
    claudeBody = { industry: 'Footwear', business_model: 'Ecommerce', insights: [{ title: 'Invented problem', explanation: 'z', label: 'Evidence-backed', evidence_ids: [424242], service: 'Performance Max' }] };
    const r = await sales.post('/api/v1/leads/research').send({ domain: 'https://www.shop.brandco.com/' });
    expect(r.status).toBe(201); leadId = r.body.data.id;
    const d = (await sales.get(`/api/v1/leads/${leadId}`)).body.data;
    expect(d.lead.domain).toBe('shop.brandco.com'); expect(d.lead.score).toBeGreaterThan(0);
    expect(d.evidence.every((e) => e.source_url)).toBe(true);
    const titles = d.insights.map((i) => i.title).join('|'); expect(titles).toContain('Advertising tags present without GA4');
    const inv = d.insights.find((i) => i.title === 'Invented problem'); expect(inv.label).toBe('Hypothesis to Validate'); expect(inv.sources).toEqual([]);
    for (const i of d.insights.filter((x) => x.label === 'Evidence-backed' || x.label === 'Probable')) expect(i.sources.length).toBeGreaterThan(0);
    const direct = d.contacts.find((c) => c.email === 'jane@brandco.com'); expect(direct.verification).toBe('Verified'); expect(direct.verified_by).toBe('hunter');
    const generic = d.contacts.find((c) => c.email === 'hello@brandco.com'); expect(generic.verification).toBe('Unverified'); expect(generic.contact_type).toBe('generic');
    expect(d.lead.contact_verification).toBe('Verified'); expect(d.contacts[0].email).toBe('jane@brandco.com');   // direct verified ranks first
    expect(d.runs[0].status).toMatch(/ok|partial/);
    expect(db.prepare("SELECT COUNT(*) n FROM ld_usage WHERE provider = 'hunter'").get().n).toBeGreaterThan(0);
  });
  it('detects hiring signals from the careers page', async () => {
    const d = (await sales.get(`/api/v1/leads/${leadId}`)).body.data;
    expect(d.evidence.some((e) => e.topic === 'hiring.marketing' && /careers/.test(e.source_url))).toBe(true);
  });
  it('rejects duplicates, and invalid or unsafe domains', async () => {
    expect((await sales.post('/api/v1/leads/research').send({ domain: 'shop.brandco.com' })).status).toBe(409);
    expect((await sales.post('/api/v1/leads/research').send({ domain: 'not a domain' })).status).toBe(400);
    expect((await sales.post('/api/v1/leads/research').send({ domain: '127.0.0.1' })).status).toBe(400);
    const crm = db.prepare('SELECT domain FROM companies LIMIT 1').get();
    expect((await sales.post('/api/v1/leads/research').send({ domain: crm.domain })).status).toBe(409);
  });
  it('respects robots.txt and never claims findings for unreadable sites', async () => {
    clearRobotsCache(); hunterBody = { data: { emails: [] } }; braveResults = [];
    const b = await sales.post('/api/v1/leads/research').send({ domain: 'blocked.example.net' });
    expect(b.status).toBe(201); expect(b.body.data.research_state).toBe('failed'); expect(['High Priority', 'Qualified']).not.toContain(b.body.data.qualification);
    const det = (await sales.get(`/api/v1/leads/${b.body.data.id}`)).body.data; expect(det.insights).toHaveLength(0); expect(det.contacts).toHaveLength(0);
  });
  it('lists with filters, sorting and pagination', async () => {
    const r = await sales.get('/api/v1/leads?qualification=High%20Priority,Qualified,Research%20Needed,Low%20Fit&sort=score&pageSize=5');
    expect(r.status).toBe(200); expect(r.body.meta.total).toBeGreaterThan(0);
    expect((await sales.get('/api/v1/leads?q=brandco')).body.meta.total).toBe(1);
    expect((await sales.get('/api/v1/leads?q=%27%3B%20DROP%20TABLE%20ld_leads%3B--')).status).toBe(200);
    expect((await sales.get('/api/v1/leads?sort=password')).status).toBe(422);
  });
  it('lets users edit, approve, flag and assign; edits are audited', async () => {
    const u = (await admin.get('/api/v1/users')).body.data[0].id;
    expect((await sales.patch(`/api/v1/leads/${leadId}`).send({ overview: 'Edited by analyst', crm_status: 'Reviewed', assigned_to: u })).body.data.overview_source).toBe('manual');
    expect((await sales.patch(`/api/v1/leads/${leadId}`).send({ crm_status: 'Nope' })).status).toBe(422);
    expect((await sales.post(`/api/v1/leads/${leadId}/flag`).send({ note: 'Wrong industry' })).body.data.flagged).toBe(1);
    const ins = (await sales.get(`/api/v1/leads/${leadId}`)).body.data.insights[0];
    expect((await sales.patch(`/api/v1/leads/${leadId}/insights/${ins.id}`).send({ review: 'approved' })).body.data.review).toBe('approved');
    expect(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'leads.%'").get().n).toBeGreaterThan(3);
  });
  it('drops "verified" when a contact address is edited', async () => {
    const d = (await sales.get(`/api/v1/leads/${leadId}`)).body.data; const c = d.contacts.find((x) => x.verification === 'Verified');
    const r = await sales.patch(`/api/v1/leads/${leadId}/contacts/${c.id}`).send({ email: 'jane.doe@brandco.com' });
    expect(r.body.data.verification).toBe('Unverified'); expect(r.body.data.verified_at).toBeNull();
  });
  it('generates outreach grounded in findings and never states hypotheses as fact', async () => {
    claudeBody = { subject: 'Hello', body: 'Hi' };
    const r = await sales.post(`/api/v1/leads/${leadId}/outreach`).send({}); expect(r.status).toBe(201); expect(r.body.data.generated_by).toBe('anthropic');
    setProviderHttp(async () => res(500, '{}'));            // provider outage → template fallback
    const t = await sales.post(`/api/v1/leads/${leadId}/outreach`).send({}); expect(t.body.data.generated_by).toBe('template');
    expect((await sales.get(`/api/v1/leads/${leadId}`)).body.data.outreach[0].lint.score).toBeGreaterThan(0);
    expect(t.body.data.body).toMatch(/not relevant|opt/i);
    setProviderHttp(async (p) => (p === 'brave' ? res(200, JSON.stringify({ web: { results: braveResults } })) : p === 'hunter' ? res(200, JSON.stringify(hunterBody)) : res(200, JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(claudeBody) }] }))));
  });
  it('adds to the CRM once, with contacts and an activity, and detects the duplicate afterwards', async () => {
    const r = await sales.post(`/api/v1/leads/${leadId}/crm`).send({}); expect(r.status).toBe(201);
    const cid = r.body.data.companyId; const co = db.prepare('SELECT * FROM companies WHERE id = ?').get(cid);
    expect(co.domain).toBe('shop.brandco.com'); expect(co.lead_source).toBe('Website research');
    expect(db.prepare('SELECT COUNT(*) n FROM contacts WHERE company_id = ?').get(cid).n).toBeGreaterThan(0);
    expect(db.prepare("SELECT COUNT(*) n FROM activities WHERE company_id = ? AND subject = 'Added from Lead Intelligence'").get(cid).n).toBe(1);
    expect((await sales.post(`/api/v1/leads/${leadId}/crm`).send({})).status).toBe(409);
    expect((await sales.post(`/api/v1/leads/${leadId}/followup`).send({ title: 'Call Jane', due_date: '2030-01-01' })).status).toBe(201);
  });
  it('exports CSV/XLSX with source columns and neutralises formulas', async () => {
    db.prepare("UPDATE ld_leads SET company_name = '=HYPERLINK(\"x\")' WHERE id = ?").run(leadId);
    const csv = await sales.get('/api/v1/leads/export?format=csv'); expect(csv.status).toBe(200); expect(csv.text).toContain('Potential Pain Points'); expect(csv.text).toContain("'=HYPERLINK"); expect(csv.text).not.toMatch(/,=HYPERLINK|^=HYPERLINK/m);
    expect((await sales.get('/api/v1/leads/export?format=xlsx')).status).toBe(200);
    expect((await delivery.get('/api/v1/leads/export')).status).toBe(403);
  });
  it('restricts scoring settings to admins and validates them', async () => {
    const body = { weights: DEFAULT_SETTINGS.weights, thresholds: { high: 80, qualified: 60, research: 40 } };
    expect((await sales.put('/api/v1/leads/settings').send(body)).status).toBe(403);
    expect((await admin.put('/api/v1/leads/settings').send({ ...body, thresholds: { high: 50, qualified: 60, research: 40 } })).status).toBe(422);
    expect((await admin.put('/api/v1/leads/settings').send(body)).status).toBe(200);
    expect((await admin.post('/api/v1/leads/settings/recategorise').send({})).status).toBe(200);
    await admin.put('/api/v1/leads/settings').send({ weights: DEFAULT_SETTINGS.weights, thresholds: DEFAULT_SETTINGS.thresholds });
  });
  it('runs a discovery search: filters directories, skips known domains, researches the rest', async () => {
    braveResults = [
      { title: 'Top 10 shoe brands', url: 'https://listicle.example.com/top', description: '' },
      { title: 'BrandCo on LinkedIn', url: 'https://www.linkedin.com/company/brandco', description: '' },
      { title: 'BrandCo | Running shoes', url: 'https://shop.brandco.com/', description: '' },
      { title: 'Plain Co - official site', url: 'https://plain.example.org/about', description: '' },
    ];
    hunterBody = { data: { emails: [] } }; claudeBody = { insights: [] };
    const s = await sales.post('/api/v1/leads/searches').send({ criteria: { industries: ['footwear'], models: ['Ecommerce'], countries: ['United Kingdom'] }, maxLeads: 5, save: true });
    expect(s.status).toBe(202);
    let st; for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 100)); st = (await sales.get(`/api/v1/leads/searches/${s.body.data.id}`)).body.data; if (!['queued', 'running'].includes(st.status)) break; }
    expect(st.status).toBe('completed'); expect(st.progress.skippedExisting).toBeGreaterThanOrEqual(1);
    expect(st.leads.map((l) => l.company_name.toLowerCase()).join()).toContain('plain');
    expect(db.prepare("SELECT 1 FROM ld_leads WHERE domain LIKE '%linkedin%' OR domain LIKE 'listicle%'").get()).toBeUndefined();
    expect((await sales.get('/api/v1/leads/searches?saved=1')).body.data.length).toBeGreaterThan(0);
  });
  it('rejects an empty search and enforces validation', async () => {
    expect((await sales.post('/api/v1/leads/searches').send({ criteria: {} })).status).toBe(400);
    expect((await sales.post('/api/v1/leads/searches').send({ criteria: { industries: ['x'] }, maxLeads: 9999 })).status).toBe(422);
  });
  it('reports unconfigured providers honestly', async () => {
    const st = (await sales.get('/api/v1/leads/status')).body.data; expect(st.providers.map((p) => p.id)).toEqual(['brave', 'osm', 'jina', 'hunter', 'anthropic', 'website']);
    expect(JSON.stringify(st)).not.toMatch(/test-brave|test-hunter|test-anthropic/);    // keys never leave the server
  });
});

describe('key-free web search parser', () => {
  it('decodes DuckDuckGo redirect links', async () => {
    const { parseDdg } = await import('../server/lib/leads/websearch.js');
    const html = '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example-brand.co.uk%2Fshop&amp;rut=abc">Example &amp; Brand</a>';
    expect(parseDdg(html)).toEqual([{ url: 'https://www.example-brand.co.uk/shop', title: 'Example & Brand' }]);
  });
});
