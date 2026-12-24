import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Packages are tested side by side, and one clearing a shared cache breaks the others.
    fsModuleCachePath: 'node_modules/.vitest-cache',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // cli.ts only wires the real process to run(); the e2e test covers it through the binary.
      exclude: ['src/cli.ts'],
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
