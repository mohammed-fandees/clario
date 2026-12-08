import { describe, expect, it } from 'vitest';
import { comparePaths } from '../src/issues.ts';

describe('comparePaths', () => {
  it('orders array indexes numerically, not as text', () => {
    expect(['/nodes/10', '/nodes/2', '/nodes/1'].sort(comparePaths)).toEqual([
      '/nodes/1',
      '/nodes/2',
      '/nodes/10',
    ]);
  });

  it('puts a parent before its children and keeps sections alphabetical', () => {
    expect(['/nodes/1/span', '/edges/0', '/nodes/1', ''].sort(comparePaths)).toEqual([
      '',
      '/edges/0',
      '/nodes/1',
      '/nodes/1/span',
    ]);
  });
});
