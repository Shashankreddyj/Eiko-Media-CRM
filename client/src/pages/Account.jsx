import { useAuth } from '../auth.jsx';
import { post } from '../api.js';
import { PageHead, Field, Input, Button, FormError, useForm, useToast, Badge } from '../ui.jsx';
import { useTitle } from '../hooks.js';

export default function Account() {
  useTitle('Account'); const { user } = useAuth(); const toast = useToast();
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  return (<><PageHead title="Account" sub="Your profile and security" />
    <div className="grid g2"><div className="card card-b"><h2>Profile</h2><dl className="kv mt"><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Role</dt><dd><Badge tone="brand">{user.role.replace(/_/g, ' ')}</Badge></dd></dl></div>
      <form className="card card-b grid" onSubmit={f.submit(async (v) => { if (v.newPassword !== v.confirm) throw new Error('Passwords do not match'); await post('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }); f.setV({ currentPassword: '', newPassword: '', confirm: '' }); toast('Password updated'); })}>
        <h2>Change password</h2><FormError msg={f.formError} />
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={f.v.currentPassword} onChange={f.set('currentPassword')} required /></Field>
        <Field label="New password" hint="Min 10 characters, upper & lower case and a number."><Input type="password" autoComplete="new-password" value={f.v.newPassword} onChange={f.set('newPassword')} required /></Field>
        <Field label="Confirm new password"><Input type="password" autoComplete="new-password" value={f.v.confirm} onChange={f.set('confirm')} required /></Field>
        <div><Button variant="primary" type="submit" loading={f.busy}>Update password</Button></div></form></div></>);
}
