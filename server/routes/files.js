import { Router } from 'express';
import fs from 'node:fs';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { wrap } from '../middleware/errors.js';
import { notFound } from '../lib/errors.js';
import { storedPath, isInlineSafe } from '../lib/files.js';
import { audit } from '../lib/audit.js';
import { getCompanyOr404 } from '../lib/companies.js';
import { canAccessOrg } from '../lib/scope.js';
import { can } from '../lib/permissions.js';

const r = Router();

/** Authenticated download. Access is decided per request, from the DB – never from a guessable URL. */
r.get('/:id/download', requireAuth, wrap(async (req, res) => {
  const f = db.prepare('SELECT * FROM attachments WHERE id = ?').get(Number(req.params.id));
  if (!f || f.kind !== 'file') throw notFound();
  const u = req.user;
  let allowed = false;
  if (u.org_id) { // client user: only files explicitly shared with their org, on projects they can see
    if (f.client_visible && f.org_id === u.org_id && f.project_id) {
      allowed = u.role === 'client_admin' || !!db.prepare('SELECT 1 FROM project_clients WHERE project_id = ? AND user_id = ?').get(f.project_id, u.id);
    }
  } else if (f.company_id) {
    try { getCompanyOr404(u, f.company_id); allowed = can(u, 'companies:read'); } catch { allowed = false; }
  } else if (f.project_id) {
    allowed = can(u, 'projects:read') && canAccessOrg(u, f.org_id);
  }
  if (!allowed) throw notFound();
  const p = storedPath(f.stored_name);
  if (!p || !fs.existsSync(p)) throw notFound('File is missing from storage');
  audit(req, u.org_id ? 'portal.download_file' : 'file.download', 'attachment', f.id, { name: f.name });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.type(f.mime_type || 'application/octet-stream');
  const safeName = encodeURIComponent(f.name.replace(/[\r\n"]/g, ''));
  res.setHeader('Content-Disposition', `${isInlineSafe(f.mime_type) && req.query.inline === '1' ? 'inline' : 'attachment'}; filename*=UTF-8''${safeName}`);
  fs.createReadStream(p).pipe(res);
}));

export default r;
