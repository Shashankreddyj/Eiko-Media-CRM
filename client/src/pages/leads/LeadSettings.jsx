import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put, LOCAL } from '../../api.js';
import { useFetch, useTitle } from '../../hooks.js';
import { Async, Badge, Button, Empty, Field, Input, PageHead, Pager, fmtDateTime, label, useToast } from '../../ui.jsx';
import { useAuth } from '../../auth.jsx';
import { LeadsNav, useLeadStatus } from './common.jsx';

function BrowserKeys({ onSaved }) {
  const read = () => { try { return JSON.parse(localStorage.getItem('eiko_leads_keys') || '{}'); } catch { return {}; } };
  const [k, setK] = useState(read()); const toast = useToast();
  const save = () => { const clean = Object.fromEntries(Object.entries(k).map(([a, b]) => [a, String(b || '').trim()]).filter(([, b]) => b)); localStorage.setItem('eiko_leads_keys', JSON.stringify(clean)); toast('Keys saved in this browser'); onSaved(); };
  return (<div className="card mt"><div className="card-h"><h3>Your provider keys (this browser only)</h3></div><div className="card-b">
    <div className="alert info small" style={{ marginBottom: 12 }}>Keys are stored in this browser's local storage and sent only to the provider they belong to. Anyone using this browser profile can read them, so use keys with low spend limits and remove them on shared computers.</div>
    <div className="form-grid"><Field label="Jina key (free, no card)" hint={<>Enables automatic discovery and faster page reading. <a href="https://jina.ai/?sui=apikey" target="_blank" rel="noopener noreferrer">Get a free key</a></>}><Input type="password" autoComplete="off" value={k.jina || ''} onChange={(e) => setK({ ...k, jina: e.target.value })} /></Field>
      <Field label="Anthropic key (optional, paid)" hint="Enables AI profiling, extra findings and AI-written outreach."><Input type="password" autoComplete="off" value={k.anthropic || ''} onChange={(e) => setK({ ...k, anthropic: e.target.value })} /></Field></div>
    <div className="row mt"><Button variant="primary" onClick={save}>Save keys</Button><Button variant="ghost" onClick={() => { localStorage.removeItem('eiko_leads_keys'); setK({}); onSaved(); toast('Keys removed'); }}>Remove keys</Button></div></div></div>);
}

