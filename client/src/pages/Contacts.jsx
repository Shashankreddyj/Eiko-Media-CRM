import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Pager, PageHead, SearchBox, Select, fmtDate } from '../ui.jsx';
import { ContactForm, ExportMenu } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Contacts() {
  useTitle('Contacts'); const { can } = useAuth();
  const [qs, setQs] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const [sort, setSort] = useState('updated'); const [dir, setDir] = useState('desc'); const [form, setForm] = useState(null);
  const dq = useDebounced(qs); const companies = useFetch(() => get('/companies', { pageSize: 100, sort: 'name', dir: 'asc' }), []);
  const q = useFetch(() => get('/contacts', { q: dq, status, page, sort, dir, pageSize: 25 }), [dq, status, page, sort, dir]);
  const th = (k, t) => <th className="sortable" aria-sort={sort === k ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} onClick={() => { setDir(sort === k && dir === 'asc' ? 'desc' : 'asc'); setSort(k); }}>{t}{sort === k ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>;
  return (<><PageHead title="Contacts" sub="Business contacts across all companies">{can('export:run') && <ExportMenu type="contacts" />}{can('contacts:write') && <Button variant="primary" icon="plus" onClick={() => setForm({})}>New contact</Button>}</PageHead>
    <div className="card"><div className="toolbar"><SearchBox value={qs} onChange={(v) => { setQs(v); setPage(1); }} placeholder="Search name, email, company…" />
      <Select aria-label="Email status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={['verified', 'unverified', 'bounced', 'outdated']} placeholder="Any email status" /></div>
      <Async q={q} empty={<Empty icon="users" title="No contacts found">Contacts you add to companies show up here.</Empty>}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr>{th('name', 'Name')}{th('company', 'Company')}<th>Email</th><th className="hide-sm">Phone</th>{th('verified', 'Verified')}</tr></thead>
        <tbody>{rows.map((c) => (<tr key={c.id}><td><div className="cell-main">{c.name}</div><div className="cell-sub">{c.job_title}</div></td><td><Link to={`/companies/${c.company_id}`}>{c.company_name}</Link></td>
          <td>{c.email ? <>{c.email} <Badge v={c.email_status} /></> : '–'}</td><td className="hide-sm">{c.phone || '–'}</td><td>{fmtDate(c.email_verified_at)}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div>
    {form && <ContactForm companies={companies.data || []} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.reload(); }} />}</>);
}
