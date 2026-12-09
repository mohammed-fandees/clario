import { describe, expect, it, vi } from 'vitest';
import { layoutGraph } from '../../src/canvas/layout.ts';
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

  it('keeps a layout for each way of merging calls', () => {
    const login = action('act:POST /auth/login');
    expect(loadLayout(index, login, 'runs')).not.toBe(loadLayout(index, login, 'all'));
    expect(loadLayout(index, login, 'all')).toBe(loadLayout(index, login, 'all'));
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

  it('forgets a layout that failed, so asking again tries again', async () => {
    const fresh = buildGraphIndex(expressAuthGraph());
    const login = action('act:POST /auth/login');
    const run = vi
      .fn<typeof layoutGraph>()
      .mockRejectedValueOnce(new Error('worker crashed'))
      .mockImplementation(layoutGraph);

    await expect(loadLayout(fresh, login, 'runs', run)).rejects.toThrow('worker crashed');
    const second = await loadLayout(fresh, login, 'runs', run);
    expect(second.layout.nodes.size).toBeGreaterThan(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps a layout that worked, and does not run it again', async () => {
    const fresh = buildGraphIndex(expressAuthGraph());
    const login = action('act:POST /auth/login');
    const run = vi.fn<typeof layoutGraph>().mockImplementation(layoutGraph);
    await loadLayout(fresh, login, 'runs', run);
    await loadLayout(fresh, login, 'runs', run);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
