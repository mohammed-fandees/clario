import type { CallSite, DetectedEntry, EntryDetector, ValueRef } from '@clario/core';
import { resolveParameters, timeline } from './calls.ts';
import { hasDependency } from './values.ts';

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
const CREATORS = new Set([
  'pkg:express#default',
  'pkg:express#Router',
  'pkg:express-promise-router#default',
]);
/** These return the app or router they are called on, so calls can be chained. */
const CHAINED = new Set([...HTTP_METHODS, 'use', 'param', 'route', 'set', 'enable', 'disable']);
/** How far a value is followed; adapters may hand over values that lead back to themselves. */
const MAX_HOPS = 24;
/** A router mounted in this many places is listed for the first ones only. */
const MAX_MOUNTS = 50;
/** Express tells an error handler from a middleware by its four parameters. */
const ERROR_PARAMS = 4;

/** One thing handed to `use` or to a route: a function, or a router to go on in. */
type Item = { kind: 'function'; id: string } | { kind: 'router'; id: string };

interface Registration {
  method: string;
  /** The app or router it is registered on. */
  on: string;
  paths: readonly string[];
  items: readonly Item[];
  /** Where it happens, from the outermost call in. */
  when: readonly Moment[];
}

type Moment = readonly [module: string, line: number, column: number, chained: number];

/** A path as seen from the app, with what runs on the way to it. */
interface Way {
  path: string;
  before: string[];
}

/**
 * `app.METHOD(path, ...handlers)`, `router.route(path).METHOD(...)`, with `use(prefix, router)`
 * mounts. The last function is where the action starts, and `before` lists the middleware a
 * request goes through first: registered earlier, on the way to the route, with a path that matches.
 */
