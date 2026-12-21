// Online, consistent SQLite backup + uploads copy, with retention. Schedule via cron / platform scheduler.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/index.js';
import { config } from '../config.js';
fs.mkdirSync(config.backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dest = path.join(config.backupDir, `eiko-crm-${stamp}.db`);
await db.backup(dest);
console.log(`Database backed up to ${dest}`);
if (fs.existsSync(config.uploadDir)) fs.cpSync(config.uploadDir, path.join(config.backupDir, `uploads-${stamp}`), { recursive: true });
const dbs = fs.readdirSync(config.backupDir).filter((f) => f.endsWith('.db')).sort();
for (const old of dbs.slice(0, Math.max(0, dbs.length - config.backupRetain))) {
  fs.rmSync(path.join(config.backupDir, old)); fs.rmSync(path.join(config.backupDir, old.replace('eiko-crm-', 'uploads-').replace('.db', '')), { recursive: true, force: true });
}
