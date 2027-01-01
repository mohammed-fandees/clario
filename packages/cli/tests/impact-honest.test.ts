import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, git, writeProject } from './helpers.ts';

const commit = (files: Record<string, string>) => {
  const dir = writeProject(files);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};

const edit = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  const text = readFileSync(path, 'utf8');
  expect(text).toContain(from);
  writeFileSync(path, text.replace(from, to));
};

const impact = async (dir: string, ...args: string[]) =>
  (await clario(['impact', '--base', 'HEAD', ...args], { cwd: dir })).stdout;

const manifest = '{"name":"shop","type":"module","dependencies":{"express":"^5.0.0"}}';
const shop = {
  'package.json': manifest,
  'src/app.js': [
    "import express from 'express';",
    "import { auth } from './auth.js';",
    "import { list } from './list.js';",
    'const app = express();',
    "console.log('start');",
    "app.use('/admin', auth);",
    "console.log('ready');",
    "app.get('/admin/users', list);",
    "app.get('/open', (req, res) => {",
    '  res.end();',
    '});',
    'app.listen(1);',
    '',
  ].join('\n'),
  'src/auth.js': 'export function auth(req, res, next) {\n  next();\n}\n',
  'src/list.js': 'export function list(req, res) {\n  res.end();\n}\n',
};

const SETUP =
  'What src/app.js sets up changed. Clario does not trace a route or middleware added or removed there to the actions it affects, so check GET /admin/users, GET /open.';

describe('clario impact: what a file sets up', () => {
  it.each([
    ['a middleware removed', "app.use('/admin', auth);\n", ''],
    ['a middleware added', "app.get('/open'", "app.use('/open', auth);\napp.get('/open'"],
    ['a handler swapped', "app.get('/admin/users', list);", "app.get('/admin/users', auth);"],
    ['a path renamed', "app.get('/open'", "app.get('/public'"],
  ])('says what to check for %s', async (_what, from, to) => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', from, to);
    const text = await impact(dir);
    expect(text).toContain(SETUP.replace('/open', to.includes('/public') ? '/public' : '/open'));
    expect(text).not.toContain('No known path runs the top-level code');
  });

  it('names only the actions that are left when a route is removed', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.get('/open', (req, res) => {\n  res.end();\n});\n", '');
    expect(await impact(dir)).toContain('so check GET /admin/users.\n');
  });

  it('stays quiet for an edit inside a handler, an import, or the layout of the code', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', '  res.end();', "  res.end('hi');");
    edit(dir, 'src/app.js', 'import { list }', "import fs from 'node:fs';\nimport { list }");
    edit(dir, 'src/app.js', "app.use('/admin', auth);", "app.use(\n  '/admin',\n  auth,\n);");
    expect(await impact(dir)).not.toContain('sets up changed');
  });

  it('says what to check when the file only mounts what others define', async () => {
    const dir = commit({
      'package.json': manifest,
      'src/app.js':
        "import express from 'express';\nimport { auth } from './auth.js';\nimport { users } from './users.js';\nconst app = express();\napp.use(auth);\napp.use('/users', users);\n",
      'src/auth.js': shop['src/auth.js'],
      'src/users.js':
        "import { Router } from 'express';\nexport const users = Router();\nusers.get('/', (req, res) => res.end());\n",
    });
    edit(dir, 'src/app.js', 'app.use(auth);\n', '');
    expect(await impact(dir)).toContain(
      'What src/app.js sets up changed. Clario does not trace a route or middleware added or removed there to the actions it affects, so check what depends on it.',
    );
  });

  it('sees a route leave a chain that is kept in a variable', async () => {
    const dir = commit({
      'package.json': '{"name":"api","type":"module","dependencies":{"hono":"^4.0.0"}}',
      'src/app.ts':
        "import { Hono } from 'hono';\nexport const app = new Hono()\n  .get('/a', (c) => c.text('a'))\n  .get('/b', (c) => c.text('b'));\n",
    });
    edit(dir, 'src/app.ts', "\n  .get('/b', (c) => c.text('b'))", '');
    expect(await impact(dir)).toContain('so check GET /a.');
  });

  it('is in the JSON and the comment', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.use('/admin', auth);\n", '');
    expect(JSON.parse(await impact(dir, '--json')).setup).toEqual([
      { file: 'src/app.js', actions: ['act:GET /admin/users', 'act:GET /open'] },
    ]);
    expect(await impact(dir, '--markdown')).toContain(
      'What `src/app.js` sets up changed. Clario does not trace a route or middleware added or removed there to the actions it affects, so check `GET /admin/users`, `GET /open`.',
    );
  });
});