export const express: EntryDetector = {
  id: 'express',
  appliesTo: (packageJson) => hasDependency(packageJson, 'express'),
  detect({ graph, calls }) {
    const paramCount = new Map(graph.nodes.map((node) => [node.id, node.params?.length ?? 0]));
    const handlesErrors = (id: string) => paramCount.get(id) === ERROR_PARAMS;

    const wanted = calls.filter((site) => site.method !== undefined && CHAINED.has(site.method));
    const momentsOf = timeline(calls);
    const all = resolveParameters(
      wanted,
      calls,
      (site) => originOf(site.receiver) !== undefined,
    ).flatMap(({ site, through }): Registration[] => {
      const found = registrationOf(site);
      if (!found) return [];
      const chained = chainLength(site);
      const when = momentsOf(site, through).map(
        ([module, line, column], i, list): Moment => [
          module,
          line,
          column,
          i === list.length - 1 ? chained : 0,
        ],
      );
      return [{ ...found, when }];
    });

    const uses = groupBy(
      all.filter((item) => item.method === 'use'),
      (item) => item.on,
    );
    const loaders = groupBy(
      all.filter((item) => item.method === 'param'),
      (item) => item.on,
    );
    const mounts = new Map<string, Registration[]>();
    for (const use of all) {
      if (use.method !== 'use') continue;
      for (const item of use.items) {
        if (item.kind === 'router') mounts.set(item.id, [...(mounts.get(item.id) ?? []), use]);
      }
    }

    const serving = new Set<Registration>();
    /** What an earlier `use` or `param` on the same router puts in front of `path`. */
    const inFront = (on: string, path: string, when: readonly Moment[]): string[] => {
      const found: string[] = [];
      for (const use of uses.get(on) ?? []) {
        if (!isBefore(use.when, when) || !use.paths.some((prefix) => covers(prefix, path)))
          continue;
        serving.add(use);
        found.push(...functionsOf(use.items).filter((id) => !handlesErrors(id)));
      }
      return found;
    };
    const waysTo = (
      on: string,
      path: string,
      when: readonly Moment[],
      seen: ReadonlySet<string>,
    ): Way[] => {
      const own = inFront(on, path, when);
      const from = (mounts.get(on) ?? []).slice(0, MAX_MOUNTS);
      if (from.length === 0 || seen.has(on)) return [{ path, before: own }];
      const next = new Set(seen).add(on);
      return from.flatMap((mount) => {
        const at = mount.items.findIndex((item) => item.kind === 'router' && item.id === on);
        const guards = functionsOf(mount.items.slice(0, at));
        return mount.paths.flatMap((prefix) =>
          waysTo(mount.on, joinPath(prefix, path), mount.when, next).map((way) => ({
            path: way.path,
            before: [...way.before, ...guards, ...own],
          })),
        );
      });
    };

    const entries: DetectedEntry[] = [];
    const add = (
      node: string,
      name: string,
      trigger: DetectedEntry['trigger'],
      before: readonly string[],
    ): void => {
      const first = [...new Set(before)].filter((id) => id !== node);
      entries.push({ node, name, trigger, ...(first.length > 0 ? { before: first } : {}) });
    };
    const addRoute = (method: string, item: Registration, own: readonly string[]): void => {
      const node = own.at(-1);
      if (node === undefined) return;
      for (const path of item.paths) {
        const loads = (loaders.get(item.on) ?? []).flatMap((loader) =>
          loader.paths.some((name) => hasParameter(path, name)) ? functionsOf(loader.items) : [],
        );
        for (const way of waysTo(item.on, joinPath('', path), item.when, new Set())) {
          add(
            node,
            `${method} ${way.path}`,
            { kind: 'http', detector: 'express', method, path: way.path },
            [...way.before, ...loads, ...own.slice(0, -1)],
          );
        }
      }
    };

    for (const item of all) {
      if (!HTTP_METHODS.has(item.method)) continue;
      const own = functionsOf(item.items).filter((id) => !handlesErrors(id));
      addRoute(item.method.toUpperCase(), item, own);
    }
    // A function given to `use` that no route comes after answers requests itself, as a 404 page does.
    const passing = new Set(serving);
    for (const item of all) {
      if (item.method !== 'use') continue;
      const own = functionsOf(item.items);
      for (const node of own.filter(handlesErrors)) {
        for (const prefix of item.paths) {
          for (const { path } of waysTo(item.on, joinPath('', prefix), item.when, new Set())) {
            const name = path === '/' ? 'on error' : `on error ${path}`;
            const place = path === '/' ? {} : { path };
            add(node, name, { kind: 'event', detector: 'express', event: 'error', ...place }, []);
          }
        }
      }
    }
    for (const item of all) {
      if (item.method !== 'use' || passing.has(item)) continue;
      if (item.items.some((part) => part.kind === 'router')) continue;
      const own = functionsOf(item.items).filter((id) => !handlesErrors(id));
      const paths = item.paths.map((path) => (joinPath('', path) === '/' ? '/*' : path));
      addRoute('ALL', { ...item, paths }, own);
    }
    return entries;
  },
};

function registrationOf(site: CallSite): Omit<Registration, 'when'> | undefined {
  const method = site.method as string;
  const place = originOf(site.receiver);
  if (!place || method === 'route') return undefined;
  const first = pathsOf(site.args[0]);
  if (place.path !== undefined) {
    if (!HTTP_METHODS.has(method)) return undefined;
    return {
      method,
      on: place.id,
      paths: place.path,
      items: site.args.flatMap((arg) => itemsOf(arg)),
    };
  }
  const items = site.args.slice(first ? 1 : 0).flatMap((arg) => itemsOf(arg));
  if (items.length === 0) return undefined;
  if (method === 'use') return { method, on: place.id, paths: first ?? ['/'], items };
  if (first) return { method, on: place.id, paths: first, items };
  // `app.get(paths.users, list)` is a route even when nobody can tell its path.
  const written = site.args[0]?.kind === 'unknown' ? site.args[0].text : undefined;
  return written && HTTP_METHODS.has(method)
    ? { method, on: place.id, paths: [`\${${written}}`], items }
    : undefined;
}

