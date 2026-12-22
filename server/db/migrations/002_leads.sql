-- Lead Generation & Intelligence module
CREATE TABLE ld_icps (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  criteria    TEXT NOT NULL DEFAULT '{}',          -- JSON: countries, cities, industries, models, sizes, services, roles, keywords...
  is_default  INTEGER NOT NULL DEFAULT 0,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE ld_searches (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  criteria    TEXT NOT NULL DEFAULT '{}',
  icp_id      INTEGER REFERENCES ld_icps(id) ON DELETE SET NULL,
  saved       INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled','interrupted')),
  progress    TEXT NOT NULL DEFAULT '{}',          -- JSON counters + step log
  error       TEXT,
  max_leads   INTEGER NOT NULL DEFAULT 20,
  started_at  TEXT,
  finished_at TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_searches_status ON ld_searches(status);

CREATE TABLE ld_leads (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  domain               TEXT NOT NULL UNIQUE,         -- normalized; one lead per domain
  company_name         TEXT NOT NULL,
  website              TEXT,
  industry             TEXT,
  category             TEXT,
  country              TEXT,
  city                 TEXT,
  target_market        TEXT,
  business_model       TEXT,
  overview             TEXT,
  overview_source      TEXT NOT NULL DEFAULT 'sourced' CHECK (overview_source IN ('sourced','inferred','manual')),
  score                INTEGER CHECK (score BETWEEN 0 AND 100),
  score_breakdown      TEXT,                          -- JSON
  qualification        TEXT NOT NULL DEFAULT 'Research Needed' CHECK (qualification IN ('High Priority','Qualified','Research Needed','Low Fit')),
  confidence           INTEGER NOT NULL DEFAULT 0,    -- 0-100 research confidence
  recommended_services TEXT,                          -- JSON array
  tech                 TEXT,                          -- JSON array of detected technologies
  contact_verification TEXT NOT NULL DEFAULT 'Not Found' CHECK (contact_verification IN ('Verified','Unverified','Not Found')),
  crm_status           TEXT NOT NULL DEFAULT 'New' CHECK (crm_status IN ('New','Reviewed','Contacted','Meeting','Opportunity','Won','Lost')),
  approved             INTEGER NOT NULL DEFAULT 0,
  flagged              INTEGER NOT NULL DEFAULT 0,
  flag_note            TEXT,
  assigned_to          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  company_id           INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  search_id            INTEGER REFERENCES ld_searches(id) ON DELETE SET NULL,
  research_state       TEXT NOT NULL DEFAULT 'pending' CHECK (research_state IN ('pending','running','done','failed')),
  research_error       TEXT,
  last_researched_at   TEXT,
  created_by           INTEGER REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_leads_score ON ld_leads(score);
CREATE INDEX idx_ld_leads_qual ON ld_leads(qualification);
CREATE INDEX idx_ld_leads_crm ON ld_leads(crm_status);
CREATE INDEX idx_ld_leads_search ON ld_leads(search_id);
CREATE INDEX idx_ld_leads_assigned ON ld_leads(assigned_to);
CREATE INDEX idx_ld_leads_name ON ld_leads(company_name COLLATE NOCASE);

-- Every fact we rely on is stored as evidence with its source URL.
CREATE TABLE ld_evidence (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id     INTEGER NOT NULL REFERENCES ld_leads(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'observable' CHECK (kind IN ('observable','provider','interpretation')),
  topic       TEXT NOT NULL,                         -- e.g. tech.ga4, contact.email, hiring.marketing, profile.description
  summary     TEXT NOT NULL,
  snippet     TEXT,
  source_url  TEXT,
  source_type TEXT NOT NULL DEFAULT 'website',       -- website | search | hunter | anthropic | manual
  fetched_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_evidence_lead ON ld_evidence(lead_id);

CREATE TABLE ld_insights (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id      INTEGER NOT NULL REFERENCES ld_leads(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  explanation  TEXT NOT NULL,
  label        TEXT NOT NULL CHECK (label IN ('Evidence-backed','Probable','Hypothesis to Validate')),
  service      TEXT,
  evidence_ids TEXT NOT NULL DEFAULT '[]',           -- JSON array of ld_evidence ids
  origin       TEXT NOT NULL DEFAULT 'rule' CHECK (origin IN ('rule','ai','manual')),
  review       TEXT NOT NULL DEFAULT 'pending' CHECK (review IN ('pending','approved','rejected')),
  edited       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_insights_lead ON ld_insights(lead_id);

CREATE TABLE ld_contacts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id       INTEGER NOT NULL REFERENCES ld_leads(id) ON DELETE CASCADE,
  full_name     TEXT,
  job_title     TEXT,
  contact_type  TEXT NOT NULL DEFAULT 'generic' CHECK (contact_type IN ('direct','generic')),
  email         TEXT COLLATE NOCASE,
  phone         TEXT,
  whatsapp      TEXT,
  linkedin_url  TEXT,
  verification  TEXT NOT NULL DEFAULT 'Unverified' CHECK (verification IN ('Verified','Unverified','Not Found')),
  verified_at   TEXT,
  verified_by   TEXT,                                -- provider that verified (e.g. hunter)
  source_url    TEXT,
  source_type   TEXT NOT NULL DEFAULT 'website',
  priority_rank INTEGER NOT NULL DEFAULT 99,
  opted_out     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_contacts_lead ON ld_contacts(lead_id);
CREATE INDEX idx_ld_contacts_email ON ld_contacts(email);

CREATE TABLE ld_outreach (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id     INTEGER NOT NULL REFERENCES ld_leads(id) ON DELETE CASCADE,
  contact_id  INTEGER REFERENCES ld_contacts(id) ON DELETE SET NULL,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  generated_by TEXT NOT NULL DEFAULT 'template',     -- template | anthropic
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_outreach_lead ON ld_outreach(lead_id);

CREATE TABLE ld_runs (                                 -- research history
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id     INTEGER REFERENCES ld_leads(id) ON DELETE CASCADE,
  search_id   INTEGER REFERENCES ld_searches(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,                         -- research | reresearch | enrich
  status      TEXT NOT NULL,                         -- ok | partial | failed
  details     TEXT,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  user_id     INTEGER REFERENCES users(id)
);
CREATE INDEX idx_ld_runs_lead ON ld_runs(lead_id);

CREATE TABLE ld_usage (                                -- provider usage / cost tracking
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  provider    TEXT NOT NULL,
  endpoint    TEXT,
  ok          INTEGER NOT NULL DEFAULT 1,
  cost_cents  REAL NOT NULL DEFAULT 0,
  lead_id     INTEGER,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ld_usage_at ON ld_usage(at, provider);

CREATE TABLE ld_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
