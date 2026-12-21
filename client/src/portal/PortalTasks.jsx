import { Link } from 'react-router-dom';
import { get, patch } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, PageHead, fmtDate, isOverdue, useToast } from '../ui.jsx';
import { useAuth } from '../auth.jsx';

export default function PortalTasks() {
  useTitle('Tasks'); const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get('/portal/tasks'), []);
  const set = async (t, status) => { try { await patch(`/portal/tasks/${t.id}`, { status }); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<><PageHead title="Tasks" sub="Actions shared with you across projects" />
    <div className="card"><Async q={q} empty={<Empty icon="check" title="No tasks" >Nothing needs your attention.</Empty>}>{(rows) => <div className="tbl-wrap"><table><thead><tr><th>Task</th><th>Project</th><th>Due</th><th>Status</th></tr></thead><tbody>{rows.map((t) => (<tr key={t.id}><td><div className="cell-main">{t.title}</div><div className="cell-sub">{t.description}</div></td><td><Link to={`/projects/${t.project_id}`}>{t.project_name}</Link></td>
      <td><Badge tone={isOverdue(t.due_date, t.status) ? 'bad' : ''}>{fmtDate(t.due_date)}</Badge></td><td>{can('portal:tasks') && t.status !== 'cancelled' ? <select className="select" style={{ width: 130 }} aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => set(t, e.target.value)}><option value="open">open</option><option value="in_progress">in progress</option><option value="done">done</option></select> : <Badge v={t.status} />}</td></tr>))}</tbody></table></div>}</Async></div></>);
}
