import { describe, expect, it } from 'vitest';
import { nodeLabel, qualifiedName } from '../../src/canvas/labels.ts';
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

describe('qualifiedName of what has no name of its own', () => {
  const base = { module: 'src/a.js', span: [1, 0, 2, 0] as [number, number, number, number] };

  it('says what a callback belongs to', () => {
    const callback = { ...base, id: 'src/a.js#f.items.map()$0', kind: 'callback' as const };
    expect(qualifiedName({ ...callback, name: 'items.map()$0' })).toBe('callback of items.map');
    expect(qualifiedName({ ...callback, name: "app.on('x')$1" })).toBe("callback of app.on('x')");
    expect(qualifiedName({ ...callback, name: 'onDone' })).toBe('onDone');
  });

  it('calls the placeholder for lost calls what it is', () => {
    const node = { id: 'src/a.js#<dynamic>', kind: 'dynamic' as const, name: '<dynamic>' };
    expect(qualifiedName({ ...node, module: 'src/a.js' })).toBe('Unknown call');
  });
});
