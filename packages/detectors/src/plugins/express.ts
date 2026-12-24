import type { Plugin } from '@clario/core';
import { segments } from '../facts/paths.ts';
import {
  type Dialect,
  pathsOf,
  type Registration,
  type RouterCall,
  routeEntries,
  writtenPath,
} from '../facts/routes.ts';

const HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace',
  'all',
]);
/** Express tells an error handler from a middleware by its four parameters. */
const ERROR_PARAMS = 4;

/**
 * `app.METHOD(path, ...handlers)`, `router.route(path).METHOD(...)`, with `use(prefix, router)`
 * mounts and `param(name, loader)`.
 */
export const express: Plugin = {
  id: 'express',
  packages: ['express', 'express-promise-router'],
  detect({ graph, calls }) {
    const errorHandlers = new Set(
      graph.nodes.filter((node) => node.params?.length === ERROR_PARAMS).map((node) => node.id),
    );
    return routeEntries(calls, {
      ...DIALECT,
      read: (call) => registrations(call, (id) => errorHandlers.has(id)),
    });
  },
};

const DIALECT: Omit<Dialect, 'read'> = {
  detector: 'express',
  creators: new Set([
    'pkg:express#default',
    'pkg:express#Router',
    'pkg:express-promise-router#default',
  ]),
  chained: new Set([...HTTP_METHODS, 'use', 'param', 'route', 'set', 'enable', 'disable']),
  routeMethod: 'route',
  covers,
  lastUseAnswers: true,
};

function registrations(
  { method, args, routePaths, itemsIn }: RouterCall,
  handlesErrors: (id: string) => boolean,
): Registration[] {
  const isRoute = HTTP_METHODS.has(method);
  if (method === 'route' || (routePaths && !isRoute)) return [];
  const first = routePaths ? undefined : pathsOf(args[0]);
  const items = itemsIn(first ? args.slice(1) : args);
  const answers = items.filter((item) => item.kind === 'router' || !handlesErrors(item.id));
  if (method === 'use') {
    const paths = first ?? ['/'];
    return [
      { kind: 'use', paths, items: answers },
      { kind: 'error', paths, items: items.filter((item) => !answers.includes(item)) },
    ];
  }
  const paths = routePaths ?? first ?? (isRoute ? writtenPath(args[0]) : undefined);
  if (!paths) return [];
  if (isRoute) return [{ kind: 'route', methods: [method.toUpperCase()], paths, items: answers }];
  return method === 'param' ? [{ kind: 'param', paths, items }] : [];
}

/** Whether a `use` on `prefix` sees requests for `path`: whole segments, with `:id` and `*` open. */
function covers(prefix: string, path: string): boolean {
  const parts = segments(path);
  for (const [i, wanted] of segments(prefix).entries()) {
    if (/^[*{(]/.test(wanted)) return true;
    const part = parts[i];
    if (part === undefined || (part !== wanted && !wanted.startsWith(':'))) return false;
  }
  return true;
}
