import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LanguageAdapter } from '@clario/core';
import ignore, { type Ignore } from 'ignore';
import type { ClarioConfig } from './config.ts';
import { adapterOf, LANGUAGES } from './languages.ts';

/** Never part of the project's own code in any language, and never worth a line in the output. */
const ALWAYS_SKIPPED = ['.git', '.clario', '.claude'];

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

/** Whether a file that is not on disk, such as a deleted one, would be scanned if it were. */
export function wouldScan(
  root: string,
  config: Pick<ClarioConfig, 'include' | 'exclude'>,
  file: string,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): boolean {
  const { layouts, alwaysSkipped, isIgnored, isIncluded } = rulesOf(config, languages);
  const parts = file.split('/');
  const files: IgnoreFile[] = [];
  for (const [i, name] of parts.entries()) {
    const base = parts
      .slice(0, i)
      .map((part) => `${part}/`)
      .join('');
    const folder = join(root, base);
    const text = readIgnoreFile(folder);
    if (text) files.push({ base, rules: ignore().add(text) });
    if (i === parts.length - 1) break;
    const isLeftOut = layouts.some(
      ({ manifest, besideManifest }) =>
        Object.hasOwn(besideManifest, name) && (i === 0 || existsSync(join(folder, manifest))),
    );
    if (alwaysSkipped.has(name) || isLeftOut || isIgnored(`${base}${name}/`, files)) return false;
  }
  return adapterOf(file, languages) !== undefined && !isIgnored(file, files) && isIncluded(file);
}

/** What the config and the languages leave out, whichever way the files are come by. */
function rulesOf(
  config: Pick<ClarioConfig, 'include' | 'exclude'>,
  languages: readonly LanguageAdapter[],
) {
  const layouts = languages.map((language) => language.layout);
  const alwaysSkipped = new Set([
    ...ALWAYS_SKIPPED,
    ...layouts.flatMap((layout) => layout.skippedFolders),
  ]);
  const configured = ignore()
    .add(layouts.flatMap((layout) => layout.excludes))
    .add([...config.exclude]);
  const included = config.include.length > 0 ? ignore().add([...config.include]) : undefined;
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
  const isIncluded = (path: string): boolean => included?.ignores(path) ?? true;
  return { layouts, alwaysSkipped, isIgnored, isIncluded };
}

/**
 * Project-relative source paths with forward slashes, sorted so scans don't depend on disk order.
 * `onSkip` hears about each folder left out that a user could expect to find in the map.
 */
export function discoverSources(
  root: string,
  config: Pick<ClarioConfig, 'include' | 'exclude'>,
  onSkip?: (folder: string, reason: string) => void,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): string[] {
  const { layouts, alwaysSkipped, isIgnored, isIncluded } = rulesOf(config, languages);
  const found: string[] = [];
  const skipped: [string, string][] = [];

  const walk = (dir: string, prefix: string, parent: readonly IgnoreFile[]): void => {
    const text = readIgnoreFile(dir);
    const files = text ? [...parent, { base: prefix, rules: ignore().add(text) }] : parent;
    const packages = layouts.filter(
      ({ manifest }) => prefix === '' || existsSync(join(dir, manifest)),
    );
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (alwaysSkipped.has(entry.name)) continue;
        const reason = packages
          .map(({ besideManifest }) =>
            Object.hasOwn(besideManifest, entry.name) ? besideManifest[entry.name] : undefined,
          )
          .find((found) => found !== undefined);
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
        if (!adapterOf(entry.name, languages)) continue;
        if (isIgnored(path, files)) continue;
        if (!isIncluded(path)) continue;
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
