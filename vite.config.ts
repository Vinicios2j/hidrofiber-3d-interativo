import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const WA_URL = process.env.HF_WA_URL ?? 'http://127.0.0.1:3333';
// rede local só quando pedido (npm run lan); o backend continua em 127.0.0.1 atrás do proxy
const HOST = process.env.HF_LAN === '1' ? '0.0.0.0' : '127.0.0.1';
// xfwd: o backend recebe o IP real (só confia nele vindo do loopback) para limitar o "entrar neste computador"
const proxy = { '/api': { target: WA_URL, changeOrigin: false, xfwd: true } };

/** /motorista → /motorista/ (a página do motorista é uma entrada separada, sem o 3D) */
const driverSlash = (): Plugin => {
  const mw = (req: { url?: string }, res: { statusCode: number; setHeader(k: string, v: string): void; end(): void }, next: () => void) => {
    if (req.url === '/motorista' || req.url?.startsWith('/motorista?')) {
      res.statusCode = 302;
      res.setHeader('location', req.url.replace('/motorista', '/motorista/'));
      return res.end();
    }
    next();
  };
  return { name: 'driver-slash', configureServer: (s) => void s.middlewares.use(mw), configurePreviewServer: (s) => void s.middlewares.use(mw) };
};

// base relativo: permite hospedar o build em qualquer subcaminho no futuro.
export default defineConfig({
  base: './',
  plugins: [react(), driverSlash()],
  // backend local (server/) atrás do proxy: mesma origem no computador e no celular (sem URLs 127.0.0.1 no código)
  server: { host: HOST, proxy },
  preview: { host: HOST, proxy },
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), motorista: resolve(import.meta.dirname, 'motorista/index.html') } },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
} as never);
