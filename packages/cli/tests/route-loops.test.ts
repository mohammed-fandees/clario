import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const HEAD = `import express from 'express';
const app = express();
function list() { return 1; }
function create() { return 2; }
`;

const actionsOf = async (source: string) => {
  const dir = writeProject({
    'package.json': '{"name":"api","dependencies":{"express":"^5"}}',
    'src/app.js': HEAD + source,
  });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
  return doc.actions as { name: string; trigger: { kind: string } }[];
};

const routesOf = async (source: string) =>
  (await actionsOf(source))
    .filter((action) => action.trigger.kind === 'http')
    .map((action) => action.name)
    .sort();

describe('routes chained onto the router they are made on', () => {
  it('go under the path the router is mounted on', async () => {
    expect(
      await routesOf(`const items = express.Router().get('/', list).post('/', create);
app.use('/items', items);
`),
    ).toEqual(['GET /items', 'POST /items']);
  });
});

describe('routes registered in a loop over a literal list', () => {
  it('array rows, destructured by the callback', async () => {
    expect(
      await routesOf(`const routes = [['get', '/items', list], ['post', '/items', create]];
routes.forEach(([method, path, handler]) => app[method](path, handler));
`),
    ).toEqual(['GET /items', 'POST /items']);
  });

  it('object rows, destructured by the callback', async () => {
    expect(
      await routesOf(`const routes = [{ method: 'get', path: '/a', handler: list }, { method: 'post', path: '/b', handler: create }];
routes.forEach(({ method, path, handler }) => { app[method](path, handler); });
`),
    ).toEqual(['GET /a', 'POST /b']);
  });

  it('an inline array, with a fixed method', async () => {
    expect(
      await routesOf(`[['/x', list], ['/y', create]].forEach(([path, handler]) => app.get(path, handler));
`),
    ).toEqual(['GET /x', 'GET /y']);
  });

  it('a list it cannot read statically gives no routes, only the file that runs the loop', async () => {
    const actions = await actionsOf(`const routes = loadRoutes();
routes.forEach(([method, path, handler]) => app[method](path, handler));
`);
    expect(actions.map(({ name, trigger }) => [name, trigger.kind])).toEqual([['app', 'bin']]);
  });
});
