import { downloadFile } from '../api.js';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, del, get, patch, post } from '../api.js';
import { useFetch, useTitle } from '../hooks.js';
import { Async, Badge, Button, Empty, Field, FormError, Input, Modal, PageHead, Select, Score, Tabs, Textarea, fmtDate, fmtDateTime, isOverdue, label, money, useConfirm, useForm, useToast, Icon } from '../ui.jsx';
import { CompanyForm, ContactForm, TaskForm, STAGES, useLookups } from '../components.jsx';
import { useAuth } from '../auth.jsx';

const Kv = ({ k, children }) => <><dt>{k}</dt><dd>{children || <span className="muted">–</span>}</dd></>;
const ext = (u) => (u ? <a href={u} target="_blank" rel="noopener noreferrer nofollow">{u.replace(/^https?:\/\//, '').slice(0, 48)}</a> : null);

export default function CompanyProfile() {
  const { id } = useParams(); const nav = useNavigate(); const toast = useToast(); const { can, user } = useAuth(); const [confirm, confirmNode] = useConfirm();
  const [tab, setTab] = useState('overview'); const [edit, setEdit] = useState(false); const [mkClient, setMkClient] = useState(false);
  const c = useFetch(() => get(`/companies/${id}`), [id]);
  useTitle(c.data?.name || 'Company');
  const write = can('companies:write');
  const archive = async () => { if (await confirm({ title: 'Archive company', message: 'Archived companies are hidden from lists but can be restored.', danger: true, confirmLabel: 'Archive' })) { await post(`/companies/${id}/archive`); toast('Company archived'); nav('/companies'); } };
  const restore = async () => { try { await post(`/companies/${id}/restore`); toast('Company restored'); c.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (<>{confirmNode}<Async q={c}>{(co) => (<>
    <p><Link to="/companies">← Companies</Link></p>
    <PageHead title={co.name} sub={<span className="row"><span>{co.domain}</span><Badge v={co.stage} /><Badge v={co.priority} />{co.archived_at && <Badge tone="bad">Archived</Badge>}{co.organization && <Link to={`/clients/${co.organization.id}`}><Badge tone="ok">Client</Badge></Link>}</span>}>
      {write && !co.archived_at && <Button icon="edit" onClick={() => setEdit(true)}>Edit</Button>}
      {can('clients:write') && !co.organization && !co.archived_at && <Button onClick={() => setMkClient(true)}>Convert to client</Button>}
      {write && (co.archived_at ? <Button onClick={restore}>Restore</Button> : <Button variant="danger" onClick={archive}>Archive</Button>)}</PageHead>
    <Tabs value={tab} onChange={setTab} tabs={[['overview', 'Overview'], ['contacts', `Contacts (${co.counts.contacts})`], ['research', 'Research'], ['qualification', 'Qualification'], ['activity', 'Activity'], ['files', `Files (${co.counts.files})`], ['tasks', `Tasks (${co.counts.tasks})`], ['history', 'History']]} />
    {tab === 'overview' && <Overview co={co} />}
    {tab === 'contacts' && <ContactsTab co={co} onChange={c.reload} />}
    {tab === 'research' && <ResearchTab co={co} onChange={c.reload} />}
    {tab === 'qualification' && <Qualification co={co} onChange={c.reload} />}
    {tab === 'activity' && <ActivityTab co={co} onChange={c.reload} />}
    {tab === 'files' && <FilesTab co={co} onChange={c.reload} />}
    {tab === 'tasks' && <TasksTab co={co} onChange={c.reload} />}
    {tab === 'history' && <HistoryTab co={co} />}
    {edit && <CompanyForm company={co} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); c.reload(); }} />}
    {mkClient && <ConvertClient co={co} onClose={() => setMkClient(false)} onDone={(o) => nav(`/clients/${o.id}`)} />}
  </>)}</Async></>);
}

function Overview({ co }) {
  return (<div className="grid g2"><div className="card card-b"><h2>Company</h2><dl className="kv mt">
    <Kv k="Website">{ext(co.website)}</Kv><Kv k="Country">{co.country}</Kv><Kv k="Industry">{co.industry}</Kv><Kv k="Size">{co.company_size}</Kv><Kv k="Business model">{co.business_model}</Kv>
    <Kv k="Lead source">{co.lead_source}</Kv><Kv k="Owner">{co.owner_name}</Kv><Kv k="Advertising">{co.advertising_status}</Kv><Kv k="Tech stack">{co.tech_stack}</Kv><Kv k="CRM">{co.crm_used}</Kv>
    <Kv k="Tags">{co.tags.length ? <span className="chips">{co.tags.map((t) => <Badge key={t}>{t}</Badge>)}</span> : null}</Kv><Kv k="Created">{fmtDate(co.created_at)}</Kv><Kv k="Updated">{fmtDateTime(co.updated_at)}</Kv></dl></div>
    <div className="grid"><div className="card card-b"><h2>Pipeline</h2><dl className="kv mt"><Kv k="Stage"><Badge v={co.stage} /></Kv><Kv k="Research"><Badge tone="info">{co.research_status}</Badge></Kv><Kv k="Score"><Score v={co.qualification_score} /></Kv>
      <Kv k="Value">{co.pipeline_value ? money(co.pipeline_value) : null}</Kv><Kv k="Next action">{co.next_action}</Kv><Kv k="Next follow-up">{co.next_followup_date && <Badge tone={isOverdue(co.next_followup_date, 'open') ? 'bad' : 'warn'}>{fmtDate(co.next_followup_date)}</Badge>}</Kv></dl></div>
      {co.notes && <div className="card card-b"><h2>Notes</h2><p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{co.notes}</p></div>}</div></div>);
}

function ContactsTab({ co, onChange }) {
  const { can } = useAuth(); const toast = useToast(); const [confirm, node] = useConfirm();
  const q = useFetch(() => get(`/companies/${co.id}/contacts`), [co.id]); const [form, setForm] = useState(null);
  const w = can('contacts:write');
  return (<div className="card">{node}<div className="card-h"><h2>Contacts</h2>{w && !co.archived_at && <Button size="sm" variant="primary" icon="plus" onClick={() => setForm({})}>Add contact</Button>}</div>
    <Async q={q} empty={<Empty icon="users" title="No contacts yet">Add decision makers and record where you found their details.</Empty>}>{(rows) => (<div className="tbl-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Preferred</th><th /></tr></thead><tbody>{rows.map((r) => (<tr key={r.id}>
      <td><div className="cell-main">{r.name} {r.is_decision_maker ? <Badge tone="brand">Decision maker</Badge> : null}{r.opted_out ? <Badge tone="bad">Opted out</Badge> : null}</div><div className="cell-sub">{r.job_title}</div></td>
      <td>{r.email ? <><a href={`mailto:${r.email}`}>{r.email}</a> <Badge v={r.email_status} /><div className="cell-sub">{r.email_verified_at ? `verified ${fmtDate(r.email_verified_at)} · ` : ''}{ext(r.email_source_url)}</div></> : '–'}</td>
      <td>{r.phone ? <>{r.phone} <Badge v={r.phone_status} /></> : '–'}{r.linkedin_url && <div className="cell-sub">{ext(r.linkedin_url)}</div>}</td><td>{r.preferred_method || '–'}</td>
      <td>{w && <span className="row"><Button size="sm" variant="ghost" onClick={() => setForm(r)}>Edit</Button><Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: 'Archive contact', message: `Archive ${r.name}?`, danger: true })) { await post(`/contacts/${r.id}/archive`); toast('Contact archived'); q.reload(); onChange(); } }}>Archive</Button></span>}</td></tr>))}</tbody></table></div>)}</Async>
    {form && <ContactForm contact={form.id ? form : null} companyId={co.id} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.reload(); onChange(); }} />}</div>);
}

