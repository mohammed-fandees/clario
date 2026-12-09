import { describe, expect, it } from 'vitest';
import { actionScope } from '../../src/canvas/scope.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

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
    expect(login.entry).toBe("src/routes/auth.js#router.post('/auth/login')$0");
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

  it('is small for a one-step action', () => {
    expect(scopeOf('act:POST /auth/logout').nodes).toHaveLength(2);
  });
});
