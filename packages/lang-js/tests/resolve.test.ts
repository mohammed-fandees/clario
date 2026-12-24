import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { type ModuleLinks, type ProjectInput, resolveModules } from '../src/index.ts';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

const listSources = (root: string, dir = root): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(root, full);
    return SOURCE_FILE.test(entry.name) ? [relative(root, full).split('\\').join('/')] : [];
  });

const resolveFixture = (
  name: string,
  options: Omit<ProjectInput, 'root' | 'files'> & { files?: string[] } = {},
): ModuleLinks[] => {
  const root = join(fixtures, name);
  return resolveModules({ root, files: listSources(root), ...options });
};

const moduleOf = (modules: ModuleLinks[], id: string): ModuleLinks => {
  const found = modules.find((module) => module.id === id);
  if (!found) throw new Error(`no module ${id} in ${modules.map((m) => m.id).join(', ')}`);
  return found;
};

describe('resolveModules: ES modules', () => {
  const modules = resolveFixture('resolve-esm');

  it('lists every given file once, sorted by id, with its language', () => {
    expect(modules.map(({ id, language }) => ({ id, language }))).toEqual([
      { id: 'src/lib/format.ts', language: 'typescript' },
      { id: 'src/lib/index.ts', language: 'typescript' },
      { id: 'src/lib/math.ts', language: 'typescript' },
      { id: 'src/main.ts', language: 'typescript' },
      { id: 'src/polyfill.ts', language: 'typescript' },
    ]);
  });

  it('records default, named, namespace and side-effect imports, skipping type-only ones', () => {
    expect(moduleOf(modules, 'src/main.ts').imports).toEqual([
      { from: 'src/polyfill.ts', names: [], kind: 'esm' },
      { from: 'src/lib/math.ts', names: ['add', 'default', 'sub'], kind: 'esm' },
      { from: 'src/lib/index.ts', names: ['*'], kind: 'esm' },
      { from: 'pkg:node:fs/promises', names: ['readFile'], kind: 'esm' },
      { from: 'pkg:zod', names: ['z'], kind: 'esm' },
      { from: 'pkg:@acme/ui', names: ['Button'], kind: 'esm' },
    ]);
  });

  it('lists runtime exports only, without types', () => {
    expect(moduleOf(modules, 'src/lib/math.ts').exports).toEqual(['add', 'default', 'sub']);
    expect(moduleOf(modules, 'src/main.ts').exports).toEqual(['run']);
    expect(moduleOf(modules, 'src/polyfill.ts').exports).toEqual([]);
  });

  it('follows re-exports: `export *` brings every name but default, `export { a as b }` renames', () => {
    const barrel = moduleOf(modules, 'src/lib/index.ts');
    expect(barrel.imports).toEqual([
      { from: 'src/lib/math.ts', names: ['*'], kind: 'esm' },
      { from: 'src/lib/format.ts', names: ['format'], kind: 'esm' },
    ]);
    expect(barrel.exports).toEqual(['add', 'fmt', 'sub']);
  });

  it('gives the same result whatever order the files come in', () => {
    const root = join(fixtures, 'resolve-esm');
    const reversed = resolveModules({ root, files: listSources(root).reverse() });
    expect(reversed).toEqual(modules);
  });

  it('marks an import of a file outside the given list as unresolved', () => {
    const partial = resolveFixture('resolve-esm', {
      files: ['src/lib/index.ts', 'src/lib/math.ts'],
    });
    expect(moduleOf(partial, 'src/lib/index.ts').imports).toContainEqual({
      from: 'unresolved:./format.ts',
      names: ['format'],
      kind: 'esm',
    });
  });
});

describe('resolveModules: CommonJS', () => {
  const modules = resolveFixture('resolve-cjs');

  it('records require calls, merging every path to the same file', () => {
    expect(moduleOf(modules, 'src/server.js').imports).toEqual([
      { from: 'pkg:node:path', names: ['*'], kind: 'cjs' },
      { from: 'src/db.js', names: ['*', 'connect'], kind: 'cjs' },
      { from: 'src/config.js', names: ['load'], kind: 'cjs' },
      { from: 'pkg:express', names: ['*'], kind: 'cjs' },
    ]);
  });

  it('reads exports from module.exports objects, exports.x assignments and module.exports = value', () => {
    expect(moduleOf(modules, 'src/db.js').exports).toEqual(['close', 'connect']);
    expect(moduleOf(modules, 'src/config.js').exports).toEqual(['load', 'port']);
    expect(moduleOf(modules, 'src/server.js').exports).toEqual(['default']);
  });
});

describe('resolveModules: dynamic import()', () => {
  it('records string-literal imports and skips computed ones', () => {
    const modules = resolveFixture('resolve-dynamic');
    expect(moduleOf(modules, 'src/main.js').imports).toEqual([
      { from: 'src/plugins.js', names: ['*'], kind: 'dynamic' },
    ]);
  });
});

