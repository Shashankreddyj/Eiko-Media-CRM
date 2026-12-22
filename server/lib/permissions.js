// Central RBAC definition. Deny by default: anything not listed is forbidden.
export const INTERNAL_ROLES = ['admin', 'sales', 'delivery'];
export const CLIENT_ROLES = ['client_admin', 'client_member', 'client_viewer'];
export const ROLE_LABELS = {
  admin: 'Super Admin', sales: 'Sales / Research', delivery: 'Delivery / Analyst',
  client_admin: 'Client Admin', client_member: 'Client Member', client_viewer: 'Client Viewer',
};

const SALES = ['companies:read', 'companies:write', 'contacts:read', 'contacts:write', 'research:write', 'activities:write',
  'tasks:read', 'tasks:write', 'clients:read', 'projects:read', 'shares:manage', 'reports:read', 'export:run', 'import:run', 'users:list', 'lookups:read', 'lookups:write',
  'leads:read', 'leads:write', 'leads:research', 'leads:export'];
const DELIVERY = ['companies:read', 'contacts:read', 'tasks:read', 'tasks:write', 'clients:read', 'projects:read', 'projects:write',
  'reports:read', 'export:run', 'users:list', 'lookups:read'];

const MAP = {
  admin: ['*'],
  sales: SALES,
  delivery: DELIVERY,
  client_admin: ['portal:read', 'portal:edit', 'portal:tasks', 'portal:users'],
  client_member: ['portal:read', 'portal:tasks'],
  client_viewer: ['portal:read'],
};

export function can(user, perm) {
  if (!user) return false;
  const p = MAP[user.role];
  if (!p) return false;
  return p.includes('*') || p.includes(perm);
}
export const isInternal = (u) => !!u && INTERNAL_ROLES.includes(u.role);
export const isClient = (u) => !!u && CLIENT_ROLES.includes(u.role);
export const isAdmin = (u) => u?.role === 'admin';
export const permissionsFor = (role) => (MAP[role] || []).slice();
