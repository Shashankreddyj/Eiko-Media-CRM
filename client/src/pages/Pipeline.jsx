import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, patch } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, PageHead, Select, Score, fmtDate, isOverdue, money, useToast } from '../ui.jsx';
import { STAGES, useOwners } from '../components.jsx';
import { useAuth } from '../auth.jsx';

export default function Pipeline() {
  useTitle('Pipeline'); const toast = useToast(); const { can } = useAuth(); const owners = useOwners(); const [owner, setOwner] = useState('');
  const q = useFetch(() => get('/companies', { owner, pageSize: 100, sort: 'updated', dir: 'desc' }), [owner]);
  const [dragId, setDragId] = useState(null); const [over, setOver] = useState(null); const [local, setLocal] = useState({});
  const rows = useMemo(() => (q.data || []).map((c) => ({ ...c, stage: local[c.id] || c.stage })), [q.data, local]);
  const by = useMemo(() => Object.fromEntries(STAGES.map((s) => [s, rows.filter((r) => r.stage === s)])), [rows]);
  const w = can('companies:write');
  const move = async (id, stage) => {
    const prev = rows.find((r) => r.id === id); if (!prev || prev.stage === stage) return;
    setLocal((l) => ({ ...l, [id]: stage }));
    try { await patch(`/companies/${id}`, { stage }); toast(`Moved to ${stage}`); } catch (e) { toast(e.message, 'bad'); }
    finally { await q.reload(); setLocal((l) => { const n = { ...l }; delete n[id]; return n; }); }
  };
  return (<><PageHead title="Pipeline" sub={q.meta && q.meta.total > 100 ? `Showing the 100 most recently updated of ${q.meta.total} leads – filter by owner to narrow down` : 'Drag cards between stages, or use the stage menu on each card'}>
    <Select aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} options={owners.map((o) => ({ value: o.id, label: o.name }))} placeholder="All owners" /></PageHead>
    <Async q={q} empty={<div className="card"><Empty icon="kanban" title="No leads yet">Create companies to see them on the board.</Empty></div>}>{() => (
      <div className="board" aria-label="Pipeline board">{STAGES.map((s) => { const list = by[s]; const total = list.reduce((a, c) => a + (c.pipeline_value || 0), 0);
        return (<section key={s} className={`col ${over === s ? 'over' : ''}`} aria-label={`${s} (${list.length})`}
          onDragOver={(e) => { if (w) { e.preventDefault(); setOver(s); } }} onDragLeave={() => setOver(null)} onDrop={() => { setOver(null); if (dragId) move(dragId, s); setDragId(null); }}>
          <div className="col-h"><span>{s} <Badge>{list.length}</Badge></span><span className="muted">{total ? money(total) : ''}</span></div>
          {list.map((c) => (<article key={c.id} className={`kcard ${dragId === c.id ? 'drag' : ''}`} draggable={w} onDragStart={() => setDragId(c.id)} onDragEnd={() => { setDragId(null); setOver(null); }}>
            <div className="row spread" style={{ flexWrap: 'nowrap' }}><Link to={`/companies/${c.id}`} className="cell-main">{c.name}</Link><Score v={c.qualification_score} /></div>
            <div className="cell-sub">{c.industry} · {c.country}</div>
            <div className="row spread mt" style={{ marginTop: 8 }}><Badge v={c.priority} />{c.next_followup_date && <Badge tone={isOverdue(c.next_followup_date, 'open') ? 'bad' : ''}>{fmtDate(c.next_followup_date)}</Badge>}</div>
            <div className="row spread" style={{ marginTop: 8 }}><span className="cell-sub">{c.owner_name}</span>{c.pipeline_value ? <b>{money(c.pipeline_value)}</b> : null}</div>
            {w && <select className="select" style={{ marginTop: 8, minHeight: 30, padding: '2px 8px', fontSize: 12 }} aria-label={`Move ${c.name} to stage`} value={c.stage} onChange={(e) => move(c.id, e.target.value)}>{STAGES.map((x) => <option key={x}>{x}</option>)}</select>}</article>))}
          {!list.length && <div className="cell-sub" style={{ padding: 10, textAlign: 'center' }}>No leads</div>}</section>); })}</div>)}</Async></>);
}
