import type { CallSite, DetectedEntry, ValueRef } from '@clario/core';
import { resolveParameters, timeline } from './calls.ts';
import { joinPath } from './paths.ts';

/** How far a value is followed; adapters may hand over values that lead back to themselves. */
const MAX_HOPS = 24;
/** A router mounted in this many places is listed for the first ones only. */
const MAX_MOUNTS = 50;

/** One thing handed to a registration: a function, or an app or router to go on in. */
export type Item = { kind: 'function'; id: string } | { kind: 'router'; id: string };

export interface Registration {
  /**
   * `route` answers requests; `use` runs in front of what comes later, or mounts an app; `param`
   * runs in front of routes with a parameter called as in `paths`; `error` answers failures.
   */
  kind: 'route' | 'use' | 'param' | 'error';
  /** Of a `route`, in capitals. */
  methods?: readonly string[];
  paths: readonly string[];
  items: readonly Item[];
}

/** A call that may register something, with its arguments made out. */
export interface RouterCall {
  method: string;
  args: readonly ValueRef[];
  /** Set when it is made on the result of `route(path)`. */
  routePaths?: readonly string[];
  /** The functions and routers in these values: through lists, wrappers, factories and `bind`. */
  itemsIn(values: readonly ValueRef[]): Item[];
}

/** What tells one web framework of the `app.get(path, handler)` family from another. */
export interface Dialect {
  /** The plugin's id, for the triggers. */
  detector: string;
  /** What makes an app or a router. */
  creators: ReadonlySet<string>;
  /** Methods that register something or give back what they are called on. */
  chained: ReadonlySet<string>;
  /** The method whose result registers on one path: `route(path).get(handler)`. */
  routeMethod?: string;
  /** The method that gives the app back under a path. */
  baseMethod?: string;
  read(call: RouterCall): Registration[];
  /** Whether a `use` on `pattern` sees requests for `path`. */
  covers(pattern: string, path: string): boolean;
  /** A function given to `use` that no route comes after answers requests itself. */
  lastUseAnswers?: true;
}

