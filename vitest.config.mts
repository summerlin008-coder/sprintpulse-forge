import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: ROOT_DIR,
  resolve: {
    alias: {
      '@engine': path.resolve(ROOT_DIR, 'src'),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
