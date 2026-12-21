import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, Pager, PageHead, SearchBox, Select, fmtDate } from '../ui.jsx';
import { ExportMenu } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Projects() {
  useTitle('Projects'); const nav = useNavigate(); const { can } = useAuth();
  const [qs, setQs] = useState(''); const [status, setStatus] = useState(''); const [health, setHealth] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(qs);
  const q = useFetch(() => get('/projects', { q: dq, status, health, page, pageSize: 25 }), [dq, status, health, page]);
  return (<><PageHead title="Projects & deliverables" sub="Create projects from a client account">{can('export:run') && <ExportMenu type="projects" />}</PageHead>
    <div className="card"><div className="toolbar"><SearchBox value={qs} onChange={(v) => { setQs(v); setPage(1); }} placeholder="Search projects" />
      <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={['planning', 'active', 'on_hold', 'completed', 'closed']} placeholder="Any status" />
      <Select aria-label="Health" value={health} onChange={(e) => { setHealth(e.target.value); setPage(1); }} options={['on_track', 'at_risk', 'blocked']} placeholder="Any health" /></div>
      <Async q={q} empty={<Empty icon="folder" title="No projects">Open a client account to create its first project.</Empty>}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th>Project</th><th>Client</th><th>Status</th><th>Health</th><th>Milestones</th><th>Open tasks</th><th>Due</th></tr></thead>
        <tbody>{rows.map((p) => (<tr key={p.id} className="row-link" onClick={() => nav(`/projects/${p.id}`)}><td><Link to={`/projects/${p.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{p.name}</Link></td><td>{p.org_name}</td><td><Badge v={p.status} /></td><td><Badge v={p.health} /></td>
          <td style={{ minWidth: 120 }}><div className="progress" role="progressbar" aria-valuenow={p.milestones_done} aria-valuemax={p.milestones_total}><i style={{ width: `${p.milestones_total ? (p.milestones_done / p.milestones_total) * 100 : 0}%` }} /></div><span className="cell-sub">{p.milestones_done}/{p.milestones_total}</span></td><td>{p.open_tasks}</td><td>{fmtDate(p.end_date)}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div></>);
}
