import type { CgraphAction } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { impact } from '../../src/index.ts';
import { external, fn, graphOf } from './helpers.ts';

const H1 = 'src/routes.js#login';
const H2 = 'src/routes.js#signup';
const SVC = 'src/svc.js#create';
const INNER = 'src/svc.js#create.inner';
const HELPER = 'src/lib/util.js#hash';
const LOG = 'src/lib/logger.js#log';
const EXT = 'pkg:bcrypt#compare';

const graph = graphOf(
  [
    fn(H1, { span: [1, 0, 5, 1] }),
    fn(H2, { span: [7, 0, 12, 1] }),
    fn(SVC, { span: [1, 0, 20, 1] }),
    fn(INNER, { span: [10, 2, 14, 3] }),
    fn(HELPER, { span: [3, 0, 6, 1] }),
    fn(LOG, { span: [1, 0, 3, 1] }),
    external(EXT),
  ],
  [
    { from: H1, to: SVC, at: [2, 2] },
    { from: H2, to: SVC, at: [8, 2] },
    { from: SVC, to: HELPER, at: [5, 2] },
    { from: SVC, to: LOG, at: [6, 2] },
    { from: SVC, to: EXT, at: [7, 2] },
    { from: SVC, to: INNER, at: [9, 2] },
    { from: H2, to: H1, at: [11, 2], kind: 'passes' },
  ],
);

const action = (id: string, feature: string, entry: string, nodes: string[]): CgraphAction => ({
  id,
  name: id.slice(4),
  feature,
  trigger: { kind: 'http', detector: 'express' },
  entry,
  nodes,
  steps: [],
});

const doc = {
  nodes: graph.nodes,
  edges: graph.edges,
  actions: [
    action('act:login', 'feat:auth', H1, [H1, SVC, HELPER, EXT]),
    action('act:signup', 'feat:accounts', H2, [H2, SVC, HELPER, EXT]),
  ],
};

