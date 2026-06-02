import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: ['node_modules/**', 'dist/**'],
    passWithNoTests: true,
    setupFiles: ['./vitest.setup.ts'],
  },
});
