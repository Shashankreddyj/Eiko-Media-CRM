import { useEffect, useState } from 'react';
import { get, post, patch, download } from './api.js';
import { Modal, Button, Field, Input, Select, Textarea, FormError, useForm, useToast, Badge, Icon } from './ui.jsx';
import { useFetch } from './hooks.js';

export const STAGES = ['New', 'Researching', 'Qualified', 'Contacted', 'Replied', 'Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost', 'Nurture'];
export const PRIORITIES = ['Low', 'Medium', 'High'];
export const RESEARCH = ['Not started', 'In progress', 'Completed', 'Needs review'];

let lookupCache; let ownersCache;
export function useLookups() { const q = useFetch(async () => (lookupCache ??= await get('/settings/lookups')), []); return q.data?.data ?? q.data ?? {}; }
export function useOwners() { const q = useFetch(async () => (ownersCache ??= await get('/users/options')), []); return q.data?.data ?? q.data ?? []; }
export const resetLookups = () => { lookupCache = null; };
const ownerOptions = (o) => o.map((u) => ({ value: u.id, label: u.name }));

export function DataList({ id, items = [] }) { return <datalist id={id}>{items.map((i) => <option key={i} value={i} />)}</datalist>; }

export function CompanyForm({ company, onClose, onSaved }) {
  const lk = useLookups(); const owners = useOwners(); const toast = useToast();
  const edit = !!company;
  const f = useForm({ name: '', domain: '', website: '', country: '', industry: '', lead_source: '', company_size: '', business_model: '', stage: 'New', research_status: 'Not started', priority: 'Medium',
    qualification_score: '', pipeline_value: '', owner_id: '', advertising_status: '', tech_stack: '', crm_used: '', notes: '', ...(company ? { ...company, tags: undefined } : {}), tags: (company?.tags || []).join(', ') });
  const [dup, setDup] = useState(null);
  const checkDomain = async () => { if (edit || !f.v.domain) return; try { const r = await get('/companies/check-duplicate', { domain: f.v.domain, name: f.v.name }); setDup(r.data.duplicates[0] || r.data.similar[0] || null); } catch { /* ignore */ } };
  const submit = f.submit(async (v) => {
    const body = { ...v, tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean) };
    if (!body.owner_id) delete body.owner_id; else body.owner_id = Number(body.owner_id);
    for (const k of ['id', 'owner_name', 'created_at', 'updated_at', 'archived_at', 'created_by', 'organization', 'counts', 'contact_count', 'last_activity_at', 'tag_list', 'domain_changed']) delete body[k];
    const r = edit ? await patch(`/companies/${company.id}`, body) : await post('/companies', body);
    toast(edit ? 'Company updated' : 'Company created'); onSaved(r.data);
  });
  const e = f.errors, s = f.set;
  return (<Modal title={edit ? 'Edit company' : 'New company'} size="wide" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>{edit ? 'Save changes' : 'Create company'}</Button></>}>
    <form onSubmit={submit} className="form-grid" noValidate>
      <div className="span"><FormError msg={f.formError} /></div>
      <Field label="Company name" required error={e.name}><Input value={f.v.name} onChange={s('name')} /></Field>
      <Field label="Domain" required error={e.domain} hint="e.g. example.com – used to detect duplicates"><Input value={f.v.domain} onChange={s('domain')} onBlur={checkDomain} /></Field>
      {dup && <div className="span alert warn"><Icon n="alert" /> Possible duplicate: <b>{dup.name}</b> ({dup.domain}) already exists.</div>}
      <Field label="Website" error={e.website}><Input value={f.v.website || ''} onChange={s('website')} placeholder="https://" /></Field>
      <Field label="Country" required error={e.country}><Input value={f.v.country} onChange={s('country')} /></Field>
      <Field label="Industry" required error={e.industry}><Input list="dl-ind" value={f.v.industry} onChange={s('industry')} /><DataList id="dl-ind" items={(lk.industry || []).map((x) => x.value)} /></Field>
      <Field label="Lead source" required error={e.lead_source}><Input list="dl-src" value={f.v.lead_source} onChange={s('lead_source')} /><DataList id="dl-src" items={(lk.lead_source || []).map((x) => x.value)} /></Field>
      <Field label="Owner" error={e.owner_id}><Select value={f.v.owner_id} onChange={s('owner_id')} options={ownerOptions(owners)} placeholder="Me" /></Field>
      <Field label="Stage" error={e.stage}><Select value={f.v.stage} onChange={s('stage')} options={STAGES} /></Field>
      <Field label="Research status"><Select value={f.v.research_status} onChange={s('research_status')} options={RESEARCH} /></Field>
      <Field label="Priority"><Select value={f.v.priority} onChange={s('priority')} options={PRIORITIES} /></Field>
      <Field label="Company size"><Input list="dl-size" value={f.v.company_size || ''} onChange={s('company_size')} /><DataList id="dl-size" items={(lk.company_size || []).map((x) => x.value)} /></Field>
      <Field label="Business model"><Input list="dl-bm" value={f.v.business_model || ''} onChange={s('business_model')} /><DataList id="dl-bm" items={(lk.business_model || []).map((x) => x.value)} /></Field>
      <Field label="Qualification score (0–100)" error={e.qualification_score}><Input type="number" min="0" max="100" value={f.v.qualification_score ?? ''} onChange={s('qualification_score')} /></Field>
      <Field label="Pipeline value (USD)" error={e.pipeline_value}><Input type="number" min="0" value={f.v.pipeline_value ?? ''} onChange={s('pipeline_value')} /></Field>
      <Field label="Advertising status"><Input value={f.v.advertising_status || ''} onChange={s('advertising_status')} placeholder="e.g. Running Google Ads" /></Field>
      <Field label="CRM used"><Input value={f.v.crm_used || ''} onChange={s('crm_used')} /></Field>
      <Field label="Tech stack" span><Input value={f.v.tech_stack || ''} onChange={s('tech_stack')} /></Field>
      <Field label="Tags" span hint="Comma separated"><Input value={f.v.tags} onChange={s('tags')} /></Field>
      <Field label="Notes" span error={e.notes}><Textarea value={f.v.notes || ''} onChange={s('notes')} /></Field>
    </form></Modal>);
}

