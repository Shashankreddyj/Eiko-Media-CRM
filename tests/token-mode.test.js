import { describe, it, expect } from 'vitest';
import supertest from 'supertest';
import { setup, api, DEMO_PASSWORD } from './helpers.js';

describe('token mode (web app hosted separately, e.g. GitHub Pages)', () => {
  it('signs in with tokenAuth, sets no cookie, and authorises via Bearer', async () => {
    const app = supertest(await setup());
    const l = await app.post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD, tokenAuth: true });
    expect(l.status).toBe(200); expect(l.body.data.token).toBeTruthy(); expect(l.headers['set-cookie']).toBeUndefined();
    const h = { Authorization: `Bearer ${l.body.data.token}` };
    expect((await app.get(`${api}/companies`).set(h)).status).toBe(200);
    expect((await app.get(`${api}/companies`).set({ Authorization: 'Bearer nope' })).status).toBe(401);
    expect((await app.post(`${api}/auth/logout`).set(h)).status).toBe(200);
    expect((await app.get(`${api}/companies`).set(h)).status).toBe(401);
  });
  it('a plain login never returns a token in the body', async () => {
    const r = await supertest(await setup()).post(`${api}/auth/login`).send({ email: 'sales@eiko-demo.test', password: DEMO_PASSWORD });
    expect(r.body.data.token).toBeUndefined();
  });
});
