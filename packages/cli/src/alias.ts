import { readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import type { CgraphDocument, CgraphModule, CgraphNode } from '@clario/schema';
import { shortName } from './names.ts';

/** Where a map's project can be: next to the map, else where the command runs. */
export const projectRoots = (cwd: string, file: string): string[] => [
  dirname(resolve(cwd, file)),
  cwd,
];

const ENTRY_MODULE = /^(?:src\/)?index\.[cm]?[jt]sx?$/;

/** Package name to folder (`''` is the project root), for every package that holds a module. */
function packageFolders(root: string, modules: readonly CgraphModule[]): Map<string, string> {
  const names = new Map<string, string | undefined>();
  const nameOf = (folder: string): string | undefined => {
    if (!names.has(folder)) {
      let name: unknown;
      try {
        name = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')).name;
      } catch {
        name = undefined;
      }
      names.set(folder, typeof name === 'string' ? name : undefined);
    }
    return names.get(folder);
  };

  const folders = new Map<string, string>();
  for (const module of modules) {
    let folder = posix.dirname(module.id);
    for (;;) {
      if (folder === '.') folder = '';
      const name = nameOf(folder);
      if (name) {
        folders.set(name, folder);
        break;
      }
      if (folder === '') break;
      folder = posix.dirname(folder);
    }
  }
  return folders;
}

const exportedName = (path: string): string => path.split('.', 1)[0] as string;

/** The declarations of `path` that the package's index modules hand out, following re-exports. */
function reExported(
  modules: ReadonlyMap<string, CgraphModule>,
  entries: readonly CgraphModule[],
  declarations: ReadonlyMap<string, CgraphNode>,
  path: string,
): CgraphNode[] {
  const name = exportedName(path);
  const found: CgraphNode[] = [];
  const queue = [...entries];
  const seen = new Set(queue.map((module) => module.id));
  for (const module of queue) {
    const declared = declarations.get(module.id);
    if (declared) {
      found.push(declared);
      continue;
    }
    for (const { from, names } of module.imports) {
      const next = modules.get(from);
      if (!next || seen.has(from) || !next.exports.includes(name)) continue;
      if (!names.includes(name) && !names.includes('*')) continue;
      seen.add(from);
      queue.push(next);
    }
  }
  return found;
}

/**
 * Code in another workspace package calls `pkg:<name>#<export>`, not the function
 * itself. Maps each such id to the node it stands for, when exactly one fits.
 * Package names come from the `package.json` files under the first of `roots` that has them:
 * the map records no project folder, and it often lives outside the project it describes.
 */
export function packageAliases(doc: CgraphDocument, roots: readonly string[]): Map<string, string> {
  for (const root of roots) {
    const aliases = aliasesUnder(doc, root);
    if (aliases.size > 0) return aliases;
  }
  return new Map();
}

function aliasesUnder(doc: CgraphDocument, root: string): Map<string, string> {
  const aliases = new Map<string, string>();
  const external = doc.nodes.filter((node) => node.kind === 'external');
  if (external.length === 0) return aliases;

  const folders = packageFolders(root, doc.modules);
  const modules = new Map(doc.modules.map((module) => [module.id, module]));

  for (const alias of external) {
    const folder = folders.get(alias.module.slice('pkg:'.length));
    if (folder === undefined) continue;
    const path = shortName(alias.id);
    const prefix = folder === '' ? '' : `${folder}/`;
    const inside = (id: string) =>
      id.startsWith(prefix) &&
      // A nested package's files belong to it, not to the folder around it.
      ![...folders.values()].some(
        (other) => other.startsWith(prefix) && other !== folder && id.startsWith(`${other}/`),
      );

    const declarations = new Map(
      doc.nodes
        .filter(
          (node) =>
            node.kind !== 'external' &&
            shortName(node.id) === path &&
            inside(node.module) &&
            modules.get(node.module)?.exports.includes(exportedName(path)),
        )
        .map((node) => [node.module, node]),
    );
    const entries = doc.modules.filter(
      (module) =>
        inside(module.id) &&
        ENTRY_MODULE.test(module.id.slice(prefix.length)) &&
        module.exports.includes(exportedName(path)),
    );
    // Without an index that exports the name (a subpath import), only a lone declaration is safe.
    const candidates =
      entries.length > 0
        ? reExported(modules, entries, declarations, path)
        : [...declarations.values()];
    const [only] = candidates;
    if (only && candidates.length === 1) aliases.set(alias.id, only.id);
  }
  return aliases;
}