export function ContactForm({ contact, companyId, companies, onClose, onSaved }) {
  const toast = useToast(); const edit = !!contact;
  const f = useForm({ company_id: companyId || '', name: '', job_title: '', email: '', email_status: 'unverified', email_source_url: '', email_verified_at: '', phone: '', phone_status: 'unverified', whatsapp: '', linkedin_url: '', source_url: '', preferred_method: '', is_decision_maker: false, opted_out: false, lawful_basis: '', notes: '', ...(contact || {}) });
  const [dups, setDups] = useState(null);
  const submit = f.submit(async (v) => {
    const body = { ...v }; for (const k of ['id', 'company_name', 'created_at', 'updated_at', 'archived_at', 'created_by', 'phone_normalized']) delete body[k];
    body.company_id = Number(body.company_id); body.is_decision_maker = !!body.is_decision_maker; body.opted_out = !!body.opted_out;
    try { const r = edit ? await patch(`/contacts/${contact.id}`, body) : await post('/contacts', body); toast('Contact saved'); onSaved(r.data); }
    catch (err) { if (err.status === 409 && err.details?.duplicates) setDups(err.details.duplicates); throw err; }
  });
  const forceSave = f.submit(async (v) => { const body = { ...v, allowDuplicate: true, company_id: Number(v.company_id), is_decision_maker: !!v.is_decision_maker, opted_out: !!v.opted_out }; for (const k of ['id', 'company_name', 'created_at', 'updated_at', 'archived_at', 'created_by', 'phone_normalized']) delete body[k]; const r = edit ? await patch(`/contacts/${contact.id}`, body) : await post('/contacts', body); toast('Contact saved'); onSaved(r.data); });
  const e = f.errors, s = f.set;
  return (<Modal title={edit ? 'Edit contact' : 'New contact'} size="wide" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save contact</Button></>}>
    <form onSubmit={submit} className="form-grid" noValidate>
      <div className="span"><FormError msg={f.formError} /></div>
      {dups && <div className="span alert warn" role="alert"><div><b>Possible duplicate</b>{dups.map((d) => <div key={d.id + d.matched_on}>{d.name} · {d.company_name} (same {d.matched_on})</div>)}<Button size="sm" className="mt" onClick={forceSave}>Save anyway</Button></div></div>}
      {companies && <Field label="Company" required error={e.company_id}><Select value={f.v.company_id} onChange={s('company_id')} options={companies.map((c) => ({ value: c.id, label: c.name }))} placeholder="Select…" disabled={edit} /></Field>}
      <Field label="Full name" required error={e.name}><Input value={f.v.name} onChange={s('name')} /></Field>
      <Field label="Job title"><Input value={f.v.job_title || ''} onChange={s('job_title')} /></Field>
      <Field label="Business email" error={e.email}><Input type="email" value={f.v.email || ''} onChange={s('email')} /></Field>
      <Field label="Email status" hint="'Verified' needs a source URL – never mark guessed emails verified" error={e.email_status}><Select value={f.v.email_status} onChange={s('email_status')} options={['unverified', 'verified', 'bounced', 'outdated']} /></Field>
      <Field label="Email source URL" error={e.email_source_url}><Input value={f.v.email_source_url || ''} onChange={s('email_source_url')} placeholder="https://" /></Field>
      <Field label="Verified on" error={e.email_verified_at}><Input type="date" value={(f.v.email_verified_at || '').slice(0, 10)} onChange={s('email_verified_at')} /></Field>
      <Field label="Public phone" error={e.phone}><Input value={f.v.phone || ''} onChange={s('phone')} /></Field>
      <Field label="WhatsApp"><Input value={f.v.whatsapp || ''} onChange={s('whatsapp')} /></Field>
      <Field label="LinkedIn URL" error={e.linkedin_url}><Input value={f.v.linkedin_url || ''} onChange={s('linkedin_url')} /></Field>
      <Field label="Source URL" error={e.source_url}><Input value={f.v.source_url || ''} onChange={s('source_url')} /></Field>
      <Field label="Preferred contact"><Select value={f.v.preferred_method || ''} onChange={s('preferred_method')} options={['email', 'phone', 'whatsapp', 'linkedin']} placeholder="No preference" /></Field>
      <Field label="Lawful basis / data source note"><Input value={f.v.lawful_basis || ''} onChange={s('lawful_basis')} placeholder="e.g. Legitimate interest – public company page" /></Field>
      <label className="check"><input type="checkbox" checked={!!f.v.is_decision_maker} onChange={s('is_decision_maker')} /> Decision maker</label>
      <label className="check"><input type="checkbox" checked={!!f.v.opted_out} onChange={s('opted_out')} /> Opted out of outreach</label>
      <Field label="Notes" span><Textarea value={f.v.notes || ''} onChange={s('notes')} /></Field>
    </form></Modal>);
}

