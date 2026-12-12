import { defineConfig } from '@playwright/test';

// Testes contra o build de produção servido localmente (vite preview).
// WebGL em headless via SwiftShader (renderização por software).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:4174/',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [
    { name: 'desktop-1440x900', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile-390x844',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
  ],
  // build servido numa porta própria (4174) com proxy /api para um backend WhatsApp de TESTE
  // (driver falso, porta 3399, dados descartáveis): nenhum teste fala com o WhatsApp real.
  webServer: [
    {
      command: 'npm run build && HF_WA_URL=http://127.0.0.1:3399 npx vite preview --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:4174/',
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command:
        'rm -rf server/.data-test/e2e && HF_WA_DRIVER=fake HF_ADMIN_TOKEN=token-e2e-local HF_DEMO_PASSWORD=senha-e2e HF_WA_PORT=3399 HF_WA_DATA_DIR=server/.data-test/e2e HF_FRONTEND_PORTS=4174 npx tsx server/src/index.ts',
      url: 'http://127.0.0.1:3399/api/v1/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
