// Optional demo dataset (SEED_DEMO=true or `npm run seed:demo`). Never runs automatically in production unless explicitly enabled.
import { db, migrate, now } from '../db/index.js';
import { hashPassword } from '../lib/password.js';
import { setTags } from '../lib/companies.js';

export const DEMO_PASSWORD = 'Demo!Passw0rd1';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

export async function seedDemo() {
  if (db.prepare("SELECT 1 FROM users WHERE email = 'sales@eiko-demo.test'").get()) return;
  const hash = await hashPassword(DEMO_PASSWORD);
  const mk = (email, name, role, org = null) => Number(db.prepare("INSERT INTO users (email, name, password_hash, role, org_id, status) VALUES (?,?,?,?,?, 'active')").run(email, name, hash, role, org).lastInsertRowid);
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()?.id ?? mk('admin@eiko-demo.test', 'Ava Admin', 'admin');
  const sales = mk('sales@eiko-demo.test', 'Sam Sales', 'sales');
  const delivery = mk('delivery@eiko-demo.test', 'Dana Delivery', 'delivery');
  const orgA = Number(db.prepare("INSERT INTO organizations (name) VALUES ('Northwind Retail')").run().lastInsertRowid);
  const orgB = Number(db.prepare("INSERT INTO organizations (name) VALUES ('Contoso Health')").run().lastInsertRowid);
  mk('admin@northwind.test', 'Nora Northwind', 'client_admin', orgA); mk('member@northwind.test', 'Max Member', 'client_member', orgA);
  mk('viewer@northwind.test', 'Vera Viewer', 'client_viewer', orgA); mk('admin@contoso.test', 'Carl Contoso', 'client_admin', orgB);
  db.prepare('INSERT INTO org_assignments (user_id, org_id) VALUES (?,?)').run(delivery, orgA);

  const stages = ['New', 'Researching', 'Qualified', 'Contacted', 'Replied', 'Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost', 'Nurture'];
  const rows = [['Acme Outdoors', 'acme-outdoors.com', 'United States', 'E-commerce'], ['Brightpath Clinics', 'brightpath.health', 'United Kingdom', 'Healthcare'], ['Cloudloom', 'cloudloom.io', 'Germany', 'SaaS'],
    ['Dunmore Capital', 'dunmorecapital.com', 'Ireland', 'Finance'], ['Evergreen Homes', 'evergreenhomes.co', 'Canada', 'Real estate'], ['Fable Foods', 'fablefoods.com', 'Australia', 'Hospitality'],
    ['Glimmer Beauty', 'glimmerbeauty.com', 'France', 'E-commerce'], ['Helix Learning', 'helixlearning.org', 'Netherlands', 'Education'], ['Ironbridge Tools', 'ironbridgetools.com', 'United States', 'Manufacturing'],
    ['Juniper Media', 'junipermedia.net', 'Spain', 'Media'], ['Kestrel Logistics', 'kestrellogistics.com', 'Sweden', 'Professional services'], ['Lumen Optics', 'lumenoptics.com', 'Italy', 'Healthcare']];
  const ids = rows.map(([name, domain, country, industry], i) => {
    const stage = stages[i % stages.length];
    const cid = Number(db.prepare(`INSERT INTO companies (name, domain, website, country, industry, lead_source, owner_id, stage, research_status, priority, qualification_score, pipeline_value, next_followup_date, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(name, domain, `https://${domain}`, country, industry, ['LinkedIn', 'Referral', 'Website research'][i % 3], i % 2 ? sales : admin, stage,
      i < 6 ? 'Completed' : 'In progress', ['High', 'Medium', 'Low'][i % 3], 40 + ((i * 13) % 55), 5000 + i * 2500, day(i - 3), sales).lastInsertRowid);
    setTags(cid, [['priority-market', 'q1-push'][i % 2]]);
    db.prepare("INSERT INTO contacts (company_id, name, job_title, email, email_status, email_verified_at, email_source_url, is_decision_maker, created_by) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(cid, `Contact ${i + 1}`, 'Head of Marketing', `lead${i + 1}@${domain}`, i % 3 === 0 ? 'verified' : 'unverified', i % 3 === 0 ? day(-5) : null, i % 3 === 0 ? `https://${domain}/team` : null, 1, sales);
    db.prepare("INSERT INTO activities (company_id, type, direction, subject, summary, occurred_at, owner_id) VALUES (?, 'email', ?, 'Introduction', 'Initial outreach about paid media audit', ?, ?)").run(cid, i % 4 === 0 ? 'inbound' : 'outbound', new Date(Date.now() - i * 864e5).toISOString(), sales);
    db.prepare('INSERT INTO tasks (title, owner_id, due_date, priority, company_id, created_by) VALUES (?,?,?,?,?,?)').run(`Follow up with ${name}`, sales, day(i - 4), 'Medium', cid, sales);
    return cid;
  });
  db.prepare('UPDATE organizations SET company_id = ? WHERE id = ?').run(ids[8], orgA);
  const pid = Number(db.prepare("INSERT INTO projects (org_id, name, summary, scope, status, health, start_date, end_date, created_by) VALUES (?,?,?,?, 'active', 'on_track', ?, ?, ?)")
    .run(orgA, 'Q1 Paid Media Audit', 'Audit and optimisation of paid search & social.', 'Account audit, tracking review, 90-day roadmap.', day(-14), day(45), admin).lastInsertRowid);
  db.prepare('INSERT INTO project_team (project_id, user_id) VALUES (?,?)').run(pid, delivery);
  const nm = db.prepare("SELECT id FROM users WHERE email = 'member@northwind.test'").get().id;
  db.prepare('INSERT INTO project_clients (project_id, user_id) VALUES (?,?)').run(pid, nm);
  db.prepare("INSERT INTO milestones (project_id, org_id, title, due_date, status) VALUES (?,?,?,?, 'done')").run(pid, orgA, 'Kick-off & access', day(-10));
  db.prepare("INSERT INTO milestones (project_id, org_id, title, due_date, status) VALUES (?,?,?,?, 'in_progress')").run(pid, orgA, 'Audit findings delivered', day(10));
  db.prepare("INSERT INTO project_updates (project_id, org_id, kind, title, body, client_visible, author_id) VALUES (?,?, 'update', 'Week 2 progress', 'Tracking review complete; starting campaign structure analysis.', 1, ?)").run(pid, orgA, delivery);
  db.prepare("INSERT INTO project_updates (project_id, org_id, kind, title, body, client_visible, author_id) VALUES (?,?, 'update', 'Internal note', 'Client is sensitive about budget – keep reports concise.', 0, ?)").run(pid, orgA, delivery);
  db.prepare("INSERT INTO tasks (title, description, owner_id, due_date, project_id, org_id, client_visible, created_by) VALUES ('Grant analytics access', 'Add our analyst as viewer on GA4', ?, ?, ?, ?, 1, ?)").run(delivery, day(3), pid, orgA, delivery);
  db.prepare("INSERT OR IGNORE INTO record_shares (org_id, entity_type, entity_id, can_edit, shared_by) VALUES (?, 'company', ?, 0, ?)").run(orgA, ids[8], admin);
}
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('demo-data.js')) { migrate(); await seedDemo(); console.log(`Demo data created. Password for all demo users: ${DEMO_PASSWORD}`); }
