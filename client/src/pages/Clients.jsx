import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, Pager, PageHead, SearchBox, Select, useForm, useToast } from '../ui.jsx';
import { useAuth } from '../auth.jsx';

export default function Clients() {
  useTitle('Client accounts'); const { can } = useAuth(); const nav = useNavigate();
  const [qs, setQs] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const [open, setOpen] = useState(false); const dq = useDebounced(qs);
  const q = useFetch(() => get('/clients', { q: dq, status, page, pageSize: 25 }), [dq, status, page]);
  return (<><PageHead title="Client accounts" sub="Organizations with access to the client portal">{can('clients:write') && <Button variant="primary" icon="plus" onClick={() => setOpen(true)}>New client</Button>}</PageHead>
    <div className="card"><div className="toolbar"><SearchBox value={qs} onChange={(v) => { setQs(v); setPage(1); }} placeholder="Search clients" /><Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={['active', 'paused', 'closed']} placeholder="Any status" /></div>
      <Async q={q} empty={<Empty icon="briefcase" title="No client accounts yet">Convert a won company into a client to start sharing project work.</Empty>}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th>Client</th><th>Status</th><th>Portal users</th><th>Active projects</th><th>Alerts</th></tr></thead>
        <tbody>{rows.map((o) => (<tr key={o.id} className="row-link" onClick={() => nav(`/clients/${o.id}`)}><td><Link to={`/clients/${o.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{o.name}</Link>{o.company_name && <div className="cell-sub">Linked to {o.company_name}</div>}</td>
          <td><Badge v={o.status} /></td><td>{o.user_count}</td><td>{o.active_projects}</td><td>{o.alerts ? <Badge tone="warn">{o.alerts}</Badge> : '–'}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div>
    {open && <NewClient onClose={() => setOpen(false)} onDone={(o) => nav(`/clients/${o.id}`)} />}</>);
}
function NewClient({ onClose, onDone }) {
  const toast = useToast(); const f = useForm({ name: '', notes: '' });
  const submit = f.submit(async (v) => { const r = await post('/clients', v); toast('Client created'); onDone(r.data); });
  return (<Modal title="New client" size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Create</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="Organization name" required error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field><Field label="Notes"><Input value={f.v.notes} onChange={f.set('notes')} /></Field></form></Modal>);
}
