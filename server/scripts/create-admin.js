// Usage: node server/scripts/create-admin.js you@example.com "Full Name" "StrongPassw0rd!"
import { migrate, db } from '../db/index.js';
import { hashPassword, passwordProblem } from '../lib/password.js';
const [email, name, password] = process.argv.slice(2);
if (!email || !name || !password) { console.error('Usage: create-admin <email> <name> <password>'); process.exit(1); }
const p = passwordProblem(password); if (p) { console.error(p); process.exit(1); }
migrate();
db.prepare("INSERT INTO users (email, name, password_hash, role, status) VALUES (?,?,?, 'admin', 'active') ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role='admin', status='active'")
  .run(email.toLowerCase(), name, await hashPassword(password));
console.log(`Admin ${email} ready.`);
