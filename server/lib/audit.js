import { db } from '../db/index.js';
import { logger } from '../logger.js';

const insert = () => db.prepare(`INSERT INTO audit_logs (user_id,user_email,org_id,action,entity_type,entity_id,details,ip) VALUES (?,?,?,?,?,?,?,?)`);
let stmt;

/** Write an audit entry. Never throws – auditing must not break requests. */
export function audit(req, action, entityType = null, entityId = null, details = null, overrideUser = null) {
  try {
    stmt ??= insert();
    const u = overrideUser || req?.user || null;
    stmt.run(u?.id ?? null, u?.email ?? null, u?.org_id ?? null, action, entityType, entityId,
      details ? JSON.stringify(details).slice(0, 8000) : null, req?.ip ?? null);
  } catch (e) { logger.error({ err: e }, 'audit write failed'); }
}

/** Compute a diff of changed fields for the audit trail. */
export function diff(before, after, fields) {
  const out = {};
  for (const f of fields) {
    if (!(f in after)) continue;
    const a = before[f] ?? null, b = after[f] ?? null;
    if (String(a) !== String(b)) out[f] = { from: a, to: b };
  }
  return out;
}
