import type { CallSite, ValueRef } from '@clario/core';
import { settle } from './values.ts';

/** These give back the component they are given. */
const WRAPPERS = new Set(['pkg:react#memo', 'pkg:react#forwardRef']);
/** `next/dynamic` is the one export of `next` that is given a function that loads a file. */
const LAZY = new Set(['pkg:react#lazy', 'pkg:next#default']);
const MAX_WRAPPERS = 8;

/** The function behind a component: through `memo`, `forwardRef`, `lazy` and `dynamic`. */
export function componentOf(ref: ValueRef | undefined): string | undefined {
  let current = settle(ref);
  for (let hops = 0; current && hops < MAX_WRAPPERS; hops++) {
    if (current.kind === 'function') return current.node;
    if (current.kind !== 'call' || current.site.target === undefined) return undefined;
    const given = settle(current.site.args[0]);
    if (WRAPPERS.has(current.site.target)) current = given;
    else if (LAZY.has(current.site.target) && given?.kind === 'function') {
      current = settle(given.loads);
    } else return undefined;
  }
  return undefined;
}

/** The props of an element. */
export function propsOf(site: CallSite): Readonly<Record<string, ValueRef>> {
  const [props] = site.args;
  return props?.kind === 'object' ? props.props : {};
}
