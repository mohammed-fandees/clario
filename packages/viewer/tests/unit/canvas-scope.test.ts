import { describe, expect, it } from 'vitest';
import { actionScope } from '../../src/canvas/scope.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph, REPEATED_CALL, repeatedCallGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const scopeOf = (id: string) => {
  const action = index.actionsById.get(id);
  if (!action) throw new Error(`no action ${id}`);
  return actionScope(index, action);
};

describe('actionScope', () => {
  const login = scopeOf('act:POST /auth/login');
  const ids = login.nodes.map((entry) => entry.node.id);

  it('starts at the action entry', () => {
    expect(login.start).toBe("src/routes/auth.js#router.post('/auth/login')$0");
  });

  it('holds every node of the action, marked as part of it', () => {
    for (const id of index.actionsById.get('act:POST /auth/login')?.nodes ?? []) {
      expect(login.nodes.find((entry) => entry.node.id === id)?.inAction).toBe(true);
    }
  });

  it('adds what the action calls but left out of its steps, as dimmed context', () => {
    const log = login.nodes.find((entry) => entry.node.name === 'log');
    expect(log).toMatchObject({ inAction: false, noise: true });
  });

  it('does not reach past one hop of context', () => {
    expect(ids).not.toContain('src/lib/logger.js#<dynamic>');
  });

  it('leaves out nodes the action never touches', () => {
    expect(ids).not.toContain('src/middleware/session.js#requireUser');
    expect(ids).not.toContain('pkg:express#Router');
  });

  it('draws calls, not the wiring that passes a function along', () => {
    expect(login.edges.map((edge) => edge.kind)).not.toContain('passes');
  });

  it('leaves out handlers the action registers that have an action of their own', () => {
    const doc = expressAuthGraph();
    const from = 'src/services/auth.js#AuthService.login';
    const to = "src/routes/auth.js#router.post('/auth/logout')$0";
    doc.edges.push({ id: 'e:ffff', from, to, kind: 'invokes', at: [1, 0], confidence: 'likely' });
    const wired = buildGraphIndex(doc);
    const action = wired.actionsById.get('act:POST /auth/login');
    if (!action) throw new Error('fixture changed');
    expect(actionScope(wired, action).nodes.map((entry) => entry.node.id)).not.toContain(to);
  });

  it('keeps each edge once and only between nodes in scope', () => {
    const inScope = new Set(ids);
    const edgeIds = login.edges.map((edge) => edge.id);
    expect(new Set(edgeIds).size).toBe(edgeIds.length);
    for (const edge of login.edges) {
      expect(inScope.has(edge.from) && inScope.has(edge.to)).toBe(true);
    }
  });

  it('keeps the calls a path node makes in source order', () => {
    const fromLogin = login.edges.filter((edge) => edge.from.endsWith('AuthService.login'));
    expect(fromLogin.map((edge) => edge.id)).toEqual(['e:ea52', 'e:b7ce', 'e:0744', 'e:2db3']);
  });

  it('is small for a short action: its middleware, its handler and what they call', () => {
    expect(scopeOf('act:POST /auth/logout').nodes).toHaveLength(5);
  });
});

describe('actionScope with repeated calls', () => {
  const repeated = buildGraphIndex(repeatedCallGraph());
  const action = repeated.actionsById.get(REPEATED_CALL.action);
  if (!action) throw new Error('fixture changed');
  const scope = actionScope(repeated, action, 'all');
  const toFind = scope.edges.filter((edge) => edge.to === 'src/repo/users.js#findByEmail');

  it('draws calls from one function to another as a single arrow', () => {
    expect(toFind).toHaveLength(1);
    expect(toFind[0]?.id).toBe('e:ea52');
  });

  it('counts the calls behind each arrow', () => {
    expect(scope.calls.get('e:ea52')).toEqual([...REPEATED_CALL.edges]);
    expect(scope.calls.get('e:b7ce')).toEqual(['e:b7ce']);
  });

  it('finds the arrow any call belongs to', () => {
    expect(REPEATED_CALL.edges.map((id) => scope.arrowOf.get(id))).toEqual([
      'e:ea52',
      'e:ea52',
      'e:ea52',
    ]);
  });

  it('keeps calls of different kinds apart', () => {
    const doc = repeatedCallGraph();
    const second = doc.edges.find((edge) => edge.id === 'e:ee6d');
    if (!second) throw new Error('fixture changed');
    second.kind = 'new';
    const index = buildGraphIndex(doc);
    const found = index.actionsById.get(REPEATED_CALL.action);
    if (!found) throw new Error('fixture changed');
    const kinds = actionScope(index, found, 'all').edges.filter(
      (edge) => edge.to === 'src/repo/users.js#findByEmail',
    );
    expect(kinds.map((edge) => edge.kind).sort()).toEqual(['call', 'new']);
  });
});

