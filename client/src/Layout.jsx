import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { Icon, initials, Button } from './ui.jsx';

const INTERNAL = [
  ['', 'Dashboard', 'home'], ['companies', 'Companies', 'building'], ['contacts', 'Contacts', 'users'], ['pipeline', 'Pipeline', 'kanban'], ['tasks', 'Tasks & follow-ups', 'check'],
  ['sec', 'Prospecting', null, 'leads:read'], ['leads', 'Lead Intelligence', 'target', 'leads:read'], ['leads/results', 'Lead results', 'search', 'leads:read'],
  ['sec', 'Delivery'], ['clients', 'Client accounts', 'briefcase'], ['projects', 'Projects', 'folder'],
  ['sec', 'Insights'], ['reports', 'Reports & export', 'chart'],
];
const CLIENT = [['', 'Overview', 'home'], ['projects', 'Projects', 'folder'], ['tasks', 'Tasks', 'check'], ['reports', 'Reports', 'chart'], ['records', 'Shared records', 'building']];
const ROLE = { admin: 'Super Admin', sales: 'Sales / Research', delivery: 'Delivery / Analyst', client_admin: 'Client Admin', client_member: 'Client Member', client_viewer: 'Client Viewer' };

export default function Layout() {
  const { user, org, logout, can, isClient } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const items = [...(isClient ? CLIENT : INTERNAL)].filter((i) => !i[3] || can(i[3]));
  if (isClient && can('portal:users')) items.push(['team', 'Our team', 'users']);
  const admin = [];
  if (can('users:manage')) admin.push(['users', 'Users & roles', 'shield']);
  if (can('audit:read')) admin.push(['audit', 'Audit log', 'file']);
  if (can('lookups:read')) admin.push(['settings', 'Settings', 'settings']);
  const link = ([to, label, icon]) => to === 'sec' ? <div className="nav-sec" key={label}>{label}</div> : (<NavLink key={to} to={'/' + to} end={to === '' || to === 'leads'} className={({ isActive }) => (isActive ? 'active' : '')}><Icon n={icon} />{label}</NavLink>);
  return (<>
    <a className="skip" href="#main">Skip to content</a>
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Primary">
        <div className="brand"><span className="logo">E</span><span>Eiko Media{isClient && <span style={{ display: 'block', fontSize: 11, fontWeight: 500, color: '#94a3b8' }}>Client portal</span>}</span></div>
        <nav className="nav" aria-label="Main">{items.map((i, k) => link(i.length === 2 ? [...i] : i))}
          {admin.length > 0 && <div className="nav-sec">Admin</div>}{admin.map(link)}</nav>
        <div className="side-foot">
          {isClient && <div style={{ color: '#e2e8f0', fontWeight: 600, marginBottom: 6 }}>{org?.name}</div>}
          <Link to="/account" className="row" style={{ color: '#e2e8f0', textDecoration: 'none', flexWrap: 'nowrap' }}><span className="avatar">{initials(user.name)}</span><span style={{ minWidth: 0 }}><b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</b><span style={{ color: '#94a3b8' }}>{ROLE[user.role]}</span></span></Link>
          <Button className="mt" variant="ghost" style={{ color: '#cbd5e1', width: '100%', justifyContent: 'flex-start' }} icon="logout" onClick={logout}>Sign out</Button>
        </div>
      </aside>
      <div className={`mobile-nav-bg ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="top">
          <button className="btn ghost menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Icon n="menu" /></button>
          <div className="grow muted">{isClient ? org?.name : 'Eiko Media CRM'}</div>
          <Link to="/account" className="avatar" aria-label="Account">{initials(user.name)}</Link>
        </header>
        <main id="main" className="page" tabIndex={-1}><Outlet /></main>
      </div>
    </div></>);
}
