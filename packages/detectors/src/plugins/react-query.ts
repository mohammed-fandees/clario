import type { CallSite, Claim, EdgeDraft, Plugin, ValueRef } from '@clario/core';
import { creatingCall, settle } from '../facts/values.ts';

const MUTATION = /^pkg:(?:@tanstack\/)?react-query#useMutation$/;
const RUNS = new Set(['mutate', 'mutateAsync']);
/** What a mutation runs, and how each stands to the `mutate` call: before the work, it, after it. */
const STAGES = {
  onMutate: 'call',
  mutationFn: 'invokes',
  onSuccess: 'then',
  onError: 'then',
  onSettled: 'then',
} as const satisfies Record<string, EdgeDraft['kind']>;

type Stage = keyof typeof STAGES;
/** A hook that wraps a hook that wraps `useMutation`; deeper is not written by hand. */
const MAX_HOOKS = 8;

/**
 * React Query: a mutation runs where `mutate` is called, in a click or a submit, and not where the
 * component that holds it renders. What a query runs needs no help: it does run on render.
 */
export const reactQuery: Plugin = {
  id: 'react-query',
  packages: ['@tanstack/react-query', 'react-query'],
  link({ calls }) {
    const edges: EdgeDraft[] = [];
    const seen = new Set<CallSite>();
    for (const site of calls) {
      if (site.method === undefined || !RUNS.has(site.method)) continue;
      const mutation = mutationOf(site.receiver);
      if (!mutation) continue;
      if (!isInHook(site.owner)) seen.add(mutation.site);
      for (const { stage, node } of mutation.functions) {
        edges.push({
          from: site.owner,
          to: node,
          kind: STAGES[stage],
          at: site.at,
          confidence: stage === 'onError' ? 'guess' : 'likely',
        });
      }
    }
    // The general guess, that the hook runs them, stays for a mutation nobody is seen starting, and
    // for one only another hook starts, which may return that to code that can't be told.
    const claims = [...seen].map((site): Claim => ({ site, argument: 0 }));
    return { edges, claims };
  },
};

const isInHook = (owner: string): boolean => /#use[A-Z]/.test(owner);

interface Mutation {
  site: CallSite;
  functions: { stage: Stage; node: string }[];
}

/** The `useMutation` call behind a value, through the hooks that return it. */
function mutationOf(ref: ValueRef | undefined): Mutation | undefined {
  const through: CallSite[] = [];
  let site = creatingCall(ref);
  for (let hops = 0; site && hops < MAX_HOOKS; hops++) {
    if (site.target !== undefined && MUTATION.test(site.target)) {
      const options = settle(site.args[0]);
      const props = options?.kind === 'object' ? options.props : {};
      const functions = (Object.keys(STAGES) as Stage[]).flatMap((stage) => {
        const value = given(props[stage], through);
        return value?.kind === 'function' ? [{ stage, node: value.node }] : [];
      });
      return { site, functions };
    }
    through.push(site);
    site = creatingCall(site.result);
  }
  return undefined;
}

/** `useSave(save)` hands its parameter on as `mutationFn`: the value is what its caller gave. */
function given(ref: ValueRef | undefined, through: readonly CallSite[]): ValueRef | undefined {
  let value = settle(ref);
  for (const caller of through.toReversed()) {
    if (value?.kind !== 'parameter' || value.node !== caller.target) break;
    value = settle(caller.args[value.index]);
  }
  return value;
}