describe('actionScope merging only calls in a row', () => {
  const toFind = 'src/repo/users.js#findByEmail';
  const scopeFor = (graph: ReturnType<typeof repeatedCallGraph>, merge: 'runs' | 'all') => {
    const index = buildGraphIndex(graph);
    const action = index.actionsById.get(REPEATED_CALL.action);
    if (!action) throw new Error('fixture changed');
    return actionScope(index, action, merge);
  };

  it('merges calls that follow each other on the path', () => {
    const scope = scopeFor(repeatedCallGraph(), 'runs');
    expect(scope.edges.filter((edge) => edge.to === toFind)).toHaveLength(1);
    expect(scope.calls.get('e:ea52')).toEqual([...REPEATED_CALL.edges]);
  });

  it('leaves a call alone when other steps come between it and the next', () => {
    const scope = scopeFor(repeatedCallGraph({ separated: true }), 'runs');
    expect(scope.edges.filter((edge) => edge.to === toFind).map((edge) => edge.id)).toEqual([
      'e:ea52',
      'e:ee6d',
    ]);
    expect(scope.calls.get('e:ea52')).toEqual(['e:ea52']);
    expect(scope.calls.get('e:ee6d')).toEqual(['e:ee6d', 'e:ae0a']);
    expect(scope.arrowOf.get('e:ae0a')).toBe('e:ee6d');
  });

  it('merges all of them, whatever comes between, when asked', () => {
    const scope = scopeFor(repeatedCallGraph({ separated: true }), 'all');
    expect(scope.edges.filter((edge) => edge.to === toFind)).toHaveLength(1);
    expect(scope.calls.get('e:ea52')).toEqual([...REPEATED_CALL.edges]);
  });

  it('merges in a row by default', () => {
    const index = buildGraphIndex(repeatedCallGraph({ separated: true }));
    const action = index.actionsById.get(REPEATED_CALL.action);
    if (!action) throw new Error('fixture changed');
    expect(actionScope(index, action).edges.filter((edge) => edge.to === toFind)).toHaveLength(2);
  });
});

describe('actionScope arrow of a merged group', () => {
  const target = 'src/repo/users.js#findByEmail';
  const scopeOf = (doc: ReturnType<typeof repeatedCallGraph>) => {
    const index = buildGraphIndex(doc);
    const action = index.actionsById.get(REPEATED_CALL.action);
    if (!action) throw new Error('fixture changed');
    return actionScope(index, action, 'all');
  };
  const arrowsToTarget = (scope: ReturnType<typeof scopeOf>) =>
    scope.edges.filter((edge) => edge.to === target);

  it('is the call on the path, not an earlier one off it', () => {
    const doc = repeatedCallGraph();
    const onPath = doc.edges.find((edge) => edge.id === 'e:ea52');
    if (!onPath) throw new Error('fixture changed');
    doc.edges.unshift({ ...onPath, id: 'e:off1', confidence: 'guess', at: [1, 1] });
    const scope = scopeOf(doc);
    const [arrow, ...rest] = arrowsToTarget(scope);
    expect(rest).toHaveLength(0);
    expect(arrow?.id).toBe('e:ea52');
    expect(scope.calls.get('e:ea52')).toEqual(['e:off1', ...REPEATED_CALL.edges]);
    expect(scope.arrowOf.get('e:off1')).toBe('e:ea52');
  });

  it('is the most certain call when none is on the path', () => {
    const doc = repeatedCallGraph();
    const action = doc.actions.find((a) => a.id === REPEATED_CALL.action);
    if (!action) throw new Error('fixture changed');
    action.steps = action.steps.filter(
      (step) => !REPEATED_CALL.edges.some((id) => id === step.edge),
    );
    const levels = ['unknown', 'likely', 'certain'] as const;
    REPEATED_CALL.edges.forEach((id, i) => {
      const edge = doc.edges.find((candidate) => candidate.id === id);
      if (edge) edge.confidence = levels[i] ?? 'unknown';
    });
    const scope = scopeOf(doc);
    expect(arrowsToTarget(scope).map((edge) => edge.id)).toEqual(['e:ae0a']);
    expect(scope.arrowOf.get('e:ea52')).toBe('e:ae0a');
  });
});
