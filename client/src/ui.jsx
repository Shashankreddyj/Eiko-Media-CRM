import { I } from './icons.js';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

export const Icon = ({ n, size = 18 }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[n].split(' M').map((d, i) => <path key={i} d={(i ? 'M' : '') + d} />)}</svg>);

export const Button = ({ variant, size, icon, children, loading, ...p }) => (
  <button type="button" {...p} disabled={p.disabled || loading} className={`btn ${variant || ''} ${size || ''} ${p.className || ''}`}>
    {loading ? <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> : icon ? <Icon n={icon} size={16} /> : null}{children}
  </button>);

export function Field({ label, error, hint, children, span, required }) {
  const id = useId();
  const child = children && typeof children === 'object' && 'props' in children ? { ...children, props: { ...children.props, id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? id + 'e' : undefined } } : children;
  return (<div className={`field ${span ? 'span2' : ''}`}><label htmlFor={id}>{label}{required && <span aria-hidden> *</span>}</label>{child}{hint && !error && <span className="hint">{hint}</span>}{error && <span className="err" id={id + 'e'} role="alert">{error}</span>}</div>);
}
export const Input = (p) => <input className="input" {...p} />;
export const Select = ({ options = [], placeholder, children, ...p }) => (
  <select className="select" {...p}>{placeholder !== undefined && <option value="">{placeholder}</option>}
    {children || options.map((o) => (typeof o === 'object' ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o} value={o}>{o}</option>))}</select>);
export const Textarea = (p) => <textarea className="textarea" {...p} />;

const TONES = { New: 'info', Researching: 'info', Qualified: 'brand', Contacted: 'brand', Replied: 'ok', Discovery: 'ok', Proposal: 'warn', Negotiation: 'warn', Won: 'ok', Lost: 'bad', Nurture: '',
  High: 'bad', Medium: 'warn', Low: '', verified: 'ok', unverified: 'warn', bounced: 'bad', outdated: '', active: 'ok', invited: 'info', deactivated: 'bad', paused: 'warn', closed: '',
  on_track: 'ok', at_risk: 'warn', blocked: 'bad', planning: 'info', on_hold: 'warn', completed: 'ok', open: 'info', in_progress: 'brand', done: 'ok', cancelled: '', pending: '' };
export const Badge = ({ v, tone, children }) => <span className={`badge ${tone ?? TONES[v] ?? ''}`}>{children ?? String(v ?? '').replace(/_/g, ' ')}</span>;
export const Score = ({ v }) => { if (v == null) return <span className="muted">–</span>; const [bg, fg] = v >= 70 ? ['#d1fae5', '#047857'] : v >= 40 ? ['#fef3c7', '#b45309'] : ['#fee2e2', '#b91c1c']; return <span className="score" style={{ background: bg, color: fg }}>{v}</span>; };

export const Spinner = () => <div className="loading" role="status" aria-label="Loading"><span className="spinner" /></div>;
export const Empty = ({ icon = 'inbox', title, children, action }) => (<div className="empty"><div className="ico"><Icon n={icon} size={22} /></div><h3>{title}</h3><div>{children}</div>{action && <div className="mt">{action}</div>}</div>);
export const ErrorState = ({ error, retry }) => (<div className="empty"><div className="ico" style={{ background: 'var(--bad-l)', color: 'var(--bad)' }}><Icon n="alert" size={22} /></div><h3>Something went wrong</h3><div>{error?.message || 'Unable to load data.'}</div>{retry && <div className="mt"><Button onClick={retry} icon="refresh">Try again</Button></div>}</div>);
export const Async = ({ q, children, empty }) => q.loading && !q.data ? <Spinner /> : q.error && !q.data ? <ErrorState error={q.error} retry={q.reload} /> : empty && Array.isArray(q.data) && !q.data.length ? empty : children(q.data);

export function Modal({ title, onClose, children, footer, size }) {
  const ref = useRef(); const tid = useId();
  useEffect(() => {
    const prev = document.activeElement; const el = ref.current;
    (el.querySelector('input,select,textarea,button.primary') || el).focus();
    const key = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Tab') { const f = [...el.querySelectorAll('a[href],button:not(:disabled),input,select,textarea,[tabindex]:not([tabindex="-1"])')]; if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } };
    document.addEventListener('keydown', key); document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [onClose]);
  return (<div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`modal ${size || ''}`} role="dialog" aria-modal="true" aria-labelledby={tid} ref={ref} tabIndex={-1}>
      <div className="modal-h"><h2 id={tid}>{title}</h2><button className="btn ghost sm" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
      <div className="modal-b">{children}</div>{footer && <div className="modal-f">{footer}</div>}</div></div>);
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, tone = 'ok') => { const id = Math.random(); setItems((i) => [...i, { id, msg, tone }]); setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), 4500); }, []);
  return (<ToastCtx.Provider value={push}>{children}<div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.msg}</div>)}</div></ToastCtx.Provider>);
}

