import { useState } from 'react';
import { Link } from 'react-router-dom';
import { del, get, patch } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Pager, PageHead, SearchBox, Select, Stat, fmtDate, isOverdue, useConfirm, useToast, Icon } from '../ui.jsx';
import { TaskForm, ExportMenu, useOwners } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Tasks() {
  useTitle('Tasks'); const { can } = useAuth(); const toast = useToast(); const owners = useOwners(); const [confirm, node] = useConfirm();
  const [f, setF] = useState({ q: '', owner: 'me', status: 'open,in_progress', due: '', priority: '', page: 1 }); const [form, setForm] = useState(null);
  const dq = useDebounced(f.q); const set = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 });
  const q = useFetch(() => get('/tasks', { ...f, q: dq, pageSize: 25 }), [dq, f.owner, f.status, f.due, f.priority, f.page]);
  const sum = q.meta?.summary || {}; const w = can('tasks:write');
  const toggle = async (t) => { try { await patch(`/tasks/${t.id}`, { status: t.status === 'done' ? 'open' : 'done' }); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<>{node}<PageHead title="Tasks & follow-ups" sub="Never let a lead go cold">{can('export:run') && <ExportMenu type="tasks" />}{w && <Button variant="primary" icon="plus" onClick={() => setForm({})}>New task</Button>}</PageHead>
    <div className="grid g3" style={{ marginBottom: 16 }}><Stat k="Overdue" v={sum.overdue || 0} /><Stat k="Due today" v={sum.due_today || 0} /><Stat k="Open tasks" v={sum.open || 0} /></div>
    <div className="card"><div className="toolbar"><SearchBox value={f.q} onChange={(v) => setF({ ...f, q: v, page: 1 })} placeholder="Search tasks…" />
      <Select aria-label="Owner" value={f.owner} onChange={set('owner')} options={[{ value: 'me', label: 'My tasks' }, ...owners.map((o) => ({ value: o.id, label: o.name }))]} placeholder="Everyone" />
      <Select aria-label="Status" value={f.status} onChange={set('status')} options={[{ value: 'open,in_progress', label: 'Open' }, { value: 'done', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }]} placeholder="All statuses" />
      <Select aria-label="Due" value={f.due} onChange={set('due')} options={[{ value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Next 7 days' }, { value: 'none', label: 'No due date' }]} placeholder="Any date" />
      <Select aria-label="Priority" value={f.priority} onChange={set('priority')} options={['High', 'Medium', 'Low']} placeholder="Any priority" /></div>
      <Async q={q} empty={<Empty icon="check" title="No tasks here" action={w && <Button variant="primary" onClick={() => setForm({})}>Create a task</Button>}>Nothing matches these filters.</Empty>}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th style={{ width: 40 }} /><th>Task</th><th>Linked to</th><th>Due</th><th>Priority</th><th className="hide-sm">Owner</th><th /></tr></thead>
        <tbody>{rows.map((t) => (<tr key={t.id}><td>{w && <input type="checkbox" aria-label={`Mark ${t.title} ${t.status === 'done' ? 'open' : 'done'}`} checked={t.status === 'done'} onChange={() => toggle(t)} />}</td>
          <td><div className="cell-main" style={t.status === 'done' ? { textDecoration: 'line-through', opacity: 0.6 } : {}}>{t.title}</div>{t.client_visible ? <Badge tone="info">Shared with client</Badge> : null}</td>
          <td>{t.company_id ? <Link to={`/companies/${t.company_id}`}>{t.company_name}</Link> : t.project_id ? <Link to={`/projects/${t.project_id}`}>{t.project_name}</Link> : <span className="muted">–</span>}</td>
          <td>{t.due_date ? <Badge tone={isOverdue(t.due_date, t.status) ? 'bad' : t.due_date === new Date().toISOString().slice(0, 10) ? 'warn' : ''}>{isOverdue(t.due_date, t.status) ? 'Overdue · ' : ''}{fmtDate(t.due_date)}</Badge> : '–'}</td><td><Badge v={t.priority} /></td><td className="hide-sm">{t.owner_name}</td>
          <td>{w && <span className="row"><Button size="sm" variant="ghost" aria-label="Edit task" onClick={() => setForm(t)}><Icon n="edit" size={15} /></Button><Button size="sm" variant="ghost" aria-label="Delete task" onClick={async () => { if (await confirm({ title: 'Delete task', message: `Delete “${t.title}”?`, danger: true })) { try { await del(`/tasks/${t.id}`); toast('Task deleted'); q.reload(); } catch (e) { toast(e.message, 'bad'); } } }}><Icon n="trash" size={15} /></Button></span>}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={(p) => setF({ ...f, page: p })} /></>)}</Async></div>
    {form && <TaskForm task={form.id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.reload(); }} />}</>);
}
