import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, del, get, patch, post, put } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, CopyBox, Empty, Field, FormError, Input, Modal, PageHead, Select, Tabs, fmtDate, fmtDateTime, useConfirm, useForm, useToast, Icon } from '../ui.jsx';
import { useOwners } from '../components.jsx';
import { useAuth } from '../auth.jsx';

const CLIENT_ROLES = [{ value: 'client_admin', label: 'Client Admin' }, { value: 'client_member', label: 'Client Member' }, { value: 'client_viewer', label: 'Client Viewer' }];

export default function ClientDetail() {
  const { id } = useParams(); const { can } = useAuth(); const toast = useToast(); const [tab, setTab] = useState('users'); const [confirm, node] = useConfirm();
  const q = useFetch(() => get(`/clients/${id}`), [id]); useTitle(q.data?.name || 'Client');
  const [invite, setInvite] = useState(false), [link, setLink] = useState(null), [share, setShare] = useState(false), [proj, setProj] = useState(false);
  const adm = can('users:manage'), w = can('clients:write');
  const setStatus = async (status) => { await patch(`/clients/${id}`, { status }); toast('Status updated'); q.reload(); };
  return (<>{node}<Async q={q}>{(o) => (<><p><Link to="/clients">← Clients</Link></p>
    <PageHead title={o.name} sub={<span className="row"><Badge v={o.status} />{o.company && <Link to={`/companies/${o.company.id}`}>View company record</Link>}</span>}>
      {w && <Select aria-label="Status" value={o.status} onChange={(e) => setStatus(e.target.value)} options={['active', 'paused', 'closed']} />}</PageHead>
    {o.status !== 'active' && <div className="alert warn" style={{ marginBottom: 16 }}>This client is {o.status}. {o.status === 'closed' ? 'Portal access is blocked.' : ''}</div>}
    <Tabs value={tab} onChange={setTab} tabs={[['users', `Portal users (${o.users.length})`], ['team', `Eiko team (${o.team.length})`], ['projects', `Projects (${o.projects.length})`], ['shares', `Shared records (${o.shares.length})`], ['access', 'Access history']]} />
    {tab === 'users' && (<div className="card"><div className="card-h"><h2>Portal users</h2>{adm && <Button size="sm" variant="primary" icon="plus" onClick={() => setInvite(true)}>Invite user</Button>}</div>
      {o.users.length ? <div className="tbl-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last login</th><th /></tr></thead><tbody>{o.users.map((u) => (<tr key={u.id}><td><div className="cell-main">{u.name}</div><div className="cell-sub">{u.email}</div></td><td>{u.role.replace('client_', '')}</td><td><Badge v={u.status} /></td><td>{fmtDateTime(u.last_login_at)}</td>
        <td>{adm && u.status !== 'deactivated' && <Button size="sm" variant="ghost" onClick={async () => { const r = await post(`/users/${u.id}/reset-link`); setLink(r.data); }}>{u.status === 'invited' ? 'Resend invite' : 'Reset link'}</Button>}
          {adm && <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: u.status === 'deactivated' ? 'Reactivate user' : 'Deactivate user', message: `${u.status === 'deactivated' ? 'Reactivate' : 'Deactivate'} ${u.name}?`, danger: u.status !== 'deactivated' })) { await patch(`/users/${u.id}`, { status: u.status === 'deactivated' ? 'active' : 'deactivated' }); q.reload(); } }}>{u.status === 'deactivated' ? 'Reactivate' : 'Deactivate'}</Button>}</td></tr>))}</tbody></table></div> : <Empty icon="users" title="No portal users">Invite approved client contacts to give them access.</Empty>}</div>)}
    {tab === 'team' && <TeamTab o={o} canEdit={w} onChange={q.reload} />}
    {tab === 'projects' && (<div className="card"><div className="card-h"><h2>Projects</h2>{can('projects:write') && <Button size="sm" variant="primary" icon="plus" onClick={() => setProj(true)}>New project</Button>}</div>
      {o.projects.length ? <ul className="list">{o.projects.map((p) => <li key={p.id}><Link to={`/projects/${p.id}`} className="cell-main">{p.name}</Link><span className="row"><Badge v={p.status} /><Badge v={p.health} /></span></li>)}</ul> : <Empty icon="folder" title="No projects yet" />}</div>)}
    {tab === 'shares' && (<div className="card"><div className="card-h"><div><h2>Records shared with this client</h2><span className="muted" style={{ fontSize: 12 }}>Only these company/contact records are visible in their portal – nothing else.</span></div>{can('shares:manage') && <Button size="sm" variant="primary" icon="plus" onClick={() => setShare(true)}>Share record</Button>}</div>
      {o.shares.length ? <ul className="list">{o.shares.map((s) => <li key={s.id}><span><b>{s.label}</b> <Badge>{s.entity_type}</Badge> {s.can_edit ? <Badge tone="warn">Client can edit</Badge> : <Badge>Read-only</Badge>}</span>{can('shares:manage') && <Button size="sm" variant="ghost" onClick={async () => { await del(`/clients/${o.id}/shares/${s.id}`); toast('Sharing revoked'); q.reload(); }}>Revoke</Button>}</li>)}</ul> : <Empty icon="folder" title="Nothing shared" />}</div>)}
    {tab === 'access' && can('audit:read') && <AccessHistory orgId={o.id} />}{tab === 'access' && !can('audit:read') && <div className="card"><Empty title="Admins only">Access history is available to administrators.</Empty></div>}
    {invite && <InviteModal orgId={o.id} onClose={() => setInvite(false)} onDone={(r) => { setInvite(false); setLink(r); q.reload(); }} />}
    {link && <LinkModal data={link} onClose={() => setLink(null)} />}
    {share && <ShareModal o={o} onClose={() => setShare(false)} onDone={() => { setShare(false); q.reload(); }} />}
    {proj && <ProjectModal orgId={o.id} onClose={() => setProj(false)} onDone={() => { setProj(false); q.reload(); }} />}</>)}</Async></>);
}