export function useConfirm() {
  const [s, set] = useState(null);
  const confirm = (opts) => new Promise((res) => set({ ...opts, res }));
  const close = (v) => { s.res(v); set(null); };
  const node = s && (<Modal size="sm" title={s.title || 'Are you sure?'} onClose={() => close(false)} footer={<><Button onClick={() => close(false)}>Cancel</Button><Button variant={s.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{s.confirmLabel || 'Confirm'}</Button></>}><p>{s.message}</p></Modal>);
  return [confirm, node];
}

export function Pager({ meta, onPage }) {
  if (!meta) return null;
  const { page, totalPages, total, pageSize } = meta;
  const from = total ? (page - 1) * pageSize + 1 : 0, to = Math.min(total, page * pageSize);
  return (<div className="pager"><span>{total ? `${from}–${to} of ${total}` : 'No results'}</span>
    <div className="row"><Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} icon="chevL">Prev</Button><span>Page {page} / {totalPages}</span><Button size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next <Icon n="chevR" size={14} /></Button></div></div>);
}

export const SearchBox = ({ value, onChange, placeholder = 'Search…' }) => (<div className="search"><Icon n="search" /><input className="input" type="search" aria-label={placeholder} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /></div>);
export const Tabs = ({ tabs, value, onChange }) => (<div className="tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" className="tab" aria-selected={value === k} onClick={() => onChange(k)}>{label}</button>)}</div>);
export const Stat = ({ k, v, s, to }) => (<div className="card stat"><div className="k">{k}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>);
export const PageHead = ({ title, sub, children }) => (<div className="page-h"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="actions">{children}</div></div>);

export const fmtDate = (d) => d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
export const fmtDateTime = (d) => d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
export const money = (n) => n == null ? '–' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
export const today = () => new Date().toISOString().slice(0, 10);
export const isOverdue = (d, status) => d && d < today() && !['done', 'cancelled'].includes(status);
export const initials = (n = '') => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Form state helper with server-side validation error mapping. */
export function useForm(initial) {
  const [v, setV] = useState(initial); const [errors, setErrors] = useState({}); const [busy, setBusy] = useState(false); const [formError, setFormError] = useState('');
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const submit = (fn) => async (e) => { e?.preventDefault?.(); setBusy(true); setErrors({}); setFormError(''); try { await fn(v); } catch (err) { if (err.details) setErrors(err.details); setFormError(err.message); } finally { setBusy(false); } };
  return { v, set, setV, errors, busy, formError, submit };
}
export const FormError = ({ msg }) => msg ? <div className="alert bad" role="alert">{msg}</div> : null;

export function CopyBox({ text }) {
  const [ok, setOk] = useState(false);
  return (<div className="row" style={{ flexWrap: 'nowrap' }}><input className="input" readOnly value={text} onFocus={(e) => e.target.select()} aria-label="Link" />
    <Button icon="copy" onClick={async () => { await navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? 'Copied' : 'Copy'}</Button></div>);
}

// ---- Charts (dependency-free SVG) ----
export function BarList({ data, valueKey = 'n', labelKey, fmt = (x) => x }) {
  const max = Math.max(1, ...data.map((d) => d[valueKey] || 0));
  return data.length ? data.map((d) => (<div className="bar-row" key={d[labelKey]}><span title={d[labelKey]} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d[labelKey]}</span><div className="bar"><i style={{ width: `${((d[valueKey] || 0) / max) * 100}%` }} /></div><b>{fmt(d[valueKey] || 0)}</b></div>)) : <p className="muted">No data yet.</p>;
}
export function LineChart({ series, labels, height = 150 }) {
  const w = 520, pad = 24, max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i) => pad + (labels.length < 2 ? 0 : (i * (w - pad * 2)) / (labels.length - 1)), y = (v) => height - pad - (v / max) * (height - pad * 2);
  const colors = ['#6366f1', '#10b981'];
  return (<svg viewBox={`0 0 ${w} ${height}`} width="100%" role="img" aria-label="Outreach trend chart"><title>Outreach trend</title>
    {[0, 0.5, 1].map((t) => <line key={t} x1={pad} x2={w - pad} y1={y(max * t)} y2={y(max * t)} stroke="#e5e7ef" />)}
    {series.map((s, si) => <g key={s.name}><polyline fill="none" stroke={colors[si]} strokeWidth="2.5" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />{s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={colors[si]}><title>{`${s.name}: ${v}`}</title></circle>)}</g>)}
    {labels.map((l, i) => <text key={i} x={x(i)} y={height - 6} fontSize="10" textAnchor="middle" fill="#64748b">{l}</text>)}</svg>);
}
export function Funnel({ stages, data }) {
  const max = Math.max(1, ...stages.map((s) => data[s] || 0));
  return stages.map((s) => (<div className="bar-row" key={s}><span>{s}</span><div className="bar"><i style={{ width: `${((data[s] || 0) / max) * 100}%` }} /></div><b>{data[s] || 0}</b></div>));
}
