import { Link } from 'react-router-dom';
import { get } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, PageHead, Stat, fmtDate } from '../ui.jsx';
import { useAuth } from '../auth.jsx';

export default function PortalDashboard() {
  useTitle('Overview'); const { user } = useAuth(); const q = useFetch(() => get('/portal/dashboard'), []);
  return (<><PageHead title={`Welcome, ${user.name.split(' ')[0]}`} sub="Your projects, tasks and updates from Eiko Media" />
    <Async q={q}>{(d) => (<div className="grid">
      <div className="grid g4"><Stat k="Active projects" v={d.projects.length} /><Stat k="Open tasks" v={d.tasks.total} s={d.tasks.overdue ? `${d.tasks.overdue} overdue` : 'None overdue'} /><Stat k="Upcoming milestones" v={d.milestones.length} /><Stat k="Shared records" v={d.sharedRecords} /></div>
      <div className="grid g-main">
        <div className="card"><div className="card-h"><h2>Projects</h2><Link to="/projects">All projects</Link></div>
          {d.projects.length ? <ul className="list">{d.projects.map((p) => (<li key={p.id}><div style={{ flex: 1, minWidth: 0 }}><Link to={`/projects/${p.id}`} className="cell-main">{p.name}</Link>
            <div className="progress" style={{ marginTop: 6 }} role="progressbar" aria-label="Milestones complete" aria-valuenow={p.ms_done} aria-valuemax={p.ms_total}><i style={{ width: `${p.ms_total ? (p.ms_done / p.ms_total) * 100 : 0}%` }} /></div></div><span className="row"><Badge v={p.health} /><span className="cell-sub">{p.ms_done}/{p.ms_total}</span></span></li>))}</ul> : <Empty icon="folder" title="No active projects">Projects shared with you will appear here.</Empty>}</div>
        <div className="card"><div className="card-h"><h2>Upcoming milestones</h2></div>
          {d.milestones.length ? <ul className="list">{d.milestones.map((m) => <li key={m.id}><div><div className="cell-main">{m.title}</div><div className="cell-sub">{m.project_name}</div></div><Badge>{fmtDate(m.due_date)}</Badge></li>)}</ul> : <Empty icon="calendar" title="Nothing upcoming" />}</div></div>
      <div className="card"><div className="card-h"><h2>Latest updates</h2></div>
        {d.updates.length ? <ul className="list">{d.updates.map((u) => <li key={u.id}><div><Link to={`/projects/${u.project_id}`} className="cell-main">{u.title}</Link><div className="cell-sub">{u.project_name} · {fmtDate(u.created_at)}</div></div><Badge tone="brand">{u.kind}</Badge></li>)}</ul> : <Empty icon="file" title="No updates yet" />}</div></div>)}</Async></>);
}
