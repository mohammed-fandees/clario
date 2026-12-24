import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

/** Each action as `name: what runs, in order`, by the name of the function. */
async function actionsOf(files: Record<string, string>): Promise<string[]> {
  const dir = writeProject({ 'package.json': '{"name":"api"}', ...files });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')) as CgraphDocument;
  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  return doc.actions
    .filter((action) => action.trigger.detector === 'hono')
    .map((action) => {
      const chain = action.steps
        .map((step) => edges.get(step.edge))
        .filter((edge) => edge?.kind === 'next')
        .map((edge) => edge?.from.split('#')[1]);
      return [action.name, ...chain].join(' < ');
    });
}

const FNS = ['log', 'auth', 'guard', 'list', 'show', 'save', 'late', 'oops', 'lost']
  .map((name) => `export function ${name}(c, next) { return c.json(next); }`)
  .join('\n');
const HEAD = `import { Hono } from 'hono';\nimport { ${'log, auth, guard, list, show, save, late, oops, lost'} } from './fns.js';\n`;
const app = (body: string, more: Record<string, string> = {}) =>
  actionsOf({
    'src/fns.js': FNS,
    'src/index.js': `${HEAD}${body}\nexport default app;\n`,
    ...more,
  });

describe('hono routes', () => {
  it('finds each method, with what runs before the handler', async () => {
    expect(
      await app(`const app = new Hono();
app.use(log);
app.get('/items', list);
app.post('/items', auth, guard, save);
app.all('/any', show);`),
    ).toEqual(['ALL /any < log', 'GET /items < log', 'POST /items < log < auth < guard']);
  });

  it('reads chained calls, and leaves the pattern of a parameter out of its name', async () => {
    expect(
      await app(`const app = new Hono()
  .use(log)
  .get('/items/:id{[0-9]+}', show)
  .delete('/files/:key{.+}', guard, save);`),
    ).toEqual(['DELETE /files/:key < log < guard', 'GET /items/:id < log']);
  });

  it('puts an app under the path it is mounted on, in other files and from functions', async () => {
    expect(
      await app(
        `import { studio } from './studio.js';
import { makeItems } from './items.js';
const api = new Hono().use(auth).route('/items', makeItems(1));
const app = new Hono().route('/api', api).route('/', studio);
app.use(late);`,
        {
          'src/studio.js': `${HEAD}export const studio = new Hono();
studio.use('*', guard);
studio.get('/login', show);`,
          'src/items.js': `${HEAD}export const makeItems = (ports) => {
  return new Hono().get('/', list).get('/:id', show);
};`,
        },
      ),
    ).toEqual(['GET /api/items < auth', 'GET /api/items/:id < auth', 'GET /login < guard']);
  });

  it('matches middleware the way hono does: a path without a star is that path alone', async () => {
    expect(
      await app(`const app = new Hono();
app.use('/admin', guard);
app.use('/admin/*', auth);
app.use('/:lang/about', log);
app.get('/admin', list);
app.get('/admin/users', show);
app.get('/en/about', save);
app.get('/administrators', late);`),
    ).toEqual([
      'GET /admin < guard < auth',
      'GET /admin/users < auth',
      'GET /administrators',
      'GET /en/about < log',
    ]);
  });

  it('knows basePath, on(), and lists of methods and paths', async () => {
    expect(
      await app(`const app = new Hono().basePath('/v1');
app.use(log);
app.on('PURGE', '/cache', save);
app.on(['PUT', 'DELETE'], ['/a', '/b'], show);`),
    ).toEqual([
      'DELETE /v1/a < log',
      'DELETE /v1/b < log',
      'PURGE /v1/cache < log',
      'PUT /v1/a < log',
      'PUT /v1/b < log',
    ]);
  });

  it('gives the error handler and the not-found page actions of their own', async () => {
    expect(
      await app(`const app = new Hono();
app.use(log);
app.get('/', list);
app.onError(oops);
app.notFound(lost);`),
    ).toEqual(['ALL /* < log', 'GET / < log', 'on error']);
  });

  it('looks through a middleware maker, and does not take other get() calls for routes', async () => {
    expect(
      await app(`const body = (schema) => async function check(c, next) { return next(schema); };
const cache = new Map();
cache.get('/x', show);
const app = new Hono();
app.post('/', body(1), save);`),
    ).toEqual(['POST / < body.fn$0']);
  });
});
