import { defineConfig } from 'vitest/config';
import localBackend from './client/local-backend-plugin.js';
import path from 'node:path';
const L = (f) => path.resolve('client/src/local', f);
export default defineConfig({
  resolve: { alias: [{ find: /^node:fs$/, replacement: L('fs.js') }, { find: /^node:path$/, replacement: L('path.js') }, { find: /^node:crypto$/, replacement: L('crypto.js') }] },
  plugins: [localBackend()],
  test: { environment: 'node', include: ['tests-local/**/*.test.js'], env: { VITE_LOCAL: 'true' }, testTimeout: 30000 },
});
