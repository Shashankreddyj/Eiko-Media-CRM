import { useState } from 'react';
import { del, get, post } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Badge, Button, Input, PageHead, Spinner, useToast, Icon } from '../ui.jsx';
import { resetLookups } from '../components.jsx';
import { useAuth } from '../auth.jsx';

const KINDS = [['lead_source', 'Lead sources'], ['industry', 'Industries'], ['company_size', 'Company sizes'], ['business_model', 'Business models'], ['email_template', 'Outreach templates']];
export default function Settings() {
  useTitle('Settings'); const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get('/settings/lookups'), []); const [v, setV] = useState({}); const w = can('lookups:write');
  const add = async (kind) => { const value = (v[kind] || '').trim(); if (!value) return; try { await post('/settings/lookups', { kind, value }); setV({ ...v, [kind]: '' }); resetLookups(); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<><PageHead title="Settings" sub="Manage the lists used across company and outreach forms" />{q.loading && !q.data ? <Spinner /> :
    <div className="grid g2">{KINDS.map(([k, title]) => (<div className="card" key={k}><div className="card-h"><h2>{title}</h2></div><div className="card-b grid">
      <div className="chips">{(q.data?.[k] || []).map((i) => <Badge key={i.id} tone="brand">{i.value}{w && <button aria-label={`Remove ${i.value}`} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, color: 'inherit' }} onClick={async () => { await del(`/settings/lookups/${i.id}`); resetLookups(); q.reload(); }}><Icon n="x" size={12} /></button>}</Badge>)}</div>
      {w && <form className="row" onSubmit={(e) => { e.preventDefault(); add(k); }}><Input aria-label={`Add to ${title}`} placeholder="Add new…" value={v[k] || ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /><Button type="submit">Add</Button></form>}</div></div>))}</div>}</>);
}
