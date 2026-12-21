import { describe, it, expect } from 'vitest';
import { login, api } from './helpers.js';
describe('smoke', () => {
  it('lists companies as admin', async () => {
    const a = await login('admin@eiko-demo.test');
    const r = await a.get(`${api}/companies`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(5);
  });
});
