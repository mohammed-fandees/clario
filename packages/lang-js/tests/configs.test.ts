import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** Which project function each call leads to, as `from -> to`, and what each file imports. */
const analyze = (files: Record<string, string>, aliases: Record<string, string> = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-configs-'));
  folders.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const sources = Object.keys(files).filter((file) => /\.[jt]sx?$/.test(file));
  const { edges, modules } = analyzeProject({ root, files: sources, aliases });
  return {
    calls: edges.filter((edge) => edge.kind === 'call').map((edge) => `${edge.from} -> ${edge.to}`),
    imports: modules.flatMap((module) => module.imports.map((item) => `${module.id} ${item.from}`)),
  };
};
const paths = (map: Record<string, string[]>, more: object = {}) =>
  JSON.stringify({ compilerOptions: { paths: map }, ...more });
const app = "import { help } from '@/help';\nexport function run() { help(); }\n";
const help = 'export function help() {}\n';

describe('aliases declared inside a monorepo', () => {
  it('are read from the config nearest to each file, so two apps can share a name', () => {
    const { calls, imports } = analyze({
      'package.json': '{}',
      'apps/a/tsconfig.json': paths({ '@/*': ['./src/*'] }),
      'apps/a/src/app.ts': app,
      'apps/a/src/help.ts': help,
      'apps/b/jsconfig.json': paths({ '@/*': ['./lib/*'] }),
      'apps/b/lib/app.js': app,
      'apps/b/lib/help.js': help,
    });
    expect(calls).toEqual([
      'apps/a/src/app.ts#run -> apps/a/src/help.ts#help',
      'apps/b/lib/app.js#run -> apps/b/lib/help.js#help',
    ]);
    expect(imports).toEqual([
      'apps/a/src/app.ts apps/a/src/help.ts',
      'apps/b/lib/app.js apps/b/lib/help.js',
    ]);
  });

  it('are found in a config it refers to, and in one it extends', () => {
    const { calls } = analyze({
      'apps/a/tsconfig.json':
        '{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }',
      'apps/a/tsconfig.node.json': '{ "compilerOptions": {} }',
      'apps/a/tsconfig.app.json': paths({ '@/*': ['./src/*'] }),
      'apps/a/src/app.ts': app,
      'apps/a/src/help.ts': help,
      'apps/b/config/base.json': paths({ '@/*': ['../src/*'] }),
      'apps/b/tsconfig.json': '{ "extends": "./config/base.json" }',
      'apps/b/src/app.ts': app,
      'apps/b/src/help.ts': help,
    });
    expect(calls).toEqual([
      'apps/a/src/app.ts#run -> apps/a/src/help.ts#help',
      'apps/b/src/app.ts#run -> apps/b/src/help.ts#help',
    ]);
  });

  it('are found through the root config too, when it only refers to others', () => {
    const { calls } = analyze({
      'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
      'tsconfig.app.json': paths({ '@/*': ['./src/*'] }),
      'src/app.ts': app,
      'src/help.ts': help,
    });
    expect(calls).toEqual(['src/app.ts#run -> src/help.ts#help']);
  });

  it('fall back to those of a folder above when the nearest config has none', () => {
    const { calls } = analyze({
      'tsconfig.json': paths({ '@/*': ['./shared/*'] }),
      'shared/help.ts': help,
      'apps/a/tsconfig.json': '{ "compilerOptions": { "strict": true } }',
      'apps/a/app.ts': app,
    });
    expect(calls).toEqual(['apps/a/app.ts#run -> shared/help.ts#help']);
  });

  it('do no harm when a config is broken or refers to itself', () => {
    const { calls, imports } = analyze({
      'a/tsconfig.json':
        '{ "references": [{ "path": "./tsconfig.json" }, { "path": "./gone.json" }] }',
      'a/app.ts': "import { help } from './help';\nexport function run() { help(); }\n",
      'a/help.ts': help,
      'b/tsconfig.json': '{ not json',
      'b/app.ts': app,
    });
    expect(calls).toContain('a/app.ts#run -> a/help.ts#help');
    expect(imports).toContain('b/app.ts unresolved:@/help');
  });
});

describe('aliases from the Clario config', () => {
  it('link calls, not only imports', () => {
    const files = {
      'src/app.js': "import { help } from '~/help';\nexport function run() { help(); }\n",
      'src/help.js': help,
    };
    expect(analyze(files, { '~': 'src' }).calls).toEqual(['src/app.js#run -> src/help.js#help']);
  });
});

describe('a config that extends one a tool writes', () => {
  const scan = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'clario-configs-'));
    folders.push(root);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const warnings: string[] = [];
    const { modules } = analyzeProject({
      root,
      files: Object.keys(files).filter((file) => file.endsWith('.ts')),
      onWarning: (file, message) => warnings.push(`${file} ${message}`),
    });
    return {
      imports: modules.flatMap((module) => module.imports.map((item) => item.from)),
      warnings,
    };
  };
  const generated = '{ "extends": "./.wxt/tsconfig.json", "compilerOptions": { "strict": true } }';

  it('has its aliases worked out from the files they lead to, and says so', () => {
    const { imports, warnings } = scan({
      'tsconfig.json': generated,
      'src/app.ts':
        "import '@/lib/a';\nimport '~/lib/b';\nimport '@@/shared/c';\nimport '@/gone';\n",
      'src/lib/a.ts': 'export {};\n',
      'src/lib/b.ts': 'export {};\n',
      'shared/c.ts': 'export {};\n',
    });
    expect(imports).toEqual(['src/lib/a.ts', 'src/lib/b.ts', 'shared/c.ts', 'unresolved:@/gone']);
    expect(warnings).toEqual([
      'tsconfig.json extends ./.wxt/tsconfig.json, which is not there. Going by the files, @ is src, @@ is the folder itself, ~ is src. Create it, often by installing or building, for the real aliases.',
    ]);
  });

  it('works for a named alias, in the app that has it', () => {
    const { imports } = scan({
      'web/tsconfig.json': '{ "extends": ["./.svelte-kit/tsconfig.json"] }',
      'web/src/app.ts': "import '$lib/a';\n",
      'web/src/lib/a.ts': 'export {};\n',
      'other/b.ts': "import '$lib/a';\n",
    });
    expect(imports).toEqual(['unresolved:$lib/a', 'web/src/lib/a.ts']);
  });

  it('keeps the aliases it has, and only warns when none can be told', () => {
    const own = scan({
      'tsconfig.json':
        '{ "extends": "./gone.json", "compilerOptions": { "paths": { "@/*": ["./lib/*"] } } }',
      'src/app.ts': "import '@/a';\n",
      'src/a.ts': 'export {};\n',
      'lib/a.ts': 'export {};\n',
    });
    expect(own.imports).toEqual(['lib/a.ts']);
    expect(own.warnings).toEqual([]);
    const none = scan({ 'tsconfig.json': generated, 'src/app.ts': "import '@/nowhere';\n" });
    expect(none.warnings).toEqual([
      'tsconfig.json extends ./.wxt/tsconfig.json, which is not there. Imports through its aliases lead nowhere until it is. Create it, often by installing or building, for the real aliases.',
    ]);
    const plain = scan({
      'tsconfig.json': generated,
      'src/app.ts': "import './b';\n",
      'src/b.ts': '',
    });
    expect(plain.warnings).toEqual([]);
  });
});
