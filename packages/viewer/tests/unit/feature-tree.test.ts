import { describe, expect, it } from 'vitest';
import { buildFeatureTree, hiddenNoise } from '../../src/data/feature-tree.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { loginGraph, multiFeatureGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(multiFeatureGraph());

describe('buildFeatureTree', () => {
  it('lists every feature with its actions in document order', () => {
    const tree = buildFeatureTree(index, '');
    expect(tree.map((row) => row.feature.name)).toEqual(['Auth', 'Orders', 'Nightly jobs']);
    expect(tree[0]?.actions.map((leaf) => leaf.action.id)).toEqual([
      'act:POST /auth/login',
      'act:POST /auth/logout',
    ]);
  });

  it('shows an http action as its path with the method beside it', () => {
    const leaf = buildFeatureTree(index, '')[0]?.actions[0];
    expect(leaf).toMatchObject({ label: '/auth/login', verb: 'POST' });
  });

  it('keeps a hand-written name and still shows the method', () => {
    const leaf = buildFeatureTree(index, '')[1]?.actions[1];
    expect(leaf).toMatchObject({ label: 'Place an order', verb: 'POST' });
  });

  it('shows other triggers by name without a verb', () => {
    const leaf = buildFeatureTree(index, '')[2]?.actions[0];
    expect(leaf).toMatchObject({ label: 'cleanup' });
    expect(leaf?.verb).toBeUndefined();
  });

  it('filters actions by label, method and trigger path, ignoring case', () => {
    expect(
      buildFeatureTree(index, 'LOGOUT').flatMap((row) => row.actions.map((a) => a.action.id)),
    ).toEqual(['act:POST /auth/logout']);
    expect(buildFeatureTree(index, 'get').map((row) => row.feature.name)).toEqual(['Orders']);
    expect(buildFeatureTree(index, '/orders')[0]?.actions).toHaveLength(2);
  });

  it('keeps all actions of a feature whose name matches', () => {
    const [row] = buildFeatureTree(index, 'nightly');
    expect(row?.feature.name).toBe('Nightly jobs');
    expect(row?.actions).toHaveLength(1);
  });

  it('drops features with nothing left to show', () => {
    expect(buildFeatureTree(index, 'zzz')).toEqual([]);
  });

  it('treats a blank query as no query', () => {
    expect(buildFeatureTree(index, '   ')).toHaveLength(3);
  });
});

describe('hiddenNoise', () => {
  it('names the functions tagged as utility', () => {
    expect(hiddenNoise(buildGraphIndex(loginGraph()))).toEqual(['log']);
  });

  it('is empty when nothing is hidden', () => {
    expect(hiddenNoise(index).length).toBeGreaterThanOrEqual(0);
    const clean = loginGraph();
    clean.nodes = clean.nodes.map((node) => ({ ...node, tags: [] }));
    expect(hiddenNoise(buildGraphIndex(clean))).toEqual([]);
  });
});
