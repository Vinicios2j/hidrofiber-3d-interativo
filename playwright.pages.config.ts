import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

// Build estático do GitHub Pages (VITE_STATIC=1) servido SEM backend: o site precisa funcionar só no navegador.
export default defineConfig({
  ...base,
  grepInvert: /backend desligado/,
  testIgnore: ['**/servidor.spec.ts'],
  use: { ...base.use, baseURL: 'http://127.0.0.1:4175/' },
  reporter: [['list']],
  webServer: [
    {
      command: 'npm run build:pages && npx vite preview --host 127.0.0.1 --port 4175 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:4175/',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
