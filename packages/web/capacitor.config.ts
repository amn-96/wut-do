import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.amn_96.gameguideduo',
  appName: 'Game Guide Duo',
  webDir: 'dist',
  // http origin (http://localhost) so the page may call the plain-http LAN fetch server without mixed-content blocking.
  server: { androidScheme: 'http', cleartext: true },
};

export default config;
