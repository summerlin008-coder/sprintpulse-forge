import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: path.resolve(ROOT_DIR, 'preview'),
  resolve: {
    alias: {
      '@engine': path.resolve(ROOT_DIR, 'src'),
    },
  },
  build: {
    outDir: path.resolve(ROOT_DIR, 'preview/dist'),
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port: 4173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