export function LinkModal({ data, onClose }) {
  return (<Modal title={data.purpose === 'reset' ? 'Password reset link' : 'Invitation link'} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
    {data.emailed ? <div className="alert ok">An email with the link has been sent.</div> : <><p>Email delivery is not configured, so share this single-use link with the user securely. It expires automatically.</p><div className="mt"><CopyBox text={data.inviteUrl} /></div></>}</Modal>);
}
function InviteModal({ orgId, onClose, onDone }) {
  const f = useForm({ name: '', email: '', role: 'client_member' });
  const submit = f.submit(async (v) => { const r = await post('/users', { ...v, org_id: orgId }); onDone(r.data); });
  return (<Modal title="Invite portal user" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Send invitation</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="Full name" required error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field><Field label="Email" required error={f.errors.email}><Input type="email" value={f.v.email} onChange={f.set('email')} /></Field>
    <Field label="Role" error={f.errors.role} hint="Admin: manages users · Member: updates tasks · Viewer: read-only"><Select value={f.v.role} onChange={f.set('role')} options={CLIENT_ROLES} /></Field></form></Modal>);
}
function TeamTab({ o, canEdit, onChange }) {
  const owners = useOwners(); const toast = useToast(); const [sel, setSel] = useState(o.team.map((t) => t.id)); const [busy, setBusy] = useState(false);
  return (<div className="card"><div className="card-h"><h2>Assigned Eiko team</h2>{canEdit && <Button size="sm" variant="primary" loading={busy} onClick={async () => { setBusy(true); try { await put(`/clients/${o.id}/team`, { user_ids: sel }); toast('Team updated'); onChange(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } }}>Save team</Button>}</div>
    <div className="card-b grid g3">{owners.map((u) => <label key={u.id} className="check"><input type="checkbox" disabled={!canEdit} checked={sel.includes(u.id)} onChange={(e) => setSel(e.target.checked ? [...sel, u.id] : sel.filter((x) => x !== u.id))} />{u.name} <span className="muted">({u.role})</span></label>)}</div>
    <p className="cell-sub" style={{ padding: '0 18px 16px' }}>Delivery / Analyst users can only access clients they are assigned to.</p></div>);
}
function ShareModal({ o, onClose, onDone }) {
  const toast = useToast(); const [type, setType] = useState('company'); const [qs, setQs] = useState(''); const [edit, setEdit] = useState(false);
  const res = useFetch(() => (qs.length < 2 ? Promise.resolve({ data: [] }) : type === 'company' ? get('/companies', { q: qs, pageSize: 8 }) : get('/contacts', { q: qs, pageSize: 8 })), [qs, type]);
  const go = async (r) => { try { await post(`/clients/${o.id}/shares`, { entity_type: type, entity_id: r.id, can_edit: edit }); toast('Shared with client'); onDone(); } catch (e) { toast(e.message, 'bad'); } };
  return (<Modal title="Share a record with this client" onClose={onClose}><div className="grid"><div className="alert warn">Shared records become visible to every portal user of {o.name}. Internal research, notes, scores and pipeline data are never exposed.</div>
    <div className="row"><Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} options={['company', 'contact']} /><Input aria-label="Search" placeholder="Search by name…" value={qs} onChange={(e) => setQs(e.target.value)} /></div>
    <label className="check"><input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> Allow Client Admins to edit basic fields</label>
    <ul className="list">{(res.data || []).map((r) => <li key={r.id}><span>{r.name}{r.company_name ? <span className="muted"> · {r.company_name}</span> : null}</span><Button size="sm" onClick={() => go(r)}>Share</Button></li>)}</ul></div></Modal>);
}
function ProjectModal({ orgId, onClose, onDone }) {
  const toast = useToast(); const f = useForm({ name: '', summary: '', scope: '', start_date: '', end_date: '' });
  const submit = f.submit(async (v) => { await post('/projects', { ...v, org_id: orgId }); toast('Project created'); onDone(); });
  return (<Modal title="New project" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Create</Button></>}><form className="form-grid" onSubmit={submit}><div className="span"><FormError msg={f.formError} /></div>
    <Field label="Project name" span required error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field><Field label="Start" error={f.errors.start_date}><Input type="date" value={f.v.start_date} onChange={f.set('start_date')} /></Field><Field label="End" error={f.errors.end_date}><Input type="date" value={f.v.end_date} onChange={f.set('end_date')} /></Field>
    <Field label="Summary" span><Input value={f.v.summary} onChange={f.set('summary')} /></Field><Field label="Scope" span><textarea className="textarea" value={f.v.scope} onChange={f.set('scope')} /></Field></form></Modal>);
}
function AccessHistory({ orgId }) {
  const q = useFetch(() => get('/settings/audit', { org: orgId, pageSize: 50 }), [orgId]);
  return (<div className="card"><div className="card-h"><h2>Client access history</h2></div><Async q={q} empty={<Empty title="No activity yet" />}>{(rows) => <div className="tbl-wrap"><table><thead><tr><th>When</th><th>User</th><th>Action</th></tr></thead><tbody>{rows.map((a) => <tr key={a.id}><td>{fmtDateTime(a.created_at)}</td><td>{a.user_email}</td><td>{a.action}</td></tr>)}</tbody></table></div>}</Async></div>);
}
