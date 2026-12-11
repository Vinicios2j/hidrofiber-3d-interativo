import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativo: permite hospedar o build em qualquer subcaminho no futuro.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1600,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
} as never);
