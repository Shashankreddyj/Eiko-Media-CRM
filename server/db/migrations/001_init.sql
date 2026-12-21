-- Eiko Media CRM – initial schema
-- Tenant model: internal records have no org_id; every client-owned record carries org_id.

CREATE TABLE organizations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE,
  company_id    INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','closed')),
  notes         TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  email            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name             TEXT NOT NULL,
  password_hash    TEXT,
  role             TEXT NOT NULL CHECK (role IN ('admin','sales','delivery','client_admin','client_member','client_viewer')),
  org_id           INTEGER REFERENCES organizations(id) ON DELETE RESTRICT,
  status           TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','deactivated')),
  failed_attempts  INTEGER NOT NULL DEFAULT 0,
  locked_until     TEXT,
  last_login_at    TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  -- client roles MUST belong to an organization; internal roles MUST NOT
  CHECK ((role LIKE 'client_%' AND org_id IS NOT NULL) OR (role NOT LIKE 'client_%' AND org_id IS NULL))
);
CREATE INDEX idx_users_org ON users(org_id);
CREATE INDEX idx_users_role ON users(role);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,               -- sha256 of the cookie token
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_exp ON sessions(expires_at);

CREATE TABLE auth_tokens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('invite','reset')),
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_auth_tokens_user ON auth_tokens(user_id);

-- Delivery staff are assigned to client organizations (least privilege)
CREATE TABLE org_assignments (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id   INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, org_id)
);
CREATE INDEX idx_org_assign_org ON org_assignments(org_id);

