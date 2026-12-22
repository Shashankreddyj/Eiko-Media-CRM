// Pre-send checks that reduce spam-folder risk. These are heuristics, not a guarantee of inbox placement.
const SPAMMY = /\b(free|guarantee[d]?|act now|limited time|urgent|winner|cash|100%|risk[- ]free|click here|buy now|order now|no obligation|special promotion|congratulations|earn money|double your|best price|cheap|discount|amazing deal|exclusive deal|once in a lifetime)\b/gi;

export function lintEmail({ subject = '', body = '' }, contact = null) {
  const issues = []; const tips = []; let score = 100;
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  const links = (body.match(/https?:\/\/\S+/g) || []).length;
  const bad = [...new Set((`${subject} ${body}`.match(SPAMMY) || []).map((x) => x.toLowerCase()))];
  const hit = (cond, pts, msg) => { if (cond) { score -= pts; issues.push(msg); } };
  hit(bad.length > 0, Math.min(25, bad.length * 8), `Spam-trigger wording: ${bad.join(', ')}`);
  hit(subject.length > 60, 8, 'Subject is longer than 60 characters');
  hit(subject.length < 6, 8, 'Subject is too short');
  hit(/[A-Z]{5,}/.test(subject.replace(/GA4|GTM|PPC|SEO|ROAS/g, '')), 10, 'Avoid ALL-CAPS words in the subject');
  hit(/!{2,}|!.*!/.test(`${subject}${body}`), 8, 'Too many exclamation marks');
  hit(words > 150, 10, `Body is ${words} words - keep cold emails under about 150`);
  hit(words < 25, 8, 'Body is very short');
  hit(links > 1, 12, `${links} links - use at most one (none is safest for a first email)`);
  hit(/<[a-z][\s\S]*>/i.test(body), 10, 'Send as plain text, without HTML');
  hit(!/(opt[- ]?out|unsubscribe|not relevant|stop|don.?t want|won.?t follow up)/i.test(body), 20, 'Add a clear way to opt out (required by anti-spam laws)');
  hit(/\[[^\]]+\]|\{\{[^}]+\}\}/.test(body + subject), 15, 'Replace the [placeholders] before sending');
  hit(!/(eiko media|\bbest|regards|thanks)/i.test(body), 5, 'Sign off with your name and company');
  if (contact) {
    hit(contact.contact_type === 'generic', 6, 'Sending to a generic inbox (info@, hello@) - a named decision-maker performs better');
    hit(contact.verification !== 'Verified', 10, 'This address is not provider-verified - bounces hurt your sender reputation');
    hit(contact.opted_out, 100, 'This contact has opted out - do not email');
  }
  tips.push('Send from your own business domain with SPF, DKIM and DMARC set up (ask your IT/domain provider; check with mail-tester.com).');
  tips.push('Warm up a new domain: start at 10-20 emails a day and increase slowly. Avoid sending hundreds at once.');
  tips.push('Send one-to-one from your normal mail app - not a bulk mailer - and personalise each email using the findings.');
  tips.push('Only email addresses you trust; remove any that bounce, and stop immediately if someone opts out.');
  score = Math.max(0, score);
  return { score, rating: score >= 85 ? 'Good' : score >= 65 ? 'Needs work' : 'High spam risk', issues, tips, words, links };
}
