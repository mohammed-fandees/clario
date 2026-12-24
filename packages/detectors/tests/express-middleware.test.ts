import type { CallSite, ValueRef } from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { express } from '../src/index.ts';
import { binding, call, fn, graphOf, node, str } from './helpers.ts';

const app = binding('app', call({ callee: 'express', target: 'pkg:express#default' }));
const router = (name: string) =>
  binding(name, call({ callee: 'Router', module: `src/${name}.js`, target: 'pkg:express#Router' }));
const list = (...items: ValueRef[]): ValueRef => ({ kind: 'list', items });
const parameter = (id: string, index = 0): ValueRef => ({ kind: 'parameter', node: id, index });

/** `on.method(...args)` written at `line` of src/app.js. */
const at = (
  line: number,
  on: ValueRef,
  method: string,
  args: ValueRef[],
  more: Partial<CallSite> = {},
): CallSite => call({ callee: method, method, receiver: on, args, at: [line, 0], ...more }).site;

const routes = (calls: CallSite[], nodes: CgraphNode[] = []): string[] =>
  (express.detect?.({ graph: graphOf(nodes), calls, found: [] }) ?? []).map((entry) =>
    [entry.name, ...(entry.before ?? []), entry.node].join(' > '),
  );

describe('express: what runs before a handler', () => {
  it('is what was registered earlier on the same app, in that order', () => {
    expect(
      routes([
        at(1, app, 'use', [fn('first')]),
        at(2, app, 'get', [str('/a'), fn('a')]),
        at(3, app, 'use', [fn('second')]),
        at(4, app, 'get', [str('/b'), fn('guard'), fn('b')]),
      ]),
    ).toEqual(['GET /a > first > a', 'GET /b > first > second > guard > b']);
  });

  it('follows the path of a use(): whole segments, with parameters and wildcards open', () => {
    const calls = (prefix: string) => [
      at(1, app, 'use', [str(prefix), fn('guard')]),
      ...['/admin', '/admin/users', '/administrators', '/:id/users'].map((path, i) =>
        at(i + 2, app, 'get', [str(path), fn('h')]),
      ),
    ];
    const guarded = (prefix: string) =>
      routes(calls(prefix)).flatMap((line) =>
        line.startsWith('GET') && line.includes('guard') ? [line.split(' ')[1]] : [],
      );
    expect(guarded('/admin')).toEqual(['/admin', '/admin/users']);
    expect(guarded('/admin/')).toEqual(['/admin', '/admin/users']);
    expect(guarded('/:tenant/users')).toEqual(['/admin/users', '/:id/users']);
    expect(guarded('/admin/*rest')).toEqual(['/admin', '/admin/users']);
    expect(guarded('/')).toHaveLength(4);
  });

  it('collects guards from every router on the way in, and keeps those of one router inside it', () => {
    const [api, users] = [router('api'), router('users')];
    expect(
      routes([
        at(1, app, 'use', [fn('log')]),
        at(2, app, 'use', [str('/api'), fn('auth'), api, fn('late')]),
        at(3, api, 'use', [fn('limit')]),
        at(4, api, 'use', [str('/users'), users]),
        at(5, api, 'use', [fn('tooLate')]),
        at(6, users, 'get', [str('/:id'), fn('show')]),
        at(7, app, 'get', [str('/health'), fn('health')]),
      ]),
    ).toEqual([
      'GET /api/users/:id > log > auth > limit > show',
      'GET /health > log > health',
      'ALL /api/* > log > auth > limit > tooLate',
    ]);
  });

  it('includes the loader of each parameter in the path', () => {
    expect(
      routes([
        at(1, app, 'get', [str('/users/:id'), fn('show')]),
        at(2, app, 'get', [str('/users/:idea'), fn('idea')]),
        at(3, app, 'param', [str('id'), fn('loadUser')]),
      ]),
    ).toEqual(['GET /users/:id > loadUser > show', 'GET /users/:idea > idea']);
  });

  it('names a function once, and never puts the handler before itself', () => {
    expect(
      routes([
        at(1, app, 'use', [fn('auth')]),
        at(2, app, 'get', [str('/'), fn('auth'), fn('h'), fn('h')]),
      ]),
    ).toEqual(['GET / > auth > h']);
  });

  it('orders by when code runs, not by where it is written', () => {
    const owner = (id: string) => ({ owner: id });
    const run = (line: number, target: string) =>
      call({ callee: target, target, at: [line, 0] }).site;
    expect(
      routes([
        at(1, app, 'get', [str('/'), fn('h')], owner('addRoutes')),
        at(5, app, 'use', [fn('auth')], owner('addMiddleware')),
        at(6, app, 'use', [fn('notFound')], owner('addFallback')),
        run(10, 'addMiddleware'),
        run(11, 'addRoutes'),
        run(12, 'addFallback'),
      ]),
    ).toEqual(['GET / > auth > h', 'ALL /* > auth > notFound']);
  });
});

