import { describe, expect, it } from 'vitest';
import {
  ALLOWED_INTERNAL_DEPS,
  EDGE_READERS,
  findBoundaryViolations,
  findConventionViolations,
  findEdgeKindChecks,
  findLanguageImports,
  findPluginImports,
  LANGUAGE_LIST,
  loadSources,
  loadWorkspacePackages,
  type WorkspacePackage,
} from '../src/workspace.ts';

const fakePackage = (overrides: Partial<WorkspacePackage['manifest']>, dir = 'packages/core') =>
  ({
    dir,
    manifest: {
      name: '@clario/core',
      version: '0.0.0',
      type: 'module',
      license: 'Apache-2.0',
      repository: {
        type: 'git',
        url: 'git+https://github.com/mohammed-fandees/clario.git',
        directory: dir,
      },
      files: ['dist'],
      engines: { node: '>=22' },
      exports: { '.': './dist/index.mjs' },
      scripts: { build: 'tsdown', test: 'vitest run', typecheck: 'tsc' },
      ...overrides,
    },
  }) satisfies WorkspacePackage;

describe('findConventionViolations', () => {
  it('accepts a package that follows every convention', () => {
    expect(findConventionViolations(fakePackage({}))).toEqual([]);
  });

  it('rejects names outside the clario namespace', () => {
    expect(findConventionViolations(fakePackage({ name: 'core' }))).toContain(
      'name must be "clario" or start with "@clario/"',
    );
  });

  it('rejects CommonJS packages', () => {
    expect(findConventionViolations(fakePackage({ type: 'commonjs' }))).toContain(
      'type must be "module"',
    );
  });

  it('requires the Apache-2.0 license, dist in files and node >=22', () => {
    const violations = findConventionViolations(
      fakePackage({ license: 'MIT', files: ['src'], engines: { node: '>=18' } }),
    );
    expect(violations).toEqual(
      expect.arrayContaining([
        'license must be "Apache-2.0"',
        'files must include "dist"',
        'engines.node must be ">=22"',
      ]),
    );
  });

  it('requires repository metadata pointing at the package folder, for npm provenance', () => {
    const { repository: _omitted, ...missing } = fakePackage({}).manifest;
    expect(findConventionViolations({ dir: 'packages/core', manifest: missing })).toContain(
      'repository must be { type: "git", url: "git+https://github.com/mohammed-fandees/clario.git", directory: "packages/core" }',
    );

    const wrongDir = fakePackage({
      repository: {
        type: 'git',
        url: 'git+https://github.com/mohammed-fandees/clario.git',
        directory: 'packages/cli',
      },
    });
    expect(findConventionViolations(wrongDir)).toHaveLength(1);
  });

  it('requires build, test and typecheck scripts', () => {
    expect(findConventionViolations(fakePackage({ scripts: { build: 'tsdown' } }))).toEqual(
      expect.arrayContaining(['missing script "test"', 'missing script "typecheck"']),
    );
  });

  it('rejects bin or exports targets outside dist', () => {
    const violations = findConventionViolations(
      fakePackage({ exports: { '.': './src/index.ts' }, bin: { clario: './bin/cli.js' } }),
    );
    expect(violations).toEqual(
      expect.arrayContaining([
        'exports target "./src/index.ts" must be inside ./dist/',
        'bin target "./bin/cli.js" must be inside ./dist/',
      ]),
    );
  });

  it('requires internal dependencies to use the workspace protocol', () => {
    expect(
      findConventionViolations(fakePackage({ dependencies: { '@clario/schema': '^0.1.0' } })),
    ).toContain('internal dependency "@clario/schema" must use "workspace:^"');
  });
});

