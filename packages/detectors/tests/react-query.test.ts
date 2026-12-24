import type { CallSite, ValueRef } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { reactQuery } from '../src/index.ts';
import { binding, call, fn, graphOf } from './helpers.ts';

const options = (props: Record<string, ValueRef>): ValueRef => ({ kind: 'object', props });
const made = (...args: ValueRef[]) =>
  call({ callee: 'useMutation', target: 'pkg:@tanstack/react-query#useMutation', args });
/** `useX(...args)`, a hook of the project that returns `result`. */
const hook = (target: string, result: ValueRef, ...args: ValueRef[]) =>
  call({ callee: target, target, result, args });
const start = (receiver: ValueRef, method = 'mutate'): CallSite =>
  call({ callee: method, method, receiver, owner: 'save', at: [9, 4] }).site;
const link = (...calls: CallSite[]) => {
  const result = reactQuery.link?.({ graph: graphOf([]), calls });
  return {
    edges: result?.edges.map((edge) => `${edge.from} ${edge.kind} ${edge.to} ${edge.confidence}`),
    claims: result?.claims?.length,
  };
};

describe('react query: mutations', () => {
  it('run where they are started, told before and after', () => {
    const mutation = made(
      options({
        mutationFn: fn('create'),
        onSuccess: fn('done'),
        onMutate: fn('before'),
        onError: fn('oops'),
        retry: { kind: 'unknown', text: '3' },
      }),
    );
    expect(link(start(binding('m', mutation)), start(mutation, 'mutateAsync'))).toEqual({
      edges: [
        'save call before likely',
        'save invokes create likely',
        'save then done likely',
        'save then oops guess',
        'save call before likely',
        'save invokes create likely',
        'save then done likely',
        'save then oops guess',
      ],
      claims: 1,
    });
  });

  it('are followed through hooks, with what each hands on', () => {
    const inner = hook(
      'useSave',
      made(options({ mutationFn: { kind: 'parameter', node: 'useSave', index: 1 } })),
      { kind: 'unknown', text: 'key' },
      { kind: 'parameter', node: 'useStore', index: 0 },
    );
    expect(link(start(hook('useStore', inner, fn('create')))).edges).toEqual([
      'save invokes create likely',
    ]);
    const other = made(options({ mutationFn: { kind: 'parameter', node: 'elsewhere', index: 0 } }));
    expect(link(start(hook('useSave', other, fn('create')))).edges).toEqual([]);
  });

  it('keep the general guess when only a hook starts them, for code that can not be told', () => {
    const mutation = made(options({ mutationFn: fn('create') }));
    const inHook = { ...start(mutation), owner: 'src/a.js#useActions.fn$0' };
    expect(link(inHook).claims).toBe(0);
    expect(link(inHook).edges).toHaveLength(1);
    expect(link(inHook, start(mutation)).claims).toBe(1);
  });

  it('are not every call named mutate, nor a hook that leads back to itself', () => {
    const loop = hook('useLoop', fn('x'));
    loop.site.result = loop;
    expect(
      link(start(binding('dom')), start(loop), start(made(options({})), 'reset'), start(made())),
    ).toEqual({ edges: [], claims: 1 });
  });
});
