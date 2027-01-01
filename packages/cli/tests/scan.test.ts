import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, copyFixture, writeProject } from './helpers.ts';

const read = (dir: string, file = 'project.cgraph') => readFileSync(join(dir, file), 'utf8');

describe('clario scan', () => {
  it('writes a schema-valid project.cgraph with the actions and features it found', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['scan'], { cwd: dir });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('project.cgraph');
    expect(result.stdout).toContain('2 actions');
    const parsed = parseCgraph(JSON.parse(read(dir)));
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    if (!parsed.ok) return;
    expect(parsed.document.project).toMatchObject({
      name: 'express-auth',
      languages: ['javascript'],
    });
    expect(parsed.document.features.map((f) => f.id)).toEqual(['feat:auth']);
    expect(parsed.document.actions.map((a) => a.id)).toEqual([
      'act:POST /auth/login',
      'act:POST /auth/logout',
    ]);
    expect(parsed.document.stats.actions).toBe(2);
  });

  it('says how much of the code its paths reach, and how many calls it lost', async () => {
    const dir = writeProject({
      'package.json': '{"name":"cover"}',
      'src/app.js':
        'export function run(table, key) {\n  table[key]();\n  return help();\n}\nfunction help() {}\nfunction lost() {}\n',
    });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.stdout).toBe(
      "Wrote project.cgraph: 4 functions, 1 action, 1 feature.\nPaths reach 2 of 3 of your own functions (66%). 1 call couldn't be followed.\n2 of the functions reached are there only through exports nothing was found calling.\n",
    );
  });

  it('says when the depth limit cuts paths short', async () => {
    const dir = writeProject({
      'package.json': '{"name":"deep","bin":"run.js"}',
      'run.js':
        'one();\nfunction one() { two(); }\nfunction two() { three(); }\nfunction three() {}\n',
      'clario.config.json': '{"maxDepth":2}',
    });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.stdout).toContain(
      'Paths stop at the depth limit before 1 function. Raise maxDepth to follow them further.\n',
    );
    expect(result.stdout).not.toContain('only through');
  });

  it('finds Express routes when the types of Express are installed', async () => {
    const dir = writeProject({
      'package.json': '{"name":"typed","dependencies":{"express":"^5.0.0"}}',
      'node_modules/@types/express/package.json':
        '{"name":"@types/express","version":"5.0.0","types":"index.d.ts"}',
      'node_modules/@types/express/index.d.ts': 'export default function express(): any;',
      'src/app.ts':
        "import express from 'express';\nconst app = express();\napp.get('/users', (req, res) => res.end());\n",
    });
    expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
    const { actions, nodes } = JSON.parse(read(dir));
    expect(actions.map((action: { name: string }) => action.name)).toEqual(['GET /users']);
    expect(nodes.map((node: { id: string }) => node.id)).toContain('pkg:express#default');
  });

  it('finds the routes of an app inside a monorepo scanned from its root', async () => {
    const dir = writeProject({
      'package.json': '{"name":"root","private":true,"workspaces":["apps/*"]}',
      'apps/api/package.json': '{"name":"api","dependencies":{"express":"^5.0.0"}}',
      'apps/api/src/app.js':
        "import express from 'express';\nconst app = express();\napp.get('/users', (req, res) => res.end());\n",
    });
    expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
    const { actions } = JSON.parse(read(dir));
    expect(actions.map((action: { name: string }) => action.name)).toEqual(['GET /users']);
  });

  it('scans the folder it is given and writes the file there', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['scan', dir], { cwd: join(dir, 'src') });
    expect(result.code).toBe(0);
    expect(existsSync(join(dir, 'project.cgraph'))).toBe(true);
  });

  it('writes to --out when asked', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['scan', '--out', 'maps/auth.cgraph'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(existsSync(join(dir, 'maps', 'auth.cgraph'))).toBe(true);
    expect(existsSync(join(dir, 'project.cgraph'))).toBe(false);
  });

  it('gives byte-identical output on a second run, even when the clock has moved on', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir, now: new Date('2026-01-01T00:00:00Z') });
    const first = read(dir);
    const second = await clario(['scan'], { cwd: dir, now: new Date('2026-06-01T00:00:00Z') });
    expect(second.code).toBe(0);
    expect(read(dir)).toBe(first);
    expect(second.stdout).toContain('unchanged');
  });

  it('stamps a new time once the code has changed', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir, now: new Date('2026-01-01T00:00:00Z') });
    writeFileSync(join(dir, 'src/lib/extra.js'), 'export function extra() { return 1; }\n');
    await clario(['scan'], { cwd: dir, now: new Date('2026-06-01T00:00:00Z') });
    const doc = JSON.parse(read(dir));
    expect(doc.project.generatedAt).toBe('2026-06-01T00:00:00Z');
    expect(doc.nodes.map((n: { id: string }) => n.id)).toContain('src/lib/extra.js#extra');
  });

  it('takes the time from SOURCE_DATE_EPOCH for reproducible builds', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir, env: { SOURCE_DATE_EPOCH: '1767225600' } });
    expect(JSON.parse(read(dir)).project.generatedAt).toBe('2026-01-01T00:00:00Z');
  });

  it('skips node_modules, build output, tests and what .gitignore lists', async () => {
    const dir = writeProject({
      'package.json': '{"name":"skips"}',
      '.gitignore': 'generated/\n',
      'src/app.js': 'export function app() {}\n',
      'node_modules/dep/index.js': 'export function dep() {}\n',
      'dist/app.js': 'export function built() {}\n',
      'generated/api.js': 'export function api() {}\n',
      'src/app.test.js': 'export function spec() {}\n',
      'tests/helpers.js': 'export function helper() {}\n',
      'test/setup.js': 'export function setup() {}\n',
      'fixtures/demo/index.js': 'export function demo() {}\n',
      'src/__mocks__/db.js': 'export function mockDb() {}\n',
      'src/types.d.ts': 'export declare function typed(): void;\n',
    });
    await clario(['scan'], { cwd: dir });
    const modules = JSON.parse(read(dir)).modules.map((m: { id: string }) => m.id);
    expect(modules).toEqual(['src/app.js']);
  });

  it('applies clario.config.json: include, exclude, feature rules', async () => {
    const dir = copyFixture('express-auth');
    writeFileSync(
      join(dir, 'clario.config.json'),
      JSON.stringify({
        exclude: ['src/repo/**'],
        features: [{ name: 'Sessions', actions: ['POST /auth/*'], icon: 'lock' }],
      }),
    );
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(0);
    const doc = JSON.parse(read(dir));
    expect(
      doc.features.map(
        (f: { id: string; source: string; icon?: string }) => `${f.id} ${f.source} ${f.icon}`,
      ),
    ).toEqual(['feat:sessions config lock']);
    expect(doc.modules.map((m: { id: string }) => m.id)).not.toContain('src/repo/users.js');
  });

  it('reads aliases from the config so imports through them resolve', async () => {
    const dir = writeProject({
      'package.json': '{"name":"aliased","bin":"bin.js"}',
      'clario.config.json': '{"aliases":{"~":"src"}}',
      'bin.js': "import { run } from '~/run.js';\nrun();\n",
      'src/run.js': 'export function run() {}\n',
    });
    await clario(['scan'], { cwd: dir });
    const doc = JSON.parse(read(dir));
    const bin = doc.modules.find((m: { id: string }) => m.id === 'bin.js');
    expect(bin.imports).toEqual([{ from: 'src/run.js', names: ['run'], kind: 'esm' }]);
  });

  it.each([
    ['not json', '{nope', 'clario.config.json is not valid JSON'],
    ['an unknown option', '{"includes":[]}', 'Unknown option "includes" in clario.config.json'],
    [
      'a wrong type',
      '{"maxDepth":"deep"}',
      '"maxDepth" in clario.config.json must be a positive whole number',
    ],
    [
      'a bad feature',
      '{"features":[{"actions":["x"]}]}',
      '"features[0].name" in clario.config.json must be a non-empty string',
    ],
    [
      'an unknown feature icon',
      '{"features":[{"name":"Auth","icon":"rocket"}]}',
      '"features[0].icon" in clario.config.json must be one of: lock, user, database, api, clock, flow, chart, card, mail, file, search, terminal, settings, window, folder',
    ],
    [
      'a bad pattern list',
      '{"exclude":"src"}',
      '"exclude" in clario.config.json must be a list of strings',
    ],
    [
      'a bad alias',
      '{"aliases":{"~":1}}',
      '"aliases.~" in clario.config.json must be a folder path',
    ],
    [
      'a bad noise option',
      '{"noise":{"minShare":"half"}}',
      '"noise.minShare" in clario.config.json must be a number',
    ],
  ])('rejects a config with %s', async (_label, content, message) => {
    const dir = copyFixture('express-auth');
    writeFileSync(join(dir, 'clario.config.json'), content);
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(message);
    expect(existsSync(join(dir, 'project.cgraph'))).toBe(false);
  });

  it('says so when the folder does not exist', async () => {
    const dir = writeProject({});
    const result = await clario(['scan', 'nope'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Can't find the folder");
  });

  it('says so when there is nothing to scan', async () => {
    const dir = writeProject({ 'README.md': '# hi' });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('No JavaScript or TypeScript files');
  });

  it('refuses to scan over a folder named like the output', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['scan', '--out', 'src'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Can't write");
  });

  it('never runs the code it reads', async () => {
    const dir = writeProject({
      'package.json': '{"name":"hostile","bin":"bin.js"}',
      'bin.js': "require('fs').writeFileSync('pwned.txt', 'x');\nexport function f() {}\n",
    });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(existsSync(join(dir, 'pwned.txt'))).toBe(false);
  });

  it('names the project after its folder when package.json has no name', async () => {
    const dir = writeProject({ 'a.js': 'export function a() {}\n' });
    await clario(['scan'], { cwd: dir });
    expect(JSON.parse(read(dir)).project.name).toBe(dir.split(/[\\/]/).at(-1));
  });

  it('survives an unreadable package.json', async () => {
    const dir = writeProject({ 'package.json': '{broken', 'a.js': 'export function a() {}\n' });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(0);
  });

  it('leaves out agent worktrees, which are copies of the project itself', async () => {
    const dir = writeProject({
      'src/a.js': 'export function a() {}\n',
      '.claude/worktrees/copy/src/a.js': 'export function a() {}\n',
    });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(0);
    const modules: { id: string }[] = JSON.parse(read(dir)).modules;
    expect(modules.map((m) => m.id)).toEqual(['src/a.js']);
  });
});

