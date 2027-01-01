import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  aliasesByFiles,
  describeMissingBase,
  missingBase,
  type OwnFiles,
} from './written-configs.ts';

const CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];

/** Reads configs without listing the files they cover: only their options matter here. */
const READER: ts.ParseConfigHost = { ...ts.sys, readDirectory: () => [] };

interface Config {
  options: ts.CompilerOptions;
  references: string[];
}

function readConfig(file: string): Config | undefined {
  if (!ts.sys.fileExists(file)) return undefined;
  const { config } = ts.readConfigFile(file, ts.sys.readFile);
  if (!config) return undefined;
  const parsed = ts.parseJsonConfigFileContent(config, READER, dirname(file), undefined, file);
  return {
    options: parsed.options,
    references: (parsed.projectReferences ?? []).map((reference) => reference.path),
  };
}

/** The options of the config in a folder, if it has one. */
export function configIn(folder: string): Config | undefined {
  for (const name of CONFIG_FILES) {
    const found = readConfig(ts.sys.resolvePath(join(folder, name)).replaceAll('\\', '/'));
    if (found) return found;
  }
  return undefined;
}

const hasAliases = ({ paths, baseUrl }: ts.CompilerOptions): boolean =>
  paths !== undefined || baseUrl !== undefined;

/**
 * The options that say where aliases lead, from the config in one folder. A `tsconfig.json` that
 * only lists others (`tsconfig.app.json`, `tsconfig.node.json`) gives those of the first with any.
 */
function aliasesIn(folder: string): ts.CompilerOptions | undefined {
  const config = configIn(folder);
  if (!config) return undefined;
  if (hasAliases(config.options)) return config.options;
  return config.references
    .filter((path) => path.endsWith('.json') && dirname(resolve(path)) === resolve(folder))
    .map((path) => readConfig(path)?.options)
    .find((options) => options && hasAliases(options));
}

/** Aliases worked out for a config whose base is not there, telling `warn` about it. */
function aliasesWithoutBase(
  folder: string,
  own: OwnFiles,
  warn: (file: string, message: string) => void,
): ts.CompilerOptions | undefined {
  for (const name of CONFIG_FILES) {
    const file = ts.sys.resolvePath(join(folder, name)).replaceAll('\\', '/');
    if (!ts.sys.fileExists(file)) continue;
    const base = missingBase(file);
    const aliases = base === undefined ? undefined : aliasesByFiles(folder, own);
    if (base === undefined || !aliases) return undefined;
    warn(relative(own.root, file).replaceAll('\\', '/'), describeMissingBase(base, aliases));
    const paths = Object.fromEntries(
      [...aliases].map(([alias, target]) => [`${alias}/*`, [`./${target}/*`]]),
    );
    return aliases.size > 0 ? { paths, pathsBasePath: dirname(file) } : undefined;
  }
  return undefined;
}

export interface Resolution {
  options: ts.CompilerOptions;
  cache: ts.ModuleResolutionCache;
}

/**
 * How to resolve the imports of a file: as `base` says, with the aliases of the nearest config
 * that has any, up to `root`. Apps of a monorepo each have their own `@/`.
 */
export function resolutions(
  root: string,
  base: ts.CompilerOptions,
  host: ts.CompilerHost,
  own: OwnFiles,
  warn: (file: string, message: string) => void,
): (file: string) => Resolution {
  const make = (options: ts.CompilerOptions): Resolution => ({
    options,
    cache: ts.createModuleResolutionCache(root, (name) => host.getCanonicalFileName(name), options),
  });
  const top = resolve(root);
  const byFolder = new Map<string, Resolution>();
  const inFolder = (folder: string): Resolution => {
    const known = byFolder.get(folder);
    if (known) return known;
    const above = dirname(folder);
    const said = aliasesIn(folder) ?? aliasesWithoutBase(folder, own, warn);
    let found: Resolution;
    if (said) {
      const { paths, baseUrl, pathsBasePath } = said;
      const { paths: _, baseUrl: __, pathsBasePath: ___, ...rest } = base;
      found = make({
        ...rest,
        ...(paths ? { paths } : {}),
        ...(baseUrl === undefined ? {} : { baseUrl }),
        ...(pathsBasePath === undefined ? {} : { pathsBasePath }),
      });
    } else found = folder === top || above === folder ? make(base) : inFolder(above);
    byFolder.set(folder, found);
    return found;
  };
  return (file) => inFolder(dirname(resolve(file)));
}
