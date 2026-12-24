import type { CgraphAction, CgraphEdge } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { nodeLabel, qualifiedName } from '../../src/canvas/labels.ts';
import { pathProgress } from '../../src/canvas/path-state.ts';
import { actionScope } from '../../src/canvas/scope.ts';
import { defaultOpen, openTo, visibleNodes } from '../../src/data/folding.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { pathSteps } from '../../src/data/steps.ts';
import { describeCall, describeNode, looseAction } from '../../src/inspector/describe.ts';
import { expressAuthGraph, LONG, longGraph } from '../fixtures/graphs.ts';

const LOGOUT = "src/routes/auth.js#router.post('/auth/logout')$0";
const GUARD = 'src/middleware/session.js#requireUser';
const VERIFY = 'src/lib/token.js#verifyToken';

const index = buildGraphIndex(expressAuthGraph());
const logout = index.actionsById.get('act:POST /auth/logout') as CgraphAction;

describe('a path with middleware', () => {
  it('begins at the middleware and hands over to the entry as a step', () => {
    const start = pathProgress(index, logout, 0);
    expect(start.now).toBe(GUARD);
    expect([...start.reached]).toEqual([GUARD]);
    const kinds = start.stepEdges.map((edge) => edge.kind);
    expect(kinds).toEqual(['call', 'call', 'next', 'call']);
    expect(pathProgress(index, logout, 3).now).toBe(LOGOUT);
  });

  it('is laid out from the middleware, with the entry named after its action', () => {
    const scope = actionScope(index, logout);
    expect(scope.start).toBe(GUARD);
    expect(scope.nodes.slice(0, 2).map(({ node }) => node.id)).toEqual([GUARD, LOGOUT]);
  });

  it('draws only the handover of this action, not those to other routes', () => {
    const doc = expressAuthGraph();
    const other: CgraphEdge = {
      id: 'e:ffff',
      from: GUARD,
      to: "src/routes/auth.js#router.post('/auth/login')$0",
      kind: 'next',
      confidence: 'likely',
    };
    doc.edges.push(other);
    const wider = buildGraphIndex(doc);
    const drawn = actionScope(wider, logout).edges.filter((edge) => edge.kind === 'next');
    expect(drawn.map((edge) => edge.to)).toEqual([LOGOUT]);
  });

  it('leaves the middleware out of the file that registers it', () => {
    const module = index.nodesById.get('src/routes/auth.js#<module>');
    if (!module) throw new Error('fixture changed');
    const setup = { ...looseAction(index, module), steps: [] };
    const drawn = actionScope(index, setup).nodes.map(({ node }) => node.id);
    expect(drawn).not.toContain(GUARD);
    expect(drawn).not.toContain(LOGOUT);
  });

  it('says what each part gets, and what the handover is', () => {
    expect(describeNode(index, logout, GUARD)?.received.missing).toBe('from the request');
    expect(describeNode(index, logout, LOGOUT)?.received.missing).toBe('from the request');
    expect(describeNode(index, logout, VERIFY)?.received.missing).toBe('not passed');
    const next = index.document.edges.find((edge) => edge.kind === 'next') as CgraphEdge;
    expect(describeCall(next)).toEqual({ note: 'runs next' });
  });
});

describe('a long path with middleware', () => {
  const doc = longGraph();
  const guard = 'src/big.js#guard';
  const base = doc.nodes[0];
  const action = doc.actions[0] as CgraphAction;
  if (!base) throw new Error('fixture changed');
  doc.nodes.push(
    { ...base, id: guard, name: 'guard' },
    { ...base, id: 'src/big.js#check', name: 'check' },
  );
  doc.edges.push(
    { id: 'e:aaaa', from: guard, to: 'src/big.js#check', kind: 'call', confidence: 'certain' },
    { id: 'e:bbbb', from: guard, to: LONG.entry, kind: 'next', confidence: 'likely' },
  );
  action.nodes.push(guard, 'src/big.js#check');
  action.steps.unshift({ edge: 'e:aaaa', depth: 1 }, { edge: 'e:bbbb', depth: 1 });
  const long = buildGraphIndex(doc);

  it('shows the entry even with the middleware folded', () => {
    const folded = new Set([LONG.entry]);
    expect(visibleNodes(long, action, folded).has(LONG.entry)).toBe(true);
    expect(visibleNodes(long, action, folded).has('src/big.js#check')).toBe(false);
    expect(pathSteps(long, action, folded).map((step) => step.edge.kind)[0]).toBe('next');
    const scope = actionScope(long, action, 'runs', folded);
    expect(scope.nodes.find(({ node }) => node.id === guard)?.callees).toBe(1);
  });

  it('opens down to a function behind the entry without opening the middleware', () => {
    const open = openTo(long, action, new Set([LONG.entry]), LONG.helper(1, 1));
    expect([...open].sort()).toEqual([LONG.entry, LONG.service(1)].sort());
    expect(defaultOpen(long, action).has(LONG.entry)).toBe(true);
  });
});

describe('a function with no name inside another', () => {
  const unnamed = (path: string) => ({
    id: `src/a.js#${path}`,
    kind: 'function' as const,
    name: path.split('.').at(-1) as string,
    module: 'src/a.js',
    span: [1, 0, 2, 0] as [number, number, number, number],
  });

  it('goes by the function around it', () => {
    expect(nodeLabel(unnamed('exports.asyncHandler.fn$0')).name).toBe('asyncHandler › fn');
    expect(qualifiedName(unnamed('requireRole.fn$0'))).toBe('requireRole › fn');
    expect(nodeLabel(unnamed('a.fn$0.fn$1')).name).toBe('a › fn');
    expect(nodeLabel(unnamed('app.use()$0.fn$0')).name).toBe('app.use() › fn');
    expect(nodeLabel(unnamed('fn$0')).name).toBe('unnamed function');
  });
});
