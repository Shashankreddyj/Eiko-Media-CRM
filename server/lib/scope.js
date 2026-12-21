import { db } from '../db/index.js';
import { isAdmin } from './permissions.js';

/** Org ids a delivery user is assigned to. Admin => null (all). */
export function assignedOrgIds(user) {
  if (isAdmin(user)) return null;
  if (user.role === 'sales') return null; // sales can see client accounts (read) – no delivery data writes
  return db.prepare('SELECT org_id FROM org_assignments WHERE user_id = ?').all(user.id).map((r) => r.org_id);
}

/** SQL fragment + params restricting a column to the user's accessible orgs (internal users). */
export function orgFilter(user, col = 'org_id') {
  const ids = assignedOrgIds(user);
  if (ids === null) return { sql: '1=1', params: [] };
  if (!ids.length) return { sql: '0=1', params: [] };
  return { sql: `${col} IN (${ids.map(() => '?').join(',')})`, params: ids };
}

export function canAccessOrg(user, orgId) {
  const ids = assignedOrgIds(user);
  return ids === null || ids.includes(Number(orgId));
}

/** Delivery users may only read companies tied to their assigned client orgs. */
export function companyReadFilter(user) {
  if (user.role !== 'delivery') return { sql: '1=1', params: [] };
  const ids = assignedOrgIds(user);
  if (!ids.length) return { sql: '0=1', params: [] };
  const ph = ids.map(() => '?').join(',');
  return {
    sql: `(c.id IN (SELECT company_id FROM organizations WHERE id IN (${ph}) AND company_id IS NOT NULL)
          OR c.id IN (SELECT entity_id FROM record_shares WHERE entity_type='company' AND org_id IN (${ph})))`,
    params: [...ids, ...ids],
  };
}
