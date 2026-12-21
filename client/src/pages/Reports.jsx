import { useState } from 'react';
import { get } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, BarList, Empty, Field, Input, PageHead, Badge, money } from '../ui.jsx';
import { ExportMenu } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Reports() {
  useTitle('Reports'); const { can } = useAuth();
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const s = useFetch(() => get('/reports/summary'), []); const a = useFetch(() => get('/reports/activity', { from, to }), [from, to]);
  const exports = [['companies', 'Company directory', 'companies:read'], ['contacts', 'Contacts', 'contacts:read'], ['pipeline', 'Pipeline', 'companies:read'], ['activities', 'Activity log', 'companies:read'], ['tasks', 'Tasks', 'tasks:read'], ['projects', 'Client & project status', 'projects:read'], ['audit', 'Audit log', 'audit:read']].filter(([, , p]) => can(p));
  return (<><PageHead title="Reports & export" sub="Exports include only the data your role is allowed to see, and every export is logged" />
    <div className="card" style={{ marginBottom: 16 }}><div className="card-h"><h2>Exports</h2></div><div className="card-b grid g3">{can('export:run') ? exports.map(([k, l]) => <div key={k} className="row spread"><b>{l}</b><ExportMenu type={k} query={k === 'activities' ? { from, to } : {}} /></div>) : <p className="muted">Your role cannot export data.</p>}</div></div>
    <Async q={s}>{(d) => (<div className="grid">
      <div className="grid g2"><div className="card"><div className="card-h"><h2>Pipeline by stage</h2></div><div className="card-b"><BarList data={d.byStage} labelKey="stage" /></div></div>
        <div className="card"><div className="card-h"><h2>Lead sources</h2></div><div className="card-b"><BarList data={d.bySource} labelKey="source" /></div></div></div>
      <div className="grid g2"><div className="card"><div className="card-h"><h2>Top industries</h2></div><div className="card-b"><BarList data={d.byIndustry} labelKey="industry" /></div></div>
        <div className="card"><div className="card-h"><h2>By owner</h2></div><div className="tbl-wrap"><table><thead><tr><th>Owner</th><th className="num">Leads</th><th className="num">Won</th><th className="num">Value</th></tr></thead><tbody>{d.byOwner.map((o) => <tr key={o.owner}><td>{o.owner}</td><td className="num">{o.n}</td><td className="num">{o.won}</td><td className="num">{money(o.value)}</td></tr>)}</tbody></table></div></div></div>
      <div className="card"><div className="card-h"><h2>Client project status</h2></div>{d.projects.length ? <div className="card-b row">{d.projects.map((p, i) => <Badge key={i} tone={p.health === 'on_track' ? 'ok' : p.health === 'at_risk' ? 'warn' : 'bad'}>{p.n} {p.status.replace('_', ' ')} · {p.health.replace('_', ' ')}</Badge>)}</div> : <Empty title="No projects" />}</div></div>)}</Async>
    <div className="card" style={{ marginTop: 16 }}><div className="card-h"><h2>Outreach activity</h2><div className="row"><Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div></div>
      <Async q={a} empty={<Empty title="No outreach in this period" />}>{(rows) => <div className="tbl-wrap"><table><thead><tr><th>Owner</th><th>Channel</th><th className="num">Touches</th><th className="num">Replies</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td>{r.owner}</td><td>{r.type}</td><td className="num">{r.n}</td><td className="num">{r.replies || 0}</td></tr>)}</tbody></table></div>}</Async></div></>);
}
