import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import type { LanguageAdapter } from '@clario/core';
import type { CgraphDocument, CgraphModule, CgraphNode, CgraphPackage } from '@clario/schema';
import { adapterOf, LANGUAGES } from './languages.ts';
import { shortName } from './names.ts';

/** Where the project of a map that lists no packages can be: next to the map, else here. */
export const projectRoots = (cwd: string, file: string): string[] => [
  dirname(resolve(cwd, file)),
  cwd,
];

/** A module id is a path below the project; a forged map must not point the lookup elsewhere. */
const insideProject = (id: string): boolean =>
  !posix.isAbsolute(id) && !/^[a-zA-Z]:/.test(id) && !id.split(/[\\/]/).includes('..');

/** The name in a folder's manifest, whichever language it is from. */
function packageNameIn(folder: string, languages: readonly LanguageAdapter[]): string | undefined {
  for (const { layout } of languages) {
    let manifest: string;
    try {
      manifest = readFileSync(join(folder, layout.manifest), 'utf8');
    } catch {
      continue;
    }
    const name = layout.packageName(manifest);
    if (name !== undefined) return name;
  }
  return undefined;
}

/** Package name to folder (`''` is the project root), for every package that holds a module. */
export function packageFolders(
  root: string,
  modules: readonly Pick<CgraphModule, 'id'>[],
  languages: readonly LanguageAdapter[] = LANGUAGES,
): Map<string, string> {
  const names = new Map<string, string | undefined>();
  const nameOf = (folder: string): string | undefined => {
    if (!names.has(folder)) names.set(folder, packageNameIn(join(root, folder), languages));
    return names.get(folder);
  };

  const folders = new Map<string, string>();
  for (const module of modules) {
    if (!insideProject(module.id)) continue;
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

/** The `project.packages` entries a scan records, sorted by folder. */
export const listPackages = (folders: ReadonlyMap<string, string>): CgraphPackage[] =>
  [...folders]
    .map(([name, folder]) => ({ name, folder: folder || '.' }))
    .sort((a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));

export interface MapPackages {
  /** Package name to folder inside the project (`''` is the project root). */
  folders: Map<string, string>;
  /** Set when calls between packages can't be followed, saying why. */
  missing?: string;
}

const MISSING_PACKAGES =
  "This map is from an older clario and doesn't list its packages, and the project isn't next to the map or in this folder, so calls between packages are left out. Run this from the project folder, or run clario scan again to update the map.\n";

/**
 * The map's workspace packages. Maps since format 1.2 list them. For older maps they are read
 * from the manifests of the first of `roots` that holds the map's source files.
 */
export function mapPackages(doc: CgraphDocument, roots: readonly string[]): MapPackages {
  const listed = doc.project.packages;
  if (listed) {
    return {
      folders: new Map(listed.map(({ name, folder }) => [name, folder === '.' ? '' : folder])),
    };
  }
  const root = roots.find((candidate) =>
    doc.modules.some(
      (module) => insideProject(module.id) && existsSync(join(candidate, module.id)),
    ),
  );
  if (root !== undefined) return { folders: packageFolders(root, doc.modules) };
  const needed = doc.nodes.some((node) => node.kind === 'external');
  return { folders: new Map(), ...(needed ? { missing: MISSING_PACKAGES } : {}) };
}

/**
 * Code in another workspace package calls `pkg:<name>#<export>`, not the function
 * itself. Maps each such id to the node it stands for, when exactly one fits.
 */
export function packageAliases(
  doc: CgraphDocument,
  folders: ReadonlyMap<string, string>,
): Map<string, string> {
  const aliases = new Map<string, string>();
  const external = doc.nodes.filter((node) => node.kind === 'external');
  if (external.length === 0 || folders.size === 0) return aliases;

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
        adapterOf(module.id)?.layout.entryModule.test(module.id.slice(prefix.length)) &&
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
