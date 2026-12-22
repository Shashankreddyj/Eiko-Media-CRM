import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { del, get, patch, post, put } from '../../api.js';
import { useFetch, useTitle } from '../../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, PageHead, Select, Spinner, fmtDateTime, useConfirm, useToast } from '../../ui.jsx';
import { useAuth } from '../../auth.jsx';
import { LeadsNav, ProviderNotice, QualBadge, useLeadStatus } from './common.jsx';

const MODELS = ['Ecommerce', 'SaaS', 'B2B', 'B2C', 'Service business', 'Lead generation'];
const EMPTY = { industries: '', models: [], countries: '', cities: '', keywords: '', services: [], roles: '', sizes: '', painPoints: '', countryCode: '', minScore: 0 };
const csv = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const toCriteria = (f) => ({ industries: csv(f.industries), models: f.models, countries: csv(f.countries), cities: csv(f.cities), keywords: csv(f.keywords), services: f.services, roles: csv(f.roles), sizes: csv(f.sizes), painPoints: csv(f.painPoints), countryCode: f.countryCode || '', minScore: Number(f.minScore) || 0 });
const fromCriteria = (c = {}) => ({ ...EMPTY, industries: (c.industries || []).join(', '), models: c.models || [], countries: (c.countries || []).join(', '), cities: (c.cities || []).join(', '), keywords: (c.keywords || []).join(', '), services: c.services || [], roles: (c.roles || []).join(', '), sizes: (c.sizes || []).join(', '), painPoints: (c.painPoints || []).join(', '), countryCode: c.countryCode || '', minScore: c.minScore || 0 });
const ST = { completed: 'ok', running: 'info', queued: 'info', failed: 'bad', cancelled: '', interrupted: 'warn' };

function Toggle({ options, value, onChange, label }) {
  return (<div role="group" aria-label={label} className="chips">{options.map((o) => { const on = value.includes(o); return <button type="button" key={o} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>{o}</button>; })}</div>);
}

