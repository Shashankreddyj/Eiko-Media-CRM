import { Link, useNavigate } from 'react-router-dom';
import { get } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, PageHead, fmtDate } from '../ui.jsx';

export default function PortalProjects() {
  useTitle('Projects'); const nav = useNavigate(); const q = useFetch(() => get('/portal/projects'), []);
  return (<><PageHead title="Projects" sub="Everything we are working on together" />
    <Async q={q} empty={<div className="card"><Empty icon="folder" title="No projects yet">Ask your Eiko contact to give you access to a project.</Empty></div>}>{(rows) => (
      <div className="grid g2">{rows.map((p) => (<div key={p.id} className="card card-b row-link" onClick={() => nav(`/projects/${p.id}`)}><div className="row spread"><Link to={`/projects/${p.id}`} className="cell-main" style={{ fontSize: 16 }} onClick={(e) => e.stopPropagation()}>{p.name}</Link><Badge v={p.status} /></div>
        <p className="muted mt">{p.summary}</p><div className="progress mt" role="progressbar" aria-label="Milestones complete" aria-valuenow={p.ms_done} aria-valuemax={p.ms_total}><i style={{ width: `${p.ms_total ? (p.ms_done / p.ms_total) * 100 : 0}%` }} /></div>
        <div className="row spread mt cell-sub"><span>{p.ms_done}/{p.ms_total} milestones · {p.open_tasks} open tasks</span><span className="row"><Badge v={p.health} />{p.end_date && <span>Due {fmtDate(p.end_date)}</span>}</span></div></div>))}</div>)}</Async></>);
}