describe('clario scan: which folders are skipped', () => {
  const modulesOf = async (files: Record<string, string>) => {
    const dir = writeProject({ 'package.json': '{"name":"p"}', ...files });
    const result = await clario(['scan'], { cwd: dir });
    const modules = JSON.parse(read(dir)).modules.map((m: { id: string }) => m.id);
    return { modules, result };
  };
  const fn = (name: string) => `export function ${name}() {}\n`;

  it('keeps source folders named build, out or test below the package root', async () => {
    const { modules } = await modulesOf({
      'src/app.js': fn('app'),
      'src/build/compile.js': fn('compile'),
      'src/out/writer.js': fn('writer'),
      'src/test/helpers.js': fn('helpers'),
      'lib/tests/runner.js': fn('runner'),
    });
    expect(modules).toEqual([
      'lib/tests/runner.js',
      'src/app.js',
      'src/build/compile.js',
      'src/out/writer.js',
      'src/test/helpers.js',
    ]);
  });

  it('skips build output and tests next to a package.json, in any workspace package', async () => {
    const { modules } = await modulesOf({
      'src/app.js': fn('app'),
      'dist/app.js': fn('built'),
      'test/setup.js': fn('setup'),
      'packages/x/package.json': '{"name":"x"}',
      'packages/x/src/real.js': fn('real'),
      'packages/x/dist/real.js': fn('builtReal'),
      'packages/x/tests/real.js': fn('specReal'),
    });
    expect(modules).toEqual(['packages/x/src/real.js', 'src/app.js']);
  });

  it('follows a .gitignore in a subfolder', async () => {
    const { modules } = await modulesOf({
      'packages/x/package.json': '{"name":"x"}',
      'packages/x/.gitignore': 'gen/\n*.tmp.js\n',
      'packages/x/real.js': fn('real'),
      'packages/x/gen/generated.js': fn('generated'),
      'packages/x/sub/a.tmp.js': fn('tmp'),
      'packages/y/gen/kept.js': fn('kept'),
    });
    expect(modules).toEqual(['packages/x/real.js', 'packages/y/gen/kept.js']);
  });

  it('says which folders it left out, and why', async () => {
    const { result } = await modulesOf({
      '.gitignore': 'generated/\n',
      'src/app.js': fn('app'),
      'generated/api.js': fn('api'),
      'test/setup.js': fn('setup'),
      'packages/x/package.json': '{"name":"x"}',
      'packages/x/src/real.js': fn('real'),
      'packages/x/dist/real.js': fn('builtReal'),
      'node_modules/dep/index.js': fn('dep'),
    });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(
      [
        'Skipped generated/: matched an ignore rule.',
        'Skipped packages/x/dist/: build output.',
        'Skipped test/: tests and fixtures.',
        '',
      ].join('\n'),
    );
  });
});

