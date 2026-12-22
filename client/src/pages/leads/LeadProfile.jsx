import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { del, get, patch, post, put } from '../../api.js';
import { useFetch, useTitle } from '../../hooks.js';
import { Async, Badge, Button, CopyBox, Empty, Field, FormError, Icon, Input, Modal, PageHead, Select, Tabs, Textarea, fmtDateTime, label, useConfirm, useForm, useToast } from '../../ui.jsx';
import { useOwners } from '../../components.jsx';
import { useAuth } from '../../auth.jsx';
import { CRM_TONE, Freshness, InsightLabel, QualBadge, ScoreRing, SourceLinks, VerifyBadge } from './common.jsx';

const SOURCE_NOTE = { website: 'Published on the company website', hunter: 'Hunter (professional email provider)', search: 'Public search listing', manual: 'Added manually' };

function ContactModal({ lead, contact, onClose, onSaved }) {
  const f = useForm({ full_name: contact?.full_name || '', job_title: contact?.job_title || '', email: contact?.email || '', phone: contact?.phone || '', whatsapp: contact?.whatsapp || '', linkedin_url: contact?.linkedin_url || '', source_url: contact?.source_url || '', contact_type: contact?.contact_type || 'direct' });
  const save = f.submit(async (v) => { if (contact) await patch(`/leads/${lead}/contacts/${contact.id}`, v); else await post(`/leads/${lead}/contacts`, v); onSaved(); });
  return (<Modal title={contact ? 'Edit contact' : 'Add contact'} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={save}>Save</Button></>}>
    <form onSubmit={save} className="form-grid"><FormError msg={f.formError} />
      <Field label="Full name" error={f.errors.full_name}><Input value={f.v.full_name} onChange={f.set('full_name')} /></Field><Field label="Job title"><Input value={f.v.job_title} onChange={f.set('job_title')} /></Field>
      <Field label="Business email" error={f.errors.email}><Input type="email" value={f.v.email} onChange={f.set('email')} /></Field><Field label="Business phone"><Input value={f.v.phone} onChange={f.set('phone')} /></Field>
      <Field label="WhatsApp (business)"><Input value={f.v.whatsapp} onChange={f.set('whatsapp')} /></Field><Field label="LinkedIn URL" error={f.errors.linkedin_url}><Input value={f.v.linkedin_url} onChange={f.set('linkedin_url')} /></Field>
      <Field label="Where did you find it?" hint="Public source URL" error={f.errors.source_url}><Input value={f.v.source_url} onChange={f.set('source_url')} /></Field>
      <Field label="Type"><Select value={f.v.contact_type} onChange={f.set('contact_type')} options={[{ value: 'direct', label: 'Direct (named person)' }, { value: 'generic', label: 'Generic inbox / switchboard' }]} /></Field>
      <p className="muted small span2">Manually entered details are labelled <b>Unverified</b>. Only add publicly available business contact details.</p></form></Modal>);
}

function InsightModal({ lead, onClose, onSaved, services }) {
  const f = useForm({ title: '', explanation: '', service: '', label: 'Hypothesis to Validate', sourceUrl: '' });
  const save = f.submit(async (v) => { await post(`/leads/${lead}/insights`, { ...v, service: v.service || undefined }); onSaved(); });
  return (<Modal title="Add a finding" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={save}>Add</Button></>}><form onSubmit={save} className="form-grid"><FormError msg={f.formError} />
    <Field label="Finding" span error={f.errors.title}><Input value={f.v.title} onChange={f.set('title')} /></Field><Field label="Explanation" span error={f.errors.explanation}><Textarea rows={3} value={f.v.explanation} onChange={f.set('explanation')} /></Field>
    <Field label="Eiko service"><Select value={f.v.service} onChange={f.set('service')} options={services} placeholder="—" /></Field>
    <Field label="Source URL" hint="Required to mark as Probable" error={f.errors.sourceUrl}><Input value={f.v.sourceUrl} onChange={f.set('sourceUrl')} /></Field>
    <Field label="Confidence"><Select value={f.v.label} onChange={f.set('label')} options={['Probable', 'Hypothesis to Validate']} /></Field></form></Modal>);
}

