import { useState } from 'react';
import { get, patch, post } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, PageHead, Select, fmtDateTime, useConfirm, useForm, useToast } from '../ui.jsx';
import { LinkModal } from '../pages/ClientDetail.jsx';
import { useAuth } from '../auth.jsx';

const ROLES = [{ value: 'client_admin', label: 'Admin' }, { value: 'client_member', label: 'Member' }, { value: 'client_viewer', label: 'Viewer' }];

export default function PortalTeam() {
  useTitle('Our team'); const { user: me } = useAuth(); const toast = useToast(); const [confirm, node] = useConfirm();
  const q = useFetch(() => get('/portal/team'), []); const [inv, setInv] = useState(false); const [link, setLink] = useState(null); const [proj, setProj] = useState(null);
  const act = async (fn, msg) => { try { await fn(); toast(msg); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<>{node}<PageHead title="Our team" sub="Manage who in your organization can access this portal"><Button variant="primary" icon="plus" onClick={() => setInv(true)}>Invite colleague</Button></PageHead>
    <div className="card"><Async q={q} empty={<Empty icon="users" title="No users" />}>{(rows) => <div className="tbl-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{rows.map((u) => (<tr key={u.id}><td><div className="cell-main">{u.name}</div><div className="cell-sub">{u.email}</div></td>
      <td><select className="select" style={{ width: 120 }} aria-label={`Role for ${u.name}`} disabled={u.id === me.id} value={u.role} onChange={(e) => act(() => patch(`/portal/team/${u.id}`, { role: e.target.value }), 'Role updated')}>{ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></td><td><Badge v={u.status} /></td><td>{fmtDateTime(u.last_login_at)}</td>
      <td><span className="row">{u.role !== 'client_admin' && u.status !== 'deactivated' && <Button size="sm" variant="ghost" onClick={() => setProj(u)}>Projects</Button>}
        {u.id !== me.id && u.status !== 'deactivated' && <Button size="sm" variant="ghost" onClick={async () => { try { const r = await post(`/portal/team/${u.id}/reset-link`); setLink(r.data); } catch (e) { toast(e.message, 'bad'); } }}>{u.status === 'invited' ? 'Invite link' : 'Reset link'}</Button>}
        {u.id !== me.id && <Button size="sm" variant={u.status === 'deactivated' ? 'ghost' : 'danger'} onClick={async () => { const d = u.status !== 'deactivated'; if (await confirm({ title: d ? 'Deactivate user' : 'Reactivate user', message: `${d ? 'Deactivate' : 'Reactivate'} ${u.name}?`, danger: d })) act(() => patch(`/portal/team/${u.id}`, { status: d ? 'deactivated' : 'active' }), 'Updated'); }}>{u.status === 'deactivated' ? 'Reactivate' : 'Deactivate'}</Button>}</span></td></tr>))}</tbody></table></div>}</Async></div>
    {inv && <Invite onClose={() => setInv(false)} onDone={(r) => { setInv(false); setLink(r); q.reload(); }} />}{link && <LinkModal data={link} onClose={() => setLink(null)} />}{proj && <ProjectAccess user={proj} onClose={() => setProj(null)} />}</>);
}
function Invite({ onClose, onDone }) {
  const f = useForm({ name: '', email: '', role: 'client_member' }); const submit = f.submit(async (v) => { const r = await post('/portal/team', v); onDone(r.data); });
  return (<Modal title="Invite colleague" size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Send invitation</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="Name" required error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field><Field label="Email" required error={f.errors.email}><Input type="email" value={f.v.email} onChange={f.set('email')} /></Field>
    <Field label="Role" hint="Admin manages users · Member updates tasks · Viewer is read-only"><Select value={f.v.role} onChange={f.set('role')} options={ROLES} /></Field></form></Modal>);
}
function ProjectAccess({ user, onClose }) {
  const toast = useToast(); const projects = useFetch(() => get('/portal/projects'), []); const mine = useFetch(() => get(`/portal/team/${user.id}/projects`), [user.id]); const [sel, setSel] = useState(null); const cur = sel ?? mine.data ?? [];
  return (<Modal title={`Projects for ${user.name}`} size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { await patch(`/portal/team/${user.id}`, { project_ids: cur }); toast('Access saved'); onClose(); }}>Save</Button></>}>
    <div className="grid">{(projects.data || []).map((p) => <label key={p.id} className="check"><input type="checkbox" checked={cur.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id))} />{p.name}</label>)}</div></Modal>);
}
