// Deterministic extraction of observable facts from a public HTML page. No guessing.
const dec = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const meta = (html, re) => { const m = html.match(re); return m ? dec(m[1]).trim() : null; };
const uniq = (a) => [...new Set(a)];

export const TECH = [
  { id: 'ga4', name: 'Google Analytics 4', cat: 'analytics', re: /googletagmanager\.com\/gtag\/js\?id=G-[A-Z0-9]+|gtag\(\s*['"]config['"]\s*,\s*['"]G-[A-Z0-9]+/i },
  { id: 'ua', name: 'Universal Analytics (legacy)', cat: 'analytics', re: /google-analytics\.com\/(?:analytics|ga)\.js|gtag\(\s*['"]config['"]\s*,\s*['"]UA-\d+|['"]UA-\d{4,}-\d+['"]/i },
  { id: 'gtm', name: 'Google Tag Manager', cat: 'tagmanager', re: /googletagmanager\.com\/gtm\.js\?id=GTM-[A-Z0-9]+|GTM-[A-Z0-9]{4,}/ },
  { id: 'gads', name: 'Google Ads tag', cat: 'advertising', re: /gtag\(\s*['"]config['"]\s*,\s*['"]AW-\d+|googleadservices\.com\/pagead\/conversion|googleads\.g\.doubleclick\.net\/pagead\/viewthroughconversion/i },
  { id: 'meta', name: 'Meta Pixel', cat: 'advertising', re: /connect\.facebook\.net\/[a-z_A-Z]+\/fbevents\.js|fbq\(\s*['"]init['"]/i },
  { id: 'tiktok', name: 'TikTok Pixel', cat: 'advertising', re: /analytics\.tiktok\.com\/i18n\/pixel|ttq\.load\(/i },
  { id: 'linkedin', name: 'LinkedIn Insight Tag', cat: 'advertising', re: /snap\.licdn\.com\/li\.lms-analytics|_linkedin_partner_id/i },
  { id: 'bing', name: 'Microsoft Advertising UET', cat: 'advertising', re: /bat\.bing\.com\/bat\.js/i },
  { id: 'pinterest', name: 'Pinterest Tag', cat: 'advertising', re: /s\.pinimg\.com\/ct\/core\.js|pintrk\(/i },
  { id: 'hotjar', name: 'Hotjar', cat: 'behaviour', re: /static\.hotjar\.com|hj\(\s*['"]/i },
  { id: 'clarity', name: 'Microsoft Clarity', cat: 'behaviour', re: /clarity\.ms\/tag/i },
  { id: 'hubspot', name: 'HubSpot', cat: 'crm', re: /js\.hs-scripts\.com|js\.hsforms\.net|hs-analytics/i },
  { id: 'klaviyo', name: 'Klaviyo', cat: 'email', re: /static\.klaviyo\.com|klaviyo\.com\/onsite/i },
  { id: 'segment', name: 'Segment', cat: 'cdp', re: /cdn\.segment\.com\/analytics\.js/i },
  { id: 'consent', name: 'Consent management platform', cat: 'consent', re: /cookiebot\.com|onetrust\.com|cdn\.cookielaw\.org|usercentrics|iubenda\.com|cookieyes|termly\.io/i },
  { id: 'consentmode', name: 'Google Consent Mode', cat: 'consent', re: /gtag\(\s*['"]consent['"]\s*,\s*['"]default['"]/i },
  { id: 'shopify', name: 'Shopify', cat: 'platform', re: /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i },
  { id: 'woocommerce', name: 'WooCommerce', cat: 'platform', re: /wp-content\/plugins\/woocommerce|woocommerce/i },
  { id: 'magento', name: 'Magento', cat: 'platform', re: /\/static\/frontend\/Magento|Mage\.Cookies|magento/i },
  { id: 'bigcommerce', name: 'BigCommerce', cat: 'platform', re: /cdn\d*\.bigcommerce\.com|bigcommerce/i },
  { id: 'wordpress', name: 'WordPress', cat: 'platform', re: /wp-content\/|wp-includes\//i },
  { id: 'webflow', name: 'Webflow', cat: 'platform', re: /assets\.website-files\.com|webflow\.com/i },
  { id: 'wix', name: 'Wix', cat: 'platform', re: /static\.wixstatic\.com|wix\.com/i },
  { id: 'squarespace', name: 'Squarespace', cat: 'platform', re: /squarespace\.com|static1\.squarespace/i },
];

export function detectTech(html) {
  const out = [];
  for (const t of TECH) { const m = html.match(t.re); if (m) out.push({ id: t.id, name: t.name, cat: t.cat, evidence: m[0].slice(0, 120) }); }
  return out;
}

const PERSON_ROLE = /(founder|co-?founder|ceo|chief executive|managing director|owner|president|head of (growth|marketing|digital|ecommerce|e-commerce)|(marketing|growth|digital|ecommerce|e-commerce|performance|acquisition) (director|manager|lead|head)|vp (of )?marketing|cmo|director of (marketing|growth|digital))/i;
export const isDecisionMakerTitle = (t) => !!t && PERSON_ROLE.test(t);

const textOf = (html) => dec(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function extractPage(html, pageUrl) {
  const out = { url: pageUrl };
  out.title = meta(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  out.description = meta(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || meta(html, /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i) || meta(html, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);
  out.siteName = meta(html, /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']*)["']/i);
  out.lang = meta(html, /<html[^>]+lang=["']([^"']+)["']/i);
  out.text = textOf(html).slice(0, 8000);
  out.tech = detectTech(html);

  // contacts that the site itself publishes
  out.emails = uniq([...html.matchAll(/mailto:([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi)].map((m) => m[1].toLowerCase())).slice(0, 10);
  out.phones = uniq([...html.matchAll(/href=["']tel:([+\d][\d\s().-]{5,20})["']/gi)].map((m) => dec(m[1]).trim())).slice(0, 5);
  out.whatsapp = uniq([...html.matchAll(/https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\+?\d{6,15})/gi)].map((m) => m[1])).slice(0, 3);
  out.linkedinCompany = (html.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/[A-Za-z0-9_%.-]+/i) || [])[0] || null;

  // schema.org JSON-LD (organisation facts, founders, employees)
  out.org = {}; out.people = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    const nodes = []; const walk = (n) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { nodes.push(n); if (n['@graph']) walk(n['@graph']); } };
    walk(j);
    for (const n of nodes) {
      const t = [].concat(n['@type'] || []).join(',');
      if (/Organization|Corporation|LocalBusiness|Store|OnlineStore/i.test(t)) {
        out.org.name ||= n.name; out.org.telephone ||= n.telephone; out.org.email ||= n.email;
        const a = n.address; if (a && typeof a === 'object') { out.org.country ||= a.addressCountry?.name || a.addressCountry; out.org.city ||= a.addressLocality; }
        for (const [key, list] of [['founder', [].concat(n.founder || [])], ['employee', [].concat(n.employee || [])]]) for (const p of list) if (p && typeof p === 'object' && p.name) out.people.push({ name: String(p.name), title: p.jobTitle ? String(p.jobTitle) : (key === 'founder' ? 'Founder' : null) });
      }
    }
  }
  out.people = out.people.filter((p) => p.name && p.name.length < 80).slice(0, 5);

  // navigation links worth visiting
  const links = [...html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: textOf(m[2]).toLowerCase().slice(0, 40) }));
  const find = (re) => { for (const l of links) { if (re.test(l.text) || re.test(l.href.toLowerCase())) { try { const u = new URL(l.href, pageUrl); if (/^https?:$/.test(u.protocol)) return u.toString(); } catch { /* ignore */ } } } return null; };
  out.links = { contact: find(/contact/), about: find(/about|our-story|who-we-are/), careers: find(/careers|jobs|join-us|work-with-us/), team: find(/\bteam\b|leadership|people/) };
  out.forms = (html.match(/<form[\s>]/gi) || []).length;
  out.cart = /add[- _]to[- _]cart|\/cart\b|checkout|"@type":\s*"Product"|woocommerce/i.test(html);
  return out;
}

export const MARKETING_ROLE = /(performance marketing|digital marketing|growth|ppc|paid (media|search|social)|marketing (manager|analyst|operations|automation)|e-?commerce (manager|marketing)|analytics|google ads|seo|acquisition|crm manager|marketing director)/i;
/** Look at a careers page's visible text for marketing/analytics openings. */
export function hiringSignals(text) {
  const hits = uniq([...text.matchAll(new RegExp(MARKETING_ROLE.source, 'gi'))].map((m) => m[0].toLowerCase())).slice(0, 6);
  return hits;
}

/** Parse "Jane Doe - Head of Growth - Acme | LinkedIn" style titles from a public search listing. */
export function parseLinkedinListing(title, url, companyName) {
  if (!/linkedin\.com\/in\//i.test(url || '')) return null;
  const t = dec(title).replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
  const parts = t.split(/\s+[-–—]\s+/);
  if (parts.length < 2) return null;
  const name = parts[0].trim(), rest = parts.slice(1).join(' - ');
  if (!/^[\p{L}][\p{L}'’. -]{1,60}$/u.test(name) || name.split(/\s+/).length < 2) return null;
  const co = String(companyName || '').toLowerCase().split(/\s+/)[0];
  if (!co || !rest.toLowerCase().includes(co)) return null;      // must mention the company
  const title2 = rest.split(/\s+(?:at|@)\s+|\s+-\s+/)[0].trim();
  if (!isDecisionMakerTitle(title2)) return null;
  return { name, title: title2.slice(0, 100), linkedin_url: url };
}
