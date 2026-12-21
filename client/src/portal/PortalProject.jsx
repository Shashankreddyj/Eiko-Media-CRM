import { downloadFile } from '../api.js';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, patch, post } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, PageHead, Tabs, Textarea, fmtDate, fmtDateTime, isOverdue, useForm, useToast } from '../ui.jsx';
import { useAuth } from '../auth.jsx';

export default function PortalProject() {
  const { id } = useParams(); const { can } = useAuth(); const toast = useToast(); const [tab, setTab] = useState('overview'); const [add, setAdd] = useState(false);
  const q = useFetch(() => get(`/portal/projects/${id}`), [id]); useTitle(q.data?.name || 'Project');
  const setStatus = async (t, status) => { try { await patch(`/portal/tasks/${t.id}`, { status }); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<Async q={q}>{(p) => (<><p><Link to="/projects">← Projects</Link></p>
    <PageHead title={p.name} sub={<span className="row"><Badge v={p.status} /><Badge v={p.health} /><span>{fmtDate(p.start_date)} → {fmtDate(p.end_date)}</span></span>} />
    <Tabs value={tab} onChange={setTab} tabs={[['overview', 'Overview'], ['milestones', `Milestones (${p.milestones.length})`], ['tasks', `Tasks (${p.tasks.length})`], ['updates', `Updates (${p.updates.length})`], ['files', `Files (${p.files.length})`]]} />
    {tab === 'overview' && <div className="grid g2"><div className="card card-b"><h2>Summary</h2><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{p.summary || '–'}</p></div><div className="card card-b"><h2>Scope</h2><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{p.scope || '–'}</p>{p.team.length > 0 && <><h3 className="mt">Your Eiko team</h3><p>{p.team.map((t) => t.name).join(', ')}</p></>}</div></div>}
    {tab === 'milestones' && <div className="card">{p.milestones.length ? <ul className="list">{p.milestones.map((m) => <li key={m.id}><div><div className="cell-main">{m.title}</div><div className="cell-sub">{m.description}</div></div><span className="row"><Badge tone={isOverdue(m.due_date, m.status) ? 'bad' : ''}>{fmtDate(m.due_date)}</Badge><Badge v={m.status} /></span></li>)}</ul> : <Empty icon="calendar" title="No milestones shared yet" />}</div>}
    {tab === 'tasks' && <div className="card"><div className="card-h"><h2>Tasks</h2>{can('portal:edit') && p.status !== 'closed' && <Button size="sm" variant="primary" icon="plus" onClick={() => setAdd(true)}>Request task</Button>}</div>
      {p.tasks.length ? <ul className="list">{p.tasks.map((t) => <li key={t.id}><div><div className="cell-main" style={t.status === 'done' ? { textDecoration: 'line-through' } : {}}>{t.title}</div><div className="cell-sub">{t.description}{t.owner_name ? ` · ${t.owner_name}` : ''}</div></div>
        <span className="row"><Badge tone={isOverdue(t.due_date, t.status) ? 'bad' : ''}>{fmtDate(t.due_date)}</Badge>{can('portal:tasks') ? <select className="select" style={{ width: 130 }} aria-label={`Status of ${t.title}`} value={t.status === 'cancelled' ? 'open' : t.status} disabled={t.status === 'cancelled'} onChange={(e) => setStatus(t, e.target.value)}><option value="open">open</option><option value="in_progress">in progress</option><option value="done">done</option></select> : <Badge v={t.status} />}</span></li>)}</ul> : <Empty icon="check" title="No tasks shared" />}</div>}
    {tab === 'updates' && <div className="grid">{p.updates.length ? p.updates.map((u) => <div className="card card-b" key={u.id}><div className="row spread"><h2>{u.title}</h2><Badge tone="brand">{u.kind}</Badge></div><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{u.body}</p><p className="cell-sub mt">{u.author_name} · {fmtDateTime(u.created_at)}</p></div>) : <div className="card"><Empty icon="file" title="No updates yet" /></div>}</div>}
    {tab === 'files' && <div className="card">{p.files.length ? <ul className="list">{p.files.map((f) => <li key={f.id}><span>{f.kind === 'file' ? <a href="#download" onClick={(e) => { e.preventDefault(); downloadFile(f.id, f.name); }}>{f.name}</a> : <a href={f.url} target="_blank" rel="noopener noreferrer nofollow">{f.name}</a>}</span><span className="cell-sub">{fmtDate(f.created_at)}</span></li>)}</ul> : <Empty icon="file" title="No files shared" />}</div>}
    {add && <TaskRequest project={p} onClose={() => setAdd(false)} onDone={() => { setAdd(false); q.reload(); }} />}</>)}</Async>);
}
function TaskRequest({ project, onClose, onDone }) {
  const toast = useToast(); const f = useForm({ title: '', description: '', due_date: '' });
  const submit = f.submit(async (v) => { await post('/portal/tasks', { ...v, project_id: project.id }); toast('Task added'); onDone(); });
  return (<Modal title="Request a task" size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Add task</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="What do you need?" required error={f.errors.title}><Input value={f.v.title} onChange={f.set('title')} /></Field><Field label="Needed by" error={f.errors.due_date}><Input type="date" value={f.v.due_date} onChange={f.set('due_date')} /></Field><Field label="Details" error={f.errors.description}><Textarea value={f.v.description} onChange={f.set('description')} /></Field></form></Modal>);
}
