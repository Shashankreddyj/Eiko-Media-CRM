import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import localBackend from './local-backend-plugin.js';
export default defineConfig({
  root: import.meta.dirname,
  base: process.env.VITE_BASE || '/',
  plugins: [react(), ...(process.env.VITE_LOCAL === 'true' ? [localBackend()] : [])],
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 700 },
  server: { fs: { allow: ['..'] }, port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
