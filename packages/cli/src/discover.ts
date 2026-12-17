import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsAdapter } from '@clario/lang-js';
import ignore, { type Ignore } from 'ignore';
import type { ClarioConfig } from './config.ts';

/** Never part of the project's own code, and never worth a line in the output. */
const ALWAYS_SKIPPED = new Set([
  'node_modules',
  '.git',
  'coverage',
  '.next',
  '.turbo',
  '.clario',
  '.claude',
]);

/** Build output and tests, skipped only beside a `package.json`; deeper they are usually source. */
const PACKAGE_LEVEL: Record<string, string> = {
  dist: 'build output',
  build: 'build output',
  out: 'build output',
  test: 'tests and fixtures',
  tests: 'tests and fixtures',
  fixtures: 'tests and fixtures',
};

/** Tests, their mocks and type declarations aren't part of how the product runs. */
const DEFAULT_EXCLUDES = [
  '*.test.*',
  '*.spec.*',
  '__tests__/',
  '__mocks__/',
  '__fixtures__/',
  '*.d.ts',
  '*.d.mts',
  '*.d.cts',
  '*.min.js',
];

interface IgnoreFile {
  /** Folder the rules apply below, with a trailing slash (`''` for the project root). */
  base: string;
  rules: Ignore;
}

function readIgnoreFile(dir: string): string {
  try {
    return readFileSync(join(dir, '.gitignore'), 'utf8');
  } catch {
    return '';
  }
}

/**
 * Project-relative source paths with forward slashes, sorted so scans don't depend on disk order.
 * `onSkip` hears about each folder left out that a user could expect to find in the map.
 */
export function discoverSources(
  root: string,
  config: Pick<ClarioConfig, 'include' | 'exclude'>,
  onSkip?: (folder: string, reason: string) => void,
): string[] {
  const configured = ignore()
    .add(DEFAULT_EXCLUDES)
    .add([...config.exclude]);
  const included = config.include.length > 0 ? ignore().add([...config.include]) : undefined;
  const found: string[] = [];
  const skipped: [string, string][] = [];

  // A `.gitignore` applies below its own folder, and a deeper one has the last word.
  const isIgnored = (path: string, files: readonly IgnoreFile[]): boolean => {
    let ignored = configured.ignores(path);
    for (const { base, rules } of files) {
      if (!path.startsWith(base)) continue;
      const verdict = rules.test(path.slice(base.length));
      if (verdict.ignored) ignored = true;
      else if (verdict.unignored) ignored = false;
    }
    return ignored;
  };

  const walk = (dir: string, prefix: string, parent: readonly IgnoreFile[]): void => {
    const text = readIgnoreFile(dir);
    const files = text ? [...parent, { base: prefix, rules: ignore().add(text) }] : parent;
    const isPackage = existsSync(join(dir, 'package.json')) || prefix === '';
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (ALWAYS_SKIPPED.has(entry.name)) continue;
        const reason = isPackage ? PACKAGE_LEVEL[entry.name] : undefined;
        if (reason) {
          skipped.push([`${path}/`, reason]);
          continue;
        }
        if (isIgnored(`${path}/`, files)) {
          skipped.push([`${path}/`, 'matched an ignore rule']);
          continue;
        }
        walk(join(dir, entry.name), `${path}/`, files);
      } else if (entry.isFile()) {
        if (!jsAdapter.extensions.some((ext) => entry.name.endsWith(ext))) continue;
        if (isIgnored(path, files)) continue;
        if (included && !included.ignores(path)) continue;
        found.push(path);
      }
    }
  };
  walk(root, '', []);
  for (const [folder, reason] of skipped.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    onSkip?.(folder, reason);
  }
  return found.sort();
}
