import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, copyFixture, withEdgeIds, writeProject } from './helpers.ts';

/** A map with edge kinds and node shapes the express-auth fixture doesn't produce. */
const doc: CgraphDocument = {
  format: 'cgraph',
  formatVersion: '1.0.0',
  generator: { name: 'clario', version: '0.0.0' },
  project: {
    name: 'handmade',
    languages: ['javascript', 'typescript'],
    generatedAt: '2026-12-08T10:00:00Z',
  },
  stats: { modules: 1, nodes: 6, edges: 5, actions: 1, features: 1 },
  features: [{ id: 'feat:jobs', name: 'Jobs', source: 'config', actions: ['act:nightly'] }],
  actions: [
    {
      id: 'act:nightly',
      name: 'nightly',
      feature: 'feat:jobs',
      trigger: { kind: 'cron', detector: 'cron', schedule: '0 0 * * *' },
      entry: 'a.js#run',
      nodes: [
        'a.js#Store.constructor',
        'a.js#after',
        'a.js#run',
        'a.js#onDone',
        '<dynamic>',
        'pkg:x#go',
      ],
      steps: [
        { edge: 'e:0001', depth: 1 },
        { edge: 'e:0002', depth: 1 },
        { edge: 'e:0003', depth: 1 },
        { edge: 'e:0004', depth: 1 },
        { edge: 'e:0005', depth: 1 },
      ],
    },
  ],
  modules: [{ id: 'a.js', language: 'javascript', hash: 'sha1:abc', imports: [], exports: [] }],
  nodes: [
    { id: '<dynamic>', kind: 'dynamic', name: '<dynamic>', module: 'a.js' },
    {
      id: 'a.js#Store.constructor',
      kind: 'constructor',
      name: 'constructor',
      module: 'a.js',
      span: [20, 0, 22, 1],
    },
    { id: 'a.js#after', kind: 'function', name: 'after', module: 'a.js', span: [10, 0, 12, 1] },
    { id: 'a.js#onDone', kind: 'function', name: 'onDone', module: 'a.js', span: [14, 0, 16, 1] },
    { id: 'a.js#run', kind: 'function', name: 'run', module: 'a.js', span: [1, 0, 9, 1] },
    { id: 'pkg:x#go', kind: 'external', name: 'go', module: 'pkg:x' },
  ],
  edges: [
    {
      id: 'e:0001',
      from: 'a.js#run',
      to: 'a.js#Store.constructor',
      kind: 'new',
      at: [2, 0],
      confidence: 'certain',
    },
    {
      id: 'e:0002',
      from: 'a.js#run',
      to: 'a.js#after',
      kind: 'then',
      at: [3, 0],
      confidence: 'certain',
    },
    {
      id: 'e:0003',
      from: 'a.js#run',
      to: 'a.js#onDone',
      kind: 'event',
      at: [4, 0],
      via: 'done',
      confidence: 'guess',
    },
    { id: 'e:0004', from: 'a.js#run', to: '<dynamic>', kind: 'dynamic', confidence: 'unknown' },
    {
      id: 'e:0005',
      from: 'a.js#run',
      to: 'pkg:x#go',
      kind: 'call',
      at: [5, 0],
      confidence: 'certain',
    },
  ],
};

const withDoc = () => {
  const dir = writeProject({ 'map.cgraph': JSON.stringify(withEdgeIds(doc)) });
  return dir;
};

describe('maps with other edge kinds', () => {
  it('context names the kind of each step and the config that grouped the feature', async () => {
    const result = await clario(['context', 'jobs', '--file', 'map.cgraph'], { cwd: withDoc() });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`# Jobs
Feature · 1 action · set in the config

## nightly
Starts at run (a.js:1)
- run -> Store.constructor a.js:20
- run -> after [then] a.js:10
- run -> onDone [event done] a.js:14
- run -> <dynamic> [dynamic] a.js
- run -> x go [external]
`);
  });

  it('context for an action says which feature owns it', async () => {
    const result = await clario(['context', 'nightly', '--file', 'map.cgraph'], { cwd: withDoc() });
    expect(result.stdout.startsWith('# nightly\nAction in Jobs\n')).toBe(true);
  });

  it('the overview lists every language', async () => {
    const result = await clario(['context', '--file', 'map.cgraph'], { cwd: withDoc() });
    expect(result.stdout).toContain('javascript, typescript · 1 feature · 1 action');
  });

  it('query keeps the way an edge was reached: via, no call site, await', async () => {
    const dir = withDoc();
    const result = await clario(
      ['query', 'callees', 'a.js#run', '--json', '--file', 'map.cgraph'],
      { cwd: dir },
    );
    const callees = JSON.parse(result.stdout).callees;
    expect(callees.map((c: { id: string }) => c.id)).toEqual([
      '<dynamic>',
      'a.js#Store.constructor',
      'a.js#after',
      'a.js#onDone',
      'pkg:x#go',
    ]);
    expect(callees[0]).toEqual({ id: '<dynamic>', kind: 'dynamic', confidence: 'unknown' });
    expect(callees[3]).toMatchObject({ kind: 'event', via: 'done', confidence: 'guess' });
  });

  it('query prints a span-less node by its module only, and a callee list in plain text', async () => {
    const dir = withDoc();
    const result = await clario(['query', 'callers', 'pkg:x#go', '--file', 'map.cgraph'], {
      cwd: dir,
    });
    expect(result.stdout).toContain('Callers of go (pkg:x)');
    const out = await clario(['query', 'callees', 'a.js#run', '--file', 'map.cgraph'], {
      cwd: dir,
    });
    expect(out.stdout).toContain('Callees of run (a.js:1)');
    expect(out.stdout).toContain('  go  pkg:x  call');
  });

  it('query orders several callers by name, then call site', async () => {
    const two: CgraphDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        {
          id: 'e:0006',
          from: 'a.js#after',
          to: 'pkg:x#go',
          kind: 'call',
          at: [11, 0],
          confidence: 'certain',
        },
        {
          id: 'e:0007',
          from: 'a.js#run',
          to: 'pkg:x#go',
          kind: 'call',
          at: [6, 3],
          confidence: 'certain',
        },
        {
          id: 'e:0008',
          from: 'a.js#run',
          to: 'pkg:x#go',
          kind: 'call',
          at: [6, 1],
          confidence: 'certain',
        },
      ],
      stats: { ...doc.stats, edges: 8 },
    };
    const dir = writeProject({ 'two.cgraph': JSON.stringify(withEdgeIds(two)) });
    const result = await clario(
      ['query', 'callers', 'pkg:x#go', '--json', '--file', 'two.cgraph'],
      { cwd: dir },
    );
    expect(
      JSON.parse(result.stdout).callers.map(
        (c: { id: string; at: number[] }) => `${c.id}@${c.at.join(':')}`,
      ),
    ).toEqual(['a.js#after@11:0', 'a.js#run@5:0', 'a.js#run@6:1', 'a.js#run@6:3']);
  });
});

