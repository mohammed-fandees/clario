import { describe, expect, it } from 'vitest';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { loginGraph } from '../fixtures/graphs.ts';

const ENTRY = "src/routes/auth.js#router.post('/auth/login')$0";
const LOGIN = 'src/services/auth.js#AuthService.login';

describe('buildGraphIndex', () => {
  const index = buildGraphIndex(loginGraph());

  it('looks nodes, edges, features and actions up by id', () => {
    expect(index.nodesById.get(LOGIN)?.name).toBe('login');
    expect(index.edgesById.get('e:1a2b')?.to).toBe(LOGIN);
    expect(index.featuresById.get('feat:auth')?.name).toBe('Auth');
    expect(index.actionsById.get('act:POST /auth/login')?.name).toBe('Log in');
  });

  it('lists callees in source order', () => {
    expect(index.callees.get(LOGIN)?.map((edge) => edge.id)).toEqual([
      'e:3c4d',
      'e:5e6f',
      'e:7a8b',
    ]);
  });

  it('lists callers of a node', () => {
    expect(index.callers.get(LOGIN)?.map((edge) => edge.from)).toEqual([ENTRY]);
  });

  it('leaves nodes with no edges out of the caller and callee maps', () => {
    expect(index.callers.has(ENTRY)).toBe(false);
    expect(index.callees.has('pkg:bcrypt#compare')).toBe(false);
  });

  it('maps each node to the actions it takes part in', () => {
    expect(index.actionsByNode.get(LOGIN)).toEqual(['act:POST /auth/login']);
    expect(index.actionsByNode.has('src/lib/logger.js#log')).toBe(false);
  });

  it('keeps the document it was built from', () => {
    expect(index.document.project.name).toBe('shop-api');
  });
});
