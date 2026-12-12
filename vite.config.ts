import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const WA_URL = process.env.HF_WA_URL ?? 'http://127.0.0.1:3333';

// base relativo: permite hospedar o build em qualquer subcaminho no futuro.
export default defineConfig({
  base: './',
  plugins: [react()],
  // backend local da integração WhatsApp (server/) — mesma origem para o navegador
  server: { proxy: { '/api': { target: WA_URL, changeOrigin: false } } },
  preview: { proxy: { '/api': { target: WA_URL, changeOrigin: false } } },
  build: {
    chunkSizeWarningLimit: 1600,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
} as never);
