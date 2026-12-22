// Vite plugin: when building the browser-only edition (VITE_LOCAL=true) swap Node-specific modules for browser shims
// so the exact same server route code runs client-side.
import path from 'node:path';
const here = (f) => path.resolve(import.meta.dirname, 'src/local', f).replace(/\\/g, '/');
const root = path.resolve(import.meta.dirname, '..');
const BUILTINS = { 'node:path': 'path.js', 'node:fs': 'fs.js', 'node:crypto': 'crypto.js', express: 'express.js', multer: 'multer.js', 'dotenv/config': 'empty.js' };
const FILES = { 'server/config.js': 'config.js', 'server/logger.js': 'logger.js', 'server/db/index.js': 'db.js', 'server/lib/mailer.js': 'mailer.js', 'server/middleware/security.js': 'security.js', 'server/lib/leads/web.js': 'leads-web.js' };
export default function localBackend() {
  return {
    name: 'eiko-local-backend', enforce: 'pre',
    resolveId(source, importer) {
      if (BUILTINS[source]) return here(BUILTINS[source]);
      if (source === 'exceljs') return path.resolve(root, 'node_modules/exceljs/dist/exceljs.min.js');
      if (source === 'csv-parse/sync') return path.resolve(root, 'node_modules/csv-parse/dist/esm/sync.js');
      if (importer && source.startsWith('.')) {
        const rel = path.relative(root, path.resolve(path.dirname(importer), source)).replace(/\\/g, '/');
        if (FILES[rel]) return here(FILES[rel]);
      }
      return null;
    },
  };
}
