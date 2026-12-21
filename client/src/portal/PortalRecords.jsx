import { useState } from 'react';
import { get, patch } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, PageHead, useForm, useToast } from '../ui.jsx';

export default function PortalRecords() {
  useTitle('Shared records'); const q = useFetch(() => get('/portal/records'), []); const [edit, setEdit] = useState(null);
  return (<><PageHead title="Shared records" sub="Company and contact records Eiko has chosen to share with you" />
    <Async q={q}>{(d) => (<div className="grid">
      <div className="card"><div className="card-h"><h2>Companies</h2></div>{d.companies.length ? <div className="tbl-wrap"><table><thead><tr><th>Company</th><th>Industry</th><th>Country</th><th>Size</th><th /></tr></thead><tbody>{d.companies.map((c) => <tr key={c.id}><td><div className="cell-main">{c.name}</div><div className="cell-sub">{c.website ? <a href={c.website} target="_blank" rel="noopener noreferrer nofollow">{c.domain}</a> : c.domain}</div></td><td>{c.industry}</td><td>{c.country}</td><td>{c.company_size || '–'}</td>
        <td>{c.can_edit ? <Button size="sm" onClick={() => setEdit({ type: 'company', ...c })}>Edit</Button> : <Badge>Read-only</Badge>}</td></tr>)}</tbody></table></div> : <Empty icon="building" title="No companies shared" />}</div>
      <div className="card"><div className="card-h"><h2>Contacts</h2></div>{d.contacts.length ? <div className="tbl-wrap"><table><thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Phone</th><th /></tr></thead><tbody>{d.contacts.map((c) => <tr key={c.id}><td><div className="cell-main">{c.name}</div><div className="cell-sub">{c.job_title}</div></td><td>{c.company_name}</td><td>{c.email || '–'}</td><td>{c.phone || '–'}</td>
        <td>{c.can_edit ? <Button size="sm" onClick={() => setEdit({ type: 'contact', ...c })}>Edit</Button> : <Badge>Read-only</Badge>}</td></tr>)}</tbody></table></div> : <Empty icon="users" title="No contacts shared" />}</div></div>)}</Async>
    {edit && <EditRecord rec={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); q.reload(); }} />}</>);
}
function EditRecord({ rec, onClose, onDone }) {
  const toast = useToast(); const co = rec.type === 'company';
  const f = useForm(co ? { website: rec.website || '', company_size: rec.company_size || '', business_model: rec.business_model || '' } : { job_title: rec.job_title || '', phone: rec.phone || '', linkedin_url: rec.linkedin_url || '' });
  const submit = f.submit(async (v) => { await patch(`/portal/records/${rec.type}/${rec.id}`, v); toast('Saved'); onDone(); });
  return (<Modal title={`Edit ${rec.name}`} size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    {Object.keys(f.v).map((k) => <Field key={k} label={k.replace(/_/g, ' ')} error={f.errors[k]}><Input value={f.v[k]} onChange={f.set(k)} /></Field>)}</form></Modal>);
}
