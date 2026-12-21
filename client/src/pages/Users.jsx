import { useState } from 'react';
import { get, patch, post, put } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, Pager, PageHead, SearchBox, Select, fmtDateTime, useConfirm, useForm, useToast } from '../ui.jsx';
import { LinkModal } from './ClientDetail.jsx';
import { useAuth } from '../auth.jsx';

const ROLES = [{ value: 'admin', label: 'Super Admin' }, { value: 'sales', label: 'Sales / Research' }, { value: 'delivery', label: 'Delivery / Analyst' }, { value: 'client_admin', label: 'Client Admin' }, { value: 'client_member', label: 'Client Member' }, { value: 'client_viewer', label: 'Client Viewer' }];

export default function Users() {
  useTitle('Users & roles'); const toast = useToast(); const { user: me } = useAuth(); const [confirm, node] = useConfirm();
  const [qs, setQs] = useState(''); const [type, setType] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(qs); const [form, setForm] = useState(null); const [link, setLink] = useState(null); const [assign, setAssign] = useState(null);
  const q = useFetch(() => get('/users', { q: dq, type, page, pageSize: 25 }), [dq, type, page]);
  const act = async (fn, msg) => { try { await fn(); toast(msg); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<>{node}<PageHead title="Users & roles" sub="Invite teammates and client users. Role changes are audited and sign the user out.">
    <Button variant="primary" icon="plus" onClick={() => setForm({})}>Invite user</Button></PageHead>
    <div className="card"><div className="toolbar"><SearchBox value={qs} onChange={(v) => { setQs(v); setPage(1); }} placeholder="Search users" /><Select aria-label="Type" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} options={[{ value: 'internal', label: 'Eiko team' }, { value: 'client', label: 'Client users' }]} placeholder="All users" /></div>
      <Async q={q} empty={<Empty icon="users" title="No users" />}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Organization</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{rows.map((u) => (<tr key={u.id}>
        <td><div className="cell-main">{u.name}</div><div className="cell-sub">{u.email}</div></td>
        <td><select className="select" style={{ minWidth: 150 }} aria-label={`Role for ${u.name}`} value={u.role} disabled={u.id === me.id} onChange={async (e) => { const val = e.target.value; if (await confirm({ title: 'Change role', message: `Change ${u.name} to ${ROLES.find((r) => r.value === val).label}? They will be signed out.`, confirmLabel: 'Change role' })) act(() => patch(`/users/${u.id}`, { role: val }), 'Role updated'); }}>{ROLES.filter((r) => r.value.startsWith('client_') === u.role.startsWith('client_')).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></td>
        <td>{u.org_name || <span className="muted">Eiko</span>}</td><td><Badge v={u.status} /></td><td>{fmtDateTime(u.last_login_at)}</td>
        <td><span className="row">{u.role === 'delivery' && <Button size="sm" variant="ghost" onClick={() => setAssign(u)}>Clients</Button>}{u.status !== 'deactivated' && <Button size="sm" variant="ghost" onClick={async () => { try { const r = await post(`/users/${u.id}/reset-link`); setLink(r.data); } catch (e) { toast(e.message, 'bad'); } }}>{u.status === 'invited' ? 'Invite link' : 'Reset link'}</Button>}
          {u.id !== me.id && <Button size="sm" variant={u.status === 'deactivated' ? 'ghost' : 'danger'} onClick={async () => { const d = u.status !== 'deactivated'; if (await confirm({ title: d ? 'Deactivate user' : 'Reactivate user', message: `${d ? 'Deactivate' : 'Reactivate'} ${u.name}?`, danger: d })) act(() => patch(`/users/${u.id}`, { status: d ? 'deactivated' : 'active' }), d ? 'User deactivated' : 'User reactivated'); }}>{u.status === 'deactivated' ? 'Reactivate' : 'Deactivate'}</Button>}</span></td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div>
    {form && <InviteForm onClose={() => setForm(null)} onDone={(r) => { setForm(null); setLink(r); q.reload(); }} />}{link && <LinkModal data={link} onClose={() => setLink(null)} />}
    {assign && <Assign user={assign} onClose={() => setAssign(null)} />}</>);
}
function InviteForm({ onClose, onDone }) {
  const orgs = useFetch(() => get('/clients', { pageSize: 100 }), []); const f = useForm({ name: '', email: '', role: 'sales', org_id: '' }); const client = f.v.role.startsWith('client_');
  const submit = f.submit(async (v) => { const r = await post('/users', { ...v, org_id: client ? v.org_id : null }); onDone(r.data); });
  return (<Modal title="Invite user" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Send invitation</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="Full name" required error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field><Field label="Email" required error={f.errors.email}><Input type="email" value={f.v.email} onChange={f.set('email')} /></Field>
    <Field label="Role" error={f.errors.role}><Select value={f.v.role} onChange={f.set('role')} options={ROLES} /></Field>
    {client && <Field label="Client organization" required error={f.errors.org_id}><Select value={f.v.org_id} onChange={f.set('org_id')} options={(orgs.data || []).map((o) => ({ value: o.id, label: o.name }))} placeholder="Select client…" /></Field>}</form></Modal>);
}
function Assign({ user, onClose }) {
  const toast = useToast(); const orgs = useFetch(() => get('/clients', { pageSize: 100 }), []); const mine = useFetch(() => get(`/users/${user.id}`), [user.id]); const [sel, setSel] = useState(null);
  const cur = sel ?? (mine.data?.assignments || []).map((a) => a.id);
  return (<Modal title={`Client access for ${user.name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { await put(`/users/${user.id}/assignments`, { org_ids: cur }); toast('Assignments saved'); onClose(); }}>Save</Button></>}>
    <p className="muted">Delivery users can only open clients and projects they are assigned to.</p><div className="grid mt">{(orgs.data || []).map((o) => <label key={o.id} className="check"><input type="checkbox" checked={cur.includes(o.id)} onChange={(e) => setSel(e.target.checked ? [...cur, o.id] : cur.filter((x) => x !== o.id))} />{o.name}</label>)}</div></Modal>);
}
