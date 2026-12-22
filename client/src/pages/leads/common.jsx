import { Link } from 'react-router-dom';
import { get, LOCAL } from '../../api.js';
import { useFetch } from '../../hooks.js';
import { Badge, Icon, fmtDate } from '../../ui.jsx';

export const QUAL_TONE = { 'High Priority': 'ok', Qualified: 'brand', 'Research Needed': 'warn', 'Low Fit': '' };
export const LABEL_TONE = { 'Evidence-backed': 'ok', Probable: 'info', 'Hypothesis to Validate': 'warn' };
export const VERIFY_TONE = { Verified: 'ok', Unverified: 'warn', 'Not Found': '' };
export const CRM_TONE = { New: 'info', Reviewed: '', Contacted: 'brand', Meeting: 'brand', Opportunity: 'warn', Won: 'ok', Lost: 'bad' };

export const QualBadge = ({ q }) => <Badge tone={QUAL_TONE[q]}>{q === 'Research Needed' ? 'Research needed' : q}</Badge>;
export const VerifyBadge = ({ v }) => <Badge tone={VERIFY_TONE[v]}>{v === 'Verified' ? '✓ Verified' : v}</Badge>;
export const InsightLabel = ({ l }) => <Badge tone={LABEL_TONE[l]}>{l}</Badge>;

export function ScoreRing({ v, size = 64 }) {
  const val = v ?? 0, r = size / 2 - 6, c = 2 * Math.PI * r; const col = val >= 75 ? 'var(--ok)' : val >= 55 ? 'var(--brand)' : val >= 35 ? 'var(--warn)' : 'var(--ink3)';
  return (<div className="ring" style={{ width: size, height: size }} role="img" aria-label={v == null ? 'Not scored' : `Lead score ${v} out of 100`}>
    <svg width={size} height={size}><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(val / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /></svg>
    <b>{v ?? '–'}</b></div>);
}

export const useLeadStatus = () => useFetch(() => get('/leads/status'), []);

export const Freshness = ({ at }) => {
  if (!at) return <span className="muted">Not yet</span>;
  const d = Math.floor((Date.now() - Date.parse(at)) / 864e5);
  return <span title={new Date(at).toLocaleString()}>{fmtDate(at)} <Badge tone={d > 90 ? 'bad' : d > 30 ? 'warn' : 'ok'}>{d > 90 ? 'Stale' : d > 30 ? 'Ageing' : 'Fresh'}</Badge></span>;
};

export const SourceLinks = ({ urls = [], max = 4 }) => urls.length ? (<span className="srcs">{urls.slice(0, max).map((u, i) => { let h = u; try { h = new URL(u).hostname.replace(/^www\./, '') + (new URL(u).pathname.length > 1 ? new URL(u).pathname.slice(0, 22) : ''); } catch { /* keep */ }
  return <a key={u} href={u} target="_blank" rel="noopener noreferrer nofollow" title={u}><Icon n="link" size={12} /> {h}</a>; })}{urls.length > max && <span className="muted"> +{urls.length - max}</span>}</span>) : <span className="muted">No source</span>;

export function LeadsNav({ here }) {
  const tabs = [['', 'Dashboard'], ['discover', 'Discovery'], ['results', 'Lead results'], ['history', 'Research history'], ['settings', 'Scoring & providers']];
  return (<div className="tabs" role="navigation" aria-label="Lead Intelligence">{tabs.map(([k, l]) => <Link key={k} to={`/leads${k ? '/' + k : ''}`} className="tab" aria-selected={here === k} style={{ textDecoration: 'none' }}>{l}</Link>)}</div>);
}

export function ProviderNotice({ status }) {
  const p = status?.providers; if (!p) return null;
  if (LOCAL) { const any = p.some((x) => (x.id === 'jina' || x.id === 'brave') && x.configured); if (any) return null;
    return (<div className="alert info" role="status" style={{ marginBottom: 16, alignItems: 'flex-start' }}><Icon n="alert" /><div><b>Discovery works without keys</b> using free OpenStreetMap business listings (enter a city and an industry). For web-wide discovery, add a free Jina key (and optionally an Anthropic key for AI profiling) in <Link to="/leads/settings">Scoring &amp; providers</Link>. Keys stay in this browser only.</div></div>); }
  const off = p.filter((x) => !x.configured && !x.browserOnly);
  if (!off.length) return null;
  return (<div className="alert warn" role="status" style={{ marginBottom: 16, alignItems: 'flex-start' }}><Icon n="alert" /><div><b>{off.map((x) => x.name).join(', ')} not configured.</b> {off.some((x) => x.id === 'brave') ? 'Automatic discovery is disabled until a search provider key is set; you can still research any company by domain. ' : ''}
    Features depending on unconfigured providers are switched off rather than simulated. Setup: add {off.map((x) => <code key={x.id}>{x.env}</code>).reduce((a, b) => [a, ', ', b])} to the server environment (see README).</div></div>);
}
