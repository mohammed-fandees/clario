import type { DetectedEntry, EdgeDraft, Plugin } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { PLUGINS, runPlugins } from '../src/index.ts';
import { call, graphOf, importer, node } from './helpers.ts';

const RUN = 'src/a.js#run';
const SAVE = 'src/a.js#save';
const LOAD = 'src/a.js#load';
const entry = (id: string): DetectedEntry => ({
  node: id,
  name: id,
  trigger: { kind: 'test', detector: 'probe' },
});

/** `run` hands `save` and `load` to a call, and the adapter guesses it runs them. */
const graph = graphOf(
  [RUN, SAVE, LOAD].map((id) => node(id, 'function')),
  [
    { from: RUN, to: SAVE, kind: 'passes', at: [2, 4] },
    { from: RUN, to: SAVE, kind: 'invokes', at: [2, 4], confidence: 'likely' },
    { from: RUN, to: LOAD, kind: 'invokes', at: [2, 9], confidence: 'likely' },
  ],
  [importer('src/a.js', 'pkg:kit')],
);
const { site } = call({
  callee: 'use',
  owner: RUN,
  at: [2, 0],
  handed: [
    { node: SAVE, argument: 0, at: [2, 4] },
    { node: LOAD, argument: 1, at: [2, 9] },
  ],
});
const edgesWith = (plugin: Plugin) =>
  runPlugins({ graph, calls: [site] }, [plugin]).graph.edges.map(
    (edge) => `${edge.kind} ${edge.from.split('#')[1]} ${edge.to.split('#')[1]}`,
  );

describe('runPlugins', () => {
  it('runs a plugin when a scanned file imports its package, wherever package.json is', () => {
    const plugin = (packages?: string[]): Plugin => ({
      id: 'probe',
      ...(packages ? { packages } : {}),
      detect: () => [entry(RUN)],
    });
    const found = (packages?: string[]) =>
      runPlugins({ graph, calls: [] }, [plugin(packages)]).entries.length;
    expect(found(['other', 'kit'])).toBe(1);
    expect(found(['other'])).toBe(0);
    expect(found(['ki'])).toBe(0);
    expect(found()).toBe(1);
  });

  it('adds the edges a plugin knows about, and keeps the guesses nobody claims', () => {
    const plugin: Plugin = {
      id: 'probe',
      link: () => ({ edges: [{ from: SAVE, to: LOAD, kind: 'call', confidence: 'certain' }] }),
    };
    expect(edgesWith(plugin).sort()).toEqual([
      'call save load',
      'invokes run load',
      'invokes run save',
      'passes run save',
    ]);
  });

  it('takes the guess back for a claimed call, or for one argument of it', () => {
    const claiming = (argument?: number): Plugin => ({
      id: 'probe',
      link: () => ({
        edges: [],
        claims: [{ site, ...(argument === undefined ? {} : { argument }) }],
      }),
    });
    expect(edgesWith(claiming())).toEqual(['passes run save']);
    expect(edgesWith(claiming(1)).sort()).toEqual(['invokes run save', 'passes run save']);
  });

  it('does not repeat an edge the graph has, and keeps ids unique', () => {
    const same: EdgeDraft = {
      from: RUN,
      to: SAVE,
      kind: 'passes',
      at: [2, 4],
      confidence: 'certain',
    };
    const { edges } = runPlugins({ graph, calls: [] }, [
      { id: 'probe', link: () => ({ edges: [same, same] }) },
    ]).graph;
    expect(edges).toHaveLength(3);
    expect(new Set(edges.map((edge) => edge.id)).size).toBe(3);
  });

  it('refuses an edge to a function that does not exist', () => {
    const plugin: Plugin = {
      id: 'probe',
      link: () => ({
        edges: [{ from: RUN, to: 'src/gone.js#x', kind: 'call', confidence: 'guess' }],
      }),
    };
    expect(() => runPlugins({ graph, calls: [] }, [plugin])).toThrow('src/gone.js#x');
  });

  it('shows every plugin the finished graph and what earlier ones found', () => {
    const seen: string[] = [];
    runPlugins({ graph, calls: [site] }, [
      {
        id: 'first',
        detect: ({ graph: finished }) => {
          seen.push(`${finished.edges.length} edges`);
          return [entry(SAVE)];
        },
      },
      {
        id: 'second',
        link: () => ({ edges: [], claims: [{ site }] }),
        detect: ({ found }) => {
          seen.push(...found.map((item) => item.node));
          return [];
        },
      },
    ]);
    expect(seen).toEqual(['1 edges', SAVE]);
  });

  it('sorts entries by node, whatever order they were found in', () => {
    const app = graphOf([
      node('bin/todo.js#<module>', 'module-init'),
      node('src/a.js#zeta', 'function', true),
    ]);
    const { entries } = runPlugins({
      graph: app,
      calls: [],
      packageJson: { name: 'todo', bin: 'bin/todo.js' },
    });
    expect(entries.map((e) => [e.node, e.trigger.detector])).toEqual([
      ['bin/todo.js#<module>', 'node-bin'],
      ['src/a.js#zeta', 'fallback'],
    ]);
    expect(runPlugins({ graph: app, calls: [] }, []).entries).toEqual([]);
  });

  it('keeps fallback last', () => {
    expect(PLUGINS.at(-1)?.id).toBe('fallback');
  });
});