CREATE TABLE companies (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  name                 TEXT NOT NULL,
  domain               TEXT NOT NULL,                -- normalized (lowercase, no www)
  website              TEXT,
  country              TEXT NOT NULL,
  industry             TEXT NOT NULL,
  company_size         TEXT,
  business_model       TEXT,
  lead_source          TEXT NOT NULL,
  owner_id             INTEGER NOT NULL REFERENCES users(id),
  stage                TEXT NOT NULL DEFAULT 'New' CHECK (stage IN ('New','Researching','Qualified','Contacted','Replied','Discovery','Proposal','Negotiation','Won','Lost','Nurture')),
  research_status      TEXT NOT NULL DEFAULT 'Not started' CHECK (research_status IN ('Not started','In progress','Completed','Needs review')),
  advertising_status   TEXT,
  tech_stack           TEXT,
  crm_used             TEXT,
  qualification_score  INTEGER CHECK (qualification_score BETWEEN 0 AND 100),
  priority             TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High')),
  decision_maker_access TEXT,
  estimated_budget     REAL,
  timing               TEXT,
  next_action          TEXT,
  next_followup_date   TEXT,
  disqualification_reason TEXT,
  pipeline_value       REAL,
  notes                TEXT,
  archived_at          TEXT,
  created_by           INTEGER REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- one active record per domain (dedup); archived records may reuse a domain
CREATE UNIQUE INDEX uq_companies_domain_active ON companies(domain) WHERE archived_at IS NULL;
CREATE INDEX idx_companies_stage ON companies(stage);
CREATE INDEX idx_companies_owner ON companies(owner_id);
CREATE INDEX idx_companies_name ON companies(name COLLATE NOCASE);
CREATE INDEX idx_companies_country ON companies(country);
CREATE INDEX idx_companies_industry ON companies(industry);
CREATE INDEX idx_companies_updated ON companies(updated_at);

CREATE TABLE tags (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE company_tags (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tag_id     INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (company_id, tag_id)
);
CREATE INDEX idx_company_tags_tag ON company_tags(tag_id);

CREATE TABLE contacts (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id          INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  job_title           TEXT,
  email               TEXT COLLATE NOCASE,
  email_status        TEXT NOT NULL DEFAULT 'unverified' CHECK (email_status IN ('verified','unverified','bounced','outdated')),
  email_verified_at   TEXT,
  email_source_url    TEXT,
  phone               TEXT,
  phone_normalized    TEXT,
  phone_status        TEXT NOT NULL DEFAULT 'unverified' CHECK (phone_status IN ('verified','unverified','bounced','outdated')),
  phone_verified_at   TEXT,
  whatsapp            TEXT,
  linkedin_url        TEXT,
  source_url          TEXT,
  preferred_method    TEXT CHECK (preferred_method IN ('email','phone','whatsapp','linkedin') OR preferred_method IS NULL),
  opted_out           INTEGER NOT NULL DEFAULT 0,
  lawful_basis        TEXT,
  is_decision_maker   INTEGER NOT NULL DEFAULT 0,
  notes               TEXT,
  archived_at         TEXT,
  created_by          INTEGER REFERENCES users(id),
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_contacts_company ON contacts(company_id);
CREATE INDEX idx_contacts_email ON contacts(email);
CREATE INDEX idx_contacts_phone ON contacts(phone_normalized);
CREATE INDEX idx_contacts_name ON contacts(name COLLATE NOCASE);

-- Research evidence: facts are kept apart from assumptions; criteria carry a 0-5 rating
CREATE TABLE research_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id  INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('fact','assumption','criterion')),
  title       TEXT NOT NULL,
  body        TEXT,
  source_url  TEXT,
  rating      INTEGER CHECK (rating BETWEEN 0 AND 5),
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_research_company ON research_items(company_id);

CREATE TABLE activities (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id     INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contact_id     INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  type           TEXT NOT NULL CHECK (type IN ('email','call','linkedin','meeting','note','stage_change','system')),
  direction      TEXT CHECK (direction IN ('outbound','inbound') OR direction IS NULL),
  subject        TEXT,
  template_used  TEXT,
  summary        TEXT,
  response       TEXT,
  occurred_at    TEXT NOT NULL,
  followup_date  TEXT,
  owner_id       INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_activities_company ON activities(company_id, occurred_at);
CREATE INDEX idx_activities_type ON activities(type);
CREATE INDEX idx_activities_occurred ON activities(occurred_at);

CREATE TABLE projects (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id      INTEGER NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name        TEXT NOT NULL,
  summary     TEXT,
  scope       TEXT,
  status      TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','active','on_hold','completed','closed')),
  health      TEXT NOT NULL DEFAULT 'on_track' CHECK (health IN ('on_track','at_risk','blocked')),
  start_date  TEXT,
  end_date    TEXT,
  closed_at   TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_projects_org ON projects(org_id);

-- Eiko delivery team assigned to a project
CREATE TABLE project_team (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);
-- Client users given access to a project (Client Admin sees all org projects regardless)
CREATE TABLE project_clients (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE milestones (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  org_id        INTEGER NOT NULL REFERENCES organizations(id),
  title         TEXT NOT NULL,
  description   TEXT,
  due_date      TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done')),
  client_visible INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_milestones_project ON milestones(project_id);

CREATE TABLE project_updates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  org_id         INTEGER NOT NULL REFERENCES organizations(id),
  kind           TEXT NOT NULL DEFAULT 'update' CHECK (kind IN ('update','report','finding')),
  title          TEXT NOT NULL,
  body           TEXT,
  client_visible INTEGER NOT NULL DEFAULT 0,
  author_id      INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_updates_project ON project_updates(project_id, created_at);

CREATE TABLE tasks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL,
  description    TEXT,
  owner_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  due_date       TEXT,
  reminder_at    TEXT,
  priority       TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High')),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','cancelled')),
  company_id     INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  contact_id     INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  project_id     INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  org_id         INTEGER REFERENCES organizations(id),
  client_visible INTEGER NOT NULL DEFAULT 0,
  completed_at   TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_tasks_owner_due ON tasks(owner_id, due_date);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_company ON tasks(company_id);
CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_tasks_org ON tasks(org_id);

-- Files and links. visibility 'internal' (default) or 'client' (explicitly shared).
CREATE TABLE attachments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  kind           TEXT NOT NULL CHECK (kind IN ('file','link')),
  name           TEXT NOT NULL,
  url            TEXT,
  stored_name    TEXT,
  mime_type      TEXT,
  size_bytes     INTEGER,
  company_id     INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  project_id     INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  org_id         INTEGER REFERENCES organizations(id),
  client_visible INTEGER NOT NULL DEFAULT 0,
  uploaded_by    INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (company_id IS NOT NULL OR project_id IS NOT NULL),
  CHECK (client_visible = 0 OR org_id IS NOT NULL)
);
CREATE INDEX idx_attachments_company ON attachments(company_id);
CREATE INDEX idx_attachments_project ON attachments(project_id);

-- Explicit, opt-in sharing of internal company/contact records with a client organization
CREATE TABLE record_shares (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id       INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_type  TEXT NOT NULL CHECK (entity_type IN ('company','contact')),
  entity_id    INTEGER NOT NULL,
  can_edit     INTEGER NOT NULL DEFAULT 0,
  shared_by    INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, entity_type, entity_id)
);
CREATE INDEX idx_shares_entity ON record_shares(entity_type, entity_id);

CREATE TABLE lookups (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  kind   TEXT NOT NULL CHECK (kind IN ('lead_source','industry','company_size','business_model','email_template')),
  value  TEXT NOT NULL,
  UNIQUE (kind, value)
);

CREATE TABLE audit_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_email   TEXT,
  org_id       INTEGER,
  action       TEXT NOT NULL,
  entity_type  TEXT,
  entity_id    INTEGER,
  details      TEXT,
  ip           TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
CREATE INDEX idx_audit_action ON audit_logs(action);
CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_org ON audit_logs(org_id);
