import type { ProjectLayout } from '@clario/core';

export const layout: ProjectLayout = {
  manifest: 'package.json',
  skippedFolders: ['node_modules', 'coverage', '.next', '.turbo'],
  besideManifest: {
    dist: 'build output',
    build: 'build output',
    out: 'build output',
    test: 'tests and fixtures',
    tests: 'tests and fixtures',
    fixtures: 'tests and fixtures',
  },
  // Tests, their mocks and type declarations.
  excludes: [
    '*.test.*',
    '*.spec.*',
    '__tests__/',
    '__mocks__/',
    '__fixtures__/',
    '*.d.ts',
    '*.d.mts',
    '*.d.cts',
    '*.min.js',
  ],
  entryModule: /^(?:src\/)?index\.[cm]?[jt]sx?$/,
  packageName(manifest) {
    try {
      const { name } = JSON.parse(manifest) as { name?: unknown };
      return typeof name === 'string' ? name : undefined;
    } catch {
      return undefined;
    }
  },
};