describe('clario impact: deleted files', () => {
  it('never says nothing is affected, and names the files that still import one', async () => {
    const dir = commit(shop);
    rmSync(join(dir, 'src/auth.js'));
    const text = await impact(dir);
    expect(text).toBe(
      'No functions changed in the files that are left. src/auth.js is gone, but src/app.js still imports it.\n',
    );
    expect(await impact(dir, '--markdown')).toContain(
      'No functions changed in the files that are left. `src/auth.js` is gone, but `src/app.js` still imports it.',
    );
    expect(JSON.parse(await impact(dir, '--json')).stillImported).toEqual([
      { file: 'src/auth.js', by: ['src/app.js'] },
    ]);
  });

  it('finds an import written with an alias, an index file or no extension', async () => {
    const dir = commit({
      'package.json': '{"name":"web"}',
      'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
      'src/a.ts': "import { one } from '@/lib/one';\nexport const a = () => one();\n",
      'src/b.ts': "import { two } from './two';\nexport const b = () => two();\n",
      'src/lib/one.ts': 'export const one = () => 1;\n',
      'src/two/index.ts': 'export const two = () => 2;\n',
    });
    rmSync(join(dir, 'src/lib/one.ts'));
    rmSync(join(dir, 'src/two/index.ts'));
    expect(JSON.parse(await impact(dir, '--json')).stillImported).toEqual([
      { file: 'src/lib/one.ts', by: ['src/a.ts'] },
      { file: 'src/two/index.ts', by: ['src/b.ts'] },
    ]);
  });

  it('asks to check when no import is left', async () => {
    const dir = commit({ ...shop, 'src/job.js': 'export function job() {}\n' });
    rmSync(join(dir, 'src/job.js'));
    expect(await impact(dir)).toBe(
      'No functions changed in the files that are left. Check what used the deleted code.\n',
    );
  });
});

describe('clario impact: functions no call was found to', () => {
  const engine = {
    'package.json': '{"name":"voice"}',
    'src/main.js':
      "import * as engine from './engine.js';\nexport function start(name) {\n  engine[name]();\n}\n",
    'src/engine.js': 'export function retry() {\n  return 1;\n}\n',
  };

  it('does not pass such a function for the whole answer', async () => {
    const dir = commit(engine);
    edit(dir, 'src/engine.js', 'return 1', 'return 2');
    const line =
      'No call to retry was found, so it counts as an action itself. Clario can miss a call, so check who uses it.\n';
    expect(await impact(dir)).toBe(
      `1 file changed, touching 1 function.\nActions: retry\nFeatures: Engine\n${line}`,
    );
    expect(await impact(dir, '--markdown')).toContain(line.replace('retry', '`retry`'));
    expect(JSON.parse(await impact(dir, '--json')).uncalled).toEqual(['act:retry']);
  });

  it('says it once for several, and not for a route', async () => {
    const dir = commit({
      ...shop,
      'src/engine.js':
        'export function a() {\n  return 1;\n}\nexport function b() {\n  return 1;\n}\n',
    });
    edit(dir, 'src/list.js', 'res.end()', 'res.end(1)');
    expect(await impact(dir)).not.toContain('No call');
    edit(dir, 'src/engine.js', 'return 1', 'return 2');
    edit(dir, 'src/engine.js', 'return 1', 'return 2');
    expect(await impact(dir)).toContain(
      'No calls to a, b were found, so they count as actions themselves. Clario can miss a call, so check who uses them.\n',
    );
  });
});

describe('clario context: an export no call was found to', () => {
  it('says so, and stays quiet for a route', async () => {
    const dir = writeProject({
      ...shop,
      'src/job.js': 'export function job() {\n  return 1;\n}\n',
    });
    await clario(['scan'], { cwd: dir });
    const line = 'No call to it was found. Clario can miss a call, so check who uses it.';
    expect((await clario(['context', 'act:job'], { cwd: dir })).stdout).toContain(line);
    expect((await clario(['context', 'GET /open'], { cwd: dir })).stdout).not.toContain(line);
  });
});
