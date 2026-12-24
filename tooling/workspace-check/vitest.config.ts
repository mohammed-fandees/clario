import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Packages are tested side by side, and one clearing a shared cache breaks the others.
    fsModuleCachePath: 'node_modules/.vitest-cache',
    include: ['tests/**/*.test.ts'],
  },
});
