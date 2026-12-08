import { describe, expect, it } from 'vitest';
import { findUtilities } from '../../src/index.ts';
import { external, fn, graphOf } from './helpers.ts';

const handlerIds = (n: number) => Array.from({ length: n }, (_, i) => `routes.js#h${i}`);

/** `n` actions whose handlers each call every helper in `uses`. */
const project = (n: number, uses: string[], helpers = uses.map((id) => fn(id))) => {
  const handlers = handlerIds(n);
  const graph = graphOf(
    [...handlers.map((id) => fn(id)), ...helpers],
    handlers.flatMap((from) =>
      uses.map((to, i) => ({ from, to, at: [i + 1, 0] as [number, number] })),
    ),
  );
  const slices = handlers.map((entry) => ({ entry, nodes: [entry, ...uses] }));
  return { graph, slices };
};

describe('findUtilities', () => {
  it('tags a small leaf helper used by all five of five actions', () => {
    const { graph, slices } = project(5, ['lib.js#helper']);
    expect([...findUtilities(graph, slices)]).toEqual(['lib.js#helper']);
  });

  it.each([
    ['exactly the share of actions asked for', 5, 3, 0, 20, true],
    ['just under the share', 5, 2, 0, 20, false],
    ['exactly the number of actions asked for', 3, 3, 0, 20, true],
    ['exactly the callees allowed', 5, 5, 2, 20, true],
    ['one callee too many', 5, 5, 3, 20, false],
    ['exactly the lines allowed', 5, 5, 0, 20, true],
    ['one line too long', 5, 5, 0, 21, false],
  ])('%s', (_label, actionCount, using, callees, lines, tagged) => {
    const helper = 'lib.js#helper';
    const targets = Array.from({ length: callees }, (_, i) => `lib.js#t${i}`);
    const base = project(
      actionCount,
      [helper],
      [fn(helper, { span: [1, 0, lines, 1] }), ...targets.map((id) => fn(id))],
    );
    const graph = graphOf(base.graph.nodes, [
      ...base.graph.edges.map((e) => ({ from: e.from, to: e.to, at: e.at as [number, number] })),
      ...targets.map((to, i) => ({ from: helper, to, at: [i + 1, 0] as [number, number] })),
    ]);
    const slices = base.slices.map((slice, i) =>
      i < using ? slice : { ...slice, nodes: [slice.entry] },
    );
    expect(findUtilities(graph, slices).has(helper)).toBe(tagged);
  });

  it('keeps a helper used by only some of the actions', () => {
    const { graph, slices } = project(5, ['lib.js#helper']);
    const some = slices.map((slice, i) => (i < 2 ? slice : { ...slice, nodes: [slice.entry] }));
    expect(findUtilities(graph, some).size).toBe(0);
  });

  it('keeps a helper that too few actions exist to share', () => {
    const { graph, slices } = project(2, ['lib.js#helper']);
    expect(findUtilities(graph, slices).size).toBe(0);
  });

  it('keeps a shared function that fans out into more work', () => {
    const helper = 'lib.js#helper';
    const targets = ['lib.js#t0', 'lib.js#t1', 'lib.js#t2'];
    const base = project(
      5,
      [helper],
      [helper, ...targets].map((id) => fn(id)),
    );
    const graph = graphOf(base.graph.nodes, [
      ...base.graph.edges.map((e) => ({ from: e.from, to: e.to, at: e.at as [number, number] })),
      ...targets.map((to, i) => ({ from: helper, to, at: [i + 1, 0] as [number, number] })),
    ]);
    expect(findUtilities(graph, base.slices).has(helper)).toBe(false);
  });

  it('keeps a long shared function', () => {
    const { graph, slices } = project(
      5,
      ['lib.js#helper'],
      [fn('lib.js#helper', { span: [1, 0, 80, 1] })],
    );
    expect(findUtilities(graph, slices).size).toBe(0);
  });

  it('tags what the ignore list names, even when only one action uses it', () => {
    const { graph, slices } = project(5, ['src/lib/logger.js#log']);
    const one = slices.map((slice, i) => (i === 0 ? slice : { ...slice, nodes: [slice.entry] }));
    expect([...findUtilities(graph, one)]).toEqual(['src/lib/logger.js#log']);
  });

  it('matches ignore words as whole name parts, not as pieces of other words', () => {
    const ids = ['src/auth.js#debugger', 'src/auth.js#assertAdmin', 'src/auth.js#catalog'];
    const { graph, slices } = project(
      3,
      ids,
      ids.map((id) => fn(id, { span: [1, 0, 99, 1] })),
    );
    expect([...findUtilities(graph, slices)]).toEqual(['src/auth.js#assertAdmin']);
  });

  it('takes its own ignore list', () => {
    const { graph, slices } = project(
      3,
      ['src/metrics.js#count'],
      [fn('src/metrics.js#count', { span: [1, 0, 99, 1] })],
    );
    expect(findUtilities(graph, slices).size).toBe(0);
    expect([...findUtilities(graph, slices, { ignore: ['metrics'] })]).toEqual([
      'src/metrics.js#count',
    ]);
  });

  it('does not read the folders a file sits in as names: src/console/users.js is not noise', () => {
    const id = 'src/console/users.js#listUsers';
    const { graph, slices } = project(5, [id], [fn(id, { span: [1, 0, 99, 1] })]);
    const one = slices.map((slice, i) => (i === 0 ? slice : { ...slice, nodes: [slice.entry] }));
    expect(findUtilities(graph, one).size).toBe(0);
  });

  it('still reads the file name: src/console/debug.js is noise', () => {
    const id = 'src/console/debug.js#dump';
    const { graph, slices } = project(5, [id], [fn(id, { span: [1, 0, 99, 1] })]);
    const one = slices.map((slice, i) => (i === 0 ? slice : { ...slice, nodes: [slice.entry] }));
    expect([...findUtilities(graph, one)]).toEqual([id]);
  });

  it('never tags an entry or an external', () => {
    const logger = 'src/logger.js#log';
    const graph = graphOf([fn(logger), external('pkg:debug#debug')], []);
    const slices = [{ entry: logger, nodes: [logger, 'pkg:debug#debug'] }];
    expect(findUtilities(graph, slices).size).toBe(0);
  });

  it('tags nothing in a project without actions', () => {
    expect(findUtilities(graphOf([fn('lib.js#helper')], []), []).size).toBe(0);
  });
});
