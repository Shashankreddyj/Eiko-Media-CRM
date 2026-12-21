import { Link } from 'react-router-dom';
import { get } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Empty, Funnel, LineChart, PageHead, Stat, fmtDate, isOverdue, money, Score } from '../ui.jsx';
import { STAGES } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Dashboard() {
  useTitle('Dashboard'); const { user } = useAuth();
  const q = useFetch(() => get('/dashboard'), []);
  return (<><PageHead title={`Hello, ${user.name.split(' ')[0]}`} sub="Here is what needs your attention today" />
    <Async q={q}>{(d) => (<div className="grid">
      <div className="grid g4">
        <Stat k="Active leads" v={Object.entries(d.byStage).filter(([s]) => !['Won', 'Lost'].includes(s)).reduce((a, [, n]) => a + n, 0)} s={`${d.totalLeads} total records`} />
        <Stat k="Follow-ups due" v={d.tasks.today + d.tasks.overdue} s={`${d.tasks.overdue} overdue · ${d.tasks.today} today`} />
        <Stat k="Pipeline value" v={money(d.pipelineValue)} s={`${money(d.wonValue)} won`} />
        <Stat k="Active clients" v={d.activeClients} s={`${d.alerts.length} project alert${d.alerts.length === 1 ? '' : 's'}`} />
      </div>
      <div className="grid g-main">
        <div className="card"><div className="card-h"><h2>Leads by stage</h2><Link to="/pipeline">Open pipeline</Link></div><div className="card-b"><Funnel stages={STAGES} data={d.byStage} /></div></div>
        <div className="card"><div className="card-h"><h2>Follow-ups due</h2><Link to="/tasks">All tasks</Link></div>
          {d.followups.length ? <ul className="list">{d.followups.map((t) => <li key={t.id}><div><div className="cell-main">{t.title}</div><div className="cell-sub">{t.company_id ? <Link to={`/companies/${t.company_id}`}>{t.company_name}</Link> : 'No company'}</div></div>
            <Badge tone={isOverdue(t.due_date, 'open') ? 'bad' : 'warn'}>{fmtDate(t.due_date)}</Badge></li>)}</ul> : <Empty icon="check" title="All caught up">No follow-ups are due.</Empty>}</div>
      </div>
      <div className="grid g3">
        <div className="card"><div className="card-h"><h2>High-priority leads</h2></div>
          {d.highPriority.length ? <ul className="list">{d.highPriority.map((c) => <li key={c.id}><Link to={`/companies/${c.id}`} className="cell-main">{c.name}</Link><span className="row"><Badge v={c.stage} /><Score v={c.qualification_score} /></span></li>)}</ul> : <Empty title="None">No high-priority leads.</Empty>}</div>
        <div className="card"><div className="card-h"><h2>Recent replies</h2></div>
          {d.replies.length ? <ul className="list">{d.replies.map((r) => <li key={r.id}><div><Link to={`/companies/${r.company_id}`} className="cell-main">{r.company_name}</Link><div className="cell-sub">{r.subject || r.type}</div></div><span className="cell-sub">{fmtDate(r.occurred_at)}</span></li>)}</ul> : <Empty title="No replies yet">Inbound responses from the last 14 days appear here.</Empty>}</div>
        <div className="card"><div className="card-h"><h2>Project alerts</h2><Link to="/projects">Projects</Link></div>
          {d.alerts.length ? <ul className="list">{d.alerts.map((p) => <li key={p.id}><div><Link to={`/projects/${p.id}`} className="cell-main">{p.name}</Link><div className="cell-sub">{p.org_name}</div></div><Badge v={p.health} /></li>)}</ul> : <Empty icon="check" title="No alerts">All projects are on track.</Empty>}</div>
      </div>
      {d.trend.length > 0 && <div className="card"><div className="card-h"><h2>Outreach trend (8 weeks)</h2><span className="row muted"><Badge tone="brand">Outbound</Badge><Badge tone="ok">Replies</Badge></span></div>
        <div className="card-b"><LineChart labels={d.trend.map((t) => fmtDate(t.start).replace(/ \d{4}$/, ''))} series={[{ name: 'Outbound', values: d.trend.map((t) => t.outbound || 0) }, { name: 'Replies', values: d.trend.map((t) => t.inbound || 0) }]} /></div></div>}
    </div>)}</Async></>);
}
