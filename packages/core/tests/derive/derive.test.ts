import { describe, expect, it } from 'vitest';
import { derive, impact } from '../../src/index.ts';
import { edgeId, external, fn, graphOf } from './helpers.ts';

const route = (node: string, name: string, path: string) => ({
  node,
  name,
  trigger: { kind: 'http' as const, detector: 'express', method: 'POST', path },
});

const L1 = 'src/routes/auth.js#login';
const L2 = 'src/routes/auth.js#logout';
const SVC = 'src/svc.js#svc';
const LOG = 'src/lib/logger.js#log';
const EXT = 'pkg:bcrypt#compare';

const graph = graphOf(
  [fn(L1, { tags: ['x-test:keep'] }), fn(L2), fn(SVC), fn(LOG), external(EXT)],
  [
    { from: L1, to: SVC, at: [2, 0] },
    { from: SVC, to: EXT, at: [3, 0] },
    { from: SVC, to: LOG, at: [4, 0] },
    { from: L2, to: LOG, at: [2, 0] },
  ],
);
const login = route(L1, 'POST /auth/login', '/auth/login');
const logout = route(L2, 'POST /auth/logout', '/auth/logout');
const entries = [login, logout];

describe('derive', () => {
  it('builds actions with their slice, steps and feature', () => {
    expect(derive({ graph, entries }).actions).toEqual([
      {
        id: 'act:POST /auth/login',
        name: 'POST /auth/login',
        feature: 'feat:auth',
        trigger: login.trigger,
        entry: L1,
        nodes: [EXT, L1, SVC],
        steps: [
          { edge: edgeId(L1, [2, 0]), depth: 1 },
          { edge: edgeId(SVC, [3, 0]), depth: 2 },
        ],
      },
      {
        id: 'act:POST /auth/logout',
        name: 'POST /auth/logout',
        feature: 'feat:auth',
        trigger: logout.trigger,
        entry: L2,
        nodes: [L2],
        steps: [],
      },
    ]);
  });

  it('keeps a handler out of the action that registers it', () => {
    const main = 'src/main.js#<module>';
    const server = graphOf(
      [fn(main, { kind: 'module-init' }), fn(L1), fn(SVC)],
      [
        { from: main, to: L1, at: [2, 0], kind: 'invokes' },
        { from: L1, to: SVC, at: [3, 0] },
      ],
    );
    const start = { node: main, name: 'server', trigger: { kind: 'bin' as const, detector: 'b' } };
    const nodes = Object.fromEntries(
      derive({ graph: server, entries: [start, login] }).actions.map((a) => [a.name, a.nodes]),
    );
    expect(nodes).toEqual({ server: [main], 'POST /auth/login': [L1, SVC] });
  });

  it('tags entries and utilities, keeping the tags a node already had', () => {
    const tags = Object.fromEntries(derive({ graph, entries }).nodes.map((n) => [n.id, n.tags]));
    expect(tags).toEqual({
      [EXT]: undefined,
      [LOG]: ['utility'],
      [L1]: ['entry', 'x-test:keep'],
      [L2]: ['entry'],
      [SVC]: undefined,
    });
  });

  it('lists features with the actions in them', () => {
    expect(derive({ graph, entries }).features).toEqual([
      {
        id: 'feat:auth',
        name: 'Auth',
        source: 'route-prefix',
        actions: ['act:POST /auth/login', 'act:POST /auth/logout'],
      },
    ]);
  });

  it('applies config feature rules and the depth limit', () => {
    const result = derive({
      graph,
      entries,
      options: { maxDepth: 1, features: [{ name: 'Sessions', actions: ['*'] }] },
    });
    expect(result.features.map((f) => f.id)).toEqual(['feat:sessions']);
    expect(result.actions[0]?.nodes).toEqual([L1, SVC]);
  });

  it('passes noise options on', () => {
    const result = derive({ graph, entries, options: { noise: { ignore: [] } } });
    expect(result.nodes.find((n) => n.id === LOG)?.tags).toBeUndefined();
    expect(result.actions[0]?.nodes).toContain(LOG);
  });

  it('gives actions that share a name distinct ids', () => {
    const twins = [route(L1, 'list', '/a'), route(L2, 'list', '/b')];
    expect(derive({ graph, entries: twins }).actions.map((a) => a.id)).toEqual([
      'act:list',
      'act:list~2',
    ]);
  });

  it('has no actions or features without entries, and still tags noise by name', () => {
    const result = derive({ graph, entries: [] });
    expect([result.actions, result.features]).toEqual([[], []]);
    expect(result.nodes.filter((n) => n.tags).map((n) => n.id)).toEqual([L1, LOG]);
  });

  it('rejects an entry the graph does not contain', () => {
    expect(() => derive({ graph, entries: [route('nope.js#x', 'x', '/x')] })).toThrow(
      'entry "nope.js#x" is not a node of the graph',
    );
  });
});