describe('findBoundaryViolations', () => {
  it('allows a dependency listed in the architecture map', () => {
    const core = fakePackage({ dependencies: { '@clario/schema': 'workspace:^' } });
    expect(findBoundaryViolations(core)).toEqual([]);
  });

  it('rejects a dependency that crosses a layer', () => {
    const schema = fakePackage(
      { name: '@clario/schema', dependencies: { '@clario/core': 'workspace:^' } },
      'packages/schema',
    );
    expect(findBoundaryViolations(schema)).toEqual([
      '@clario/schema must not depend on @clario/core',
    ]);
  });

  it('rejects the viewer importing the analysis engine', () => {
    const viewer = fakePackage(
      { name: '@clario/viewer', devDependencies: { '@clario/core': 'workspace:^' } },
      'packages/viewer',
    );
    expect(findBoundaryViolations(viewer)).toEqual([
      '@clario/viewer must not depend on @clario/core',
    ]);
  });

  it('flags packages missing from the architecture map', () => {
    expect(findBoundaryViolations(fakePackage({ name: '@clario/unknown' }))).toEqual([
      '@clario/unknown is not in ALLOWED_INTERNAL_DEPS; add it to the architecture map',
    ]);
  });
});

describe('findEdgeKindChecks', () => {
  it('finds comparisons and switches on an edge kind', () => {
    const text = [
      "if (edge.kind === 'dynamic') lost();",
      "return item.kind !== 'invokes';",
      "case 'next':",
      "if (edge?.kind === 'call') direct();",
    ].join('\n');
    expect(findEdgeKindChecks(text)).toEqual([1, 2, 3, 4]);
  });

  it('leaves the kinds of nodes and values alone, and writing an edge', () => {
    const text = [
      "if (node.kind === 'dynamic') skip();",
      "if (ref.kind === 'call') follow();",
      "add({ from, to, kind: 'next' });",
    ].join('\n');
    expect(findEdgeKindChecks(text)).toEqual([]);
  });
});

describe('findLanguageImports', () => {
  it('finds adapters and the TypeScript compiler, not other packages', () => {
    const text = [
      "import { jsAdapter } from '@clario/lang-js';",
      "import ts from 'typescript';",
      "import type { LanguageAdapter } from '@clario/core';",
    ].join('\n');
    expect(findLanguageImports(text)).toEqual(['@clario/lang-js', 'typescript']);
  });
});

describe('findPluginImports', () => {
  it('allows packages and shared facts, and nothing of another plugin or the runner', () => {
    const text = [
      "import type { Plugin } from '@clario/core';",
      "import { settle } from '../facts/values.ts';",
      "import { express } from './express.ts';",
      "import { PLUGINS } from '../run.ts';",
    ].join('\n');
    expect(findPluginImports(text)).toEqual(['./express.ts', '../run.ts']);
  });
});

describe('this repository', () => {
  const packages = loadWorkspacePackages();
  const published = packages.filter((pkg) => pkg.dir.startsWith('packages/'));

  it('contains the clario CLI package', () => {
    expect(published.map((pkg) => pkg.manifest.name)).toContain('clario');
  });

  it.each(EDGE_READERS)('%s asks edgeBehavior what an edge means, not its kind', (name) => {
    const sources = loadSources(name);
    expect(sources.size).toBeGreaterThan(0);
    const found = [...sources].flatMap(([file, text]) =>
      findEdgeKindChecks(text).map((line) => `${file}:${line}`),
    );
    expect(found).toEqual([]);
  });

  it('names a language in one place outside its adapter', () => {
    const readers = ['core', 'detectors', 'cli', 'viewer'].flatMap((name) => [
      ...loadSources(name),
    ]);
    const naming = readers.filter(([, text]) => findLanguageImports(text).length > 0);
    expect(naming.map(([file]) => file)).toEqual([LANGUAGE_LIST]);
  });

  it('keeps every plugin on its own', () => {
    const plugins = [...loadSources('detectors')].filter(([file]) => file.includes('/plugins/'));
    expect(plugins.length).toBeGreaterThan(0);
    for (const [file, text] of plugins) expect([file, findPluginImports(text)]).toEqual([file, []]);
  });

  it('maps every package under packages/ in the architecture', () => {
    for (const pkg of published) {
      expect(Object.keys(ALLOWED_INTERNAL_DEPS)).toContain(pkg.manifest.name);
    }
  });

  it.each(published.map((pkg) => [pkg.manifest.name, pkg] as const))(
    '%s follows package conventions and layer boundaries',
    (_name, pkg) => {
      expect([...findConventionViolations(pkg), ...findBoundaryViolations(pkg)]).toEqual([]);
    },
  );
});