describe('express: functions that are no plain middleware', () => {
  const withParams = (id: string, count: number): CgraphNode => ({
    ...node(id, 'function'),
    params: Array.from({ length: count }, (_, i) => `p${i}`),
  });

  it('gives an error handler, told by its four parameters, an action of its own', () => {
    expect(
      routes(
        [
          at(1, app, 'use', [fn('auth')]),
          at(2, app, 'get', [str('/'), fn('h')]),
          at(3, app, 'use', [str('/api'), fn('apiError')]),
          at(4, app, 'use', [fn('anyError')]),
          at(5, app, 'get', [str('/late'), fn('late')]),
        ],
        [withParams('auth', 3), withParams('apiError', 4), withParams('anyError', 4)],
      ),
    ).toEqual([
      'GET / > auth > h',
      'GET /late > auth > late',
      'on error /api > apiError',
      'on error > anyError',
    ]);
  });

  it('takes a use() that no route follows for something that answers by itself', () => {
    expect(
      routes([
        at(1, app, 'use', [fn('auth')]),
        at(2, app, 'use', [str('/graphql'), fn('graphql')]),
        at(3, app, 'use', [fn('notFound')]),
      ]),
    ).toEqual(['ALL /* > auth', 'ALL /graphql > auth > graphql', 'ALL /* > auth > notFound']);
  });
});

describe('express: handlers and routers that are not written in place', () => {
  it('reads through wrappers, what they return, lists and bind', () => {
    const wrap = (inner: ValueRef, result?: ValueRef) =>
      call({ callee: 'wrap', args: [inner], ...(result ? { result } : {}) });
    expect(
      routes([
        at(1, app, 'get', [str('/a'), wrap(fn('a'))]),
        at(2, app, 'get', [str('/b'), binding('b', wrap(fn('b'), fn('wrap.run')))]),
        at(3, app, 'get', [str('/c'), list(fn('one'), list(fn('two'))), fn('c')]),
        at(4, app, 'get', [
          str('/d'),
          call({ callee: 'x.bind', method: 'bind', receiver: fn('d'), args: [] }),
        ]),
        at(5, app, 'get', [list(str('/e'), str('/f')), fn('e')]),
        at(6, app, 'get', [{ kind: 'unknown', text: 'paths.home' }, fn('home')]),
      ]),
    ).toEqual([
      'GET /a > a',
      'GET /b > wrap.run > b',
      'GET /c > one > two > c',
      'GET /d > d',
      'GET /e > e',
      'GET /f > e',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: how an unknown path is written.
      'GET /${paths.home} > home',
    ]);
  });

  it('reads every method of a chained route(), and calls chained on the app', () => {
    const route = call({
      callee: 'app.route',
      method: 'route',
      receiver: app,
      args: [str('/x')],
    });
    const get = call({ callee: 'get', method: 'get', receiver: route, args: [fn('read')] });
    const post = call({ callee: 'post', method: 'post', receiver: get, args: [fn('write')] });
    const use = call({
      callee: 'use',
      method: 'use',
      receiver: app,
      args: [fn('auth')],
      at: [2, 0],
    });
    expect(routes([get.site, post.site])).toEqual(['GET /x > read', 'POST /x > write']);
    expect(routes([use.site, at(2, use, 'get', [str('/y'), fn('y')])])).toEqual([
      'GET /y > auth > y',
    ]);
  });

  it('puts in what each caller passes when an app or a handler is a parameter', () => {
    const crud = (line: number, path: string, handler: string) =>
      call({ callee: 'crud', target: 'crud', args: [app, str(path), fn(handler)], at: [line, 0] })
        .site;
    expect(
      routes([
        at(1, parameter('crud'), 'get', [parameter('crud', 1), parameter('crud', 2)], {
          owner: 'crud',
        }),
        crud(10, '/users', 'users'),
        at(11, app, 'use', [fn('auth')]),
        crud(12, '/posts', 'posts'),
      ]),
    ).toEqual(['GET /users > users', 'GET /posts > auth > posts']);
  });

  it('mounts the router a function returns', () => {
    const users = router('users');
    const made = call({ callee: 'createUsers', target: 'createUsers', result: users });
    expect(
      routes([
        at(1, users, 'get', [str('/'), fn('list')]),
        at(2, app, 'use', [str('/users'), made]),
      ]),
    ).toEqual(['GET /users > list']);
  });

  it('ends on routers that mount each other and on values that lead back to themselves', () => {
    const [a, b] = [router('a'), router('b')];
    const loop = call({ callee: 'loop' });
    loop.site.result = loop;
    loop.site.args = [loop];
    expect(
      routes([
        at(1, a, 'use', [b]),
        at(2, b, 'use', [a]),
        at(3, a, 'get', [str('/x'), fn('x')]),
        at(4, app, 'use', [loop]),
        at(5, loop, 'get', [str('/y'), fn('y')]),
      ]),
    ).toEqual(['GET /x > x']);
  });

  it('stays quick when functions hand a parameter on to each other many times over', () => {
    const level = (n: number) =>
      Array.from(
        { length: 30 },
        (_, i) =>
          call({
            callee: `f${n}`,
            target: `f${n}`,
            args: [parameter(`f${n + 1}`)],
            owner: `f${n + 1}`,
            at: [n * 100 + i, 0],
          }).site,
      );
    const calls = [
      at(1, parameter('f0'), 'get', [str('/x'), fn('x')], { owner: 'f0' }),
      ...Array.from({ length: 10 }, (_, n) => level(n)).flat(),
    ];
    const started = performance.now();
    expect(routes(calls)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('leaves other libraries with the same method names alone', () => {
    const cache = binding('cache', call({ callee: 'new Map' }));
    expect(
      routes([
        at(1, cache, 'get', [str('/x'), fn('x')]),
        at(2, { kind: 'unknown', text: 'client' }, 'use', [fn('y')]),
        at(3, app, 'get', [str('env')]),
        at(4, app, 'set', [str('json'), fn('z')]),
      ]),
    ).toEqual([]);
  });
});
