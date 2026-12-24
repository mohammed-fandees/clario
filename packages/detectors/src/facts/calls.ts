import type { CallSite, ValueRef } from '@clario/core';

const MAX_DEPTH = 8;
/** A function handed an app by more callers than this is a helper, not a set of routes. */
const MAX_CALLERS = 50;
/** One call written in a function that others hand on and on stands for this many at most. */
const MAX_COPIES = 200;

type Place = readonly [module: string, line: number, column: number];

export interface ResolvedCall {
  site: CallSite;
  /** The calls that supplied its parameters, outermost first. */
  through: readonly CallSite[];
}

/**
 * Calls made on or with a parameter, once per caller, with what that caller passes put in:
 * `addRoutes(app)` makes the `router.get(...)` inside `addRoutes(router)` a call on `app`.
 * `matters` is asked once the receiver is known, so `map.get(key)` is not traced for its `key`.
 */
export function resolveParameters(
  wanted: readonly CallSite[],
  calls: readonly CallSite[],
  matters: (site: CallSite) => boolean,
): ResolvedCall[] {
  const callers = callersOf(calls);
  return wanted.flatMap((site) => {
    const done: ResolvedCall[] = [];
    const queue: ResolvedCall[] = [{ site, through: [] }];
    for (const item of queue) {
      let node = receivedAs(item.site.receiver);
      if (node === undefined) {
        if (!matters(item.site)) continue;
        node = parameterIn(item.site.args);
      }
      const from = node === undefined ? [] : (callers.get(node) ?? []).slice(0, MAX_CALLERS);
      const isRecursive = item.through.some((caller) => caller.target === node);
      if (node === undefined || from.length === 0 || isRecursive) {
        if (matters(item.site)) done.push(item);
        continue;
      }
      for (const caller of from) {
        if (queue.length >= MAX_COPIES) break;
        queue.push({
          site: fill(item.site, node, caller.args),
          through: [caller, ...item.through],
        });
      }
    }
    return done;
  });
}

/**
 * When a call happens, as places from the outermost caller in. A call inside `useRoutes()` happens
 * where `useRoutes()` is called, whatever the order the two functions are written in.
 */
export function timeline(
  calls: readonly CallSite[],
): (site: CallSite, through: readonly CallSite[]) => Place[] {
  const callers = callersOf(calls);
  const place = (site: CallSite): Place => [site.module, site.at[0], site.at[1]];
  return (site, through) => {
    const known = new Map(through.map((caller) => [caller.target, caller]));
    const places = [place(site)];
    let owner = site.owner;
    for (const seen = new Set<string>(); !seen.has(owner); ) {
      seen.add(owner);
      const caller = known.get(owner) ?? callers.get(owner)?.[0];
      if (!caller) break;
      places.unshift(place(caller));
      owner = caller.owner;
    }
    return places;
  };
}

const callersCache = new WeakMap<readonly CallSite[], Map<string, CallSite[]>>();

function callersOf(calls: readonly CallSite[]): Map<string, CallSite[]> {
  const known = callersCache.get(calls);
  if (known) return known;
  const callers = new Map<string, CallSite[]>();
  for (const site of calls) {
    if (site.target === undefined) continue;
    const list = callers.get(site.target);
    if (list) list.push(site);
    else callers.set(site.target, [site]);
  }
  callersCache.set(calls, callers);
  return callers;
}

/** The function whose parameter a call is made on, through variables and chained calls. */
function receivedAs(receiver: ValueRef | undefined): string | undefined {
  let current = receiver;
  for (let hops = 0; current && hops < MAX_DEPTH; hops++) {
    if (current.kind === 'parameter') return current.node;
    if (current.kind === 'binding') current = current.init;
    else if (current.kind === 'call') current = current.site.result ?? current.site.receiver;
    else return undefined;
  }
  return undefined;
}

/** The function whose parameter is somewhere in these values. */
function parameterIn(values: readonly ValueRef[]): string | undefined {
  const seen = new Set<ValueRef>(values);
  for (const ref of seen) {
    if (ref.kind === 'parameter') return ref.node;
    if (ref.kind === 'binding' && ref.init) seen.add(ref.init);
    if (ref.kind === 'list') for (const item of ref.items) seen.add(item);
    if (ref.kind === 'call') {
      if (ref.site.receiver) seen.add(ref.site.receiver);
      for (const arg of ref.site.args) seen.add(arg);
    }
  }
  return undefined;
}

function fill(site: CallSite, node: string, args: readonly ValueRef[]): CallSite {
  const put = (ref: ValueRef, depth: number): ValueRef => {
    if (depth === 0) return ref;
    if (ref.kind === 'parameter' && ref.node === node) {
      return args[ref.index] ?? { kind: 'unknown', text: 'undefined' };
    }
    if (ref.kind === 'binding' && ref.init) return { ...ref, init: put(ref.init, depth - 1) };
    if (ref.kind === 'list') return { ...ref, items: ref.items.map((i) => put(i, depth - 1)) };
    return ref.kind === 'call' ? { ...ref, site: inside(ref.site, depth - 1) } : ref;
  };
  const inside = (target: CallSite, depth: number): CallSite => ({
    ...target,
    ...(target.receiver ? { receiver: put(target.receiver, depth) } : {}),
    args: target.args.map((arg) => put(arg, depth)),
  });
  return inside(site, MAX_DEPTH);
}