function SearchProgress({ id, onDone }) {
  const [s, setS] = useState(null); const toast = useToast(); const nav = useNavigate();
  useEffect(() => {
    let stop = false, t;
    const tick = async () => { try { const r = await get(`/leads/searches/${id}`); if (stop) return; setS(r.data); if (['queued', 'running'].includes(r.data.status)) t = setTimeout(tick, 1800); else onDone?.(); } catch { if (!stop) t = setTimeout(tick, 4000); } };
    tick(); return () => { stop = true; clearTimeout(t); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <Spinner />;
  const p = s.progress || {}; const live = ['queued', 'running'].includes(s.status);
  return (<div className="card"><div className="card-h"><h3>{s.name}</h3><Badge tone={ST[s.status]}>{s.status}</Badge></div><div className="card-b">
    {s.error && <div className="alert bad" role="alert" style={{ marginBottom: 12 }}>{s.error}</div>}
    <div className="grid g4" style={{ marginBottom: 12 }}>{[['Candidates found', p.candidates ?? 0], ['Already known (skipped)', p.skippedExisting ?? 0], ['Researched', p.researched ?? 0], ['Qualified+', p.qualified ?? 0]].map(([k, v]) => <div key={k}><div className="muted small">{k}</div><b style={{ fontSize: 20 }}>{v}</b></div>)}</div>
    <div className="row spread"><span className="muted small">{live ? <><span className="spinner" style={{ width: 12, height: 12, borderWidth: 2, display: 'inline-block', verticalAlign: -2 }} /> {p.step || 'Starting'}…</> : p.step}</span>
      <span className="row">{live && <Button size="sm" onClick={async () => { try { await post(`/leads/searches/${id}/cancel`); toast('Stopping after the current company'); } catch (e) { toast(e.message, 'bad'); } }}>Stop</Button>}
        {!live && <Button size="sm" icon="refresh" onClick={async () => { try { await post(`/leads/searches/${id}/rerun`); toast('Search restarted'); onDone?.(true); } catch (e) { toast(e.message, 'bad'); } }}>Run again</Button>}
        <Button size="sm" variant="primary" onClick={() => nav(`/leads/results?search_id=${id}`)}>View results</Button></span></div>
    {p.log?.length > 0 && <ol className="small" style={{ margin: '12px 0 0', paddingLeft: 18, maxHeight: 180, overflow: 'auto' }}>{[...p.log].reverse().map((l, i) => <li key={i}>{l}</li>)}</ol>}
    {s.leads?.length > 0 && <div className="chips mt">{s.leads.slice(0, 12).map((l) => <Link key={l.id} to={`/leads/${l.id}`} className="badge" style={{ textDecoration: 'none' }}>{l.company_name} · {l.score ?? '–'}</Link>)}</div>}
  </div></div>);
}

export default function Discovery() {
  useTitle('Lead discovery'); const { can } = useAuth(); const toast = useToast(); const nav = useNavigate(); const [confirm, node] = useConfirm();
  const [sp, setSp] = useSearchParams(); const active = Number(sp.get('search')) || null;
  const st = useLeadStatus(); const icps = useFetch(() => get('/leads/icps'), []); const searches = useFetch(() => get('/leads/searches'), []);
  const [f, setF] = useState(EMPTY); const [icpId, setIcpId] = useState(''); const [max, setMax] = useState(20); const [save, setSave] = useState(true); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [brief, setBrief] = useState(''); const [bbusy, setBbusy] = useState(false); const [berr, setBerr] = useState(''); const [understood, setUnderstood] = useState(null);
  const [domain, setDomain] = useState(''); const [dbusy, setDbusy] = useState(false); const [derr, setDerr] = useState('');
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  const brave = true; const keyed = st.data?.providers?.some((p) => (p.id === 'brave' || p.id === 'jina') && p.configured);
  const canRun = can('leads:research');

  const pickIcp = (id) => { setIcpId(id); const i = (icps.data || []).find((x) => String(x.id) === String(id)); if (i) setF(fromCriteria(i.criteria)); };
  const run = async () => { setBusy(true); setErr(''); try { const r = await post('/leads/searches', { criteria: toCriteria(f), icp_id: icpId ? Number(icpId) : undefined, maxLeads: Number(max), save }); setSp({ search: r.data.id }); searches.reload(); toast('Discovery started'); } catch (e) { setErr(e.details ? Object.values(e.details).join(' ') : e.message); } finally { setBusy(false); } };
  const runBrief = async () => { setBbusy(true); setBerr(''); setUnderstood(null);
    try { const b = await post('/leads/brief', { text: brief }); const c = b.data.criteria; setF(fromCriteria(c)); setUnderstood(c);
      const r = await post('/leads/searches', { criteria: { ...c, painPoints: c.painPoints || [] }, maxLeads: Number(max), save: true }); setSp({ search: r.data.id }); searches.reload(); toast('Searching…'); }
    catch (e) { setBerr(e.message); } finally { setBbusy(false); } };
  const saveIcp = async () => { const name = prompt('Name this Ideal Customer Profile'); if (!name) return; try { if (icpId && confirm2()) await put(`/leads/icps/${icpId}`, { name, criteria: toCriteria(f) }); else await post('/leads/icps', { name, criteria: toCriteria(f) }); toast('ICP saved'); icps.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const confirm2 = () => window.confirm('Update the selected ICP? Cancel saves a new one.');
  const research = async (e) => { e.preventDefault(); setDbusy(true); setDerr(''); try { const r = await post('/leads/research', { domain }); toast('Research complete'); nav(`/leads/${r.data.id}`); } catch (x) { setDerr(x.message); if (x.details?.leadId) nav(`/leads/${x.details.leadId}`); } finally { setDbusy(false); } };

  return (<>{node}<PageHead title="AI search & discovery" sub="Find real companies matching your ideal customer profile, then research them from public sources" /><LeadsNav here="discover" /><ProviderNotice status={st.data} />
    <div className="grid g-main">
      <div className="grid" style={{ alignContent: 'start' }}>
        {!active && <div className="card"><div className="card-h"><h3>Ask for leads in plain English</h3></div><div className="card-b">
          <textarea className="textarea" rows={2} aria-label="Describe the leads you want" placeholder="e.g. ecommerce skincare brands in Leeds, UK running Google Ads" value={brief} onChange={(e) => setBrief(e.target.value)} />
          <div className="row spread mt"><span className="muted small">Include a <b>city</b> and an industry. Eiko finds real companies, reads their sites and scores them.</span><Button variant="primary" icon="search" loading={bbusy} disabled={!canRun || brief.trim().length < 5} onClick={runBrief}>Find leads</Button></div>
          <FormError msg={berr} />{understood && <div className="chips mt">{['industries', 'models', 'cities', 'countries', 'services'].flatMap((k) => (understood[k] || []).map((v) => <Badge key={k + v} tone="info">{k === 'cities' ? '📍 ' : ''}{v}</Badge>))}</div>}</div></div>}
        {active ? <><div className="row"><Button size="sm" onClick={() => setSp({})}>← New search</Button></div><SearchProgress id={active} onDone={() => searches.reload()} /></> :
          <div className="card"><div className="card-h"><h3>Search criteria</h3>{(icps.data || []).length > 0 && <Select aria-label="Load saved ICP" value={icpId} onChange={(e) => pickIcp(e.target.value)} options={(icps.data || []).map((i) => ({ value: i.id, label: `ICP: ${i.name}` }))} placeholder="Load an ICP…" />}</div>
            <div className="card-b"><div className="form-grid">
              <Field label="Industries / categories" hint="Comma separated, e.g. apparel, skincare"><Input value={f.industries} onChange={set('industries')} /></Field>
              <Field label="Keywords" hint="Optional, e.g. subscription, DTC"><Input value={f.keywords} onChange={set('keywords')} /></Field>
              <Field label="Countries" hint="e.g. United Kingdom, UAE"><Input value={f.countries} onChange={set('countries')} /></Field>
              <Field label="Cities"><Input value={f.cities} onChange={set('cities')} /></Field>
              <Field label="Search region code" hint="Optional 2-letter code, e.g. GB"><Input maxLength={2} value={f.countryCode} onChange={set('countryCode')} /></Field>
              <Field label="Company size" hint="Comma separated, e.g. 11-50"><Input value={f.sizes} onChange={set('sizes')} /></Field>
              <Field label="Business model" span><Toggle label="Business model" options={MODELS} value={f.models} onChange={set('models')} /></Field>
              <Field label="Eiko services to match" span><Toggle label="Services" options={st.data?.services || []} value={f.services} onChange={set('services')} /></Field>
              <Field label="Decision-maker roles" hint="Defaults: founder, CEO, head of growth, marketing director"><Input value={f.roles} onChange={set('roles')} /></Field>
              <Field label="Potential pain points" hint="Used to guide AI query expansion"><Input value={f.painPoints} onChange={set('painPoints')} /></Field>
              <Field label="Lead quantity" hint="Up to 50 companies"><Input type="number" min="1" max="50" value={max} onChange={(e) => setMax(e.target.value)} /></Field>
              <Field label="Minimum score to highlight"><Input type="number" min="0" max="100" value={f.minScore} onChange={set('minScore')} /></Field>
            </div>
              <FormError msg={err} />
              <div className="row spread mt"><label className="row small"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> Save this search for reuse</label>
                <span className="row"><Button onClick={saveIcp} disabled={!can('leads:write')}>Save as ICP</Button>
                  <Button variant="primary" icon="search" loading={busy} disabled={!canRun || !brave} onClick={run} title={!brave ? 'Search provider not configured' : undefined}>Run discovery</Button></span></div>
              {!keyed && <p className="muted small"><b>No search key set:</b> discovery uses free OpenStreetMap business listings, so enter at least one <b>city</b> (and an industry such as apparel, beauty, furniture). For web-wide discovery add a free Jina key under Scoring &amp; providers. Companies already in the CRM or in Lead Intelligence are excluded automatically.</p>}
            </div></div>}
        <div className="card"><div className="card-h"><h3>Research a specific company</h3></div><div className="card-b">
          <form onSubmit={research} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1, minWidth: 220 }}><Input aria-label="Company website domain" placeholder="company-website.com" value={domain} onChange={(e) => setDomain(e.target.value)} required /></div>
            <Button variant="primary" type="submit" loading={dbusy} disabled={!canRun}>Research now</Button></form>
          <FormError msg={derr} /><p className="muted small" style={{ marginTop: 8 }}>Reads public pages (robots.txt respected), detects tracking technology and public contacts, and builds sourced findings. This takes 10–40 seconds.</p></div></div>
      </div>
      <div className="grid" style={{ alignContent: 'start' }}>
        <div className="card"><div className="card-h"><h3>Searches</h3></div>
          <Async q={searches} empty={<Empty icon="search" title="No searches yet">Saved and recent searches appear here.</Empty>}>{(rows) => (<ul className="list stack">{rows.slice(0, 15).map((s) => (<li key={s.id}><div className="row spread"><button className="linkbtn cell-main" onClick={() => setSp({ search: s.id })}>{s.saved ? '★ ' : ''}{s.name}</button><Badge tone={ST[s.status]}>{s.status}</Badge></div>
            <div className="muted small">{fmtDateTime(s.created_at)} · {s.lead_count} leads{s.created_by_name ? ` · ${s.created_by_name}` : ''}</div>
            <div className="row" style={{ gap: 6, marginTop: 4 }}><button className="linkbtn small" onClick={() => { setF(fromCriteria(s.criteria)); setSp({}); window.scrollTo({ top: 0 }); }}>Reuse criteria</button>
              {can('leads:write') && <button className="linkbtn small" onClick={async () => { await patch(`/leads/searches/${s.id}`, { saved: !s.saved }); searches.reload(); }}>{s.saved ? 'Unsave' : 'Save'}</button>}
              {can('leads:write') && !['running', 'queued'].includes(s.status) && <button className="linkbtn small" onClick={async () => { if (await confirm({ title: 'Delete search', message: 'Leads found by it are kept.', danger: true })) { try { await del(`/leads/searches/${s.id}`); searches.reload(); if (active === s.id) setSp({}); } catch (e) { toast(e.message, 'bad'); } } }}>Delete</button>}</div></li>))}</ul>)}</Async></div>
        <div className="card"><div className="card-h"><h3>Saved ICPs</h3></div>
          <Async q={icps} empty={<div className="card-b muted small">Save your criteria as an Ideal Customer Profile to reuse it.</div>}>{(rows) => (<ul className="list stack">{rows.map((i) => (<li key={i.id} className="row spread"><button className="linkbtn cell-main" onClick={() => pickIcp(i.id)}>{i.name}</button>{can('leads:write') && <button className="linkbtn small" onClick={async () => { if (await confirm({ title: 'Delete ICP', message: `Delete “${i.name}”?`, danger: true })) { await del(`/leads/icps/${i.id}`); icps.reload(); } }}>Delete</button>}</li>))}</ul>)}</Async></div>
      </div></div></>);
}
