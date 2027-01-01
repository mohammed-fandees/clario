import type { Plugin, ValueRef } from '@clario/core';
import { segments } from '../facts/paths.ts';
import {
  pathsOf,
  type Registration,
  type RouterCall,
  routeEntries,
  writtenPath,
} from '../facts/routes.ts';
import { settle } from '../facts/values.ts';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'all']);

/**
 * `app.METHOD(path, ...handlers)` and `app.on(methods, paths, ...handlers)`, with `use`,
 * `route(path, app)` mounts and `basePath`.
 */
export const hono: Plugin = {
  id: 'hono',
  packages: ['hono', '@hono/zod-openapi'],
  detect: ({ calls }) =>
    routeEntries(calls, {
      detector: 'hono',
      creators: new Set(['pkg:hono#Hono', 'pkg:@hono/zod-openapi#OpenAPIHono']),
      chained: new Set([...HTTP_METHODS, 'on', 'use', 'route', 'onError', 'notFound', 'openapi']),
      baseMethod: 'basePath',
      read,
      covers,
    }),
};

function read({ method, args, itemsIn }: RouterCall): Registration[] {
  if (method === 'onError') return [{ kind: 'error', paths: ['/'], items: itemsIn(args) }];
  if (method === 'notFound') {
    return [{ kind: 'route', methods: ['ALL'], paths: ['/*'], items: itemsIn(args) }];
  }
  if (method === 'on') {
    const methods = pathsOf(args[0])?.map((name) => name.toUpperCase());
    const paths = plain(pathsOf(args[1]) ?? writtenPath(args[1]));
    return methods && paths
      ? [{ kind: 'route', methods, paths, items: itemsIn(args.slice(2)) }]
      : [];
  }
  if (method === 'openapi') return described(args, itemsIn);
  const first = plain(pathsOf(args[0]));
  const items = itemsIn(first ? args.slice(1) : args);
  if (method === 'use') return [{ kind: 'use', paths: first ?? ['*'], items }];
  if (method === 'route') {
    return first
      ? [{ kind: 'use', paths: first, items: items.filter((item) => item.kind === 'router') }]
      : [];
  }
  const paths = first ?? writtenPath(args[0]);
  return paths ? [{ kind: 'route', methods: [method.toUpperCase()], paths, items }] : [];
}

/** `app.openapi(createRoute({ method, path, middleware }), handler)`, where `{id}` is `:id`. */
function described(args: readonly ValueRef[], itemsIn: RouterCall['itemsIn']): Registration[] {
  const made = settle(args[0]);
  const route = made?.kind === 'call' ? settle(made.site.args[0]) : made;
  if (route?.kind !== 'object') return [];
  const { method, path, middleware } = route.props;
  const methods = pathsOf(method)?.map((name) => name.toUpperCase());
  const paths = pathsOf(path) ?? writtenPath(path);
  if (!methods || !paths) return [];
  return [
    {
      kind: 'route',
      methods,
      paths: paths.map((item) => item.replace(/(?<!\$)\{(\w+)\}/g, ':$1')),
      items: itemsIn([...(middleware ? [middleware] : []), ...args.slice(1, 2)]),
    },
  ];
}

/** `/items/:id{[0-9]+}` is `/items/:id`: the pattern only says which ids there are. */
const plain = (paths: readonly string[] | undefined): string[] | undefined =>
  paths?.map((path) => path.replace(/(:\w+)\{(?:[^{}]|\{[^{}]*\})*\}/g, '$1'));

/** Hono matches the whole path; only a star at the end takes what follows, or nothing. */
function covers(pattern: string, path: string): boolean {
  const wanted = segments(pattern);
  const parts = segments(path);
  const isOpen = wanted.at(-1) === '*';
  const fixed = isOpen ? wanted.slice(0, -1) : wanted;
  if (isOpen ? parts.length < fixed.length : parts.length !== fixed.length) return false;
  return fixed.every((part, i) => part === parts[i] || part === '*' || part.startsWith(':'));
}
