import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

/** Each action of one plugin, with the functions of the project on its path. */
async function actionsOf(
  detector: string,
  files: Record<string, string>,
): Promise<Record<string, string[]>> {
  const dir = writeProject({ 'package.json': '{"name":"app"}', ...files });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')) as CgraphDocument;
  const own = new Set(doc.nodes.filter((node) => node.span).map((node) => node.id));
  return Object.fromEntries(
    doc.actions
      .filter((action) => action.trigger.detector === detector)
      .map((action) => [
        action.name,
        action.nodes.filter((id) => own.has(id)).map((id) => id.slice(id.indexOf('#') + 1)),
      ]),
  );
}

const FNS = 'export function list() {}\nexport function save() {}\nexport function auth() {}\n';

describe('Express', () => {
  const routes = (body: string) =>
    actionsOf('express', {
      'src/fns.js': FNS,
      'src/app.js': `import express from 'express';\nimport { auth, list, save } from './fns.js';\nconst app = express();\n${body}\napp.listen(1);\n`,
    });

  it('made and used in place: require("express").Router()', async () => {
    expect(
      await actionsOf('express', {
        'app.js':
          "const app = require('express')();\napp.use('/users', require('./users'));\napp.listen(1);\n",
        'users.js':
          "const router = require('express').Router();\nrouter.get('/', function list() {});\nmodule.exports = router;\n",
      }),
    ).toEqual({ 'GET /users': ["router.get('/')$0"] });
  });

  it('middleware spread out of a list', async () => {
    expect(await routes("const guards = [auth, save];\napp.get('/a', ...guards, list);")).toEqual({
      'GET /a': ['auth', 'list', 'save'],
    });
  });

  it.each([
    ['for…of over rows', 'for (const [m, p, h] of ROWS) app[m](p, h);', 'rows'],
    ['for…of over objects', 'for (const { m, p, h } of ROWS) app[m](p, h);', 'objects'],
    ['for…of, by property', 'for (const r of ROWS) app[r.m](r.p, r.h);', 'objects'],
    ['forEach, by property', 'ROWS.forEach((r) => app[r.m](r.p, r.h));', 'objects'],
    ['a fixed method', 'for (const r of ROWS) app.get(r.p, r.h);', 'gets'],
  ])('registered in a loop: %s', async (_name, loop, kind) => {
    const rows =
      kind === 'rows'
        ? "[['get', '/a', list], ['post', '/b', save]]"
        : "[{ m: 'get', p: '/a', h: list }, { m: 'post', p: '/b', h: save }]";
    expect(await routes(`const ROWS = ${rows};\n${loop}`)).toEqual({
      'GET /a': ['list'],
      [kind === 'gets' ? 'GET /b' : 'POST /b']: ['save'],
    });
  });
});

describe('Hono', () => {
  const routes = (imports: string, body: string) =>
    actionsOf('hono', {
      'src/fns.js': FNS,
      'src/app.js': `${imports}\nimport { auth, list, save } from './fns.js';\n${body}\nexport default app;\n`,
    });

  it('handlers from createHandlers', async () => {
    expect(
      await routes(
        "import { Hono } from 'hono';\nimport { createFactory } from 'hono/factory';",
        "const handlers = createFactory().createHandlers(auth, list);\nconst app = new Hono();\napp.get('/a', ...handlers);",
      ),
    ).toEqual({ 'GET /a': ['auth', 'list'] });
  });

  it('routes described with createRoute, and their middleware', async () => {
    expect(
      await routes(
        "import { OpenAPIHono, createRoute } from '@hono/zod-openapi';",
        `const show = createRoute({ method: 'get', path: '/pets/{id}', responses: {} });
const add = createRoute({ method: 'post', path: '/pets', middleware: [auth], responses: {} });
const app = new OpenAPIHono().openapi(show, list);
app.openapi(add, save);`,
      ),
    ).toEqual({ 'GET /pets/:id': ['list'], 'POST /pets': ['auth', 'save'] });
  });
});

