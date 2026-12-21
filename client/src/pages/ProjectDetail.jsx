import { downloadFile } from '../api.js';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, del, get, patch, post, put } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, PageHead, Select, Tabs, Textarea, fmtDate, fmtDateTime, isOverdue, useConfirm, useForm, useToast, Icon } from '../ui.jsx';
import { TaskForm, useOwners } from '../components.jsx';
import { useAuth } from '../auth.jsx';

const Vis = ({ v }) => (v ? <Badge tone="info">Shared with client</Badge> : <Badge>Internal</Badge>);

export default function ProjectDetail() {
  const { id } = useParams(); const { can } = useAuth(); const toast = useToast(); const [tab, setTab] = useState('overview'); const [confirm, node] = useConfirm();
  const q = useFetch(() => get(`/projects/${id}`), [id]); useTitle(q.data?.name || 'Project'); const w = can('projects:write');
  const save = async (body, msg = 'Saved') => { try { await patch(`/projects/${id}`, body); toast(msg); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<>{node}<Async q={q}>{(p) => (<><p><Link to={`/clients/${p.org_id}`}>← {p.org_name}</Link></p>
    <PageHead title={p.name} sub={<span className="row"><Badge v={p.status} /><Badge v={p.health} /><span>{fmtDate(p.start_date)} → {fmtDate(p.end_date)}</span></span>}>
      {w && <><Select aria-label="Status" value={p.status} onChange={async (e) => { if (e.target.value === 'closed' && !(await confirm({ title: 'Close project', message: 'Closing keeps full history; the client can still view it read-only.', confirmLabel: 'Close project' }))) return; save({ status: e.target.value }, 'Status updated'); }} options={['planning', 'active', 'on_hold', 'completed', 'closed']} />
        <Select aria-label="Health" value={p.health} onChange={(e) => save({ health: e.target.value }, 'Health updated')} options={['on_track', 'at_risk', 'blocked']} /></>}</PageHead>
    <Tabs value={tab} onChange={setTab} tabs={[['overview', 'Overview'], ['milestones', `Milestones (${p.milestones.length})`], ['updates', `Updates & reports (${p.updates.length})`], ['tasks', 'Tasks'], ['files', `Files (${p.files.length})`], ['access', 'Team & access']]} />
    {tab === 'overview' && <div className="grid g2"><div className="card card-b"><h2>Summary</h2><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{p.summary || <span className="muted">No summary</span>}</p></div><div className="card card-b"><h2>Scope</h2><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{p.scope || <span className="muted">No scope recorded</span>}</p></div></div>}
    {tab === 'milestones' && <Milestones p={p} w={w} reload={q.reload} />}
    {tab === 'updates' && <Updates p={p} w={w} reload={q.reload} />}
    {tab === 'tasks' && <ProjectTasks p={p} />}
    {tab === 'files' && <Files p={p} w={w} reload={q.reload} />}
    {tab === 'access' && <Access p={p} w={w} reload={q.reload} />}</>)}</Async></>);
}

function Milestones({ p, w, reload }) {
  const toast = useToast(); const [form, setForm] = useState(null);
  const blank = { title: '', due_date: '', status: 'pending', client_visible: true, description: '' };
  const f = useForm(blank);
  const submit = f.submit(async (v) => { await post(`/projects/${p.id}/milestones`, v); toast('Milestone added'); setForm(null); f.setV(blank); reload(); });
  return (<div className="card"><div className="card-h"><h2>Milestones</h2>{w && <Button size="sm" variant="primary" icon="plus" onClick={() => setForm(true)}>Add milestone</Button>}</div>
    {p.milestones.length ? <ul className="list">{p.milestones.map((m) => (<li key={m.id}><div><div className="cell-main">{m.title}</div><div className="cell-sub">{m.description}</div></div><span className="row"><Badge tone={isOverdue(m.due_date, m.status) ? 'bad' : ''}>{fmtDate(m.due_date)}</Badge><Vis v={m.client_visible} />
      {w ? <select className="select" style={{ width: 130 }} aria-label="Milestone status" value={m.status} onChange={async (e) => { await patch(`/projects/${p.id}/milestones/${m.id}`, { status: e.target.value }); reload(); }}><option value="pending">pending</option><option value="in_progress">in progress</option><option value="done">done</option></select> : <Badge v={m.status} />}
      {w && <Button size="sm" variant="ghost" aria-label="Delete milestone" onClick={async () => { await del(`/projects/${p.id}/milestones/${m.id}`); reload(); }}><Icon n="trash" size={15} /></Button>}</span></li>))}</ul> : <Empty icon="calendar" title="No milestones" />}
    {form && <Modal title="Add milestone" onClose={() => setForm(null)} footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Add</Button></>}><form className="form-grid" onSubmit={submit}><div className="span"><FormError msg={f.formError} /></div>
      <Field label="Title" span required error={f.errors.title}><Input value={f.v.title} onChange={f.set('title')} /></Field><Field label="Due date"><Input type="date" value={f.v.due_date} onChange={f.set('due_date')} /></Field>
      <label className="check"><input type="checkbox" checked={f.v.client_visible} onChange={f.set('client_visible')} /> Visible to client</label><Field label="Description" span><Textarea value={f.v.description} onChange={f.set('description')} /></Field></form></Modal>}</div>);
}

