import { useState } from 'react';
import { get } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, Input, Pager, PageHead, SearchBox, Select, fmtDateTime } from '../ui.jsx';
import { ExportMenu } from '../components.jsx';

const GROUPS = ['auth', 'user', 'company', 'contact', 'client', 'project', 'share', 'export', 'import', 'portal', 'task', 'file', 'settings'];
export default function AuditLog() {
  useTitle('Audit log'); const [qs, setQs] = useState(''); const [action, setAction] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(qs);
  const q = useFetch(() => get('/settings/audit', { q: dq, action, from, to, page, pageSize: 50 }), [dq, action, from, to, page]);
  const tone = (a) => (a.includes('failed') || a.includes('locked') || a.includes('deactivated') ? 'bad' : a.startsWith('export') || a.includes('role') || a.includes('share') ? 'warn' : '');
  return (<><PageHead title="Audit log" sub="Security-relevant events: sign-ins, role changes, sharing, exports and record edits"><ExportMenu type="audit" /></PageHead>
    <div className="card"><div className="toolbar"><SearchBox value={qs} onChange={(v) => { setQs(v); setPage(1); }} placeholder="Search user, action or details" />
      <Select aria-label="Category" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} options={GROUPS} placeholder="All events" />
      <Input type="date" aria-label="From" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} style={{ width: 'auto' }} /><Input type="date" aria-label="To" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} style={{ width: 'auto' }} /></div>
      <Async q={q} empty={<Empty icon="shield" title="No matching events" />}>{(rows) => (<><div className="tbl-wrap"><table><thead><tr><th>Time</th><th>User</th><th>Event</th><th>Target</th><th>Details</th><th className="hide-sm">IP</th></tr></thead><tbody>{rows.map((a) => (<tr key={a.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.created_at)}</td><td>{a.user_email || '–'}</td><td><Badge tone={tone(a.action)}>{a.action}</Badge></td><td>{a.entity_type ? `${a.entity_type}${a.entity_id ? ' #' + a.entity_id : ''}` : '–'}</td>
        <td className="cell-sub" style={{ maxWidth: 360, wordBreak: 'break-word' }}>{a.details ? JSON.stringify(a.details).slice(0, 220) : ''}</td><td className="hide-sm cell-sub">{a.ip}</td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={setPage} /></>)}</Async></div></>);
}
