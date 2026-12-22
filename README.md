---
title: Eiko Media CRM
emoji: 📇
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 3000
pinned: false
---

# Eiko Media CRM

A production-ready CRM for Eiko Media with two separated workspaces:

* **Internal CRM** – companies, contacts, research & qualification, outreach timeline, pipeline board, tasks & follow-ups, client accounts, projects, reports/exports, users & roles, audit log, settings.
* **Client Portal** – each client organization sees only the projects, milestones, tasks, updates, reports, files and company/contact records that Eiko has **explicitly shared**, with Client Admin / Member / Viewer roles.

Opening the deployed URL launches the working CRM sign-in page directly (the Node server serves the built web app and the API from one origin).



## Lead Generation & Intelligence module

Sidebar -> **Lead Intelligence** (admin and sales roles). Implements the Lead Generation & Intelligence PRD on the real server; it also runs in the **GitHub Pages browser edition** with these differences: pages are read through the free Jina Reader service (it sees the company domains you research; tag detection may miss scripts the reader strips); automatic discovery uses a free Jina key and AI features an Anthropic key, both entered under *Scoring & providers* and kept only in your browser; Hunter-verified emails need the server deployment because Hunter blocks browser calls; data and keys are per browser.

**What it does**
- *Discovery*: ICP-driven web search (Brave Search API) -> candidate domains -> removes directories/listicles/social profiles -> skips companies already in the CRM or already researched -> researches the rest. You can also research any company by domain.
- *Research* (per company, robots.txt respected, SSRF-safe fetcher, no login/CAPTCHA circumvention): reads home/contact/about/careers pages, detects GA4/GTM/Ads/Meta/TikTok/LinkedIn/Bing tags, ecommerce platform, consent tooling, forms, hiring signals, public emails/phones/WhatsApp.
- *Evidence model*: every fact is stored with its source URL and retrieval time. Findings are labelled **Evidence-backed / Probable / Hypothesis to Validate**; rule-based findings cite the observations behind them, and AI-generated findings are validated server-side - any claim that cites no real evidence is automatically downgraded to a hypothesis. Absence of a tag is never presented as confirmed.
- *Contacts*: direct decision-makers (Hunter, JSON-LD founders, public LinkedIn search listings) are ranked above generic inboxes. **Verified** is only set when Hunter reports a deliverable address; everything else is **Unverified** or **Not Found**. Editing an address clears "verified". Opt-out/delete per contact.
- *Scoring* (0-100): eight weighted criteria, configurable weights/thresholds (admin), score breakdown shown per lead; unreadable sites cannot qualify.
- *Workflow*: filter/sort/paginate, bulk assign/status/add-to-CRM/re-research/delete, edit/approve/reject findings, mark incorrect, re-research, outreach drafts (grounded in findings, opt-out line, nothing is sent), add to CRM (company + contacts + activity) and create follow-up tasks, CSV/XLSX export (formula-injection safe), saved searches and ICPs, research history, duplicate detection (domain/name/contact vs. leads and CRM).
- *Controls*: provider keys only in server env (never in DB/API/browser), monthly call budget with hard stop, per-user hourly limits, usage tracking, audit log of searches/enrichment/exports/CRM changes.

**Plain-English search and email check**: type a brief such as "ecommerce skincare brands in Leeds, UK running Google Ads" and the module turns it into criteria (AI-assisted when an Anthropic key is set), finds companies (Brave/Jina if keyed, otherwise free OpenStreetMap business listings by city), and researches them. Every outreach draft gets an inbox check (spam wording, links, length, opt-out, verification status) plus an "Open in my email app" button so mail is sent from your own authenticated domain; nothing guarantees inbox placement.

**Setup**: set `BRAVE_SEARCH_API_KEY` (discovery), `HUNTER_API_KEY` (verified emails) and `ANTHROPIC_API_KEY` (profiling/outreach) as server environment variables - see `.env.example`. Each is optional; without them the module still researches companies you enter by domain using public pages, and shows which providers are unconfigured.

**Not included, deliberately**: scraping LinkedIn, Meta/Google ad-library access (need separate partner access), CAPTCHA/login bypass, guessing email addresses, estimating ad spend. Respect GDPR/CAN-SPAM/PECR when contacting prospects; contacts store their public source and lawful-basis note.

## Live link on GitHub Pages (no server, no cost)

