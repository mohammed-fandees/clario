import type { CallSite, ValueRef } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { react } from '../src/index.ts';
import { binding, call, fn, graphOf, node, str } from './helpers.ts';

const from = (name: string, ...args: ValueRef[]): ValueRef =>
  call({ callee: name, target: `pkg:react#${name}`, args });
const element = (
  owner: string,
  props: Record<string, ValueRef>,
  more: Partial<CallSite> = {},
): CallSite =>
  call({
    callee: '<X>',
    element: true,
    owner,
    args: [{ kind: 'object', props }],
    at: [5, 2],
    ...more,
  }).site;
const link = (...calls: CallSite[]) => {
  const result = react.link?.({ graph: graphOf([]), calls });
  if (!result) throw new Error('react links nothing');
  return {
    edges: result.edges.map((e) => `${e.from} ${e.kind} ${e.to} ${e.confidence}`),
    claimed: (result.claims ?? []).map((claim) => claim.site.owner),
  };
};

describe('react: components behind a wrapper', () => {
  it('goes through memo, forwardRef and lazy, one inside the other', () => {
    const page = from('lazy', {
      kind: 'function',
      node: 'load',
      loads: binding('P', from('memo', fn('Page'))),
    });
    const wrapped = binding('W', from('memo', from('forwardRef', fn('View'))));
    expect(
      link(element('App', {}, { callable: page }), element('App', {}, { callable: wrapped })).edges,
    ).toEqual(['App renders Page certain', 'App renders View certain']);
  });

  it('says nothing about a value it cannot follow', () => {
    const loop = call({ callee: 'memo', target: 'pkg:react#memo' });
    loop.site.args = [loop];
    expect(
      link(
        element('App', {}, { callable: loop }),
        element('App', {}, { callable: from('lazy', fn('load')) }),
        element('App', {}, { callable: { kind: 'unknown', text: 'pick()' } }),
      ).edges,
    ).toEqual([]);
  });
});

describe('react: useCallback', () => {
  const made = (owner: string) => {
    const site = call({
      callee: 'useCallback',
      target: 'pkg:react#useCallback',
      args: [fn('save')],
      owner,
    });
    return { site: site.site, ref: binding('save', site) };
  };

  it('runs the function where it is called or handed over, and takes the guess back', () => {
    const { site, ref } = made('Form');
    expect(
      link(
        site,
        call({ callee: 'save', owner: 'Form.effect', callable: ref }).site,
        call({ callee: 'setTimeout', owner: 'Form', args: [ref] }).site,
        element('Form', { onClick: ref }),
      ),
    ).toEqual({
      edges: [
        'Form.effect call save certain',
        'Form invokes save likely',
        'Form invokes save likely',
      ],
      claimed: ['Form'],
    });
  });

  it('keeps the guess when nobody is seen using it, or when a hook may return it', () => {
    const lone = made('Form');
    expect(link(lone.site)).toEqual({ edges: [], claimed: [] });
    const hook = made('src/a.js#useForm');
    expect(
      link(hook.site, call({ callee: 'save', owner: 'x', callable: hook.ref }).site).claimed,
    ).toEqual([]);
  });

  it('does not take a list of dependencies for a use', () => {
    const { site, ref } = made('Form');
    const effect = call({ callee: 'useEffect', args: [fn('run'), { kind: 'list', items: [ref] }] });
    expect(link(site, effect.site).edges).toEqual([]);
  });
});

describe('react: effects', () => {
  it('runs what an effect gives back, to clean up after it', () => {
    const effect = (name: string) =>
      call({
        callee: name,
        target: `pkg:react#${name}`,
        args: [{ kind: 'function', node: 'effect', returns: 'cleanup' }],
        owner: 'Page',
      }).site;
    expect(link(effect('useEffect'), effect('useLayoutEffect')).edges).toEqual([
      'effect invokes cleanup likely',
      'effect invokes cleanup likely',
    ]);
    expect(link(effect('useMemo')).edges).toEqual([]);
  });
});

describe('react: entries', () => {
  const PAGE = 'src/page.jsx#Page';
  const HANDLER = `${PAGE}.fn$0`;
  const graph = graphOf(
    [
      node('src/main.jsx#<module>', 'module-init'),
      node(PAGE, 'function'),
      node(HANDLER, 'function'),
      node(`${PAGE}.toggle`, 'function'),
      node(`${PAGE}.deep`, 'function'),
      node(`${PAGE}.deep.fn$0`, 'function'),
      node('src/api.js#remove', 'function'),
      {
        id: 'pkg:react#startTransition',
        kind: 'external',
        name: 'startTransition',
        module: 'pkg:react',
      },
    ],
    [
      { from: HANDLER, to: 'src/api.js#remove', kind: 'call', at: [3, 0] },
      { from: `${PAGE}.toggle`, to: 'pkg:react#startTransition', kind: 'call', at: [4, 0] },
      { from: `${PAGE}.deep`, to: `${PAGE}.deep.fn$0`, kind: 'invokes', at: [5, 0] },
      { from: `${PAGE}.deep.fn$0`, to: 'src/api.js#remove', kind: 'call', at: [5, 9] },
    ],
  );
  const handing = (prop: string, handler: string) =>
    element(
      `${PAGE}.items.map()$0`,
      {},
      { handed: [{ node: handler, argument: 0, prop, at: [5, 9] }] },
    );
  const names = (...calls: CallSite[]) =>
    react.detect?.({ graph, calls, found: [] }).map((entry) => `${entry.name} -> ${entry.node}`);

  it('starts an app wherever it is mounted', () => {
    const owner = 'src/main.jsx#<module>';
    const root = binding(
      'root',
      call({ callee: 'createRoot', target: 'pkg:react-dom#createRoot' }),
    );
    const mounted = `App start -> ${owner}`;
    expect(
      names(call({ callee: 'root.render', method: 'render', receiver: root, owner }).site),
    ).toEqual([mounted]);
    expect(
      names(call({ callee: 'hydrateRoot', target: 'pkg:react-dom#hydrateRoot', owner }).site),
    ).toEqual([mounted]);
    expect(names(call({ callee: 'chart.render', method: 'render', owner }).site)).toEqual([]);
  });

  it('names an event by its component and what it does', () => {
    expect(names(handing('onClick', HANDLER), handing('onOpenChange', `${PAGE}.deep`))).toEqual([
      `Page · click: remove -> ${HANDLER}`,
      `Page · open change: deep -> ${PAGE}.deep`,
    ]);
  });

  it('leaves out handlers that only set state, and props that are no event', () => {
    expect(names(handing('onClick', `${PAGE}.toggle`), handing('render', HANDLER))).toEqual([]);
  });

  it('lists a handler once, however many elements get it', () => {
    expect(names(handing('onClick', HANDLER), handing('onBlur', HANDLER))).toHaveLength(1);
  });

  it('is unmoved by a plain string', () => {
    expect(names(element(PAGE, { onClick: str('x') }))).toEqual([]);
  });
});