export function TaskForm({ task, defaults = {}, onClose, onSaved }) {
  const owners = useOwners(); const toast = useToast(); const edit = !!task;
  const f = useForm({ title: '', description: '', due_date: '', priority: 'Medium', status: 'open', owner_id: '', ...defaults, ...(task || {}) });
  const submit = f.submit(async (v) => {
    const body = { title: v.title, description: v.description, due_date: v.due_date || null, priority: v.priority, status: v.status, owner_id: v.owner_id ? Number(v.owner_id) : null,
      company_id: v.company_id || null, contact_id: v.contact_id || null, project_id: v.project_id || null, client_visible: !!v.client_visible };
    const r = edit ? await patch(`/tasks/${task.id}`, body) : await post('/tasks', body); toast(edit ? 'Task updated' : 'Task created'); onSaved(r.data);
  });
  const e = f.errors, s = f.set;
  return (<Modal title={edit ? 'Edit task' : 'New task'} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={f.busy} onClick={submit}>Save task</Button></>}>
    <form className="form-grid" onSubmit={submit} noValidate><div className="span"><FormError msg={f.formError} /></div>
      <Field label="Title" span required error={e.title}><Input value={f.v.title} onChange={s('title')} /></Field>
      <Field label="Due date" error={e.due_date}><Input type="date" value={f.v.due_date || ''} onChange={s('due_date')} /></Field>
      <Field label="Priority"><Select value={f.v.priority} onChange={s('priority')} options={PRIORITIES} /></Field>
      <Field label="Owner"><Select value={f.v.owner_id || ''} onChange={s('owner_id')} options={ownerOptions(owners)} placeholder="Me" /></Field>
      <Field label="Status"><Select value={f.v.status} onChange={s('status')} options={['open', 'in_progress', 'done', 'cancelled']} /></Field>
      {f.v.project_id && <label className="check span"><input type="checkbox" checked={!!f.v.client_visible} onChange={s('client_visible')} /> Visible to the client in their portal</label>}
      <Field label="Description" span error={e.description}><Textarea value={f.v.description || ''} onChange={s('description')} /></Field></form></Modal>);
}

export function ExportMenu({ type, query = {} }) {
  const toast = useToast(); const [busy, setBusy] = useState('');
  const go = async (format) => { setBusy(format); try { await download(`/reports/export/${type}`, { ...query, format }, `${type}.${format}`); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };
  return (<div className="row"><Button icon="download" loading={busy === 'csv'} onClick={() => go('csv')}>CSV</Button><Button icon="download" loading={busy === 'xlsx'} onClick={() => go('xlsx')}>XLSX</Button></div>);
}
export const tone = (v) => v;