`https://shashankreddyj.github.io/Eiko-Media-CRM/` opens the full CRM directly.

This is the **browser edition**: the same API route code runs inside the page, with SQLite (sql.js/WASM) saved in the browser's IndexedDB. It is seeded with demo data on first load.

- Demo login: `admin@eiko-demo.test` / `Demo!Passw0rd1` (also `sales@`, `delivery@`, and client users `admin@northwind.test`, `viewer@northwind.test`).
- Data lives **per browser**. It is not shared between users or devices, and email is not sent (invite/reset links are shown on screen). "Reset local data" on the login page restores the demo.
- For real multi-user use, deploy the Node server (Docker/Render/etc.) and set the repo variable `API_URL`. The Pages build then talks to that server instead.

One-time setup: repo **Settings -> Pages -> Source: GitHub Actions**, then push to `main` (or run the "Deploy web app to GitHub Pages" workflow).

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19 + Vite, hand-built design system (no UI-kit runtime), accessible components, dependency-free SVG charts |
| API | Node 22 + Express 5, versioned REST under `/api/v1`, Zod validation, consistent `{data, meta}` / `{error:{code,message,details}}` envelopes |
| Database | SQLite (WAL, foreign keys, CHECK constraints, partial unique indexes) via `better-sqlite3`, SQL migrations in `server/db/migrations` |
| Security | bcrypt, DB-backed sessions (hashed tokens), CSRF token + Origin check, Helmet CSP/HSTS, rate limiting, account lockout, audit log |
| Tests | Vitest + Supertest (unit, integration, security and end-to-end workflow tests) |

## Quick start (local)

```bash
npm install
cp .env.example .env          # set ADMIN_EMAIL / ADMIN_PASSWORD, NODE_ENV=development
npm run dev                   # API on :3000, web app on http://localhost:5173
```

On first start an admin is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Want sample data? Set `SEED_DEMO=true` (or run `npm run seed:demo`) – demo users share the password `Demo!Passw0rd1`:

| Role | Email |
|---|---|
| Super Admin | `admin@eiko-demo.test` (or your `ADMIN_EMAIL`) |
| Sales / Research | `sales@eiko-demo.test` |
| Delivery / Analyst | `delivery@eiko-demo.test` (assigned to Northwind only) |
| Client Admin / Member / Viewer | `admin@northwind.test`, `member@northwind.test`, `viewer@northwind.test` |

**Never enable `SEED_DEMO` on a real instance.**

## Production build & run

```bash
npm ci
npm run build                 # builds client/dist
NODE_ENV=production npm start # serves API + web app on $PORT
```

Create an admin without env vars: `npm run create-admin -- you@company.com "Your Name" "StrongPassw0rd"`.

## Deploy from a Git repository

1. Push this folder to GitHub/GitLab (`git init && git add . && git commit -m "Eiko CRM" && git remote add origin <url> && git push -u origin main`).
2. **Render** – *New → Blueprint*, pick the repo (uses `render.yaml`: Docker build, 5 GB persistent disk at `/data`, `/healthz` health check). Set `APP_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` when prompted. The resulting `https://…onrender.com` URL opens the CRM sign-in page.
   **Railway / Fly.io / any Docker host** – the included `Dockerfile` works unchanged; mount a persistent volume at `/data` and set the same variables.
3. Sign in with the bootstrap admin, change the password under *Account*, then **remove `ADMIN_PASSWORD`** from the environment.

> SQLite stores everything in one file on the persistent volume, so run **a single instance** (vertical scaling is plenty for a CRM of this size). Everything database-related is isolated in `server/db` and `server/routes` queries if you later need PostgreSQL.

### Option B – web app on GitHub Pages (`https://<user>.github.io/<repo>/`), API elsewhere

GitHub Pages only serves static files, so the API/database still run on a Node host (Render above). The Pages build talks to it with a bearer token instead of cookies (browsers block cross-site cookies).

1. Deploy the API (Render blueprint). Keep `CORS_ORIGINS=https://<user>.github.io` and `FRONTEND_URL=https://<user>.github.io/<repo>` in its environment.
2. In the GitHub repo: **Settings → Pages → Source: GitHub Actions**, and **Settings → Secrets and variables → Actions → Variables → New: `API_URL`** = your API URL (e.g. `https://eiko-media-crm.onrender.com`, no trailing slash).
3. Push to `main` (or run the *Deploy web app to GitHub Pages* workflow). The site at `https://<user>.github.io/<repo>/` opens the CRM sign-in page.