/** The app or router behind a value, and the path when it is a `route(path)` of one. */
function originOf(ref: ValueRef | undefined): { id: string; path?: string[] } | undefined {
  let current = ref;
  let binding: string | undefined;
  let path: string[] | undefined;
  for (let hops = 0; current && hops < MAX_HOPS; hops++) {
    if (current.kind === 'binding') {
      binding = current.binding;
      current = current.init;
      continue;
    }
    if (current.kind !== 'call') return undefined;
    const { site }: { site: CallSite } = current;
    if (site.target !== undefined && CREATORS.has(site.target)) {
      const id = binding ?? `${site.module}@${site.at.join(':')}`;
      return path ? { id, path } : { id };
    }
    if (site.result) {
      current = site.result;
      continue;
    }
    if (site.method === undefined || !CHAINED.has(site.method)) return undefined;
    if (site.method === 'route') path ??= pathsOf(site.args[0]);
    current = site.receiver;
  }
  return undefined;
}

/** The functions and routers in an argument: through lists, wrappers, factories and `bind`. */
function itemsOf(ref: ValueRef | undefined, seen = new Set<ValueRef>()): Item[] {
  if (!ref || seen.has(ref)) return [];
  seen.add(ref);
  const next = (value: ValueRef | undefined) => itemsOf(value, seen);
  if (ref.kind === 'function') return [{ kind: 'function', id: ref.node }];
  if (ref.kind === 'list') return ref.items.flatMap(next);
  if (ref.kind !== 'binding' && ref.kind !== 'call') return [];
  const origin = originOf(ref);
  if (origin) return origin.path ? [] : [{ kind: 'router', id: origin.id }];
  if (ref.kind === 'binding') return next(ref.init);
  const { site } = ref;
  if (site.method === 'bind') return next(site.receiver);
  // `asyncHandler(list)` runs what `asyncHandler` returns, which then runs `list`.
  return [...next(site.result), ...site.args.flatMap(next)].filter(
    (item) => item.kind === 'function',
  );
}

const functionsOf = (items: readonly Item[]): string[] =>
  items.flatMap((item) => (item.kind === 'function' ? [item.id] : []));

/** One path or a list of them; undefined when the argument is not a path. */
function pathsOf(ref: ValueRef | undefined): string[] | undefined {
  let current = ref;
  while (current?.kind === 'binding') current = current.init;
  if (current?.kind === 'string') return [current.value];
  if (current?.kind !== 'list' || current.items.length === 0) return undefined;
  const paths = current.items.map(pathsOf);
  return paths.every((path) => path !== undefined) ? paths.flat() : undefined;
}

/** In `router.get(a).post(b)` both calls start at the same place; the outer one comes second. */
function chainLength(site: CallSite): number {
  let length = 0;
  let current = site.receiver;
  while (current?.kind === 'call' && length < MAX_HOPS) {
    length++;
    current = current.site.receiver;
  }
  return length;
}

/** Whether `a` is registered before `b`. Between files with no known order, it is taken to be. */
function isBefore(a: readonly Moment[], b: readonly Moment[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const [left, right] = [a[i] as Moment, b[i] as Moment];
    if (left[0] !== right[0]) return true;
    for (const part of [1, 2, 3] as const) {
      if (left[part] !== right[part]) return left[part] < right[part];
    }
  }
  return a.length < b.length;
}

const segments = (path: string): string[] => path.split('/').filter((part) => part.length > 0);

const joinPath = (prefix: string, path: string): string =>
  `/${[...segments(prefix), ...segments(path)].join('/')}`;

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

const hasParameter = (path: string, name: string): boolean =>
  [...path.matchAll(/:(\w+)/g)].some((match) => match[1] === name);

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(keyOf(item));
    if (list) list.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}
