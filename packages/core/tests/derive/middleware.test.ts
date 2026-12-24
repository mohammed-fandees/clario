import type { CgraphEdge } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { derive, impact } from '../../src/index.ts';
import { fn, graphOf } from './helpers.ts';

const MAIN = 'src/app.js#<module>';
const GUARD = 'src/guard.js#requireUser';
const TOKEN = 'src/token.js#verify';
const ROLE = 'src/guard.js#requireRole';
const LIST = 'src/users.js#list';
const FIND = 'src/repo.js#find';
const REMOVE = 'src/users.js#remove';
const OPEN = 'src/health.js#health';

const http = (node: string, path: string, before?: string[]) => ({
  node,
  name: `GET ${path}`,
  trigger: { kind: 'http' as const, detector: 'express', method: 'GET', path },
  ...(before ? { before } : {}),
});

const graph = graphOf(
  [
    fn(MAIN, { kind: 'module-init' }),
    ...[GUARD, TOKEN, ROLE, LIST, FIND, REMOVE, OPEN].map((id) => fn(id)),
  ],
  [
    { from: MAIN, to: GUARD, at: [1, 0], kind: 'invokes' },
    { from: MAIN, to: LIST, at: [2, 0], kind: 'invokes' },
    { from: GUARD, to: TOKEN, at: [2, 0] },
    { from: LIST, to: FIND, at: [2, 0] },
  ],
);
const bin = { node: MAIN, name: 'serve', trigger: { kind: 'bin' as const, detector: 'node-bin' } };
const entries = [
  http(LIST, '/users', [GUARD]),
  http(REMOVE, '/users/remove', [GUARD, ROLE]),
  http(OPEN, '/health'),
  bin,
];

const run = (options = {}) => {
  const derived = derive({ graph, entries, options });
  const edges = new Map(derived.edges.map((edge) => [edge.id, edge]));
  const steps = (name: string) =>
    derived.actions
      .find((action) => action.name === name)
      ?.steps.map(({ edge, depth }) => {
        const { from, to, kind } = edges.get(edge) as CgraphEdge;
        const short = (id: string) => id.slice(id.indexOf('#') + 1);
        return `${depth} ${short(from)} ${kind} ${short(to)}`;
      });
  return { derived, steps };
};

describe('middleware in front of an entry', () => {
  it('runs first and hands over with a next edge, with the entry unchanged', () => {
    const { derived, steps } = run();
    expect(steps('GET /users')).toEqual([
      '1 requireUser call verify',
      '1 requireUser next list',
      '2 list call find',
    ]);
    const action = derived.actions.find((a) => a.name === 'GET /users');
    expect(action?.entry).toBe(LIST);
    expect(action?.nodes).toEqual([GUARD, TOKEN, FIND, LIST].sort());
  });

  it('never leads one route into another that shares its middleware', () => {
    expect(run().steps('GET /users/remove')).toEqual([
      '1 requireUser call verify',
      '1 requireUser next requireRole',
      '1 requireRole next remove',
    ]);
    expect(run().steps('GET /health')).toEqual([]);
  });

  it('writes each handover once, in order with the other edges and with unique ids', () => {
    const { derived } = run();
    const next = derived.edges.filter((edge) => edge.kind === 'next');
    expect(next.map((edge) => `${edge.from} ${edge.to} ${edge.confidence}`)).toEqual([
      `${ROLE} ${REMOVE} likely`,
      `${GUARD} ${ROLE} likely`,
      `${GUARD} ${LIST} likely`,
    ]);
    expect(new Set(derived.edges.map((edge) => edge.id)).size).toBe(derived.edges.length);
  });

  it('stays out of the action that sets the app up', () => {
    expect(run().steps('serve')).toEqual([]);
  });

  it('is on the path however many routes share it, unless its name says it is noise', () => {
    const shared = [LIST, REMOVE, OPEN].map((node) => http(node, `/${node}`, [GUARD]));
    const tagged = derive({ graph, entries: shared }).nodes.find((node) => node.id === GUARD);
    expect(tagged?.tags).toBeUndefined();

    const { steps, derived } = run({ noise: { ignore: ['guard'] } });
    expect(derived.nodes.find((node) => node.id === GUARD)?.tags).toEqual(['utility']);
    expect(steps('GET /users/remove')).toEqual([]);
  });

  it('makes a change to it reach the routes behind it and no others', () => {
    const { derived } = run();
    const changed = (file: string) => impact(derived, [{ file }]).actions;
    expect(changed('src/token.js')).toEqual(['act:GET /users', 'act:GET /users/remove']);
    expect(changed('src/repo.js')).toEqual(['act:GET /users']);
    expect(changed('src/health.js')).toEqual(['act:GET /health']);
  });

  it('is passed through without what it calls when it has an action of its own', () => {
    const own = { node: GUARD, name: 'guard', trigger: { kind: 'ui' as const, detector: 'x' } };
    const derived = derive({ graph, entries: [...entries, own] });
    const byId = new Map(derived.edges.map((edge) => [edge.id, edge]));
    const list = derived.actions.find((action) => action.name === 'GET /users');
    expect(list?.steps.map(({ edge }) => byId.get(edge)?.to)).toEqual([LIST, FIND]);
    expect(list?.nodes).toContain(GUARD);
    const guard = derived.actions.find((action) => action.name === 'guard');
    expect(guard?.nodes).toContain(TOKEN);
    expect(impact(derived, [{ file: 'src/token.js' }]).actions).toEqual([
      'act:GET /users',
      'act:GET /users/remove',
      'act:guard',
    ]);
  });

  it('must be a node of the graph', () => {
    const entry = http(LIST, '/users', ['src/gone.js#gone']);
    expect(() => derive({ graph, entries: [entry] })).toThrow('src/gone.js#gone');
  });
});
