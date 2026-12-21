import supertest from 'supertest';
import { migrate, db } from '../server/db/index.js';
import { seedLookups } from '../server/bootstrap.js';
import { createApp } from '../server/app.js';
import { seedDemo, DEMO_PASSWORD } from '../server/scripts/demo-data.js';
import { hashPassword } from '../server/lib/password.js';

export { db, DEMO_PASSWORD };
let ready;
export async function setup() {
  if (ready) return ready;
  ready = (async () => {
    migrate(); seedLookups();
    db.prepare("INSERT INTO users (email, name, password_hash, role, status) VALUES ('admin@eiko-demo.test','Ava Admin',?, 'admin','active')").run(await hashPassword(DEMO_PASSWORD));
    await seedDemo();
    return createApp();
  })();
  return ready;
}
/** Logged-in agent that automatically sends the CSRF header. */
export async function login(email, password = DEMO_PASSWORD) {
  const app = await setup();
  const agent = supertest.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  const csrf = res.body.data.csrfToken;
  const wrap = {};
  for (const m of ['get', 'delete']) wrap[m] = (u) => agent[m](u);
  for (const m of ['post', 'patch', 'put']) wrap[m] = (u) => agent[m](u).set('X-CSRF-Token', csrf);
  wrap.delete = (u) => agent.delete(u).set('X-CSRF-Token', csrf);
  wrap.csrf = csrf; wrap.user = res.body.data.user;
  return wrap;
}
export const api = '/api/v1';