describe('Next.js', () => {
  const page = (files: Record<string, string>) =>
    actionsOf('next', { 'src/fns.js': FNS, 'lib/nav.tsx': "import 'next/link';\n", ...files });

  it('route methods that another file defines, under their name or a new one', async () => {
    expect(
      await page({
        'app/api/a/route.ts': "export { GET, save as POST } from '../../../lib/handlers';\n",
        'app/api/b/route.ts':
          "import { save } from '../../../lib/handlers';\nexport { save as PUT, save as PATCH };\n",
        'app/api/c/route.ts':
          "import { handlers } from '../../../lib/handlers';\nexport const { GET } = handlers;\n",
        'lib/handlers.ts':
          'export async function GET() {}\nexport async function save() {}\nexport const handlers = { GET: async () => {} };\n',
      }),
    ).toEqual({
      'GET /api/a': ['GET'],
      'POST /api/a': ['save'],
      'PUT /api/b': ['save'],
      'PATCH /api/b': ['save'],
      'GET /api/c': ['handlers.GET'],
    });
  });

  it.each([
    ['the default export', "dynamic(() => import('../lib/map'))"],
    ['a named one', "dynamic(() => import('../lib/map').then((m) => m.Map), { ssr: false })"],
  ])('a component loaded with next/dynamic: %s', async (_name, load) => {
    const found = await page({
      'app/page.tsx': `import dynamic from 'next/dynamic';\nconst Map = ${load};\nexport default function Home() { return <Map />; }\n`,
      'lib/map.tsx': 'export function Map() { return <b />; }\nexport default Map;\n',
    });
    expect(found).toEqual({ '/': ['Home', 'Map'] });
  });
});

describe('React Router', () => {
  it('a route that loads its file, by the names React Router reads from it', async () => {
    expect(
      await actionsOf('react-router', {
        'src/routes.tsx': `import { createBrowserRouter } from 'react-router';
import { Layout } from './layout';
export const router = createBrowserRouter([
  { path: '/', element: <Layout />, children: [{ path: 'a', lazy: () => import('./a') }] },
  { path: '/b', lazy: async () => { const { Page } = await import('./b'); return { Component: Page }; } },
  { path: '/c', lazy: () => import('./b').then((m) => ({ Component: m.Page })) },
]);
`,
        'src/layout.tsx': 'export function Layout() { return <b />; }\n',
        'src/a.tsx': 'export function loader() {}\nexport function Component() { return <b />; }\n',
        'src/b.tsx': 'export function Page() { return <b />; }\n',
      }),
    ).toEqual({
      '/a': ['Component', 'Layout'],
      '/b': ['Page'],
      '/c': ['Page'],
      'Layout · layout': ['Layout'],
    });
  });
});

describe('Commander', () => {
  const commands = (body: string) =>
    actionsOf('commander', {
      'src/fns.js': FNS,
      'src/cli.js': `import { Command } from 'commander';\nimport { list, save } from './fns.js';\nconst program = new Command('app');\n${body}\nprogram.parse();\n`,
    });

  it.each([
    [
      'kept in a variable',
      "const db = program.command('db');\ndb.command('push <file>').action(save);\ndb.command('list').action(list);",
    ],
    [
      'made apart and added',
      "const db = new Command('db');\ndb.command('push <file>').action(save);\ndb.command('list').action(list);\nprogram.addCommand(db);",
    ],
  ])('a command in a command, %s', async (_name, body) => {
    expect(await commands(body)).toEqual({ 'db push': ['save'], 'db list': ['list'] });
  });

  it('a command at the top keeps its own name', async () => {
    expect(await commands("program.command('push').description('x').action(save);")).toEqual({
      push: ['save'],
    });
  });
});

describe('React', () => {
  it('a function between the tags is run like one in a prop', async () => {
    const found = await actionsOf('fallback', {
      'src/a.tsx': `import React from 'react';
import { save } from './fns';
function State({ children }) { return children(); }
export function Page() { return <State>{() => { save(); return <b />; }}</State>; }
`,
      'src/fns.ts': FNS,
    });
    expect(found.Page).toEqual(expect.arrayContaining(['Page', 'State', 'save']));
  });
});
