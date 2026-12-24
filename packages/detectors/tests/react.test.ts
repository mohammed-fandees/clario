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

  it('leaves out a handler whose name only says the event again', () => {
    expect(names(handing('onDeep', `${PAGE}.deep`))).toEqual([`Page · deep -> ${PAGE}.deep`]);
    const again = 'src/page.jsx#Page.handleSubmit';
    const submitting = graphOf(
      [node(PAGE, 'function'), node(again, 'function'), node('src/api.js#save', 'function')],
      [{ from: again, to: 'src/api.js#save', kind: 'call', at: [3, 0] }],
    );
    const calls = [handing('onSubmit', again)];
    expect(react.detect?.({ graph: submitting, calls, found: [] })[0]?.name).toBe('Page · submit');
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

describe('react: handlers that do the same thing', () => {
  const FORM = 'src/form.jsx#Form';
  const id = (name: string) => `${FORM}.${name}`;
  const graph = graphOf(
    [
      ...['fn$0', 'fn$1', 'fn$2', 'fn$3', 'patch', 'log'].map((name) => ({
        ...node(id(name), 'function'),
        name: `Form.${name}`,
      })),
      node(FORM, 'function'),
      node('src/other.jsx#Form', 'function'),
    ],
    [
      { from: id('fn$0'), to: id('patch'), kind: 'call', at: [1, 0] },
      { from: id('fn$1'), to: id('patch'), kind: 'call', at: [2, 0] },
      { from: id('fn$2'), to: id('patch'), kind: 'call', at: [3, 0] },
      { from: id('fn$2'), to: id('log'), kind: 'call', at: [3, 9] },
      { from: id('fn$3'), to: id('patch'), kind: 'call', at: [4, 0] },
      { from: id('patch'), to: id('log'), kind: 'call', at: [5, 0] },
    ],
  );
  const on = (prop: string, handler: string, owner = FORM) =>
    element(owner, {}, { handed: [{ node: id(handler), argument: 0, prop, at: [5, 9] }] });
  const found = (...calls: CallSite[]) =>
    react
      .detect?.({ graph, calls, found: [] })
      .map(({ name, node: at, also = [] }) =>
        [name, at, ...also].map((x) => x.replace(`${FORM}.`, '')).join(' | '),
      );

  it('are one action that knows them all', () => {
    expect(found(on('onChange', 'fn$0'), on('onChange', 'fn$1'))).toEqual([
      'Form · change: patch | fn$0 | fn$1',
    ]);
  });

  it('start at the function itself when one element is given it directly', () => {
    expect(found(on('onChange', 'fn$0'), on('onChange', 'patch'))).toEqual([
      'Form · change: patch | patch | fn$0',
    ]);
  });

  it('stay apart when they do more, on another event, or in another component', () => {
    expect(
      found(
        on('onChange', 'fn$0'),
        on('onChange', 'fn$2'),
        on('onBlur', 'fn$1'),
        on('onChange', 'fn$3', 'src/other.jsx#Form'),
      ),
    ).toEqual([
      'Form · change: patch | fn$0',
      'Form · change: patch | fn$2',
      'Form · blur: patch | fn$1',
      'Form · change: patch | fn$3',
    ]);
  });
});