### Environment variables

See [`.env.example`](.env.example) – every setting is documented there. Secrets (admin password, SMTP credentials) are read from the environment only; nothing sensitive is bundled into the frontend.

### Email

Without `SMTP_*`, invitations and password resets still work: the admin (or Client Admin) is shown a single-use link to share. With SMTP configured, the same links are emailed. (Automated outreach email is intentionally out of scope per the PRD.)

## Backups, logging, monitoring

* `npm run backup` – consistent online snapshot of the database (SQLite backup API) plus a copy of uploads into `BACKUP_DIR`, keeping the newest `BACKUP_RETAIN` copies. Schedule it (cron, Render cron job, `docker exec`). Restore = stop the app, copy a backup over `DATABASE_PATH` (and uploads), start the app; pending migrations apply automatically.
* Structured JSON logs (pino) with request IDs; cookies, auth headers and passwords are redacted.
* `GET /healthz` (liveness) and `GET /readyz` (database check) for load balancers and uptime monitors.
* Business/security events are stored in the in-app **Audit log** (sign-ins, failures/lockouts, record edits with before/after, role changes, sharing, exports, imports, client portal access).

## Security model

* **Server-side RBAC, deny by default** – `server/lib/permissions.js` is the single permission matrix; every route declares the permission it needs. The UI only hides controls for convenience.
* **Tenant isolation** – client users are bound to one `org_id` stored on their user record. Portal routes take the organization **only from the session** (never from the request), filter every query by it, and select an explicit whitelist of columns. Project access for Members/Viewers is per-project. Another organization's records answer `404`, indistinguishable from "does not exist". Client-owned tables carry `org_id`; client roles are enforced by a database CHECK to require an organization and internal roles to have none.
* **Internal research stays private** – client-visible flags default to `0`; companies/contacts reach a client only through explicit `record_shares`; files, updates, tasks and milestones need `client_visible = 1`.
* **Delivery users** only reach clients they are assigned to (and the company records linked to them).
* **Auth** – bcrypt (cost 12), password policy, 5-failure lockout (15 min), login rate limit, session cookie `HttpOnly; SameSite=Lax; Secure` (production), idle + absolute expiry, sessions revoked on password change, role change or deactivation; password reset/invite tokens are single-use, hashed at rest and time-limited; reset requests never reveal whether an account exists.
* **CSRF / XSS / injection** – per-session CSRF token header + strict Origin check; strict CSP (`default-src 'self'`), React output escaping, control-character stripping; all SQL is parameterised and sort/filter columns are allow-listed; CSV/XLSX exports neutralise spreadsheet formulas.
* **Files** – extension allow-list, size limit, random storage names, served only through an authenticated, per-request-authorised route with `nosniff`, sandbox CSP and `attachment` disposition.
* **Privacy** – contacts carry source URL, verification status/date, lawful-basis note and an opt-out flag; "verified" cannot be set without a source; imports are always saved as unverified; archive/restore instead of destructive deletes.

## Project layout

```
server/            Express API
  routes/          auth, companies, contacts, tasks, clients, projects, portal, users, reports, import, settings, files
  lib/             permissions, scope (tenant/assignment filters), audit, validation, exports, files, tokens
  db/migrations/   SQL schema (applied automatically at startup, or `npm run migrate`)
  scripts/         backup, create-admin, demo data
client/src/        React app (pages/ = internal CRM, portal/ = client portal)
tests/             unit, security/RBAC/tenant-isolation, workflow tests
```

## Quality gates

```bash
npm test          # 60+ tests: unit, API integration, RBAC, tenant isolation, CSRF/lockout, imports/exports, full won→client→portal flow
npm run build     # production bundle
npm run validate  # both – also run by .github/workflows/ci.yml
```

## Known notes

* `npm audit` reports advisories in transitive dependencies of `exceljs` (archive/glob utilities). The app only reads/writes XLSX in memory and never extracts archives to disk, so those code paths are not reachable; CI blocks on critical findings. Swap the XLSX library if your policy requires a clean audit.
* Reminders are shown as due-today/overdue indicators in the app (no email/push automation, per the PRD's MVP scope).
