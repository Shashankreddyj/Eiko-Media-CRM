import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { download, get, post } from '../../api.js';
import { useDebounced, useFetch, useTitle } from '../../hooks.js';
import { Async, Badge, Button, Empty, PageHead, Pager, SearchBox, Select, Score, useConfirm, useToast } from '../../ui.jsx';
import { useOwners } from '../../components.jsx';
import { useAuth } from '../../auth.jsx';
import { CRM_TONE, Freshness, LeadsNav, ProviderNotice, QualBadge, VerifyBadge, useLeadStatus } from './common.jsx';

export default function LeadList() {
  useTitle('Lead results'); const { can } = useAuth(); const toast = useToast(); const owners = useOwners(); const [confirm, node] = useConfirm(); const st = useLeadStatus();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ q: '', qualification: '', crm_status: '', verification: '', minScore: '', service: '', assigned: '', inCrm: '', flagged: '', search_id: sp.get('search_id') || '', sort: 'score', dir: 'desc', page: 1 });
  const [sel, setSel] = useState([]); const [busy, setBusy] = useState('');
  const dq = useDebounced(f.q); const set = (k) => (e) => { setF({ ...f, [k]: e.target.value, page: 1 }); setSel([]); };
  const params = { ...f, q: dq, pageSize: 25 };
  const q = useFetch(() => get('/leads', params), [dq, f.qualification, f.crm_status, f.verification, f.minScore, f.service, f.assigned, f.inCrm, f.flagged, f.search_id, f.sort, f.dir, f.page]);
  const rows = q.data || []; const w = can('leads:write');
  const sortBy = (k) => setF({ ...f, sort: k, dir: f.sort === k && f.dir === 'desc' ? 'asc' : 'desc', page: 1 });
  const th = (k, label, cls) => <th className={cls}><button className="linkbtn" style={{ font: 'inherit', fontWeight: 600 }} onClick={() => sortBy(k)} aria-label={`Sort by ${label}`}>{label}{f.sort === k ? (f.dir === 'desc' ? ' ↓' : ' ↑') : ''}</button></th>;
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const bulk = async (action, value, msg) => {
    if (action === 'delete' && !(await confirm({ title: 'Delete leads', message: `Delete ${sel.length} lead(s) and their research? CRM companies already created are kept.`, danger: true }))) return;
    setBusy(action); try { const r = await post('/leads/bulk', { ids: sel, action, value }); toast(`${msg}: ${r.data.done} done${r.data.failed.length ? `, ${r.data.failed.length} failed (${r.data.failed[0].reason})` : ''}`, r.data.failed.length ? 'warn' : undefined); setSel([]); q.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const exp = async (format, ids) => { setBusy(format); try { await download('/leads/export', { ...params, page: undefined, pageSize: undefined, format, ids: ids?.join(',') }, `eiko-leads.${format}`); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };
  const quals = st.data?.qualifications || [];

  return (<>{node}<PageHead title="Lead results" sub="Every lead is researched and sourced – review, approve and move the best into the CRM">
    {can('leads:export') && <span className="row"><Button icon="download" loading={busy === 'csv'} onClick={() => exp('csv')}>CSV</Button><Button icon="download" loading={busy === 'xlsx'} onClick={() => exp('xlsx')}>XLSX</Button></span>}
    {can('leads:research') && <Link to="/leads/discover"><Button variant="primary" icon="plus">Find leads</Button></Link>}</PageHead>
    <LeadsNav here="results" /><ProviderNotice status={st.data} />
    <div className="card"><div className="toolbar"><SearchBox value={f.q} onChange={(v) => { setF({ ...f, q: v, page: 1 }); }} placeholder="Search company, domain, industry, contact…" />
      <Select aria-label="Qualification" value={f.qualification} onChange={set('qualification')} options={quals} placeholder="All qualifications" />
      <Select aria-label="CRM status" value={f.crm_status} onChange={set('crm_status')} options={st.data?.crmStatuses || []} placeholder="Any CRM status" />
      <Select aria-label="Contact verification" value={f.verification} onChange={set('verification')} options={['Verified', 'Unverified', 'Not Found']} placeholder="Any verification" />
      <Select aria-label="Service" value={f.service} onChange={set('service')} options={st.data?.services || []} placeholder="Any service" />
      <Select aria-label="Minimum score" value={f.minScore} onChange={set('minScore')} options={[{ value: 75, label: '75+ High priority' }, { value: 55, label: '55+' }, { value: 35, label: '35+' }]} placeholder="Any score" />
      <Select aria-label="Assigned" value={f.assigned} onChange={set('assigned')} options={[{ value: 'me', label: 'Assigned to me' }, { value: 'none', label: 'Unassigned' }, ...owners.map((o) => ({ value: o.id, label: o.name }))]} placeholder="Anyone" />
      <Select aria-label="In CRM" value={f.inCrm} onChange={set('inCrm')} options={[{ value: 'yes', label: 'In CRM' }, { value: 'no', label: 'Not in CRM' }]} placeholder="CRM: any" />
      <label className="row small"><input type="checkbox" checked={!!f.flagged} onChange={(e) => setF({ ...f, flagged: e.target.checked ? '1' : '', page: 1 })} /> Flagged only</label></div>
      {sel.length > 0 && w && (<div className="bulkbar" role="region" aria-label="Bulk actions"><b>{sel.length} selected</b>
        <Select aria-label="Assign to" value="" onChange={(e) => e.target.value && bulk('assign', Number(e.target.value), 'Assigned')} options={owners.map((o) => ({ value: o.id, label: o.name }))} placeholder="Assign to…" />
        <Select aria-label="Set status" value="" onChange={(e) => e.target.value && bulk('status', e.target.value, 'Status set')} options={st.data?.crmStatuses || []} placeholder="Set status…" />
        {can('companies:write') && <Button size="sm" loading={busy === 'add_crm'} onClick={() => bulk('add_crm', null, 'Added to CRM')}>Add to CRM</Button>}
        <Button size="sm" loading={busy === 'reresearch'} onClick={() => bulk('reresearch', null, 'Re-researched')}>Re-research</Button>
        {can('leads:export') && <Button size="sm" onClick={() => exp('csv', sel)}>Export selected</Button>}
        <Button size="sm" variant="danger" onClick={() => bulk('delete', null, 'Deleted')}>Delete</Button><Button size="sm" variant="ghost" onClick={() => setSel([])}>Clear</Button></div>)}
      <Async q={q} empty={<Empty icon="search" title="No leads match" action={can('leads:research') && <Link to="/leads/discover"><Button variant="primary">Run a discovery</Button></Link>}>Leads only appear after real research. Adjust filters or discover new companies.</Empty>}>{() => (<><div className="tbl-wrap"><table className="leads"><thead><tr>
        <th style={{ width: 36 }}>{w && <input type="checkbox" aria-label="Select all on page" checked={rows.length > 0 && rows.every((r) => sel.includes(r.id))} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} />}</th>
        {th('company', 'Company')}<th>Decision maker</th><th className="hide-sm">Pain point &amp; how Eiko can help</th>{th('score', 'Score')}<th>Qualification</th><th className="hide-sm">Contact</th>{th('status', 'CRM', 'hide-sm')}{th('researched', 'Researched', 'hide-sm')}</tr></thead>
        <tbody>{rows.map((l) => (<tr key={l.id} className={l.flagged ? 'flagged' : ''}><td>{w && <input type="checkbox" aria-label={`Select ${l.company_name}`} checked={sel.includes(l.id)} onChange={() => toggle(l.id)} />}</td>
          <td><Link to={`/leads/${l.id}`} className="cell-main">{l.company_name}</Link>{l.flagged ? <Badge tone="bad">Flagged</Badge> : null}{l.company_id ? <Badge tone="ok">In CRM</Badge> : null}
            <div className="muted small">{l.domain}{l.country ? ` · ${l.country}` : ''}{l.industry ? ` · ${l.industry}` : ''}</div></td>
          <td>{l.dm_name ? <><div className="cell-main">{l.dm_name}</div><div className="muted small">{l.dm_title || '–'}</div></> : <span className="muted small">{l.dm_email ? 'General contact' : '–'}</span>}
            {l.dm_phone && <div className="small">☎ {l.dm_phone}</div>}
            {l.dm_email && <div className="small">{l.dm_email} <Badge tone={l.dm_email_verification === 'Verified' ? 'ok' : 'warn'}>{l.dm_email_verification === 'Verified' ? '✓' : '?'}{l.dm_email_type === 'generic' ? ' generic' : ''}</Badge></div>}</td>
          <td className="hide-sm"><div className="small">{l.top_insight || <span className="muted">No findings yet</span>}{l.insight_count > 1 ? <span className="muted"> +{l.insight_count - 1} more</span> : null}</div><div className="chips">{(l.recommended_services || []).slice(0, 2).map((s) => <Badge key={s} tone="info">{s}</Badge>)}</div></td>
          <td><Score v={l.score} />{l.research_state === 'failed' && <div className="small" style={{ color: 'var(--bad)' }}>Site unreadable</div>}</td>
          <td><QualBadge q={l.qualification} /></td><td className="hide-sm"><VerifyBadge v={l.contact_verification} /></td>
          <td className="hide-sm"><Badge tone={CRM_TONE[l.crm_status]}>{l.crm_status}</Badge>{l.assigned_name && <div className="muted small">{l.assigned_name}</div>}</td>
          <td className="hide-sm small"><Freshness at={l.last_researched_at} /></td></tr>))}</tbody></table></div><Pager meta={q.meta} onPage={(p) => setF({ ...f, page: p })} /></>)}</Async></div></>);
}