function Updates({ p, w, reload }) {
  const toast = useToast(); const [form, setForm] = useState(false); const blank = { kind: 'update', title: '', body: '', client_visible: false }; const f = useForm(blank);
  const submit = f.submit(async (v) => { await post(`/projects/${p.id}/updates`, v); toast(v.client_visible ? 'Published to client' : 'Saved (internal)'); setForm(false); f.setV(blank); reload(); });
  return (<div className="card"><div className="card-h"><h2>Updates, findings & reports</h2>{w && <Button size="sm" variant="primary" icon="plus" onClick={() => setForm(true)}>New</Button>}</div>
    {p.updates.length ? <ul className="list">{p.updates.map((u) => (<li key={u.id} style={{ alignItems: 'flex-start' }}><div><div className="row"><b>{u.title}</b><Badge tone="brand">{u.kind}</Badge></div><div style={{ whiteSpace: 'pre-wrap' }}>{u.body}</div><div className="cell-sub">{u.author_name} · {fmtDateTime(u.created_at)}</div></div>
      <span className="row"><Vis v={u.client_visible} />{w && <Button size="sm" onClick={async () => { await patch(`/projects/${p.id}/updates/${u.id}`, { client_visible: !u.client_visible }); toast(u.client_visible ? 'Hidden from client' : 'Shared with client'); reload(); }}>{u.client_visible ? 'Unshare' : 'Share'}</Button>}
        {w && <Button size="sm" variant="ghost" aria-label="Delete" onClick={async () => { await del(`/projects/${p.id}/updates/${u.id}`); reload(); }}><Icon n="trash" size={15} /></Button>}</span></li>))}</ul> : <Empty icon="file" title="No updates yet">Updates are internal until you explicitly share them with the client.</Empty>}
    {form && <Modal title="New update" onClose={() => setForm(false)} footer={<><Button onClick={() => setForm(false)}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
      <Field label="Type"><Select value={f.v.kind} onChange={f.set('kind')} options={['update', 'finding', 'report']} /></Field><Field label="Title" required error={f.errors.title}><Input value={f.v.title} onChange={f.set('title')} /></Field>
      <Field label="Details" error={f.errors.body}><Textarea value={f.v.body} onChange={f.set('body')} style={{ minHeight: 140 }} /></Field><label className="check"><input type="checkbox" checked={f.v.client_visible} onChange={f.set('client_visible')} /> Share with client now</label></form></Modal>}</div>);
}

function ProjectTasks({ p }) {
  const q = useFetch(() => get('/tasks', { project: p.id, pageSize: 100, status: 'open,in_progress,done' }), [p.id]); const [form, setForm] = useState(null); const { can } = useAuth();
  return (<div className="card"><div className="card-h"><h2>Tasks</h2>{can('tasks:write') && <Button size="sm" variant="primary" icon="plus" onClick={() => setForm({})}>New task</Button>}</div>
    <Async q={q} empty={<Empty icon="check" title="No tasks" />}>{(rows) => <ul className="list">{rows.map((t) => <li key={t.id}><div><div className="cell-main">{t.title}</div><div className="cell-sub">{t.owner_name} · due {fmtDate(t.due_date)}</div></div><span className="row"><Vis v={t.client_visible} /><Badge v={t.status} />{can('tasks:write') && <Button size="sm" variant="ghost" onClick={() => setForm(t)}>Edit</Button>}</span></li>)}</ul>}</Async>
    {form && <TaskForm task={form.id ? form : null} defaults={{ project_id: p.id, client_visible: true }} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.reload(); }} />}</div>);
}