describe('impact', () => {
  it('maps a changed line range to the nodes it touches, and on to actions and features', () => {
    const result = impact(doc, [{ file: 'src/lib/util.js', lines: [4, 4] }]);
    expect(result.changed).toEqual([HELPER]);
    expect(result.actions).toEqual(['act:login', 'act:signup']);
    expect(result.features).toEqual(['feat:accounts', 'feat:auth']);
  });

  it('lists every node that can reach the change, the change included', () => {
    expect(impact(doc, [{ file: 'src/lib/util.js', lines: [4, 4] }]).affected).toEqual([
      HELPER,
      H1,
      H2,
      SVC,
    ]);
  });

  it('reaches an action through callers when its slice hides the changed node', () => {
    const result = impact(doc, [{ file: 'src/lib/logger.js', lines: [2, 2] }]);
    expect(result.changed).toEqual([LOG]);
    expect(result.actions).toEqual(['act:login', 'act:signup']);
  });

  it('only counts the actions that reach the change', () => {
    const result = impact(doc, [{ file: 'src/routes.js', lines: [8, 9] }]);
    expect(result.changed).toEqual([H2]);
    expect(result.actions).toEqual(['act:signup']);
    expect(result.features).toEqual(['feat:accounts']);
  });

  it('does not follow edges that only pass a function along', () => {
    const result = impact(doc, [{ file: 'src/routes.js', lines: [1, 2] }]);
    expect(result.affected).toEqual([H1]);
    expect(result.actions).toEqual(['act:login']);
  });

  it('blames the nested function, not the one around it, for a change inside it', () => {
    expect(impact(doc, [{ file: 'src/svc.js', lines: [11, 12] }]).changed).toEqual([INNER]);
  });

  it('touches both when the range covers the nested function and the code around it', () => {
    expect(impact(doc, [{ file: 'src/svc.js', lines: [9, 16] }]).changed).toEqual([SVC, INNER]);
  });

  it('blames the outer function when the range starts before the nested one or ends after it', () => {
    expect(impact(doc, [{ file: 'src/svc.js', lines: [9, 12] }]).changed).toEqual([SVC, INNER]);
    expect(impact(doc, [{ file: 'src/svc.js', lines: [12, 16] }]).changed).toEqual([SVC, INNER]);
  });

  it('keeps both of two nodes that share a span', () => {
    const twin = { ...fn('src/twin.js#a', { span: [1, 0, 3, 1] }) };
    const other = { ...fn('src/twin.js#b', { span: [1, 0, 3, 1] }) };
    const result = impact({ nodes: [twin, other], edges: [], actions: [] }, [
      { file: 'src/twin.js', lines: [2, 2] },
    ]);
    expect(result.changed).toEqual(['src/twin.js#a', 'src/twin.js#b']);
  });

  it('terminates on calls that go round in a circle', () => {
    const ring = graphOf(
      [fn('r.js#a', { span: [1, 0, 3, 1] }), fn('r.js#b', { span: [5, 0, 8, 1] })],
      [
        { from: 'r.js#a', to: 'r.js#b', at: [2, 0] },
        { from: 'r.js#b', to: 'r.js#a', at: [6, 0] },
      ],
    );
    const result = impact({ nodes: ring.nodes, edges: ring.edges, actions: [] }, [
      { file: 'r.js', lines: [6, 6] },
    ]);
    expect(result.affected).toEqual(['r.js#a', 'r.js#b']);
  });

  it('counts a range that touches the first or last line of a span, and no other', () => {
    expect(impact(doc, [{ file: 'src/routes.js', lines: [5, 7] }]).changed).toEqual([H1, H2]);
    expect(impact(doc, [{ file: 'src/routes.js', lines: [6, 6] }]).changed).toEqual([]);
  });

  it('rejects a range that ends before it starts', () => {
    expect(() => impact(doc, [{ file: 'src/routes.js', lines: [9, 4] }])).toThrow(
      'Changed lines for "src/routes.js" run backwards: 9-4',
    );
  });

  it('takes every node of a file when no lines are given', () => {
    expect(impact(doc, [{ file: 'src/routes.js' }]).changed).toEqual([H1, H2]);
  });

  it('merges several changed spans', () => {
    const result = impact(doc, [
      { file: 'src/routes.js', lines: [1, 1] },
      { file: 'src/lib/logger.js' },
    ]);
    expect(result.changed).toEqual([LOG, H1]);
  });

  it('returns nothing for a file the graph does not know', () => {
    expect(impact(doc, [{ file: 'README.md', lines: [1, 9] }])).toEqual({
      changed: [],
      affected: [],
      actions: [],
      features: [],
      unmapped: [],
    });
  });

  it('names changed functions no action is known to run', () => {
    const lost = fn('src/lost.js#lost', { span: [1, 0, 3, 1] });
    const caller = fn('src/lost.js#caller', { span: [5, 0, 7, 1] });
    const edges = graphOf([], [{ from: caller.id, to: lost.id, at: [6, 0] }]).edges;
    const wider = {
      ...doc,
      nodes: [...doc.nodes, lost, caller],
      edges: [...doc.edges, ...edges],
    };
    const result = impact(wider, [
      { file: 'src/lost.js', lines: [2, 2] },
      { file: 'src/lib/logger.js', lines: [2, 2] },
    ]);
    expect(result.changed).toEqual([LOG, lost.id]);
    expect(result.unmapped).toEqual([lost.id]);
  });

  it('does not blame the code that registers a handler for a change in the handler', () => {
    const main = 'src/main.js#<module>';
    const nodes = [fn(main, { kind: 'module-init' }), fn(H1, { tags: ['entry'] })];
    const { edges } = graphOf(nodes, [{ from: main, to: H1, at: [2, 0], kind: 'invokes' }]);
    const actions = [
      action('act:server', 'feat:main', main, [main]),
      action('act:login', 'feat:auth', H1, [H1]),
    ];
    const result = impact({ nodes, edges, actions }, [{ file: 'src/routes.js', lines: [2, 2] }]);
    expect(result.actions).toEqual(['act:login']);
  });
});

describe('impact: nodes the caller knows changed', () => {
  it('treats them as changed and follows their callers to the actions', () => {
    const result = impact(doc, [], [HELPER]);
    expect(result.changed).toEqual([HELPER]);
    expect(result.actions).toEqual(['act:login', 'act:signup']);
  });

  it('ignores an id that is not in the graph', () => {
    expect(impact(doc, [], ['src/nowhere.js#ghost'])).toMatchObject({ changed: [], actions: [] });
  });
});