describe('clario scan: the $schema field', () => {
  it('does not point at a schema URL that nobody serves', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir });
    const doc = JSON.parse(read(dir));
    expect(doc).not.toHaveProperty('$schema');
    expect(Object.keys(doc).slice(0, 2)).toEqual(['format', 'formatVersion']);
  });

  it('removes the field from a map an older clario wrote, then leaves the file alone', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir });
    const old = {
      $schema: 'https://unpkg.com/@clario/schema/dist/cgraph.schema.json',
      ...JSON.parse(read(dir)),
    };
    writeFileSync(join(dir, 'project.cgraph'), `${JSON.stringify(old, null, 2)}\n`);

    const rescan = await clario(['scan'], { cwd: dir });
    expect(rescan.stdout).not.toContain('unchanged');
    expect(JSON.parse(read(dir))).not.toHaveProperty('$schema');

    const again = read(dir);
    expect((await clario(['scan'], { cwd: dir })).stdout).toContain('unchanged');
    expect(read(dir)).toBe(again);
  });
});

describe('clario scan: a file with a syntax error', () => {
  const broken = () =>
    writeProject({
      'package.json': '{"name":"syn"}',
      'src/a.js': 'function broken( { return ;\nexport function after() { good(); }\n',
      'src/b.js': 'export function fine() {}\n',
    });

  it('names the file and the first error on stderr', async () => {
    const dir = broken();
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(
      "Warning: src/a.js has a syntax error at line 1: ':' expected. Functions near it may be missing from the map.\n",
    );
  });

  it('keeps the rest of the scan', async () => {
    const dir = broken();
    await clario(['scan'], { cwd: dir });
    const ids = JSON.parse(read(dir)).nodes.map((n: { id: string }) => n.id);
    expect(ids).toContain('src/b.js#fine');
    expect(ids).toContain('src/a.js#broken');
  });

  it('says nothing about a file that parses', async () => {
    const dir = writeProject({
      'package.json': '{"name":"ok"}',
      'src/a.js': 'export function a() {}\n',
    });
    expect((await clario(['scan'], { cwd: dir })).stderr).toBe('');
  });
});