function ResearchTab({ co, onChange }) {
  const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get(`/companies/${co.id}/research`), [co.id]); const [kind, setKind] = useState(null); const [confirm, node] = useConfirm();
  const items = (q.data || []).filter((i) => i.kind !== 'criterion'); const w = can('research:write') && !co.archived_at;
  const col = (k, title, hint) => (<div className="card"><div className="card-h"><div><h2>{title}</h2><span className="muted" style={{ fontSize: 12 }}>{hint}</span></div>{w && <Button size="sm" icon="plus" onClick={() => setKind(k)}>Add</Button>}</div>
    {items.filter((i) => i.kind === k).length ? <ul className="list">{items.filter((i) => i.kind === k).map((i) => (<li key={i.id} style={{ alignItems: 'flex-start' }}><div><div className="cell-main">{i.title}</div>{i.body && <div style={{ whiteSpace: 'pre-wrap' }}>{i.body}</div>}<div className="cell-sub">{i.source_url ? ext(i.source_url) : 'No source'} · {i.author_name} · {fmtDate(i.created_at)}</div></div>
      {w && <Button size="sm" variant="ghost" aria-label="Delete" onClick={async () => { if (await confirm({ title: 'Delete item', message: 'Delete this research item?', danger: true })) { await del(`/companies/${co.id}/research/${i.id}`); q.reload(); } }}><Icon n="trash" size={15} /></Button>}</li>))}</ul> : <Empty icon="file" title={`No ${k}s yet`}>{k === 'fact' ? 'Facts need a source URL.' : 'Record unverified beliefs here, not as facts.'}</Empty>}</div>);
  return (<>{node}<div className="alert info" style={{ marginBottom: 16 }}>Keep facts (with sources) separate from assumptions so reps know what is confirmed.</div><Async q={q}>{() => <div className="grid g2">{col('fact', 'Facts & evidence', 'Verified, with source URL')}{col('assumption', 'Assumptions', 'Not yet verified')}</div>}</Async>
    {kind && <ResearchForm co={co} kind={kind} onClose={() => setKind(null)} onSaved={() => { setKind(null); q.reload(); onChange(); }} />}</>);
}
function ResearchForm({ co, kind, onClose, onSaved }) {
  const f = useForm({ title: '', body: '', source_url: '', rating: '' }); const e = f.errors;
  const submit = f.submit(async (v) => { await post(`/companies/${co.id}/research`, { kind, title: v.title, body: v.body, source_url: v.source_url, rating: v.rating }); onSaved(); });
  return (<Modal title={`Add ${kind}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save</Button></>}><form className="grid" onSubmit={submit}><FormError msg={f.formError} />
    <Field label="Title" required error={e.title}><Input value={f.v.title} onChange={f.set('title')} /></Field>
    {kind === 'criterion' && <Field label="Rating (0–5)" error={e.rating}><Input type="number" min="0" max="5" value={f.v.rating} onChange={f.set('rating')} /></Field>}
    <Field label={kind === 'fact' ? 'Source URL (required)' : 'Source URL (optional)'} error={e.source_url}><Input value={f.v.source_url} onChange={f.set('source_url')} placeholder="https://" /></Field>
    <Field label="Details" error={e.body}><Textarea value={f.v.body} onChange={f.set('body')} /></Field></form></Modal>);
}

const CRITERIA = ['Fits ideal customer profile', 'Active advertising spend', 'Decision-maker reachable', 'Budget likely available', 'Timing / urgency'];
function Qualification({ co, onChange }) {
  const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get(`/companies/${co.id}/research`), [co.id]); const [ratingOpen, setRatingOpen] = useState(false);
  const f = useForm({ qualification_score: co.qualification_score ?? '', priority: co.priority, decision_maker_access: co.decision_maker_access || '', estimated_budget: co.estimated_budget ?? '', timing: co.timing || '', next_action: co.next_action || '', next_followup_date: co.next_followup_date || '', disqualification_reason: co.disqualification_reason || '', research_status: co.research_status });
  const crit = (q.data || []).filter((i) => i.kind === 'criterion'); const w = can('companies:write') && !co.archived_at;
  const submit = f.submit(async (v) => { await patch(`/companies/${co.id}`, v); toast('Qualification saved'); onChange(); });
  const avg = crit.length ? Math.round((crit.reduce((a, c) => a + (c.rating || 0), 0) / (crit.length * 5)) * 100) : null;
  return (<div className="grid g2"><div className="card"><div className="card-h"><div><h2>Qualification criteria</h2><span className="muted" style={{ fontSize: 12 }}>{avg != null ? `Suggested fit score: ${avg}` : 'Rate each criterion 0–5'}</span></div>{w && <Button size="sm" icon="plus" onClick={() => setRatingOpen(true)}>Add criterion</Button>}</div>
    {crit.length ? <ul className="list">{crit.map((c) => <li key={c.id}><span><b>{c.title}</b>{c.body && <div className="cell-sub">{c.body}</div>}</span><Badge tone={c.rating >= 4 ? 'ok' : c.rating >= 2 ? 'warn' : 'bad'}>{c.rating}/5</Badge></li>)}</ul> : <Empty icon="check" title="No criteria rated">Suggested: {CRITERIA.join(' · ')}</Empty>}</div>
    <form className="card card-b form-grid" onSubmit={submit}><div className="span"><h2>Decision & next step</h2></div><div className="span"><FormError msg={f.formError} /></div>
      <Field label="Fit score (0–100)" error={f.errors.qualification_score}><Input type="number" min="0" max="100" disabled={!w} value={f.v.qualification_score} onChange={f.set('qualification_score')} /></Field>
      <Field label="Research status"><Select disabled={!w} value={f.v.research_status} onChange={f.set('research_status')} options={['Not started', 'In progress', 'Completed', 'Needs review']} /></Field>
      <Field label="Decision-maker access" span><Input disabled={!w} value={f.v.decision_maker_access} onChange={f.set('decision_maker_access')} placeholder="e.g. Direct line to Head of Growth" /></Field>
      <Field label="Estimated budget (USD)"><Input type="number" min="0" disabled={!w} value={f.v.estimated_budget} onChange={f.set('estimated_budget')} /></Field>
      <Field label="Timing"><Input disabled={!w} value={f.v.timing} onChange={f.set('timing')} placeholder="e.g. Q2 start" /></Field>
      <Field label="Next action" span><Input disabled={!w} value={f.v.next_action} onChange={f.set('next_action')} /></Field>
      <Field label="Next follow-up"><Input type="date" disabled={!w} value={f.v.next_followup_date} onChange={f.set('next_followup_date')} /></Field>
      <Field label="Disqualification reason" hint="Fill when moving to Lost"><Input disabled={!w} value={f.v.disqualification_reason} onChange={f.set('disqualification_reason')} /></Field>
      {w && <div className="span"><Button variant="primary" type="submit" loading={f.busy}>Save</Button></div>}</form>
    {ratingOpen && <ResearchForm co={co} kind="criterion" onClose={() => setRatingOpen(false)} onSaved={() => { setRatingOpen(false); q.reload(); }} />}</div>);
}

const TYPE_ICON = { email: 'mail', call: 'phone', linkedin: 'link', meeting: 'calendar', note: 'file' };
function ActivityTab({ co, onChange }) {
  const { can } = useAuth(); const q = useFetch(() => get(`/companies/${co.id}/activities`), [co.id]); const [open, setOpen] = useState(false); const lk = useLookups();
  const contacts = useFetch(() => get(`/companies/${co.id}/contacts`), [co.id]);
  return (<div className="card"><div className="card-h"><h2>Activity timeline</h2>{can('activities:write') && !co.archived_at && <Button size="sm" variant="primary" icon="plus" onClick={() => setOpen(true)}>Log activity</Button>}</div>
    <div className="card-b"><Async q={q} empty={<Empty title="No activity yet">Log emails, calls, LinkedIn touches and meetings.</Empty>}>{(rows) => (<ul className="tl">{rows.map((a) => (<li key={a.id} className={a.type === 'system' || a.type === 'stage_change' ? 'sys' : ''}>
      <div className="row"><b>{a.type === 'stage_change' ? 'Stage change' : label(a.type)}</b>{a.direction && <Badge tone={a.direction === 'inbound' ? 'ok' : 'info'}>{a.direction}</Badge>}<span className="cell-sub">{fmtDateTime(a.occurred_at)} · {a.owner_name}</span></div>
      {a.subject && <div className="cell-main">{a.subject}</div>}{a.summary && <div style={{ whiteSpace: 'pre-wrap' }}>{a.summary}</div>}{a.response && <div className="alert info mt" style={{ padding: '6px 10px' }}>Response: {a.response}</div>}
      <div className="cell-sub">{a.contact_name && `With ${a.contact_name}`}{a.template_used && ` · Template: ${a.template_used}`}{a.followup_date && ` · Follow-up ${fmtDate(a.followup_date)}`}</div></li>))}</ul>)}</Async></div>
    {open && <ActivityForm co={co} contacts={contacts.data || []} templates={(lk.email_template || []).map((t) => t.value)} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); q.reload(); onChange(); }} />}</div>);
}
function ActivityForm({ co, contacts, templates, onClose, onSaved }) {
  const toast = useToast(); const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const f = useForm({ type: 'email', direction: 'outbound', contact_id: '', subject: '', template_used: '', summary: '', response: '', occurred_at: now, followup_date: '' }); const e = f.errors;
  const submit = f.submit(async (v) => { await post(`/companies/${co.id}/activities`, { ...v, occurred_at: new Date(v.occurred_at).toISOString() }); toast('Activity logged'); onSaved(); });
  return (<Modal title="Log activity" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save</Button></>}><form className="form-grid" onSubmit={submit}><div className="span"><FormError msg={f.formError} /></div>
    <Field label="Type"><Select value={f.v.type} onChange={f.set('type')} options={['email', 'call', 'linkedin', 'meeting', 'note']} /></Field>
    <Field label="Direction"><Select value={f.v.direction} onChange={f.set('direction')} options={[{ value: 'outbound', label: 'Outbound (we reached out)' }, { value: 'inbound', label: 'Inbound (they replied)' }, { value: '', label: 'n/a' }]} /></Field>
    <Field label="Date & time" error={e.occurred_at}><Input type="datetime-local" value={f.v.occurred_at} onChange={f.set('occurred_at')} /></Field>
    <Field label="Contact"><Select value={f.v.contact_id} onChange={f.set('contact_id')} options={contacts.map((c) => ({ value: c.id, label: c.name }))} placeholder="—" /></Field>
    <Field label="Subject" span error={e.subject}><Input value={f.v.subject} onChange={f.set('subject')} /></Field>
    <Field label="Template used"><Input list="tpl" value={f.v.template_used} onChange={f.set('template_used')} /><datalist id="tpl">{templates.map((t) => <option key={t} value={t} />)}</datalist></Field>
    <Field label="Schedule follow-up" hint="Creates a task and sets the next follow-up"><Input type="date" value={f.v.followup_date} onChange={f.set('followup_date')} error={e.followup_date} /></Field>
    <Field label="Summary / meeting notes" span error={e.summary}><Textarea value={f.v.summary} onChange={f.set('summary')} /></Field>
    <Field label="Response" span><Input value={f.v.response} onChange={f.set('response')} placeholder="What did they say?" /></Field></form></Modal>);
}

function FilesTab({ co, onChange }) {
  const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get(`/companies/${co.id}/files`), [co.id]); const [busy, setBusy] = useState(false); const [url, setUrl] = useState(''); const [confirm, node] = useConfirm();
  const w = can('companies:write') && !co.archived_at;
  const send = async (fd) => { setBusy(true); try { await api(`/companies/${co.id}/files`, { method: 'POST', form: fd }); toast('Saved'); q.reload(); onChange(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  return (<div className="card">{node}<div className="card-h"><h2>Files & links</h2><span className="muted">Internal only</span></div>
    {w && <div className="toolbar"><input type="file" aria-label="Upload file" onChange={(e) => { if (e.target.files[0]) { const fd = new FormData(); fd.append('file', e.target.files[0]); send(fd); e.target.value = ''; } }} disabled={busy} />
      <input className="input" style={{ flex: 1 }} placeholder="…or paste a link (https://)" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Link URL" /><Button disabled={!url} onClick={() => { const fd = new FormData(); fd.append('url', url); send(fd).then(() => setUrl('')); }}>Add link</Button></div>}
    <Async q={q} empty={<Empty icon="file" title="No files">Upload documents or add links to research.</Empty>}>{(rows) => <ul className="list">{rows.map((f) => (<li key={f.id}><div>{f.kind === 'file' ? <a href="#download" onClick={(e) => { e.preventDefault(); downloadFile(f.id, f.name); }}>{f.name}</a> : ext(f.url)}<div className="cell-sub">{f.kind} · {fmtDate(f.created_at)} · {f.uploaded_by_name}</div></div>
      {w && <Button size="sm" variant="ghost" aria-label={`Delete ${f.name}`} onClick={async () => { if (await confirm({ title: 'Delete', message: `Delete ${f.name}?`, danger: true })) { await del(`/companies/${co.id}/files/${f.id}`); q.reload(); onChange(); } }}><Icon n="trash" size={15} /></Button>}</li>))}</ul>}</Async></div>);
}

function TasksTab({ co, onChange }) {
  const { can } = useAuth(); const toast = useToast(); const q = useFetch(() => get('/tasks', { company: co.id, pageSize: 100, status: 'open,in_progress,done' }), [co.id]); const [form, setForm] = useState(null);
  return (<div className="card"><div className="card-h"><h2>Tasks & follow-ups</h2>{can('tasks:write') && <Button size="sm" variant="primary" icon="plus" onClick={() => setForm({})}>New task</Button>}</div>
    <Async q={q} empty={<Empty icon="check" title="No tasks">Schedule a follow-up to keep this lead moving.</Empty>}>{(rows) => <ul className="list">{rows.map((t) => (<li key={t.id}><div><div className="cell-main" style={t.status === 'done' ? { textDecoration: 'line-through' } : {}}>{t.title}</div><div className="cell-sub">{t.owner_name}</div></div>
      <span className="row"><Badge tone={isOverdue(t.due_date, t.status) ? 'bad' : ''}>{fmtDate(t.due_date)}</Badge><Badge v={t.status} />{t.status !== 'done' && can('tasks:write') && <Button size="sm" onClick={async () => { await patch(`/tasks/${t.id}`, { status: 'done' }); toast('Task completed'); q.reload(); onChange(); }}>Done</Button>}</span></li>))}</ul>}</Async>
    {form && <TaskForm defaults={{ company_id: co.id, owner_id: co.owner_id }} onClose={() => setForm(null)} onSaved={() => { setForm(null); q.reload(); onChange(); }} />}</div>);
}

function HistoryTab({ co }) {
  const q = useFetch(() => get(`/companies/${co.id}/history`), [co.id]);
  return (<div className="card"><div className="card-h"><h2>Change history</h2></div><Async q={q} empty={<Empty title="No changes recorded" />}>{(rows) => <ul className="list">{rows.map((h) => (<li key={h.id} style={{ alignItems: 'flex-start' }}><div><b>{h.action.replace('.', ' · ')}</b><div className="cell-sub">{h.user_email} · {fmtDateTime(h.created_at)}</div>
    {h.details && <div className="cell-sub">{Object.entries(h.details).map(([k, v]) => <div key={k}>{k}: {v && typeof v === 'object' && 'from' in v ? <>{String(v.from ?? '–')} → <b>{String(v.to ?? '–')}</b></> : JSON.stringify(v)}</div>)}</div>}</div></li>))}</ul>}</Async></div>);
}

function ConvertClient({ co, onClose, onDone }) {
  const toast = useToast(); const f = useForm({ name: co.name });
  const submit = f.submit(async (v) => { const r = await post('/clients', { name: v.name, company_id: co.id, markWon: true }); toast('Client account created'); onDone(r.data); });
  return (<Modal title="Convert to client" size="sm" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Create client</Button></>}>
    <form className="grid" onSubmit={submit}><FormError msg={f.formError} /><p className="muted">Creates a client organization linked to this company and moves it to <b>Won</b>. Nothing internal is shared until you explicitly share it.</p><Field label="Client name" error={f.errors.name}><Input value={f.v.name} onChange={f.set('name')} /></Field></form></Modal>);
}
