import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db/index.js';
import { logger } from './logger.js';
import { securityHeaders, apiLimiter } from './middleware/security.js';
import { loadSession, csrfProtect, requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import companyRoutes from './routes/companies.js';
import companyParts from './routes/company-parts.js';
import contactRoutes from './routes/contacts.js';
import taskRoutes from './routes/tasks.js';
import clientRoutes from './routes/clients.js';
import projectRoutes from './routes/projects.js';
import userRoutes from './routes/users.js';
import portalRoutes from './routes/portal.js';
import fileRoutes from './routes/files.js';
import dashboardRoutes from './routes/dashboard.js';
import reportRoutes from './routes/reports.js';
import importRoutes from './routes/import.js';
import settingsRoutes from './routes/settings.js';
import leadRoutes from './routes/leads.js';
import { requireInternal } from './middleware/auth.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(pinoHttp({ logger, genReqId: (req, res) => { const id = req.headers['x-request-id'] || crypto.randomUUID(); res.setHeader('x-request-id', id); return id; },
    autoLogging: { ignore: (req) => req.url === '/healthz' || req.url.startsWith('/assets/') } }));
  app.use(securityHeaders);
  app.use(compression());

  // health & readiness for load balancers / monitoring
  app.get('/healthz', (_req, res) => res.json({ status: 'ok', uptime: Math.round(process.uptime()) }));
  app.get('/readyz', (_req, res) => { try { db.prepare('SELECT 1').get(); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'unavailable' }); } });

  if (config.corsOrigins.length) {
    app.use('/api', (req, res, next) => {
      const o = req.get('origin');
      if (o && config.corsOrigins.includes(o)) {
        res.setHeader('Access-Control-Allow-Origin', o);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-CSRF-Token');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
        res.setHeader('Access-Control-Max-Age', '600');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        if (req.method === 'OPTIONS') return res.sendStatus(204);
      }
      next();
    });
  }
  app.use('/api', express.json({ limit: '256kb' }), cookieParser(), (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); },
    apiLimiter, loadSession, csrfProtect);

  const api = express.Router();
  api.use('/auth', authRoutes);
  api.use('/companies/:companyId', requireInternal, companyParts);
  api.use('/companies', requireInternal, companyRoutes);
  api.use('/contacts', requireInternal, contactRoutes);
  api.use('/tasks', requireInternal, taskRoutes);
  api.use('/clients', requireInternal, clientRoutes);
  api.use('/projects', requireInternal, projectRoutes);
  api.use('/users', requireInternal, userRoutes);
  api.use('/leads', requireInternal, leadRoutes);
  api.use('/dashboard', dashboardRoutes);
  api.use('/reports', reportRoutes);
  api.use('/import', importRoutes);
  api.use('/settings', settingsRoutes);
  api.use('/portal', requireAuth, portalRoutes);
  api.use('/files', fileRoutes);
  app.use('/api/v1', api);
  app.use('/api', notFoundHandler);

  // Serve the built SPA so the deployed URL opens the working CRM directly.
  const dist = config.clientDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else if (!config.isTest) {
    app.get('/', (_req, res) => res.status(503).type('text').send('Client not built. Run `npm run build`.'));
  }
  app.use(errorHandler);
  return app;
}