export default function LeadProfile() {
  const { id } = useParams(); const nav = useNavigate(); const { can } = useAuth(); const toast = useToast(); const owners = useOwners(); const [confirm, node] = useConfirm();
  const q = useFetch(() => get(`/leads/${id}`), [id]); const [tab, setTab] = useState('overview'); const [busy, setBusy] = useState(''); const [modal, setModal] = useState(null); const [edit, setEdit] = useState(null);
  const st = useFetch(() => get('/leads/status'), []); const d = q.data; useTitle(d?.lead?.company_name || 'Lead');
  const w = can('leads:write');
  const act = (k, fn, ok) => async () => { setBusy(k); try { await fn(); if (ok) toast(ok); q.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };
  const L = d?.lead;

  return (<>{node}<Async q={q}>{() => (<>
    <PageHead title={L.company_name} sub={<><a href={L.website || `https://${L.domain}`} target="_blank" rel="noopener noreferrer nofollow">{L.domain}</a>{L.country ? ` · ${L.country}` : ''}{L.industry ? ` · ${L.industry}` : ''}</>}>
      <span className="row">{can('leads:research') && <Button icon="refresh" loading={busy === 're'} onClick={act('re', () => post(`/leads/${id}/reresearch`), 'Research refreshed')}>Re-research</Button>}
        {w && !L.flagged && <Button onClick={async () => { const note = prompt('What looks incorrect?'); if (note) act('flag', () => post(`/leads/${id}/flag`, { note }), 'Flagged for review')(); }}>Mark incorrect</Button>}
        {w && can('companies:write') && (L.company_id ? <Link to={`/companies/${L.company_id}`}><Button variant="primary">Open in CRM</Button></Link> : <Button variant="primary" loading={busy === 'crm'} onClick={act('crm', async () => { const r = await post(`/leads/${id}/crm`, {}); nav(`/companies/${r.data.companyId}`); }, 'Added to CRM')}>Add to CRM</Button>)}</span></PageHead>
    <Link to="/leads/results" className="small">← Lead results</Link>

    <div className="card mt"><div className="card-b row" style={{ gap: 24, alignItems: 'center' }}>
      <ScoreRing v={L.score} size={84} />
      <div style={{ flex: 1, minWidth: 220 }}><div className="row"><QualBadge q={L.qualification} /><VerifyBadge v={L.contact_verification} /><Badge tone={CRM_TONE[L.crm_status]}>{L.crm_status}</Badge>{L.approved ? <Badge tone="ok">Approved</Badge> : null}{L.flagged ? <Badge tone="bad">Flagged</Badge> : null}</div>
        <p style={{ margin: '8px 0 4px' }}>{L.overview || <span className="muted">No sourced company description found.</span>}</p>
        <div className="muted small">{L.overview ? `Overview: ${L.overview_source === 'sourced' ? 'from the company website' : L.overview_source === 'inferred' ? 'AI summary of website text' : 'edited by your team'} · ` : ''}Researched <Freshness at={L.last_researched_at} /> · confidence {L.confidence}%</div></div>
      {w && <div style={{ minWidth: 180 }}><label className="small muted">CRM status</label><Select value={L.crm_status} onChange={async (e) => { await patch(`/leads/${id}`, { crm_status: e.target.value }); q.reload(); }} options={st.data?.data?.crmStatuses || st.data?.crmStatuses || []} />
        <label className="small muted">Assigned to</label><Select value={L.assigned_to || ''} onChange={async (e) => { await patch(`/leads/${id}`, { assigned_to: e.target.value ? Number(e.target.value) : null }); q.reload(); }} options={owners.map((o) => ({ value: o.id, label: o.name }))} placeholder="Unassigned" /></div>}</div></div>
    {!!L.flagged && <div className="alert bad mt" role="status"><Icon n="alert" /><span><b>Marked incorrect:</b> {L.flag_note} — use “Re-research” to refresh the data.</span></div>}
    {L.research_state === 'failed' && <div className="alert warn mt" role="status"><Icon n="alert" /><span><b>Research incomplete:</b> {L.research_error || 'the website could not be read'}. No findings are shown that we could not source.</span></div>}
    {(d.duplicates.crm.length > 0 || d.duplicates.leads.length > 0 || d.duplicates.byContact.length > 0 || d.duplicates.crmContacts.length > 0) && <div className="alert warn mt" role="status"><Icon n="alert" /><span><b>Possible duplicates:</b> {[...d.duplicates.crm.map((c) => <Link key={'c' + c.id} to={`/companies/${c.id}`}>CRM: {c.name}</Link>), ...d.duplicates.leads.map((c) => <Link key={'l' + c.id} to={`/leads/${c.id}`}>Lead: {c.company_name}</Link>), ...d.duplicates.byContact.map((c) => <Link key={'b' + c.id} to={`/leads/${c.id}`}>Shares a contact with {c.company_name}</Link>), ...d.duplicates.crmContacts.map((c) => <Link key={'x' + c.id} to={`/companies/${c.company_id}`}>CRM contact {c.name}</Link>)].reduce((a, b) => [a, ' · ', b])}</span></div>}

    <div className="mt"><Tabs value={tab} onChange={setTab} tabs={[['overview', 'Scorecard & profile'], ['insights', `Pain points & evidence (${d.insights.length})`], ['contacts', `Decision makers (${d.contacts.length})`], ['outreach', `Outreach & follow-up (${d.outreach.length})`], ['history', 'Research history']]} /></div>

    {tab === 'overview' && (<div className="grid g2">
      <div className="card"><div className="card-h"><h3>Qualification scorecard</h3><b>{L.score ?? '–'}/100</b></div><div className="card-b">
        {(L.score_breakdown.breakdown || []).map((b) => (<div key={b.key} style={{ marginBottom: 10 }}><div className="row spread small"><span>{b.label}</span><b>{b.points} / {b.weight}</b></div><div className="bar"><i style={{ width: `${b.weight ? (b.points / b.weight) * 100 : 0}%` }} /></div><div className="muted small">{b.note}</div></div>))}
        {L.score_breakdown.capped && <div className="alert warn small">Capped at “Research needed”: not enough readable evidence to qualify this lead.</div>}
        <p className="muted small">Scores use only observable evidence. Weights and thresholds are configurable by admins.</p></div></div>
      <div className="card"><div className="card-h"><h3>Company profile</h3>{w && !edit && <Button size="sm" icon="edit" onClick={() => setEdit({ industry: L.industry || '', category: L.category || '', country: L.country || '', city: L.city || '', target_market: L.target_market || '', business_model: L.business_model || '', overview: L.overview || '' })}>Edit</Button>}</div><div className="card-b">
        {edit ? (<form className="form-grid" onSubmit={async (e) => { e.preventDefault(); try { await patch(`/leads/${id}`, edit); setEdit(null); q.reload(); toast('Saved'); } catch (x) { toast(x.message, 'bad'); } }}>
          {['industry', 'category', 'country', 'city', 'target_market', 'business_model'].map((k) => <Field key={k} label={label(k)}><Input value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
          <Field label="Overview" span><Textarea rows={3} value={edit.overview} onChange={(e) => setEdit({ ...edit, overview: e.target.value })} /></Field><div className="row span2"><Button variant="primary" type="submit">Save</Button><Button onClick={() => setEdit(null)}>Cancel</Button></div></form>) : (
          <dl className="kv">{[['Industry', L.industry], ['Category', L.category], ['Location', [L.city, L.country].filter(Boolean).join(', ')], ['Target market', L.target_market], ['Business model', L.business_model], ['Recommended services', (L.recommended_services || []).join(', ')]].map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v || <span className="muted">Not found</span>}</dd>])}</dl>)}
        <h4 style={{ margin: '16px 0 6px' }}>Detected technologies <span className="muted small">(from public page source)</span></h4>
        <div className="chips">{(L.tech || []).length ? L.tech.map((t) => <Badge key={t.id} tone={t.cat === 'advertising' ? 'brand' : ''}>{t.name}</Badge>) : <span className="muted small">None detected.</span>}</div></div></div></div>)}

    {tab === 'insights' && (<div className="grid">
      <div className="alert info small" role="note"><Icon n="shield" /><span><b>How to read this:</b> <InsightLabel l="Evidence-backed" /> is directly shown by a source. <InsightLabel l="Probable" /> is strongly suggested by sources. <InsightLabel l="Hypothesis to Validate" /> is an assumption to check with the prospect – never treat it as a confirmed problem.</span></div>
      {w && <div className="row"><Button icon="plus" onClick={() => setModal({ t: 'insight' })}>Add finding</Button></div>}
      {d.insights.length === 0 ? <Empty icon="search" title="No findings">Nothing could be supported by the sources read, so none are shown.</Empty> : d.insights.map((i) => (<div className="card" key={i.id} style={i.review === 'rejected' ? { opacity: 0.55 } : {}}><div className="card-b">
        <div className="row spread"><div className="row"><b>{i.title}</b><InsightLabel l={i.label} />{i.origin === 'ai' && <Badge tone="info">AI-assisted</Badge>}{i.edited ? <Badge>Edited</Badge> : null}{i.review === 'approved' && <Badge tone="ok">Approved</Badge>}{i.review === 'rejected' && <Badge tone="bad">Rejected</Badge>}</div>
          {w && <span className="row">{i.review !== 'approved' && <Button size="sm" onClick={act('i' + i.id, () => patch(`/leads/${id}/insights/${i.id}`, { review: 'approved' }))}>Approve</Button>}{i.review !== 'rejected' && <Button size="sm" variant="ghost" onClick={act('i' + i.id, () => patch(`/leads/${id}/insights/${i.id}`, { review: 'rejected' }))}>Reject</Button>}
            <Button size="sm" variant="ghost" aria-label="Edit finding" onClick={() => { const t = prompt('Finding', i.title); if (t == null) return; const x = prompt('Explanation', i.explanation); if (x == null) return; act('i' + i.id, () => patch(`/leads/${id}/insights/${i.id}`, { title: t, explanation: x }), 'Updated')(); }}><Icon n="edit" size={15} /></Button></span>}</div>
        <p style={{ margin: '8px 0' }}>{i.explanation}</p>
        <div className="row small">{i.service && <Badge tone="info">Eiko: {i.service}</Badge>}<span className="muted">Sources:</span><SourceLinks urls={i.sources} /></div></div></div>))}
      <div className="card"><div className="card-h"><h3>Evidence log ({d.evidence.length})</h3></div><div className="tbl-wrap"><table><thead><tr><th>Observed</th><th>Type</th><th>Source</th><th className="hide-sm">Retrieved</th></tr></thead><tbody>{d.evidence.map((e) => (<tr key={e.id}><td>{e.summary}{e.snippet && <div className="muted small mono">{e.snippet}</div>}</td><td><Badge>{e.kind}</Badge></td><td><SourceLinks urls={e.source_url ? [e.source_url] : []} /></td><td className="hide-sm small">{fmtDateTime(e.fetched_at)}</td></tr>))}</tbody></table></div></div></div>)}

    {tab === 'contacts' && (<div className="card"><div className="card-h"><h3>Decision-maker contact panel</h3>{w && <Button size="sm" icon="plus" onClick={() => setModal({ t: 'contact' })}>Add contact</Button>}</div>
      <div className="card-b small muted">Only public business details are stored. <b>Verified</b> means a licensed email provider confirmed deliverability; details found on a website or listing are <b>Unverified</b>; nothing is guessed.</div>
      {d.contacts.length === 0 ? <Empty icon="users" title="No public contact found">We did not find publicly available contact details. You can add one manually from a public source.</Empty> :
        <div className="tbl-wrap"><table><thead><tr><th>Person</th><th>Reach</th><th>Status</th><th className="hide-sm">Source</th><th /></tr></thead><tbody>{d.contacts.map((c) => (<tr key={c.id} style={c.opted_out ? { opacity: 0.5 } : {}}>
          <td><div className="cell-main">{c.full_name || 'General enquiries'}</div><div className="muted small">{c.job_title || (c.contact_type === 'generic' ? 'Generic inbox / switchboard' : '–')}</div>{c.contact_type === 'direct' && <Badge tone="brand">Direct</Badge>}</td>
          <td className="small">{c.email && <div><Icon n="mail" size={13} /> <a href={`mailto:${c.email}`}>{c.email}</a></div>}{c.phone && <div><Icon n="phone" size={13} /> {c.phone} <span className="muted">(public business line)</span></div>}{c.whatsapp && <div>WhatsApp {c.whatsapp}</div>}{c.linkedin_url && <div><Icon n="link" size={13} /> <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer nofollow">LinkedIn</a></div>}</td>
          <td><VerifyBadge v={c.verification} />{c.verified_at && <div className="muted small">{c.verified_by} · {fmtDateTime(c.verified_at)}</div>}</td>
          <td className="hide-sm small">{SOURCE_NOTE[c.source_type] || c.source_type}<div>{c.source_url && <SourceLinks urls={[c.source_url]} max={1} />}</div></td>
          <td>{w && <span className="row"><Button size="sm" variant="ghost" aria-label="Edit contact" onClick={() => setModal({ t: 'contact', c })}><Icon n="edit" size={15} /></Button>
            <Button size="sm" variant="ghost" onClick={act('c' + c.id, () => patch(`/leads/${id}/contacts/${c.id}`, { opted_out: !c.opted_out }), c.opted_out ? 'Opt-out removed' : 'Marked as opted out')}>{c.opted_out ? 'Undo opt-out' : 'Opt out'}</Button>
            <Button size="sm" variant="ghost" aria-label="Delete contact" onClick={async () => { if (await confirm({ title: 'Delete contact', message: 'Remove this contact from the lead?', danger: true })) act('c' + c.id, () => del(`/leads/${id}/contacts/${c.id}`), 'Deleted')(); }}><Icon n="trash" size={15} /></Button></span>}</td></tr>))}</tbody></table></div>}</div>)}

    {tab === 'outreach' && (<div className="grid g2">
      <div className="card"><div className="card-h"><h3>Personalised outreach</h3>{w && <Button size="sm" variant="primary" loading={busy === 'o'} onClick={act('o', () => post(`/leads/${id}/outreach`, {}), 'Draft generated')}>Generate draft</Button>}</div><div className="card-b">
        <p className="muted small">Drafts use only this lead's findings and phrase unconfirmed items as questions. Review before sending – nothing is sent from here, and every draft includes an opt-out line.</p>
        {d.outreach.length === 0 ? <span className="muted">No drafts yet.</span> : d.outreach.map((o) => (<div key={o.id} style={{ borderTop: '1px solid var(--line2)', paddingTop: 12, marginTop: 12 }}><div className="row spread small"><span className="muted">{fmtDateTime(o.created_at)} · {o.generated_by === 'anthropic' ? 'AI-drafted' : 'Template'}{o.created_by_name ? ` · ${o.created_by_name}` : ''}</span></div>
          <b>{o.subject}</b><pre style={{ whiteSpace: 'pre-wrap', font: 'inherit', margin: '6px 0' }}>{o.body}</pre>
          {o.lint && <div className={`alert ${o.lint.score >= 85 ? 'ok' : o.lint.score >= 65 ? 'warn' : 'bad'} small`} style={{ display: 'block' }}><b>Inbox check: {o.lint.rating} ({o.lint.score}/100)</b>{o.lint.issues.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{o.lint.issues.map((x) => <li key={x}>{x}</li>)}</ul>}</div>}
          <div className="row mt">{o.to && <a className="btn primary" href={`mailto:${o.to}?subject=${encodeURIComponent(o.subject)}&body=${encodeURIComponent(o.body)}`}>Open in my email app</a>}<CopyBox text={`Subject: ${o.subject}\n\n${o.body}`} /></div>{!o.to && <div className="muted small">No email address on this contact - add one in Decision makers.</div>}</div>))}</div></div>
      <div className="card"><div className="card-h"><h3>Getting into the inbox</h3></div><div className="card-b small"><ul style={{ margin: 0, paddingLeft: 18 }}>{(d.outreach[0]?.lint?.tips || ['Send from your own business domain with SPF, DKIM and DMARC set up.', 'Warm up a new domain: 10-20 emails a day, increasing slowly.', 'Send one-to-one from your normal email app, personalised, plain text, one short message.', 'Only email trusted addresses; remove bounces; stop at once if someone opts out.']).map((t) => <li key={t}>{t}</li>)}</ul><p className="muted">No tool can guarantee inbox placement. These checks and habits reduce spam risk.</p></div></div>
      <div className="card"><div className="card-h"><h3>Follow-ups</h3></div><div className="card-b">
        {L.company_id ? <FollowUp lead={id} companyId={L.company_id} onDone={() => toast('Follow-up task created')} /> : <p className="muted">Add this lead to the CRM to track follow-ups and outreach activity against the company.</p>}</div></div></div>)}

    {tab === 'history' && (<div className="card"><div className="card-h"><h3>Research history & audit trail</h3></div>{d.runs.length === 0 ? <Empty title="No runs" /> : <div className="tbl-wrap"><table><thead><tr><th>When</th><th>Action</th><th>Result</th><th>Notes</th></tr></thead><tbody>{d.runs.map((r) => (<tr key={r.id}><td>{fmtDateTime(r.started_at)}</td><td>{label(r.action)}</td><td><Badge tone={r.status === 'ok' ? 'ok' : r.status === 'partial' ? 'warn' : 'bad'}>{r.status}</Badge></td><td className="small">{(r.details || []).join(' · ') || '–'}</td></tr>))}</tbody></table></div>}
      <div className="card-b small muted">Provider usage and every change are recorded in the audit log (Administration → Audit log).</div></div>)}

    {modal?.t === 'contact' && <ContactModal lead={id} contact={modal.c} onClose={() => setModal(null)} onSaved={() => { setModal(null); q.reload(); }} />}
    {modal?.t === 'insight' && <InsightModal lead={id} services={st.data?.data?.services || st.data?.services || []} onClose={() => setModal(null)} onSaved={() => { setModal(null); q.reload(); }} />}</>)}</Async></>);
}

function FollowUp({ lead, companyId, onDone }) {
  const [title, setTitle] = useState('Follow up on outreach'); const [due, setDue] = useState(new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)); const [err, setErr] = useState(''); const toast = useToast();
  return (<form onSubmit={async (e) => { e.preventDefault(); setErr(''); try { await post(`/leads/${lead}/followup`, { title, due_date: due }); onDone(); } catch (x) { setErr(x.message); } }} className="form-grid"><FormError msg={err} />
    <Field label="Task" span><Input value={title} onChange={(e) => setTitle(e.target.value)} required /></Field><Field label="Due"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} required /></Field>
    <div className="row"><Button variant="primary" type="submit">Create task</Button><Link to={`/companies/${companyId}`}>Open company timeline</Link></div></form>);
}
