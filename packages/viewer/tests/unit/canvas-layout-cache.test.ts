import { describe, expect, it } from 'vitest';
import { loadLayout } from '../../src/canvas/layout-cache.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const action = (id: string) => {
  const found = index.actionsById.get(id);
  if (!found) throw new Error('fixture changed');
  return found;
};

describe('loadLayout', () => {
  it('lays an action out once per map and hands back the same result', () => {
    const login = action('act:POST /auth/login');
    expect(loadLayout(index, login)).toBe(loadLayout(index, login));
  });

  it('keeps layouts of different actions apart', () => {
    expect(loadLayout(index, action('act:POST /auth/login'))).not.toBe(
      loadLayout(index, action('act:POST /auth/logout')),
    );
  });

  it('starts fresh for a reloaded map', () => {
    const login = action('act:POST /auth/login');
    const other = buildGraphIndex(expressAuthGraph());
    expect(loadLayout(other, login)).not.toBe(loadLayout(index, login));
  });

  it('resolves to nodes for every node in scope', async () => {
    const result = await loadLayout(index, action('act:POST /auth/login'));
    expect(result.scope.nodes.length).toBe(result.layout.nodes.size);
  });
});