interface Placed extends Registration {
  /** The app or router it is registered on. */
  on: string;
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
 * Every route as an entry, under the paths its router is mounted on. The last function is where the
 * action starts, and `before` lists what a request goes through first: registered earlier, on the
 * way to the route, with a path that matches.
 */
export function routeEntries(calls: readonly CallSite[], dialect: Dialect): DetectedEntry[] {
  const { detector, covers } = dialect;
  const wanted = calls.filter(
    (site) => site.method !== undefined && dialect.chained.has(site.method),
  );
  const momentsOf = timeline(calls);
  const all = resolveParameters(
    wanted,
    calls,
    (site) => originOf(site.receiver, dialect) !== undefined,
  ).flatMap(({ site, through }): Placed[] => {
    const place = originOf(site.receiver, dialect);
    if (!place) return [];
    const chained = chainLength(site);
    const when = momentsOf(site, through).map(
      ([module, line, column], i, list): Moment => [
        module,
        line,
        column,
        i === list.length - 1 ? chained : 0,
      ],
    );
    const found = dialect.read({
      method: site.method as string,
      args: site.args,
      ...(place.path ? { routePaths: place.path } : {}),
      itemsIn: (values) => values.flatMap((value) => itemsOf(value, dialect)),
    });
    return found
      .filter((item) => item.items.length > 0)
      .map((item) => ({
        ...item,
        paths: place.base ? item.paths.map((path) => joinPath(place.base ?? '', path)) : item.paths,
        on: place.id,
        when,
      }));
  });

  const ofKind = (kind: Registration['kind']) => all.filter((item) => item.kind === kind);
  const uses = groupBy(ofKind('use'), (item) => item.on);
  const loaders = groupBy(ofKind('param'), (item) => item.on);
  const mounts = new Map<string, Placed[]>();
  for (const use of ofKind('use')) {
    for (const item of use.items) {
      if (item.kind === 'router') mounts.set(item.id, [...(mounts.get(item.id) ?? []), use]);
    }
  }

  const serving = new Set<Placed>();
  /** What an earlier registration on the same router puts in front of `path`. */
  const inFront = (on: string, path: string, when: readonly Moment[]): string[] => {
    const found: string[] = [];
    for (const use of uses.get(on) ?? []) {
      if (!isBefore(use.when, when) || !use.paths.some((prefix) => covers(prefix, path))) continue;
      serving.add(use);
      found.push(...functionsOf(use.items));
    }
    return found;
  };
  const waysTo = (
    on: string,
    path: string,
    when: readonly Moment[],
    seen: ReadonlySet<string> = new Set(),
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
  const addRoute = (item: Placed, methods: readonly string[], paths: readonly string[]): void => {
    const own = functionsOf(item.items);
    const node = own.at(-1);
    if (node === undefined) return;
    for (const path of paths) {
      const loads = (loaders.get(item.on) ?? []).flatMap((loader) =>
        loader.paths.some((name) => hasParameter(path, name)) ? functionsOf(loader.items) : [],
      );
      for (const way of waysTo(item.on, joinPath('', path), item.when)) {
        for (const method of methods) {
          add(node, `${method} ${way.path}`, { kind: 'http', detector, method, path: way.path }, [
            ...way.before,
            ...loads,
            ...own.slice(0, -1),
          ]);
        }
      }
    }
  };

  for (const item of ofKind('route')) addRoute(item, item.methods ?? [], item.paths);
  const passing = new Set(serving);
  for (const item of ofKind('error')) {
    for (const node of functionsOf(item.items)) {
      for (const prefix of item.paths) {
        for (const { path } of waysTo(item.on, joinPath('', prefix), item.when)) {
          const name = path === '/' ? 'on error' : `on error ${path}`;
          const place = path === '/' ? {} : { path };
          add(node, name, { kind: 'event', detector, event: 'error', ...place }, []);
        }
      }
    }
  }
  if (!dialect.lastUseAnswers) return entries;
  for (const item of ofKind('use')) {
    if (passing.has(item) || item.items.some((part) => part.kind === 'router')) continue;
    const paths = item.paths.map((path) => (joinPath('', path) === '/' ? '/*' : path));
    addRoute(item, ['ALL'], paths);
  }
  return entries;
}

interface Origin {
  /** Where the app or router is made, which is the same however it is reached. */
  id: string;
  path?: string[];
  base?: string;
}

/** The app or router behind a value, and the path when it is a `route(path)` of one. */
function originOf(ref: ValueRef | undefined, dialect: Dialect): Origin | undefined {
  let current = ref;
  let path: string[] | undefined;
  let base: string | undefined;
  for (let hops = 0; current && hops < MAX_HOPS; hops++) {
    if (current.kind === 'binding') {
      current = current.init;
      continue;
    }
    if (current.kind !== 'call') return undefined;
    const { site }: { site: CallSite } = current;
    if (site.target !== undefined && dialect.creators.has(site.target)) {
      return {
        id: `${site.module}@${site.at.join(':')}`,
        ...(path ? { path } : {}),
        ...(base ? { base } : {}),
      };
    }
    if (site.result) {
      current = site.result;
      continue;
    }
    if (site.method === undefined) return undefined;
    if (site.method === dialect.baseMethod)
      base = joinPath(pathsOf(site.args[0])?.[0] ?? '', base ?? '');
    else if (site.method === dialect.routeMethod) path ??= pathsOf(site.args[0]);
    else if (!dialect.chained.has(site.method)) return undefined;
    current = site.receiver;
  }
  return undefined;
}

function itemsOf(ref: ValueRef | undefined, dialect: Dialect, seen = new Set<ValueRef>()): Item[] {
  if (!ref || seen.has(ref)) return [];
  seen.add(ref);
  const next = (value: ValueRef | undefined) => itemsOf(value, dialect, seen);
  if (ref.kind === 'function') return [{ kind: 'function', id: ref.node }];
  if (ref.kind === 'list') return ref.items.flatMap(next);
  if (ref.kind !== 'binding' && ref.kind !== 'call') return [];
  const origin = originOf(ref, dialect);
  if (origin) return origin.path ? [] : [{ kind: 'router', id: origin.id }];
  if (ref.kind === 'binding') return next(ref.init);
  const { site } = ref;
  if (site.method === 'bind') return next(site.receiver);
  // `asyncHandler(list)` runs what `asyncHandler` returns, which then runs `list`.
  return [...next(site.result), ...site.args.flatMap(next)].filter(
    (item) => item.kind === 'function',
  );
}

export const functionsOf = (items: readonly Item[]): string[] =>
  items.flatMap((item) => (item.kind === 'function' ? [item.id] : []));

/** One path or a list of them; undefined when the argument is not a path. */
export function pathsOf(ref: ValueRef | undefined): string[] | undefined {
  let current = ref;
  while (current?.kind === 'binding') current = current.init;
  if (current?.kind === 'string') return [current.value];
  if (current?.kind !== 'list' || current.items.length === 0) return undefined;
  const paths = current.items.map(pathsOf);
  return paths.every((path) => path !== undefined) ? paths.flat() : undefined;
}

/** The path of a route nobody can tell: `app.get(paths.users, list)` is one all the same. */
export const writtenPath = (ref: ValueRef | undefined): string[] | undefined =>
  ref?.kind === 'unknown' ? [`\${${ref.text}}`] : undefined;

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
