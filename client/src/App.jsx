import { LOCAL } from './api.js';
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { Spinner } from './ui.jsx';
import Layout from './Layout.jsx';
import { Login, Forgot, TokenPage } from './pages/Auth.jsx';

const L = (f) => lazy(f);
const Dashboard = L(() => import('./pages/Dashboard.jsx'));
const Companies = L(() => import('./pages/Companies.jsx'));
const CompanyProfile = L(() => import('./pages/CompanyProfile.jsx'));
const Contacts = L(() => import('./pages/Contacts.jsx'));
const Pipeline = L(() => import('./pages/Pipeline.jsx'));
const Tasks = L(() => import('./pages/Tasks.jsx'));
const Clients = L(() => import('./pages/Clients.jsx'));
const ClientDetail = L(() => import('./pages/ClientDetail.jsx'));
const Projects = L(() => import('./pages/Projects.jsx'));
const ProjectDetail = L(() => import('./pages/ProjectDetail.jsx'));
const Reports = L(() => import('./pages/Reports.jsx'));
const Users = L(() => import('./pages/Users.jsx'));
const Settings = L(() => import('./pages/Settings.jsx'));
const AuditLog = L(() => import('./pages/AuditLog.jsx'));
const LeadsDashboard = L(() => import('./pages/leads/LeadsDashboard.jsx'));
const Discovery = L(() => import('./pages/leads/Discovery.jsx'));
const LeadList = L(() => import('./pages/leads/LeadList.jsx'));
const LeadProfile = L(() => import('./pages/leads/LeadProfile.jsx'));
const LeadSettings = L(() => import('./pages/leads/LeadSettings.jsx'));
const LeadHistory = L(() => import('./pages/leads/LeadSettings.jsx').then((m) => ({ default: m.LeadHistory })));
const LeadsLocal = L(() => import('./pages/leads/LeadsLocal.jsx'));
const Account = L(() => import('./pages/Account.jsx'));
const PortalDashboard = L(() => import('./portal/PortalDashboard.jsx'));
const PortalRecords = L(() => import('./portal/PortalRecords.jsx'));
const PortalProjects = L(() => import('./portal/PortalProjects.jsx'));
const PortalProject = L(() => import('./portal/PortalProject.jsx'));
const PortalTasks = L(() => import('./portal/PortalTasks.jsx'));
const PortalReports = L(() => import('./portal/PortalReports.jsx'));
const PortalTeam = L(() => import('./portal/PortalTeam.jsx'));

export default function App() {
  const { user, loading, isClient, can } = useAuth();
  if (loading) return <Spinner />;
  return (
    <Routes>
      <Route path="/accept/:token" element={<TokenPage mode="accept" />} />
      <Route path="/reset/:token" element={<TokenPage mode="reset" />} />
      <Route path="/forgot" element={<Forgot />} />
      {!user ? <Route path="*" element={<Login />} /> : (
        <Route element={<Layout />}>
          {isClient ? (<>
            <Route index element={<Suspense fallback={<Spinner />}><PortalDashboard /></Suspense>} />
            <Route path="records" element={<Lz><PortalRecords /></Lz>} />
            <Route path="projects" element={<Lz><PortalProjects /></Lz>} />
            <Route path="projects/:id" element={<Lz><PortalProject /></Lz>} />
            <Route path="tasks" element={<Lz><PortalTasks /></Lz>} />
            <Route path="reports" element={<Lz><PortalReports /></Lz>} />
            {can('portal:users') && <Route path="team" element={<Lz><PortalTeam /></Lz>} />}
          </>) : (<>
            <Route index element={<Lz><Dashboard /></Lz>} />
            <Route path="companies" element={<Lz><Companies /></Lz>} />
            <Route path="companies/:id" element={<Lz><CompanyProfile /></Lz>} />
            <Route path="contacts" element={<Lz><Contacts /></Lz>} />
            <Route path="pipeline" element={<Lz><Pipeline /></Lz>} />
            <Route path="tasks" element={<Lz><Tasks /></Lz>} />
            <Route path="clients" element={<Lz><Clients /></Lz>} />
            <Route path="clients/:id" element={<Lz><ClientDetail /></Lz>} />
            <Route path="projects" element={<Lz><Projects /></Lz>} />
            <Route path="projects/:id" element={<Lz><ProjectDetail /></Lz>} />
            <Route path="reports" element={<Lz><Reports /></Lz>} />
            {can('leads:read') && (LOCAL ? <Route path="leads/*" element={<Lz><LeadsLocal /></Lz>} /> : (<>
              <Route path="leads" element={<Lz><LeadsDashboard /></Lz>} /><Route path="leads/discover" element={<Lz><Discovery /></Lz>} /><Route path="leads/results" element={<Lz><LeadList /></Lz>} />
              <Route path="leads/history" element={<Lz><LeadHistory /></Lz>} /><Route path="leads/settings" element={<Lz><LeadSettings /></Lz>} /><Route path="leads/:id" element={<Lz><LeadProfile /></Lz>} /></>))}
            {can('users:manage') && <Route path="users" element={<Lz><Users /></Lz>} />}
            {can('audit:read') && <Route path="audit" element={<Lz><AuditLog /></Lz>} />}
            {can('lookups:read') && <Route path="settings" element={<Lz><Settings /></Lz>} />}
          </>)}
          <Route path="account" element={<Lz><Account /></Lz>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>)}
    </Routes>);
}
const Lz = ({ children }) => <Suspense fallback={<Spinner />}>{children}</Suspense>;