describe('actions that share a name', () => {
  const at = (path: string, name = '/login') => ({
    node: `${path}#page`,
    name,
    trigger: { kind: 'ui' as const, detector: 'x' },
  });
  const named = (...entries: ReturnType<typeof at>[]) =>
    derive({
      graph: graphOf(
        entries.map((entry) => fn(entry.node)),
        [],
      ),
      entries,
    }).actions.map(({ id, name }) => `${id} | ${name}`);

  it('say which folder each is from, by the first one that tells them apart', () => {
    expect(
      named(
        at('apps/admin/src/login.tsx'),
        at('apps/web/src/login.tsx'),
        at('apps/web/src/home.tsx', '/'),
      ),
    ).toEqual([
      'act:/ | /',
      'act:/login (admin) | /login (admin)',
      'act:/login (web) | /login (web)',
    ]);
  });

  it('pass over folders whose names say nothing', () => {
    expect(named(at('apps/web/src/lost.tsx'), at('packages/ui/src/lost.tsx'))).toEqual([
      'act:/login (ui) | /login (ui)',
      'act:/login (web) | /login (web)',
    ]);
  });

  it('say the file when they are in one folder', () => {
    expect(named(at('src/a.ts'), at('src/b.ts'))).toEqual([
      'act:/login (a) | /login (a)',
      'act:/login (b) | /login (b)',
    ]);
  });

  it('say the whole path when the file is what they are named after', () => {
    expect(
      named(at('site/journey.js', 'journey'), at('site/src/deep/journey.js', 'journey')),
    ).toEqual([
      'act:journey (deep) | journey (deep)',
      'act:journey (site/journey) | journey (site/journey)',
    ]);
  });

  it('are numbered when nothing tells them apart, on top of what tells some', () => {
    const same = { ...at('src/a.ts'), node: 'src/a.ts#other' };
    expect(named(at('src/a.ts'), same)).toEqual(['act:/login | /login', 'act:/login~2 | /login']);
    const third = { ...at('apps/web/b.ts'), node: 'apps/web/b.ts#other' };
    expect(named(at('apps/admin/a.ts'), at('apps/web/b.ts'), third)).toEqual([
      'act:/login (admin) | /login (admin)',
      'act:/login (web) | /login (web)',
      'act:/login (web)~2 | /login (web)',
    ]);
  });
});

describe('an action with more than one way in', () => {
  const [first, second] = ['src/form.js#a', 'src/form.js#b'];
  const both = {
    graph: graphOf(
      [fn(first), fn(second), fn(SVC), fn(L1)],
      [
        { from: first, to: SVC, at: [1, 0] },
        { from: second, to: SVC, at: [2, 0] },
        { from: second, to: L1, at: [3, 0] },
      ],
    ),
    entries: [{ ...route(first, 'change', '/x'), also: [second] }],
  };

  it('walks the first and holds the others, so a change to any of them finds it', () => {
    const derived = derive(both);
    expect(derived.actions[0]?.nodes).toEqual([first, second, L1, SVC]);
    expect(derived.actions[0]?.steps).toHaveLength(1);
    expect(derived.actions[0]?.also).toEqual([second]);
    expect(derived.nodes.find((item) => item.id === second)?.tags).toEqual(['entry']);
    expect(impact(derived, [{ file: 'src/form.js' }]).actions).toEqual(['act:change']);
  });
});
