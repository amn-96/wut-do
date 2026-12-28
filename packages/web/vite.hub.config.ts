import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';

const ICONS = ['/favicon.svg', '/favicon.ico', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/app/manifest.webmanifest'];

/** Emits /app/sw.js with the built files listed in it, so the app opens without the hub. */
const appServiceWorker: Plugin = {
  name: 'app-service-worker',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      // Box art indexes load one platform at a time, and are only any use with a network to fetch the image.
      const assets = Object.values(bundle).filter((file) => file.fileName.startsWith('assets/') && !(file.type === 'chunk' && file.facadeModuleId?.includes('/boxart-index/')));
      const files = ['/app/', ...ICONS, ...assets.map((file) => `/${file.fileName}`)];
      const page = bundle['app.html'];
      if (page?.type !== 'asset') throw new Error('app.html is missing from the build');
      const version = createHash('sha256').update(files.join()).update(page.source).digest('hex').slice(0, 12);
      const source = readFileSync('src/serviceWorker.js', 'utf8');
      this.emitFile({ type: 'asset', fileName: 'app/sw.js', source: `const VERSION = ${JSON.stringify(version)};\nconst FILES = ${JSON.stringify(files)};\n${source}` });
    },
  },
};

/** What the hub serves: its admin page (`hub.html`) and the installable app (`app.html`, at /app/), built to dist-hub. In dev, open /app.html; /api goes to a local hub. */
export default defineConfig({
  plugins: [react(), appServiceWorker],
  publicDir: 'public-hub',
  build: { outDir: 'dist-hub', rollupOptions: { input: ['hub.html', 'app.html'] } },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
