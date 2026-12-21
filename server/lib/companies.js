import { db, now } from '../db/index.js';
import { notFound } from './errors.js';
import { companyReadFilter } from './scope.js';

export function getCompanyOr404(user, id, { includeArchived = true } = {}) {
  const f = companyReadFilter(user);
  const c = db.prepare(`SELECT c.*, u.name owner_name FROM companies c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ? AND ${f.sql}`).get(Number(id), ...f.params);
  if (!c || (!includeArchived && c.archived_at)) throw notFound('Company not found');
  c.tags = tagsFor(c.id);
  return c;
}
export function tagsFor(companyId) {
  return db.prepare('SELECT t.name FROM tags t JOIN company_tags ct ON ct.tag_id = t.id WHERE ct.company_id = ? ORDER BY t.name').all(companyId).map((r) => r.name);
}
export function setTags(companyId, names = []) {
  const uniq = [...new Set(names.map((n) => String(n).trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
  db.prepare('DELETE FROM company_tags WHERE company_id = ?').run(companyId);
  for (const n of uniq) {
    db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)').run(n);
    const t = db.prepare('SELECT id FROM tags WHERE name = ?').get(n);
    db.prepare('INSERT OR IGNORE INTO company_tags (company_id, tag_id) VALUES (?,?)').run(companyId, t.id);
  }
  return uniq;
}
export function touchCompany(id) { db.prepare('UPDATE companies SET updated_at = ? WHERE id = ?').run(now(), id); }

export function logActivity({ company_id, contact_id = null, type, direction = null, subject = null, summary = null, response = null, template_used = null, occurred_at = now(), followup_date = null, owner_id = null }) {
  return db.prepare(`INSERT INTO activities (company_id, contact_id, type, direction, subject, summary, response, template_used, occurred_at, followup_date, owner_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(company_id, contact_id, type, direction, subject, summary, response, template_used, occurred_at, followup_date, owner_id).lastInsertRowid;
}
