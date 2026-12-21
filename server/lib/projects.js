import { db } from '../db/index.js';
import { notFound } from './errors.js';
import { canAccessOrg, assignedOrgIds } from './scope.js';

export function getProjectOr404(user, pid) {
  const p = db.prepare('SELECT p.*, o.name org_name FROM projects p JOIN organizations o ON o.id = p.org_id WHERE p.id = ?').get(Number(pid));
  if (!p || !canAccessOrg(user, p.org_id)) throw notFound('Project not found');
  return p;
}
export function getOrgOr404(user, oid) {
  const o = db.prepare('SELECT * FROM organizations WHERE id = ?').get(Number(oid));
  if (!o || !canAccessOrg(user, o.id)) throw notFound('Client not found');
  return o;
}
export function visibleOrgIds(user) { return assignedOrgIds(user); }
