import { describe, expect, it } from 'vitest';
import { assignColumns } from '../../src/canvas/columns.ts';

const e = (from: string, to: string) => ({ from, to });
const cols = (entry: string, ids: string[], edges: Array<{ from: string; to: string }>) =>
  Object.fromEntries(assignColumns(entry, ids, edges));

describe('assignColumns', () => {
  it('puts a callee in the column right after its caller', () => {
    expect(cols('a', ['a', 'b', 'c'], [e('a', 'b'), e('b', 'c')])).toEqual({ a: 0, b: 1, c: 2 });
  });

  it('puts siblings in the same column', () => {
    expect(cols('a', ['a', 'b', 'c'], [e('a', 'b'), e('a', 'c')])).toEqual({ a: 0, b: 1, c: 1 });
  });

  it('takes the deepest caller when a node has several, so every edge points forward', () => {
    const result = cols('a', ['a', 'b', 'c'], [e('a', 'b'), e('b', 'c'), e('a', 'c')]);
    expect(result).toEqual({ a: 0, b: 1, c: 2 });
  });

  it('handles a diamond', () => {
    const edges = [e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd')];
    expect(cols('a', ['a', 'b', 'c', 'd'], edges).d).toBe(2);
  });

  it('ignores the edge that closes a cycle', () => {
    expect(cols('a', ['a', 'b'], [e('a', 'b'), e('b', 'a')])).toEqual({ a: 0, b: 1 });
  });

  it('survives a self-call', () => {
    expect(cols('a', ['a', 'b'], [e('a', 'a'), e('a', 'b')])).toEqual({ a: 0, b: 1 });
  });

  it('keeps a node that nothing reaches in the first column', () => {
    expect(cols('a', ['a', 'b', 'x'], [e('a', 'b')]).x).toBe(0);
  });

  it('is stable across repeated runs', () => {
    const edges = [e('a', 'b'), e('a', 'c'), e('c', 'd'), e('b', 'd')];
    expect(cols('a', ['a', 'b', 'c', 'd'], edges)).toEqual(cols('a', ['a', 'b', 'c', 'd'], edges));
  });
});
