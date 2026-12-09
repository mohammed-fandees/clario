import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsAdapter } from '@clario/lang-js';
import ignore from 'ignore';
import type { ClarioConfig } from './config.ts';

const ALWAYS_SKIPPED = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.turbo',
  '.clario',
  '.claude',
]);

/** Tests, their fixtures and type declarations aren't part of how the product runs. */
const DEFAULT_EXCLUDES = [
  '*.test.*',
  '*.spec.*',
  '__tests__/',
  '__mocks__/',
  'test/',
  'tests/',
  'fixtures/',
  '__fixtures__/',
  '*.d.ts',
  '*.d.mts',
  '*.d.cts',
  '*.min.js',
];

function readIgnoreFile(root: string): string {
  try {
    return readFileSync(join(root, '.gitignore'), 'utf8');
  } catch {
    return '';
  }
}

/** Project-relative source paths with forward slashes, sorted so scans don't depend on disk order. */
export function discoverSources(
  root: string,
  config: Pick<ClarioConfig, 'include' | 'exclude'>,
): string[] {
  const excluded = ignore()
    .add(DEFAULT_EXCLUDES)
    .add(readIgnoreFile(root))
    .add([...config.exclude]);
  const included = config.include.length > 0 ? ignore().add([...config.include]) : undefined;
  const found: string[] = [];

  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(join(dir), { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (ALWAYS_SKIPPED.has(entry.name) || excluded.ignores(`${path}/`)) continue;
        walk(join(dir, entry.name), `${path}/`);
      } else if (entry.isFile()) {
        if (!jsAdapter.extensions.some((ext) => entry.name.endsWith(ext))) continue;
        if (excluded.ignores(path)) continue;
        if (included && !included.ignores(path)) continue;
        found.push(path);
      }
    }
  };
  walk(root, '');
  return found.sort();
}
