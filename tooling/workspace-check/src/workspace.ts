import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type DependencyMap = Record<string, string>;

export interface PackageManifest {
  name: string;
  version: string;
  private?: boolean;
  type?: string;
  license?: string;
  repository?: { type?: string; url?: string; directory?: string };
  files?: string[];
  engines?: { node?: string };
  bin?: string | Record<string, string>;
  exports?: unknown;
  scripts?: Record<string, string>;
  dependencies?: DependencyMap;
  devDependencies?: DependencyMap;
  peerDependencies?: DependencyMap;
}

export interface WorkspacePackage {
  /** Path relative to the repo root, with forward slashes. */
  dir: string;
  manifest: PackageManifest;
}

/**
 * Layering from docs/ARCHITECTURE.md. A package may depend only on the
 * internal packages listed for it; anything else is a boundary violation.
 */
export const ALLOWED_INTERNAL_DEPS: Readonly<Record<string, readonly string[]>> = {
  '@clario/schema': [],
  '@clario/core': ['@clario/schema'],
  '@clario/lang-js': ['@clario/core', '@clario/schema'],
  '@clario/lang-scip': ['@clario/core', '@clario/schema'],
  '@clario/detectors': ['@clario/core', '@clario/schema'],
  '@clario/host-bridge': ['@clario/schema'],
  '@clario/viewer': ['@clario/schema', '@clario/host-bridge'],
  '@clario/mcp': ['@clario/core', '@clario/schema', '@clario/lang-js', '@clario/detectors'],
  clario: [
    '@clario/schema',
    '@clario/core',
    '@clario/lang-js',
    '@clario/detectors',
    '@clario/host-bridge',
    '@clario/viewer',
  ],
};

const REQUIRED_SCRIPTS = ['build', 'test', 'typecheck'] as const;

export const LICENSE = 'Apache-2.0';
export const REPOSITORY_URL = 'git+https://github.com/mohammed-fandees/clario.git';

const isInternal = (name: string) => name === 'clario' || name.startsWith('@clario/');

const allDependencies = (manifest: PackageManifest): DependencyMap => ({
  ...manifest.dependencies,
  ...manifest.devDependencies,
  ...manifest.peerDependencies,
});

const collectExportTargets = (exportsField: unknown): string[] => {
  if (typeof exportsField === 'string') return [exportsField];
  if (exportsField && typeof exportsField === 'object') {
    return Object.values(exportsField).flatMap(collectExportTargets);
  }
  return [];
};

const binTargets = (bin: PackageManifest['bin']): string[] => {
  if (!bin) return [];
  return typeof bin === 'string' ? [bin] : Object.values(bin);
};

export function findConventionViolations({ dir, manifest }: WorkspacePackage): string[] {
  const violations: string[] = [];

  if (!isInternal(manifest.name)) violations.push('name must be "clario" or start with "@clario/"');
  if (manifest.type !== 'module') violations.push('type must be "module"');
  if (manifest.license !== LICENSE) violations.push(`license must be "${LICENSE}"`);

  // npm provenance verifies the package against this repository and folder.
  const repo = manifest.repository;
  if (repo?.type !== 'git' || repo.url !== REPOSITORY_URL || repo.directory !== dir) {
    violations.push(
      `repository must be { type: "git", url: "${REPOSITORY_URL}", directory: "${dir}" }`,
    );
  }
  if (!manifest.files?.includes('dist')) violations.push('files must include "dist"');
  if (manifest.engines?.node !== '>=22') violations.push('engines.node must be ">=22"');

  for (const script of REQUIRED_SCRIPTS) {
    if (!manifest.scripts?.[script]) violations.push(`missing script "${script}"`);
  }

  for (const target of collectExportTargets(manifest.exports)) {
    if (!target.startsWith('./dist/')) {
      violations.push(`exports target "${target}" must be inside ./dist/`);
    }
  }
  for (const target of binTargets(manifest.bin)) {
    if (!target.startsWith('./dist/')) {
      violations.push(`bin target "${target}" must be inside ./dist/`);
    }
  }

  for (const [dep, range] of Object.entries(allDependencies(manifest))) {
    if (isInternal(dep) && range !== 'workspace:^') {
      violations.push(`internal dependency "${dep}" must use "workspace:^"`);
    }
  }

  return violations;
}

export function findBoundaryViolations({ manifest }: WorkspacePackage): string[] {
  const allowed = ALLOWED_INTERNAL_DEPS[manifest.name];
  if (!allowed) {
    return [`${manifest.name} is not in ALLOWED_INTERNAL_DEPS; add it to the architecture map`];
  }

  return Object.keys(allDependencies(manifest))
    .filter((dep) => isInternal(dep) && !allowed.includes(dep))
    .map((dep) => `${manifest.name} must not depend on ${dep}`);
}

/** Packages that read edges. `schema` says what each kind means and `lang-js` writes them. */
export const EDGE_READERS = ['core', 'detectors', 'cli', 'viewer'] as const;

const EDGE_KIND_CHECK =
  /(?:\bkind\s*[!=]==?\s*|\bcase\s+)'(?:new|passes|invokes|then|next)'|\bedge\??\.kind\s*[!=]==?\s*'/;

/** Lines that ask which kind an edge is, where `edgeBehavior` should be asked what it means. */
export function findEdgeKindChecks(text: string): number[] {
  return text.split('\n').flatMap((line, i) => (EDGE_KIND_CHECK.test(line) ? [i + 1] : []));
}

/** The one file of the CLI that may name a language. */
export const LANGUAGE_LIST = 'packages/cli/src/languages.ts';

/** Imports of a language adapter, or of a tool for reading one language. */
export const findLanguageImports = (text: string): string[] =>
  [...text.matchAll(/from '(@clario\/lang-[^']+|typescript)'/g)].map((match) => match[1] as string);

/** Imports that tie one plugin to another; what they share belongs in `facts/`. */
export function findPluginImports(text: string): string[] {
  return [...text.matchAll(/from '(\.{1,2}\/[^']+)'/g)]
    .map((match) => match[1] as string)
    .filter((path) => !path.startsWith('../facts/'));
}

export function loadSources(packageName: string, root: string = REPO_ROOT): Map<string, string> {
  const folder = join(root, 'packages', packageName, 'src');
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' });
  return new Map(
    files
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => [
        `packages/${packageName}/src/${file.split('\\').join('/')}`,
        readFileSync(join(folder, file), 'utf8'),
      ]),
  );
}

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const WORKSPACE_DIRS = ['packages', 'apps', 'tooling'] as const;

export function loadWorkspacePackages(root: string = REPO_ROOT): WorkspacePackage[] {
  return WORKSPACE_DIRS.flatMap((group) => {
    const groupPath = join(root, group);
    if (!existsSync(groupPath)) return [];

    return readdirSync(groupPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(groupPath, entry.name, 'package.json'))
      .filter((manifestPath) => existsSync(manifestPath))
      .map((manifestPath) => {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest;
        const dir = `${group}/${manifestPath.split(/[\\/]/).at(-2)}`;
        return { dir, manifest };
      });
  });
}
