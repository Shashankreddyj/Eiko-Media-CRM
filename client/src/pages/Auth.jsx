import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { get, post, LOCAL } from '../api.js';
import { Button, Field, Input, FormError, useForm, Spinner, ErrorState } from '../ui.jsx';
import { useFetch, useTitle } from '../hooks.js';

function Shell({ title, sub, children }) {
  return (<div className="auth"><div className="auth-hero"><div className="brand" style={{ padding: 0 }}><span className="logo">E</span>Eiko Media</div>
    <div><h2>One workspace for prospecting, sales and client delivery.</h2><ul style={{ paddingLeft: 18 }}><li>Research, qualify and track every lead</li><li>Run your pipeline from first touch to won</li><li>Share progress with clients through a private portal</li></ul></div>
    <small style={{ color: '#a5b4fc' }}>© Eiko Media. Authorised users only.</small></div>
    <div className="auth-card"><div className="auth-form"><div><h1>{title}</h1>{sub && <p className="muted" style={{ marginTop: 4 }}>{sub}</p>}</div>{children}</div></div></div>);
}

export function Login() {
  useTitle('Sign in');
  const { login } = useAuth(); const f = useForm({ email: '', password: '' });
  return (<Shell title="Welcome back" sub="Sign in to your Eiko Media account">
    <form className="grid" onSubmit={f.submit((v) => login(v.email, v.password))} noValidate>
      <FormError msg={f.formError} />
      <Field label="Email" error={f.errors.email}><Input type="email" autoComplete="username" value={f.v.email} onChange={f.set('email')} required autoFocus /></Field>
      <Field label="Password" error={f.errors.password}><Input type="password" autoComplete="current-password" value={f.v.password} onChange={f.set('password')} required /></Field>
      <Button variant="primary" type="submit" loading={f.busy}>Sign in</Button>
      <Link to="/forgot" style={{ textAlign: 'center' }}>Forgot password?</Link>
    </form>
    {LOCAL && (<div className="alert info" style={{ display: 'block' }}><b>Browser edition.</b> All data is stored privately in this browser. Sign in with the demo admin <code>admin@eiko-demo.test</code> / <code>Demo!Passw0rd1</code>.
      <div className="mt"><button className="btn sm" onClick={async () => { if (confirm('Erase all local data and reload the demo data?')) { const { resetLocalData } = await import('../local/db.js'); await resetLocalData(); localStorage.clear(); location.reload(); } }}>Reset local data</button></div></div>)}</Shell>);
}

export function Forgot() {
  useTitle('Reset password'); const f = useForm({ email: '' }); const [done, setDone] = useState(false);
  return (<Shell title="Reset your password" sub="We'll email you a reset link if the account exists.">
    {done ? <div className="alert ok">If that account exists, a reset link has been sent. Check your inbox.</div> :
      <form className="grid" onSubmit={f.submit(async (v) => { await post('/auth/forgot-password', v); setDone(true); })}><FormError msg={f.formError} />
        <Field label="Email"><Input type="email" value={f.v.email} onChange={f.set('email')} required autoFocus /></Field><Button variant="primary" type="submit" loading={f.busy}>Send reset link</Button></form>}
    <Link to="/" style={{ textAlign: 'center' }}>Back to sign in</Link></Shell>);
}

export function TokenPage({ mode }) {
  const { token } = useParams(); const nav = useNavigate(); useTitle(mode === 'accept' ? 'Accept invitation' : 'Choose a password');
  const q = useFetch(() => get(`/auth/token/${mode}/${token}`), [token, mode]);
  const f = useForm({ password: '', confirm: '' }); const [done, setDone] = useState(false);
  if (q.loading) return <Spinner />;
  if (q.error) return <Shell title="Link expired" sub="This link is invalid or has expired."><Link className="btn primary" to="/">Go to sign in</Link></Shell>;
  return (<Shell title={mode === 'accept' ? `Welcome, ${q.data.name}` : 'Choose a new password'} sub={q.data.email}>
    {done ? <><div className="alert ok">Password saved. You can now sign in.</div><Button variant="primary" onClick={() => nav('/')}>Continue to sign in</Button></> :
      <form className="grid" onSubmit={f.submit(async (v) => { if (v.password !== v.confirm) throw new Error('Passwords do not match'); await post(`/auth/token/${mode}/${token}`, { password: v.password }); setDone(true); })}>
        <FormError msg={f.formError} />
        <Field label="New password" hint="At least 10 characters with upper-case, lower-case and a number."><Input type="password" autoComplete="new-password" value={f.v.password} onChange={f.set('password')} required minLength={10} autoFocus /></Field>
        <Field label="Confirm password"><Input type="password" autoComplete="new-password" value={f.v.confirm} onChange={f.set('confirm')} required /></Field>
        <Button variant="primary" type="submit" loading={f.busy}>Save password</Button></form>}</Shell>);
}
