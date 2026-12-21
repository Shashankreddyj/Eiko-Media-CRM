import { Link } from 'react-router-dom';
import { get } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, PageHead, fmtDate } from '../ui.jsx';

export default function PortalReports() {
  useTitle('Reports'); const q = useFetch(() => get('/portal/reports'), []);
  return (<><PageHead title="Reports & findings" sub="Deliverables shared by the Eiko team" />
    <Async q={q} empty={<div className="card"><Empty icon="chart" title="No reports yet">Reports and findings appear here as soon as they are shared with you.</Empty></div>}>{(rows) => (
      <div className="grid">{rows.map((r) => <div className="card card-b" key={r.id}><div className="row spread"><h2>{r.title}</h2><Badge tone="brand">{r.kind}</Badge></div><p className="cell-sub">{r.project_name && <Link to={`/projects/${r.project_id}`}>{r.project_name}</Link>} · {fmtDate(r.created_at)}</p><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{r.body}</p></div>)}</div>)}</Async></>);
}
