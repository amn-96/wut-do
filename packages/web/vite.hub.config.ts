import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The hub's admin page: `hub.html` built to dist-hub, which the hub serves at `/`. In dev, /api goes to a local hub. */
export default defineConfig({
  plugins: [react()],
  publicDir: 'public-hub',
  build: { outDir: 'dist-hub', rollupOptions: { input: 'hub.html' } },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