describe('names that match more than one function', () => {
  it('lists only the exact name matches, not everything that contains the text', async () => {
    const twin: CgraphDocument = {
      ...doc,
      nodes: [
        ...doc.nodes,
        { id: 'b.js#run', kind: 'function', name: 'run', module: 'a.js', span: [30, 0, 31, 1] },
        {
          id: 'b.js#runner',
          kind: 'function',
          name: 'runner',
          module: 'a.js',
          span: [40, 0, 41, 1],
        },
      ],
      stats: { ...doc.stats, nodes: 8 },
    };
    const dir = writeProject({ 'twin.cgraph': JSON.stringify(withEdgeIds(twin)) });
    const result = await clario(['query', 'callers', 'run', '--file', 'twin.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('"run" matches 2 functions');
    expect(result.stderr).not.toContain('b.js#runner');
  });
});

describe('config shapes', () => {
  const scanWith = async (config: unknown) => {
    const dir = copyFixture('express-auth');
    writeFileSync(join(dir, 'clario.config.json'), JSON.stringify(config));
    return { dir, result: await clario(['scan'], { cwd: dir }) };
  };

  it('include limits the scan to matching files', async () => {
    const { dir, result } = await scanWith({ include: ['src/lib/**'] });
    expect(result.code).toBe(0);
    const modules = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')).modules.map(
      (m: { id: string }) => m.id,
    );
    expect(modules).toEqual(['src/lib/logger.js', 'src/lib/token.js']);
  });

  it('accepts every documented option', async () => {
    const { result } = await scanWith({
      include: ['src/**'],
      exclude: ['src/middleware/**'],
      aliases: { '~': 'src' },
      maxDepth: 3,
      features: [{ name: 'Tokens', files: ['src/lib/*'] }],
      noise: { ignore: ['logger'], minActions: 2, minShare: 0.5, maxFanOut: 1, maxLines: 10 },
    });
    expect(result.code).toBe(0);
  });

  it.each([
    ['an array', '[]', 'clario.config.json must hold a JSON object.'],
    [
      'noise that is not an object',
      '{"noise":[]}',
      '"noise" in clario.config.json must be an object.',
    ],
    [
      'noise.ignore that is not a list',
      '{"noise":{"ignore":1}}',
      '"noise.ignore" in clario.config.json must be a list of strings.',
    ],
    [
      'aliases that are not an object',
      '{"aliases":[]}',
      '"aliases" in clario.config.json must be an object.',
    ],
    [
      'features that are not a list',
      '{"features":{}}',
      '"features" in clario.config.json must be a list.',
    ],
    [
      'a feature that is not an object',
      '{"features":[1]}',
      '"features[0]" in clario.config.json must be an object.',
    ],
    [
      'a feature with bad files',
      '{"features":[{"name":"x","files":1}]}',
      '"features[0].files" in clario.config.json must be a list of strings.',
    ],
    [
      'a feature with bad actions',
      '{"features":[{"name":"x","actions":[1]}]}',
      '"features[0].actions" in clario.config.json must be a list of strings.',
    ],
    [
      'a fractional maxDepth',
      '{"maxDepth":1.5}',
      '"maxDepth" in clario.config.json must be a positive whole number.',
    ],
  ])('rejects %s', async (_label, content, message) => {
    const dir = copyFixture('express-auth');
    writeFileSync(join(dir, 'clario.config.json'), content);
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(message);
  });
});

describe('run', () => {
  it('lets an unexpected error through instead of hiding it as a usage mistake', async () => {
    const dir = copyFixture('express-auth');
    const { run } = await import('../src/run.ts');
    await expect(
      run(['scan'], {
        cwd: dir,
        env: {},
        now: () => new Date(),
        out: () => {
          throw new Error('stdout closed');
        },
        err: () => {},
      }),
    ).rejects.toThrow('stdout closed');
  });
});
