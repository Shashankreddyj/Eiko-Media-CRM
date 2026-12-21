import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get, post } from '../api.js';
import { useDebounced, useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Pager, PageHead, SearchBox, Select, Score, Tabs, fmtDate, isOverdue, useConfirm, useToast, Icon } from '../ui.jsx';
import { CompanyForm, ExportMenu, STAGES, PRIORITIES, useOwners } from '../components.jsx';
import ImportWizard from '../ImportWizard.jsx';
import { useAuth } from '../auth.jsx';

export default function Companies() {
  useTitle('Companies'); const nav = useNavigate(); const { can } = useAuth(); const toast = useToast(); const [confirm, confirmNode] = useConfirm();
  const [sp, setSp] = useSearchParams();
  const f = { q: sp.get('q') || '', stage: sp.get('stage') || '', owner: sp.get('owner') || '', country: sp.get('country') || '', industry: sp.get('industry') || '', priority: sp.get('priority') || '',
    tag: sp.get('tag') || '', followup: sp.get('followup') || '', archived: sp.get('archived') || 'false', sort: sp.get('sort') || 'updated', dir: sp.get('dir') || 'desc', page: Number(sp.get('page') || 1) };
  const upd = (patch) => { const n = new URLSearchParams(sp); for (const [k, v] of Object.entries(patch)) v === '' || v == null ? n.delete(k) : n.set(k, v); if (!('page' in patch)) n.delete('page'); setSp(n, { replace: true }); };
  const dq = useDebounced(f.q);
  const owners = useOwners();
  const facets = useFetch(() => get('/companies/facets'), []);
  const q = useFetch(() => get('/companies', { ...f, q: dq, pageSize: 25 }), [dq, f.stage, f.owner, f.country, f.industry, f.priority, f.tag, f.followup, f.archived, f.sort, f.dir, f.page]);
  const [create, setCreate] = useState(false), [imp, setImp] = useState(false), [sel, setSel] = useState([]);
  const toggleSort = (k) => upd({ sort: k, dir: f.sort === k && f.dir === 'asc' ? 'desc' : 'asc' });
  const Th = ({ k, children, cls }) => <th className={`sortable ${cls || ''}`} aria-sort={f.sort === k ? (f.dir === 'asc' ? 'ascending' : 'descending') : 'none'} onClick={() => toggleSort(k)}>{children}{f.sort === k ? (f.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>;
  const bulk = async (body, msg) => { try { await post('/companies/bulk', { ids: sel, ...body }); toast(msg); setSel([]); q.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const rows = q.data || [];
  const fac = facets.data || {};
  const canWrite = can('companies:write');
  return (<>{confirmNode}
    <PageHead title="Companies" sub="Research, qualify and track every prospect">
      {can('export:run') && <ExportMenu type="companies" query={{ ...f, q: dq }} />}
      {can('import:run') && <Button icon="upload" onClick={() => setImp(true)}>Import</Button>}
      {canWrite && <Button variant="primary" icon="plus" onClick={() => setCreate(true)}>New company</Button>}</PageHead>
    <div className="card">
      <div className="toolbar"><SearchBox value={f.q} onChange={(v) => upd({ q: v })} placeholder="Search name, domain, contact…" />
        <Select aria-label="Stage" value={f.stage} onChange={(e) => upd({ stage: e.target.value })} options={STAGES} placeholder="All stages" />
        <Select aria-label="Owner" value={f.owner} onChange={(e) => upd({ owner: e.target.value })} options={owners.map((o) => ({ value: o.id, label: o.name }))} placeholder="Any owner" />
        <Select aria-label="Country" value={f.country} onChange={(e) => upd({ country: e.target.value })} options={fac.countries || []} placeholder="Any country" />
        <Select aria-label="Industry" value={f.industry} onChange={(e) => upd({ industry: e.target.value })} options={fac.industries || []} placeholder="Any industry" />
        <Select aria-label="Priority" value={f.priority} onChange={(e) => upd({ priority: e.target.value })} options={PRIORITIES} placeholder="Any priority" />
        <Select aria-label="Tag" value={f.tag} onChange={(e) => upd({ tag: e.target.value })} options={fac.tags || []} placeholder="Any tag" />
        <Select aria-label="Follow-up" value={f.followup} onChange={(e) => upd({ followup: e.target.value })} options={[{ value: 'overdue', label: 'Follow-up overdue' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Due this week' }]} placeholder="Any follow-up" />
        <label className="check"><input type="checkbox" checked={f.archived === 'true'} onChange={(e) => upd({ archived: e.target.checked ? 'true' : '' })} />Archived</label>
        {Object.values({ a: f.stage, b: f.owner, c: f.country, d: f.industry, e: f.priority, g: f.tag, h: f.followup, i: f.q }).some(Boolean) && <Button variant="ghost" size="sm" onClick={() => setSp({})}>Clear</Button>}</div>
      {sel.length > 0 && canWrite && <div className="toolbar" style={{ background: 'var(--brand-l)' }}><b>{sel.length} selected</b>
        <Select aria-label="Move to stage" value="" onChange={(e) => e.target.value && bulk({ action: 'stage', stage: e.target.value }, 'Stage updated')} options={STAGES} placeholder="Move to stage…" />
        <Select aria-label="Assign owner" value="" onChange={(e) => e.target.value && bulk({ action: 'owner', owner_id: Number(e.target.value) }, 'Owner updated')} options={owners.map((o) => ({ value: o.id, label: o.name }))} placeholder="Assign owner…" />
        <Button size="sm" variant="danger" onClick={async () => (await confirm({ title: 'Archive companies', message: `Archive ${sel.length} companies? They can be restored later.`, danger: true, confirmLabel: 'Archive' })) && bulk({ action: 'archive' }, 'Archived')}>Archive</Button>
        <Button size="sm" variant="ghost" onClick={() => setSel([])}>Deselect</Button></div>}
      <Async q={q} empty={<Empty icon="building" title="No companies found" action={canWrite && <Button variant="primary" icon="plus" onClick={() => setCreate(true)}>Add your first company</Button>}>Try adjusting your filters, or add a company.</Empty>}>{() => (<>
        <div className="tbl-wrap"><table><thead><tr>{canWrite && <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th>}
          <Th k="name">Company</Th><Th k="stage">Stage</Th><Th k="priority">Priority</Th><Th k="score">Score</Th><Th k="owner" cls="hide-sm">Owner</Th><Th k="country" cls="hide-sm">Country</Th><Th k="followup" cls="hide-sm">Follow-up</Th><Th k="value" cls="num">Value</Th></tr></thead>
          <tbody>{rows.map((c) => (<tr key={c.id} className="row-link" onClick={() => nav(`/companies/${c.id}`)}>
            {canWrite && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${c.name}`} checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} /></td>}
            <td><Link to={`/companies/${c.id}`} className="cell-main" onClick={(e) => e.stopPropagation()}>{c.name}</Link><div className="cell-sub">{c.domain} · {c.industry}{c.contact_count ? ` · ${c.contact_count} contact${c.contact_count > 1 ? 's' : ''}` : ''}</div>{c.tags.length > 0 && <div className="chips" style={{ marginTop: 4 }}>{c.tags.map((t) => <Badge key={t} tone="">{t}</Badge>)}</div>}</td>
            <td><Badge v={c.stage} /></td><td><Badge v={c.priority} /></td><td><Score v={c.qualification_score} /></td><td className="hide-sm">{c.owner_name}</td><td className="hide-sm">{c.country}</td>
            <td className="hide-sm">{c.next_followup_date ? <Badge tone={isOverdue(c.next_followup_date, 'open') ? 'bad' : ''}>{fmtDate(c.next_followup_date)}</Badge> : <span className="muted">–</span>}</td>
            <td className="num">{c.pipeline_value ? new Intl.NumberFormat(undefined, { notation: 'compact', style: 'currency', currency: 'USD' }).format(c.pipeline_value) : '–'}</td></tr>))}</tbody></table></div>
        <Pager meta={q.meta} onPage={(p) => upd({ page: p })} /></>)}</Async></div>
    {create && <CompanyForm onClose={() => setCreate(false)} onSaved={(c) => { setCreate(false); nav(`/companies/${c.id}`); }} />}
    {imp && <ImportWizard onClose={() => setImp(false)} onDone={() => { q.reload(); facets.reload(); }} />}</>);
}