export function LeadSettings() {
  useTitle('Scoring & providers'); const { user } = useAuth(); const toast = useToast(); const admin = user.role === 'admin';
  const st = useLeadStatus(); const s = useFetch(() => get('/leads/settings'), []);
  const [form, setForm] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (s.data) setForm({ weights: { ...s.data.weights }, thresholds: { ...s.data.thresholds }, monthlyCallBudget: s.data.monthlyCallBudget }); }, [s.data]);
  const total = form ? Object.values(form.weights).reduce((a, b) => a + Number(b || 0), 0) : 0;
  const save = async () => { setBusy(true); try { await put('/leads/settings', form); toast('Scoring settings saved'); s.reload(); } catch (e) { toast(e.details ? Object.values(e.details).join(' ') : e.message, 'bad'); } finally { setBusy(false); } };
  return (<><PageHead title="Scoring & providers" sub="Configure how leads are scored and which data providers are connected" /><LeadsNav here="settings" />
    <div className="grid g2">
      <div className="card"><div className="card-h"><h3>Data providers</h3></div><Async q={st}>{(d) => (<ul className="list stack">{d.providers.map((p) => (<li key={p.id}><div className="row spread"><b>{p.name}</b><Badge tone={p.configured ? 'ok' : 'warn'}>{p.configured ? 'Configured' : 'Not configured'}</Badge></div>
        <div className="muted small">{p.purpose}</div>{!p.configured && p.env && <div className="small">Set <code>{p.env}</code> in the server environment{p.docs ? <> · <a href={p.docs} target="_blank" rel="noopener noreferrer">get a key</a></> : ''}</div>}</li>))}
        <li className="small muted">Keys are read from server environment variables only. They are never stored in the database or sent to the browser. Not available: Meta/Google ad libraries and LinkedIn data APIs require separate partner access, so they are not simulated.</li></ul>)}</Async></div>
      <div className="card"><div className="card-h"><h3>Usage & budget</h3></div><div className="card-b"><Async q={st}>{(d) => (<><div className="row spread"><span>{d.usage.total} of {d.usage.budget} provider calls this month</span><b>{d.usage.remaining} left</b></div><div className="bar" style={{ margin: '8px 0' }}><i style={{ width: `${Math.min(100, (d.usage.total / Math.max(1, d.usage.budget)) * 100)}%` }} /></div>
        {d.usage.providers.map((p) => <div className="row spread small" key={p.provider}><span>{p.provider}</span><span className="muted">{p.calls} calls · {p.failed || 0} failed{p.cost_cents ? ` · ~$${(p.cost_cents / 100).toFixed(2)}` : ''}</span></div>)}
        <p className="muted small">Discovery and research stop automatically when the monthly budget is reached.</p></>)}</Async>
        {form && <Field label="Monthly provider-call budget"><Input type="number" min="0" disabled={!admin} value={form.monthlyCallBudget ?? 0} onChange={(e) => setForm({ ...form, monthlyCallBudget: Number(e.target.value) })} /></Field>}</div></div>
    </div>
    {LOCAL && <BrowserKeys onSaved={() => st.reload()} />}
    <div className="card mt"><div className="card-h"><h3>Scoring criteria & weights</h3><span className="muted small">Weights total {total} (scores are normalised to 0–100)</span></div><div className="card-b">
      {!admin && <div className="alert info small" style={{ marginBottom: 12 }}>Only administrators can change scoring.</div>}
      {form && <><div className="form-grid">{Object.keys(form.weights).map((k) => <Field key={k} label={s.data.labels[k] || label(k)}><Input type="number" min="0" max="100" disabled={!admin} value={form.weights[k]} onChange={(e) => setForm({ ...form, weights: { ...form.weights, [k]: Number(e.target.value) } })} /></Field>)}</div>
        <h4 style={{ margin: '16px 0 8px' }}>Qualification thresholds (minimum score)</h4><div className="form-grid">{[['high', 'High Priority'], ['qualified', 'Qualified'], ['research', 'Needs further research']].map(([k, l]) => <Field key={k} label={l} hint={k === 'research' ? 'Below this = Low Fit' : undefined}><Input type="number" min="0" max="100" disabled={!admin} value={form.thresholds[k]} onChange={(e) => setForm({ ...form, thresholds: { ...form.thresholds, [k]: Number(e.target.value) } })} /></Field>)}</div>
        {admin && <div className="row mt"><Button variant="primary" loading={busy} onClick={save}>Save settings</Button><Button onClick={async () => { try { const r = await post('/leads/settings/recategorise'); toast(`${r.data.updated} leads re-categorised`); } catch (e) { toast(e.message, 'bad'); } }}>Apply thresholds to existing leads</Button><Button variant="ghost" onClick={() => setForm({ weights: { ...s.data.defaults.weights }, thresholds: { ...s.data.defaults.thresholds }, monthlyCallBudget: form.monthlyCallBudget })}>Reset to defaults</Button></div>}</>}</div></div></>);
}

export function LeadHistory() {
  useTitle('Research history'); const [page, setPage] = useState(1);
  const q = useFetch(() => get('/leads/history', { page, pageSize: 25 }), [page]);
  return (<><PageHead title="Research history" sub="Every research and enrichment run, with outcome and provider notes" /><LeadsNav here="history" />
    <div className="card"><Async q={q} empty={<Empty icon="inbox" title="No research yet">Runs appear here after you research a company.</Empty>}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th>When</th><th>Company</th><th>Action</th><th>Result</th><th className="hide-sm">By</th><th>Notes</th></tr></thead><tbody>{rows.map((r) => (<tr key={r.id}><td>{fmtDateTime(r.started_at)}</td>
      <td>{r.lead_id ? <Link to={`/leads/${r.lead_id}`} className="cell-main">{r.company_name || r.domain}</Link> : <span className="muted">deleted</span>}</td><td>{label(r.action)}</td><td><Badge tone={r.status === 'ok' ? 'ok' : r.status === 'partial' ? 'warn' : 'bad'}>{r.status}</Badge></td><td className="hide-sm">{r.user_name || 'System'}</td><td className="small">{(r.details || []).join(' · ') || '–'}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div></>);
}
export default LeadSettings;
