import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
  const text = readFileSync(join(dir, file), 'utf8');
  expect(text).toContain(from);
  writeFileSync(join(dir, file), text.replace(from, to));
};
const impact = async (dir: string) => {
  const { stdout } = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
  const { actions, removed = [], setup, changed } = JSON.parse(stdout);
  return { actions, removed, setup, changed };
};
const text = async (dir: string, ...args: string[]) =>
  (await clario(['impact', '--base', 'HEAD', ...args], { cwd: dir })).stdout;

const fn = (name: string) => `export function ${name}(req, res, next) {\n  next();\n}\n`;
const shop = {
  'package.json': '{"name":"shop","type":"module","dependencies":{"express":"^5.0.0"}}',
  'src/app.js': `import express from 'express';
import { auth } from './auth.js';
import { users } from './users.js';
const app = express();
app.use('/users', auth);
app.use('/users', users);
app.get('/open', (req, res) => {
  res.end();
});
app.get('/health', (req, res) => res.end());
app.listen(1);
`,
  'src/auth.js': fn('auth'),
  'src/log.js': fn('log'),
  'src/users.js': `import { Router } from 'express';
import { list, show } from './handlers.js';
export const users = Router();
users.get('/', list);
users.get('/:id', show);
`,
  'src/handlers.js': fn('list') + fn('show'),
};
const USERS = ['act:GET /users', 'act:GET /users/:id'];

