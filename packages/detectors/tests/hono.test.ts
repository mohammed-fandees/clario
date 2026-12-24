import type { CallSite, ValueRef } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { hono } from '../src/index.ts';
import { binding, call, fn, graphOf, str } from './helpers.ts';

const made = (name: string): ValueRef =>
  binding(name, call({ callee: 'Hono', module: `src/${name}.ts`, target: 'pkg:hono#Hono' }));
const app = made('app');
const list = (...items: ValueRef[]): ValueRef => ({ kind: 'list', items });

/** `on.method(...args)` written at `line`. */
const at = (line: number, on: ValueRef, method: string, ...args: ValueRef[]): CallSite =>
  call({ callee: method, method, receiver: on, args, at: [line, 0] }).site;

const routes = (...calls: CallSite[]): string[] =>
  (hono.detect?.({ graph: graphOf([]), calls, found: [] }) ?? []).map((entry) =>
    [entry.name, ...(entry.before ?? []), entry.node].join(' > '),
  );

describe('hono', () => {
  it('names a route by its method and path, with what kind of trigger it is', () => {
    const calls = [at(1, app, 'get', str('/items/:id{[0-9]{1,3}}'), fn('guard'), fn('show'))];
    expect(hono.detect?.({ graph: graphOf([]), calls, found: [] })).toEqual([
      {
        node: 'show',
        name: 'GET /items/:id',
        trigger: { kind: 'http', detector: 'hono', method: 'GET', path: '/items/:id' },
        before: ['guard'],
      },
    ]);
  });

  it('puts only earlier middleware in front, also across mounted apps', () => {
    const api = made('api');
    expect(
      routes(
        at(1, app, 'use', fn('log')),
        at(2, api, 'use', str('*'), fn('auth')),
        at(3, api, 'get', str('/me'), fn('me')),
        at(4, api, 'use', fn('late')),
        at(5, app, 'route', str('/api'), api),
        at(6, app, 'use', fn('tooLate')),
      ),
    ).toEqual(['GET /api/me > log > auth > me']);
  });

  it.each([
    ['/admin', ['/admin']],
    ['/admin/*', ['/admin', '/admin/users', '/admin/users/:id']],
    ['/admin/:section', ['/admin/users']],
    ['/*/users', ['/admin/users']],
    ['*', ['/admin', '/admin/users', '/admin/users/:id', '/other']],
  ])('runs middleware on %s where hono does', (pattern, expected) => {
    const paths = ['/admin', '/admin/users', '/admin/users/:id', '/other'];
    const found = routes(
      at(1, app, 'use', str(pattern), fn('guard')),
      ...paths.map((path, i) => at(i + 2, app, 'get', str(path), fn('h'))),
    );
    expect(
      found.filter((line) => line.includes('guard')).map((line) => line.split(' ')[1]),
    ).toEqual(expected);
  });

  it('gives a route for each method and path of on(), under the base path', () => {
    const base = call({
      callee: 'basePath',
      method: 'basePath',
      receiver: app,
      args: [str('/v1')],
    });
    expect(
      routes(
        at(1, base, 'on', list(str('put'), str('delete')), list(str('/a'), str('/b')), fn('h')),
        at(2, base, 'on', str('get'), { kind: 'unknown', text: 'paths.home' }, fn('home')),
        at(3, base, 'on', { kind: 'unknown', text: 'method' }, str('/c'), fn('lost')),
      ),
    ).toEqual([
      'PUT /v1/a > h',
      'DELETE /v1/a > h',
      'PUT /v1/b > h',
      'DELETE /v1/b > h',
      'GET /v1/$' + '{paths.home} > home',
    ]);
  });

  it('gives failures and unknown paths actions of their own', () => {
    expect(routes(at(1, app, 'onError', fn('oops')), at(2, app, 'notFound', fn('lost')))).toEqual([
      'ALL /* > lost',
      'on error > oops',
    ]);
  });

  it('leaves out what registers no route', () => {
    expect(
      routes(
        at(1, app, 'get', str('/nothing')),
        at(2, app, 'route', { kind: 'unknown', text: 'prefix' }, made('api')),
        at(3, binding('cache'), 'get', str('/x'), fn('x')),
      ),
    ).toEqual([]);
  });
});
