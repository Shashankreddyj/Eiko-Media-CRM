import { config } from './config.js';
import { migrate, db } from './db/index.js';
import { logger } from './logger.js';
import { createApp } from './app.js';
import { bootstrapAdmin, seedLookups, cleanupExpired } from './bootstrap.js';

migrate();
seedLookups();
await bootstrapAdmin();
if (config.seedDemo) { const { seedDemo } = await import('./scripts/demo-data.js'); await seedDemo(); }
cleanupExpired();
const { markInterrupted } = await import('./lib/leads/jobs.js'); markInterrupted();
setInterval(cleanupExpired, 60 * 60 * 1000).unref();

const app = createApp();
const server = app.listen(config.port, () => logger.info(`Eiko Media CRM listening on :${config.port} (${config.env})`));

function shutdown(sig) {
  logger.info(`${sig} received, shutting down`);
  server.close(() => { try { db.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => logger.error({ err: e }, 'unhandledRejection'));