function Files({ p, w, reload }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [url, setUrl] = useState(''); const [shared, setShared] = useState(false);
  const send = async (fd) => { fd.append('client_visible', shared ? 'true' : 'false'); setBusy(true); try { await api(`/projects/${p.id}/files`, { method: 'POST', form: fd }); toast('Saved'); reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  return (<div className="card"><div className="card-h"><h2>Files & links</h2></div>
    {w && <div className="toolbar"><input type="file" aria-label="Upload file" disabled={busy} onChange={(e) => { if (e.target.files[0]) { const fd = new FormData(); fd.append('file', e.target.files[0]); send(fd); e.target.value = ''; } }} />
      <input className="input" style={{ flex: 1 }} placeholder="…or paste a link" aria-label="Link URL" value={url} onChange={(e) => setUrl(e.target.value)} /><Button disabled={!url} onClick={() => { const fd = new FormData(); fd.append('url', url); send(fd).then(() => setUrl('')); }}>Add link</Button>
      <label className="check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with client</label></div>}
    {p.files.length ? <ul className="list">{p.files.map((f) => (<li key={f.id}><span>{f.kind === 'file' ? <a href="#download" onClick={(e) => { e.preventDefault(); downloadFile(f.id, f.name); }}>{f.name}</a> : <a href={f.url} target="_blank" rel="noopener noreferrer nofollow">{f.name}</a>}</span><span className="row"><Vis v={f.client_visible} />
      {w && <Button size="sm" onClick={async () => { await patch(`/projects/${p.id}/files/${f.id}`, { client_visible: !f.client_visible }); reload(); }}>{f.client_visible ? 'Unshare' : 'Share'}</Button>}{w && <Button size="sm" variant="ghost" aria-label="Delete file" onClick={async () => { await del(`/projects/${p.id}/files/${f.id}`); reload(); }}><Icon n="trash" size={15} /></Button>}</span></li>))}</ul> : <Empty icon="file" title="No files" />}</div>);
}

function Access({ p, w, reload }) {
  const owners = useOwners(); const toast = useToast(); const [team, setTeam] = useState(p.team.map((t) => t.id)); const [cl, setCl] = useState(p.clientAccess.map((c) => c.id));
  const admins = p.orgUsers.filter((u) => u.role === 'client_admin').map((u) => u.id);
  return (<div className="grid g2"><div className="card"><div className="card-h"><h2>Eiko delivery team</h2>{w && <Button size="sm" variant="primary" onClick={async () => { await put(`/projects/${p.id}/team`, { user_ids: team }); toast('Team saved'); reload(); }}>Save</Button>}</div>
    <div className="card-b grid">{owners.map((u) => <label key={u.id} className="check"><input type="checkbox" disabled={!w} checked={team.includes(u.id)} onChange={(e) => setTeam(e.target.checked ? [...team, u.id] : team.filter((x) => x !== u.id))} />{u.name} <span className="muted">({u.role})</span></label>)}</div></div>
    <div className="card"><div className="card-h"><h2>Client access</h2>{w && <Button size="sm" variant="primary" onClick={async () => { await put(`/projects/${p.id}/client-access`, { user_ids: cl }); toast('Access saved'); reload(); }}>Save</Button>}</div>
      <div className="card-b grid"><p className="muted">Client Admins always see all projects of their organization. Members and viewers only see projects selected here.</p>{p.orgUsers.length ? p.orgUsers.map((u) => <label key={u.id} className="check"><input type="checkbox" disabled={!w || admins.includes(u.id)} checked={admins.includes(u.id) || cl.includes(u.id)} onChange={(e) => setCl(e.target.checked ? [...cl, u.id] : cl.filter((x) => x !== u.id))} />{u.name} <span className="muted">({u.role.replace('client_', '')})</span></label>) : <p className="muted">No portal users yet.</p>}</div></div></div>);
}
