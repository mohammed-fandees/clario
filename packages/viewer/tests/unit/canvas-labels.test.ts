import { describe, expect, it } from 'vitest';
import { nodeLabel } from '../../src/canvas/labels.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const node = (id: string) => {
  const found = index.nodesById.get(id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
};
const login = index.actionsById.get('act:POST /auth/login');

describe('nodeLabel', () => {
  it('shows a method by its own name and puts its class on the second line', () => {
    expect(nodeLabel(node('src/services/auth.js#AuthService.login'))).toEqual({
      name: 'login',
      owner: 'AuthService',
    });
  });

  it('shows a plain function with its file as owner', () => {
    expect(nodeLabel(node('src/lib/token.js#signToken'))).toEqual({
      name: 'signToken',
      owner: 'src/lib/token.js',
    });
  });

  it('shows a package function with the package as owner', () => {
    expect(nodeLabel(node('pkg:bcrypt#compare'))).toEqual({ name: 'compare', owner: 'bcrypt' });
  });

  it('names an entry by its action, with the file as owner', () => {
    expect(nodeLabel(node("src/routes/auth.js#router.post('/auth/login')$0"), login)).toEqual({
      name: 'POST /auth/login',
      owner: 'src/routes/auth.js',
    });
  });

  it('drops the $n suffix from an anonymous callback that is not an entry', () => {
    expect(nodeLabel(node("src/routes/auth.js#router.post('/auth/login')$0"))).toEqual({
      name: "router.post('/auth/login')",
      owner: 'src/routes/auth.js',
    });
  });

  it('keeps module-init and dynamic placeholders readable', () => {
    expect(nodeLabel(node('src/routes/auth.js#<module>'))).toEqual({
      name: '<module>',
      owner: 'src/routes/auth.js',
    });
    expect(nodeLabel(node('src/lib/logger.js#<dynamic>')).name).toBe('<dynamic>');
  });
});
