import { Link } from 'react-router-dom';
import { get } from '../../api.js';
import { useFetch, useTitle } from '../../hooks.js';
import { Async, Badge, BarList, Button, Empty, PageHead, Stat, fmtDateTime, Score } from '../../ui.jsx';
import { useAuth } from '../../auth.jsx';
import { LeadsNav, ProviderNotice, QualBadge, VerifyBadge, useLeadStatus } from './common.jsx';

const ST = { completed: 'ok', running: 'info', queued: 'info', failed: 'bad', cancelled: '', interrupted: 'warn' };

export default function LeadsDashboard() {
  useTitle('Lead Intelligence'); const { can } = useAuth();
  const q = useFetch(() => get('/leads/dashboard'), []); const st = useLeadStatus();
  return (<><PageHead title="Lead Intelligence" sub="Evidence-backed prospects for Eiko Media's services">{can('leads:research') && <Link to="/leads/discover"><Button variant="primary" icon="search">New discovery</Button></Link>}</PageHead>
    <LeadsNav here="" /><ProviderNotice status={st.data} />
    <Async q={q}>{(d) => (<>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat k="Leads researched" v={d.totals.total || 0} s={`${d.totals.in_crm || 0} added to CRM`} />
        <Stat k="Average score" v={d.totals.avg_score ?? '–'} s="out of 100" />
        <Stat k="Verified contacts" v={d.totals.verified || 0} s="provider-verified direct contacts" />
        <Stat k="Needs attention" v={(d.totals.flagged || 0) + (d.totals.stale || 0)} s={`${d.totals.flagged || 0} flagged · ${d.totals.stale || 0} stale (90d+)`} />
      </div>
      <div className="grid g-main">
        <div className="card"><div className="card-h"><h3>Top leads</h3><Link to="/leads/results">View all</Link></div>
          {d.top.length ? <div className="tbl-wrap"><table><thead><tr><th>Company</th><th>Score</th><th>Status</th><th className="hide-sm">Contact</th></tr></thead><tbody>{d.top.map((l) => (<tr key={l.id}><td><Link to={`/leads/${l.id}`} className="cell-main">{l.company_name}</Link><div className="muted small">{l.domain}</div></td><td><Score v={l.score} /></td><td><QualBadge q={l.qualification} /></td><td className="hide-sm"><VerifyBadge v={l.contact_verification} /></td></tr>))}</tbody></table></div>
            : <Empty icon="search" title="No leads yet" action={can('leads:research') && <Link to="/leads/discover"><Button variant="primary">Find your first leads</Button></Link>}>Run a discovery search or research a company by its domain. Nothing is shown until it has been researched from real sources.</Empty>}</div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card"><div className="card-h"><h3>Qualification</h3></div><div className="card-b"><BarList data={d.byQualification} labelKey="k" /></div></div>
          <div className="card"><div className="card-h"><h3>Recommended services</h3></div><div className="card-b">{d.services.length ? <BarList data={d.services} labelKey="k" /> : <span className="muted">No findings yet.</span>}</div></div>
        </div>
      </div>
      <div className="grid g2 mt">
        <div className="card"><div className="card-h"><h3>Recent searches</h3><Link to="/leads/discover">Open workspace</Link></div>
          {d.searches.length ? <ul className="list stack">{d.searches.map((s) => (<li key={s.id} className="row spread"><div><Link to={`/leads/discover?search=${s.id}`} className="cell-main">{s.name}</Link><div className="muted small">{fmtDateTime(s.created_at)} · {s.progress?.researched ?? 0} researched</div></div><Badge tone={ST[s.status]}>{s.status}</Badge></li>))}</ul> : <div className="card-b muted">No searches yet.</div>}</div>
        <div className="card"><div className="card-h"><h3>Provider usage this month</h3></div><div className="card-b">
          <div className="row spread"><span>{d.usage.total} of {d.usage.budget} calls</span><b>{d.usage.remaining} left</b></div>
          <div className="bar" style={{ margin: '8px 0 12px' }}><i style={{ width: `${Math.min(100, (d.usage.total / Math.max(1, d.usage.budget)) * 100)}%` }} /></div>
          {d.usage.providers.length ? d.usage.providers.map((p) => <div className="row spread small" key={p.provider}><span>{p.provider}</span><span className="muted">{p.calls} calls{p.failed ? ` · ${p.failed} failed` : ''}</span></div>) : <span className="muted small">No provider calls yet.</span>}</div></div>
      </div></>)}</Async></>);
}