describe('clario impact compares the paths with those at the base', () => {
  it('lists the routes behind a middleware that was taken out, in another file too', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.use('/users', auth);\n", '');
    expect(await impact(dir)).toMatchObject({ actions: USERS, removed: [], setup: undefined });
  });

  it('lists the routes behind one that was added, and no others', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.get('/health'", "app.use('/health', auth);\napp.get('/health'");
    expect(await impact(dir)).toMatchObject({ actions: ['act:GET /health'], removed: [] });
  });

  it('names a route that was removed, and not its neighbours', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.get('/open', (req, res) => {\n  res.end();\n});\n", '');
    expect(await impact(dir)).toMatchObject({ actions: [], removed: ['act:GET /open'] });
    expect(await text(dir)).toContain('Actions: none found\nRemoved: GET /open\n');
    expect(await text(dir, '--markdown')).toContain('**Removed**\n- `GET /open`');
  });

  it('gives the new name of a path, and the old one as removed', async () => {
    const dir = commit(shop);
    edit(dir, 'src/users.js', "'/:id'", "'/by/:id'");
    expect(await impact(dir)).toMatchObject({
      actions: ['act:GET /users/by/:id'],
      removed: ['act:GET /users/:id'],
    });
  });

  it('lists a route whose handler was swapped', async () => {
    const dir = commit(shop);
    edit(dir, 'src/users.js', "users.get('/', list)", "users.get('/', show)");
    expect((await impact(dir)).actions).toEqual(['act:GET /users']);
  });

  it('lists what ran a deleted file', async () => {
    const dir = commit(shop);
    rmSync(join(dir, 'src/auth.js'));
    const found = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(found.stderr).toBe('');
    expect(found.stdout).toBe(
      '1 file changed, touching 1 function.\nActions: GET /users, GET /users/:id\nFeatures: Users\nsrc/auth.js is gone, but src/app.js still imports it.\n',
    );
  });

  it('names a route whose handler is gone from a file that stays', async () => {
    const dir = commit(shop);
    edit(dir, 'src/handlers.js', fn('show'), '');
    expect(await impact(dir)).toMatchObject({ actions: [], removed: ['act:GET /users/:id'] });
  });

  it('lists what ran a helper that is gone from a file that stays', async () => {
    const dir = commit({
      ...shop,
      'src/handlers.js': `${fn('list').replace('next()', 'format()')}${fn('show')}function format() {\n  return 1;\n}\n`,
    });
    edit(dir, 'src/handlers.js', 'function format() {\n  return 1;\n}\n', '');
    expect(await impact(dir)).toMatchObject({ actions: ['act:GET /users'], removed: [] });
  });

  it('sees a file that moved as no route removed', async () => {
    const dir = commit(shop);
    rmSync(join(dir, 'src/handlers.js'));
    mkdirSync(dirname(join(dir, 'src/api/handlers.js')));
    writeFileSync(join(dir, 'src/api/handlers.js'), shop['src/handlers.js']);
    edit(dir, 'src/users.js', './handlers.js', './api/handlers.js');
    expect(await impact(dir)).toMatchObject({ actions: USERS, removed: [] });
  });

  it('still says what to check when a package’s middleware changed', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', 'import { auth }', "import cors from 'cors';\nimport { auth }");
    edit(dir, 'src/app.js', "app.get('/open'", "app.use(cors());\napp.get('/open'");
    const { setup } = await impact(dir);
    expect(setup).toEqual([{ file: 'src/app.js', actions: ['act:GET /health', 'act:GET /open'] }]);
    edit(dir, 'src/app.js', "app.use('/users', auth);\n", '');
    const both = await impact(dir);
    expect(both.actions).toEqual(USERS);
    expect(both.setup).toHaveLength(1);
  });

  it('does not call an export removed that found a caller', async () => {
    const dir = commit({
      'package.json': '{"name":"lib"}',
      'src/a.js': 'export function one() {\n  return 1;\n}\n',
      'src/b.js': 'export function two() {\n  return 2;\n}\n',
    });
    writeFileSync(
      join(dir, 'src/b.js'),
      "import { one } from './a.js';\nexport function two() {\n  return one();\n}\n",
    );
    expect(await impact(dir)).toMatchObject({ actions: ['act:two'], removed: [] });
  });

  it('finds a route registered inside a function, and a component that left a page', async () => {
    const dir = commit({
      'package.json': '{"name":"web"}',
      'src/routes.js':
        "import express from 'express';\nexport function make() {\n  const app = express();\n  app.get('/a', () => 1);\n  app.get('/b', () => 2);\n  return app;\n}\nmake();\n",
    });
    edit(dir, 'src/routes.js', "  app.get('/b', () => 2);\n", '');
    expect((await impact(dir)).removed).toEqual(['act:GET /b']);
  });

  it('lists the pages a new layout goes around', async () => {
    const page = 'export default function Page() {\n  return <b />;\n}\n';
    const dir = commit({
      'package.json': '{"name":"web","dependencies":{"next":"16"}}',
      'lib/link.tsx': "import 'next/link';\n",
      'app/a/page.tsx': page,
      'app/b/page.tsx': page,
    });
    writeFileSync(
      join(dir, 'app/a/layout.tsx'),
      'export default function Shell({ children }) {\n  return <i>{children}</i>;\n}\n',
    );
    expect((await impact(dir)).actions).toEqual(['act:/a', 'act:Shell · layout']);
  });

  it('reads the text of the base as it was, in any script', async () => {
    const dir = commit(shop);
    edit(dir, 'src/app.js', "app.get('/open'", "app.get('/مفتوح'");
    edit(dir, 'src/log.js', 'next();', "next('سجل');");
    git(dir, 'commit', '-q', '-am', 'arabic');
    edit(dir, 'src/app.js', "app.get('/مفتوح'", "app.get('/open'");
    edit(dir, 'src/log.js', "next('سجل');", 'next();');
    expect(await impact(dir)).toMatchObject({
      actions: expect.arrayContaining(['act:GET /open']),
      removed: ['act:GET /مفتوح'],
    });
  });

  it('names a command that was taken out of the program', async () => {
    const dir = commit({
      'package.json': '{"name":"tool"}',
      'src/cli.js':
        "import { program } from 'commander';\nimport { add, drop } from './do.js';\nprogram.command('add').action(add);\nprogram.command('drop').action(drop);\nprogram.parse();\n",
      'src/do.js': 'export function add() {}\nexport function drop() {}\n',
    });
    edit(dir, 'src/cli.js', "program.command('drop').action(drop);\n", '');
    expect((await impact(dir)).removed).toEqual(['act:drop']);
  });

  it('does not call a file removed that is imported now', async () => {
    const dir = commit({
      'package.json': '{"name":"jobs"}',
      'src/job.js': 'function work() {\n  return 1;\n}\nwork();\n',
      'src/main.js': 'function main() {\n  return 1;\n}\nmain();\n',
    });
    edit(dir, 'src/main.js', 'function main()', "import './job.js';\nfunction main()");
    expect((await impact(dir)).removed).toEqual([]);
  });
});

describe('clario scan', () => {
  it('says how many imports lead to no file, leaving styles and pictures out', async () => {
    const dir = writeProject({
      'package.json': '{"name":"gaps"}',
      'src/a.js':
        "import './gone.js';\nimport './also-gone.js';\nimport './a.css';\nexport function a() {}\n",
    });
    const { stdout } = await clario(['scan'], { cwd: dir });
    expect(stdout).toContain(
      '2 imports lead to no file in the scan, like ./also-gone.js in src/a.js. Calls through them are missing.\n',
    );
  });
});
