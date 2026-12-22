import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node', include: ['tests/**/*.test.js'], env: { NODE_ENV: 'test', BRAVE_SEARCH_API_KEY: 'test-brave', HUNTER_API_KEY: 'test-hunter', ANTHROPIC_API_KEY: 'test-anthropic' }, fileParallelism: false, testTimeout: 20000 } });
