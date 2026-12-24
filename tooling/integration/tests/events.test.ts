import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph } from '@clario/core';
import { runPlugins } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { describe, expect, it } from 'vitest';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const edgesFrom = (fixture: string) => {
  const root = join(fixtures, fixture);
  const files = readdirSync(join(root, 'src')).map((file) => `src/${file}`);
  const result = jsAdapter.analyze({ root, files });
  const { graph } = runPlugins({ graph: assembleGraph(result), calls: result.calls });
  return (from: string, ...kinds: string[]) =>
    graph.edges
      .filter((edge) => edge.from.endsWith(`#${from}`) && kinds.includes(edge.kind))
      .map((edge) => `${edge.kind} ${edge.to.split('#')[1]} ${edge.confidence}`);
};

describe('events in code', () => {
  const edges = edgesFrom('link-events');

  it('pairs emit with on: likely for one type, a guess when the type is unknown', () => {
    expect(edges('signup', 'event')).toEqual(['event onSignup likely']);
    expect(edges('tick', 'event')).toEqual(['event onTick guess']);
  });

  it('links listeners registered in a loop over a list', () => {
    expect(edges('leave', 'event')).toEqual(['event onLogout likely']);
  });
});

describe('listeners nobody in the project emits to', () => {
  const edges = edgesFrom('link-handed-over');

  it('guesses that a listener runs, and that a removed one does not', () => {
    expect(edges('listening', 'invokes', 'event')).toEqual(['invokes show guess']);
    expect(edges('cleanup', 'invokes', 'event')).toEqual([]);
  });
});
