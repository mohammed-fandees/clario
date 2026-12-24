import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Packages are tested side by side, and one clearing a shared cache breaks the others.
    fsModuleCachePath: 'node_modules/.vitest-cache',
    include: ['tests/**/*.test.ts'],
    // Each run of a property test builds a TypeScript program, which slow CI machines take long over.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