describe('resolveModules: aliases', () => {
  it('uses `paths` from the project jsconfig.json', () => {
    const modules = resolveFixture('resolve-paths');
    expect(moduleOf(modules, 'src/app/main.js').imports).toEqual([
      { from: 'src/lib/http.js', names: ['get'], kind: 'esm' },
    ]);
  });

  it('uses bundler aliases passed in, for aliases tsconfig does not know', () => {
    const modules = resolveFixture('resolve-alias', { aliases: { '~': 'src' } });
    expect(moduleOf(modules, 'src/app/main.js').imports).toEqual([
      { from: 'src/lib/store.js', names: ['createStore'], kind: 'esm' },
    ]);
  });

  it('leaves an unknown alias unresolved instead of guessing a package', () => {
    const modules = resolveFixture('resolve-alias');
    expect(moduleOf(modules, 'src/app/main.js').imports).toEqual([
      { from: 'unresolved:~/lib/store', names: ['createStore'], kind: 'esm' },
    ]);
  });
});

describe('resolveModules: unresolvable imports', () => {
  it('records them as unresolved:<specifier> without throwing', () => {
    const modules = resolveFixture('resolve-unresolved');
    expect(moduleOf(modules, 'src/main.js').imports).toEqual([
      { from: 'unresolved:./missing.js', names: ['gone'], kind: 'esm' },
      { from: 'unresolved:#internal/helper', names: ['helper'], kind: 'esm' },
    ]);
  });

  it('rejects files it cannot analyze', () => {
    expect(() =>
      resolveModules({ root: join(fixtures, 'resolve-esm'), files: ['README.md'] }),
    ).toThrow('Unsupported file type: README.md');
  });
});

describe('resolveModules: installed packages and edge forms', () => {
  const root = mkdtempSync(join(tmpdir(), 'clario-resolve-'));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('node_modules/left-pad/package.json', '{ "name": "left-pad", "main": "index.js" }');
  write('node_modules/left-pad/index.js', 'module.exports = (s) => s;');
  write('node_modules/@scope/kit/package.json', '{ "name": "@scope/kit", "main": "index.js" }');
  write('node_modules/@scope/kit/deep/index.js', 'export const deep = 1;');
  const typesOnly = (name: string) => {
    write(
      `node_modules/@types/${name}/package.json`,
      `{ "name": "@types/${name}", "version": "1.0.0", "types": "index.d.ts" }`,
    );
    write(`node_modules/@types/${name}/index.d.ts`, 'declare const it: any; export default it;');
  };
  typesOnly('plain');
  typesOnly('scoped__name');
  write('src/lib/index.js', 'export const lib = 1;');
  write('src/types.ts', 'export interface Shape { sides: number }\nexport const unit = "cm";');
  write(
    'src/main.ts',
    [
      "import pad from 'left-pad';",
      "import { deep } from '@scope/kit/deep';",
      "import plain from 'plain';",
      "import scoped from '@scoped/name';",
      "import { lib } from '@lib';",
      "import { nope } from '~/nope';",
      "import { type Shape, unit } from './types.ts';",
      "import { type Shape as OnlyType } from './types.ts';",
      "const { unit: u, ...rest } = require('./types.ts');",
      'export const all = [pad, deep, plain, scoped, lib, nope, unit, u, rest];',
    ].join('\n'),
  );
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const modules = resolveModules({
    root,
    files: ['src/main.ts', 'src/lib/index.js', 'src/types.ts', 'src/main.ts'],
    aliases: { '~': 'src', '@lib': 'src/lib' },
  });

  it('names installed packages by their package name, not the subpath', () => {
    const imports = moduleOf(modules, 'src/main.ts').imports;
    expect(imports).toContainEqual({ from: 'pkg:left-pad', names: ['default'], kind: 'esm' });
    expect(imports).toContainEqual({ from: 'pkg:@scope/kit', names: ['deep'], kind: 'esm' });
  });

  it('names a package by itself when only its types resolve', () => {
    const from = moduleOf(modules, 'src/main.ts').imports.map((item) => item.from);
    expect(from).toContain('pkg:plain');
    expect(from).toContain('pkg:@scoped/name');
  });

  it('matches an alias exactly or as a path prefix, and keeps the specifier when its target is missing', () => {
    const imports = moduleOf(modules, 'src/main.ts').imports;
    expect(imports).toContainEqual({ from: 'src/lib/index.js', names: ['lib'], kind: 'esm' });
    expect(imports).toContainEqual({ from: 'unresolved:~/nope', names: ['nope'], kind: 'esm' });
  });

  it('drops type-only names and imports, and treats a rest pattern as the whole module', () => {
    const imports = moduleOf(modules, 'src/main.ts').imports;
    expect(imports).toContainEqual({ from: 'src/types.ts', names: ['unit'], kind: 'esm' });
    expect(imports).toContainEqual({ from: 'src/types.ts', names: ['*', 'unit'], kind: 'cjs' });
    expect(moduleOf(modules, 'src/types.ts').exports).toEqual(['unit']);
  });

  it('lists a file given twice once', () => {
    expect(modules.map((module) => module.id)).toEqual([
      'src/lib/index.js',
      'src/main.ts',
      'src/types.ts',
    ]);
  });

  it('fails clearly when a listed file does not exist', () => {
    expect(() => resolveModules({ root, files: ['src/gone.js'] })).toThrow(
      'Could not read src/gone.js',
    );
  });
});
