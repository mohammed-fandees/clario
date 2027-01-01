import { posix, resolve } from 'node:path';
import ts from 'typescript';

/** Aliases no package can be named after: `@/`, `@@/`, `~/`, `~~/`, `$lib/`, `#shared/`. */
const ALIASED = /^(@@?|~~?|#|[$#][\w-]+)\/(.+)$/;
/** Where the tools that write a config point its aliases, below the folder of the config. */
const SOURCES = ['', 'src', 'app'];
const EXTENSION = /\.[cm]?[jt]sx?$/;

/** What a project's own files say: their paths from the root, and what each holds. */
export interface OwnFiles {
  root: string;
  ids: readonly string[];
  textOf(id: string): string | undefined;
}

/** The config a folder's config extends that is not there, as written. */
export function missingBase(file: string): string | undefined {
  const { config } = ts.readConfigFile(file, ts.sys.readFile);
  const written: unknown = config?.extends;
  const folder = posix.dirname(file);
  return (Array.isArray(written) ? written : [written]).find(
    (base): base is string =>
      typeof base === 'string' &&
      base.startsWith('.') &&
      ![base, `${base}.json`].some((name) => ts.sys.fileExists(resolve(folder, name))),
  );
}

/**
 * The aliases a config would have had from a base that is not there. Tools such as WXT, Nuxt and
 * SvelteKit write that base when they are installed or run, so a fresh clone is without it. Each
 * alias is taken to lead where most of the imports through it find a file. Undefined when no
 * import uses one.
 */
export function aliasesByFiles(
  folder: string,
  { root, ids, textOf }: OwnFiles,
): Map<string, string> | undefined {
  const at = posix.join(posix.relative(slashed(root), slashed(folder)), '/').replace(/^\.?\/$/, '');
  const inside = ids.filter((id) => id.startsWith(at));
  const wanted = new Map<string, string[]>();
  for (const id of inside) {
    const text = textOf(id);
    if (text === undefined) continue;
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
      const [, alias, rest] = ALIASED.exec(fileName) ?? [];
      if (alias && rest) wanted.set(alias, [...(wanted.get(alias) ?? []), rest]);
    }
  }
  if (wanted.size === 0) return undefined;

  const files = new Set(
    inside.flatMap((id) => {
      const path = id.slice(at.length).replace(EXTENSION, '');
      return path.endsWith('/index') ? [path, path.slice(0, -'/index'.length)] : [path];
    }),
  );
  const found = new Map<string, string>();
  for (const [alias, rests] of [...wanted].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const name = alias.replace(/^[$#@~]+/, '');
    const hits = SOURCES.map((source) => posix.join(source, name)).map((target) => ({
      target,
      count: rests.filter((rest) => files.has(posix.join(target, rest.replace(EXTENSION, ''))))
        .length,
    }));
    const best = hits.reduce((a, b) => (b.count > a.count ? b : a));
    if (best.count > 0) found.set(alias, best.target);
  }
  return found;
}

const slashed = (path: string): string => path.replaceAll('\\', '/');

/** One sentence on the base that is missing and what was done without it. */
export function describeMissingBase(base: string, aliases: ReadonlyMap<string, string>): string {
  const known = [...aliases].map(
    ([alias, target]) => `${alias} is ${target === '.' ? 'the folder itself' : target}`,
  );
  const meanwhile =
    known.length > 0
      ? `Going by the files, ${known.join(', ')}.`
      : 'Imports through its aliases lead nowhere until it is.';
  return `extends ${base}, which is not there. ${meanwhile} Create it, often by installing or building, for the real aliases.`;
}
