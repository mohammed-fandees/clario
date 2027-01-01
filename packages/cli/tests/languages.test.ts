import type { LanguageAdapter } from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { packageFolders } from '../src/alias.ts';
import { discoverSources } from '../src/discover.ts';
import { adapterOf, analyzeFiles, LANGUAGES } from '../src/languages.ts';
import { topLevelChanges } from '../src/top-level.ts';
import { writeProject } from './helpers.ts';

const spanned = (module: string, name: string): CgraphNode => ({
  id: `${module}#${name}`,
  kind: 'function',
  name,
  module,
  span: [2, 0, 2, 9],
});

/** A made-up language with nothing in common with JavaScript, to show the CLI assumes neither. */
const toy: LanguageAdapter = {
  id: 'toy',
  extensions: ['.toy'],
  layout: {
    manifest: 'toy.cfg',
    skippedFolders: ['toybox'],
    besideManifest: { drafts: 'drafts' },
    excludes: ['*.sample.toy'],
    entryModule: /^main\.toy$/,
    packageName: (manifest) => /^name = (.+)$/m.exec(manifest)?.[1],
  },
  declarations: (_file, text) => [
    { names: ['LIMIT'], lines: [1, 1], text: text.split('\n')[0] ?? '' },
  ],
  setup: () => [],
  analyze: ({ files }) => ({
    modules: files.map((id) => ({ id, language: 'toy', imports: [], exports: ['play'] })),
    nodes: files.map((id) => spanned(id, 'play')),
    edges: [],
    calls: files.map((module) => ({
      module,
      owner: `${module}#play`,
      callee: 'roll',
      args: [],
      at: [2, 0],
    })),
    programs: [...files],
    active: [...files],
  }),
};
const both = [...LANGUAGES, toy];

const project = () =>
  writeProject({
    'package.json': '{"name":"web"}',
    'src/app.js': 'export function run() { return help(); }\nfunction help() {}\n',
    'game/toy.cfg': 'name = game\n',
    'game/main.toy': 'LIMIT 3\nplay LIMIT\n',
    'game/one.sample.toy': '',
    'game/drafts/old.toy': '',
    'game/levels/drafts/kept.toy': '',
    'game/toybox/lib.toy': '',
    'game/dist/kept.toy': '',
    'notes.txt': '',
  });

describe('a second language', () => {
  it('is told by the extension of a file', () => {
    expect(adapterOf('game/main.toy', both)?.id).toBe('toy');
    expect(adapterOf('src/app.js', both)?.id).toBe('js');
    expect(adapterOf('notes.txt', both)).toBeUndefined();
    expect(adapterOf('game/main.toy')).toBeUndefined();
  });

  it('brings its own rules for which files to read', () => {
    const skipped: string[] = [];
    const files = discoverSources(
      project(),
      { include: [], exclude: [] },
      (folder, reason) => skipped.push(`${folder} ${reason}`),
      both,
    );
    expect(files).toEqual([
      'game/dist/kept.toy',
      'game/levels/drafts/kept.toy',
      'game/main.toy',
      'src/app.js',
    ]);
    expect(skipped).toEqual(['game/drafts/ drafts']);
  });

  it('shares one graph with the others, each file read by its own adapter', () => {
    const { graph, calls, programs, active } = analyzeFiles(
      { root: project(), files: ['game/main.toy', 'src/app.js'] },
      both,
    );
    expect(graph.modules.map((module) => `${module.id} ${module.language}`)).toEqual([
      'game/main.toy toy',
      'src/app.js javascript',
    ]);
    expect(graph.edges.map((edge) => edge.to)).toEqual(['src/app.js#help']);
    expect(calls.map((site) => site.callee).sort()).toEqual(['help', 'roll']);
    expect(programs).toEqual(['game/main.toy']);
    expect(active).toEqual(['game/main.toy']);
  });

  it('is not asked when it has no files', () => {
    const silent: LanguageAdapter = {
      ...toy,
      analyze: () => {
        throw new Error('asked');
      },
    };
    const { graph } = analyzeFiles({ root: project(), files: ['src/app.js'] }, [
      ...LANGUAGES,
      silent,
    ]);
    expect(graph.modules).toHaveLength(1);
  });

  it('names its packages from its own manifest', () => {
    const modules = [{ id: 'game/main.toy' }, { id: 'src/app.js' }];
    expect([...packageFolders(project(), modules, both)]).toEqual([
      ['game', 'game'],
      ['web', ''],
    ]);
  });

  it('says what a change outside every function touches', () => {
    const doc = {
      modules: [{ id: 'game/main.toy', language: 'toy', hash: 'sha1:0', imports: [], exports: [] }],
      nodes: [spanned('game/main.toy', 'play')],
    };
    const changes = [{ file: 'game/main.toy', lines: [1, 1] as const }];
    expect(topLevelChanges(project(), doc, changes, both)).toEqual([
      { file: 'game/main.toy', names: ['LIMIT'], readers: ['game/main.toy#play'] },
    ]);
  });
});
