import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph, type EdgeDraft } from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { analyzeProject, jsAdapter } from '../src/index.ts';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const listSources = (root: string, dir = root): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(root, full);
    return [relative(root, full).split('\\').join('/')];
  });

const analyze = (name: string) => {
  const root = join(fixtures, name);
  const result = analyzeProject({ root, files: listSources(root) });
  const source = (edge: EdgeDraft): string => {
    const module = edge.from.slice(0, edge.from.indexOf('#'));
    const [line, column] = edge.at ?? [0, 0];
    const text = readFileSync(join(root, module), 'utf8').split('\n')[line - 1] ?? '';
    return text.slice(column);
  };
  const edgesFrom = (from: string) => result.edges.filter((edge) => edge.from === from);
  const edge = (from: string, to: string, kind: EdgeDraft['kind'] = 'call'): EdgeDraft => {
    const found = result.edges.filter((e) => e.from === from && e.to === to && e.kind === kind);
    if (found.length !== 1) {
      throw new Error(
        `expected one ${kind} edge ${from} -> ${to}, found ${found.length}:\n${result.edges
          .map((e) => `  ${e.from} -${e.kind}-> ${e.to}`)
          .join('\n')}`,
      );
    }
    return found[0] as EdgeDraft;
  };
  const node = (id: string): CgraphNode | undefined => result.nodes.find((n) => n.id === id);
  return { result, source, edgesFrom, edge, node };
};

describe('analyzeProject: direct calls', () => {
  const { result, source, edge, node } = analyze('link-calls');

  it('links a call to a function imported from another file, mapping arguments to parameters', () => {
    const call = edge('src/main.js#run', 'src/math.js#add');
    expect(call).toMatchObject({
      confidence: 'certain',
      args: [
        { expr: 'input.a', param: 'a' },
        { expr: 'input.b', param: 'b' },
      ],
    });
    expect(call.await).toBeUndefined();
    expect(source(call)).toMatch(/^add\(input\.a/);
  });

  it('follows a default import', () => {
    const call = edge('src/main.js#run', 'src/math.js#scale');
    expect(call.args).toEqual([{ expr: 'total', param: 'value' }]);
    expect(source(call)).toMatch(/^scale\(total\)/);
  });

  it('flags awaited calls', () => {
    expect(edge('src/main.js#run', 'src/store.js#Store.save').await).toBe(true);
  });

  it('resolves a method through the inferred type of its receiver: likely in JavaScript', () => {
    const call = edge('src/main.js#run', 'src/store.js#Store.save');
    expect(call.confidence).toBe('likely');
    expect(call.args).toEqual([{ expr: 'scale(total)', param: 'item' }]);
    expect(source(call)).toMatch(/^store\.save\(/);
  });

  it('is certain when TypeScript declares the receiver type', () => {
    const call = edge('src/typed.ts#keep', 'src/store.js#Store.save');
    expect(call).toMatchObject({ confidence: 'certain', args: [{ expr: 'extra', param: 'item' }] });
  });

  it('links `this.method()` inside a class', () => {
    const call = edge('src/store.js#Store.constructor', 'src/store.js#Store.reset');
    expect(call.confidence).toBe('certain');
    expect(source(call)).toMatch(/^this\.reset\(\)/);
  });

  it('links `new X()` to the constructor, from a module-init node for top-level code', () => {
    const construct = edge('src/main.js#<module>', 'src/store.js#Store.constructor', 'new');
    expect(construct.args).toEqual([{ expr: "'main'", param: 'name' }]);
    expect(node('src/main.js#<module>')).toMatchObject({
      kind: 'module-init',
      name: '<module>',
      module: 'src/main.js',
      span: [1, 0, 14, 0],
    });
  });

  it('only adds module-init nodes for modules whose top level calls something', () => {
    expect(node('src/math.js#<module>')).toBeUndefined();
  });

  it('points calls into packages at external nodes named by the import', () => {
    const compare = edge('src/main.js#run', 'pkg:bcrypt#compare');
    expect(compare).toMatchObject({
      await: true,
      confidence: 'certain',
      args: [{ expr: 'input.password' }, { expr: 'input.hash' }],
    });
    expect(edge('src/main.js#run', 'pkg:node:fs/promises#readFile').args).toEqual([
      { expr: "'config.json'" },
    ]);
    expect(node('pkg:bcrypt#compare')).toEqual({
      id: 'pkg:bcrypt#compare',
      kind: 'external',
      name: 'compare',
      module: 'pkg:bcrypt',
    });
  });

  it('produces a graph core can assemble: no dangling or duplicate edges', () => {
    expect(() => assembleGraph(result)).not.toThrow();
  });
});

describe('analyzeProject: call shapes', () => {
  const { edge, edgesFrom } = analyze('link-calls');
  const report = 'src/report.js#report';

  it('follows a default-exported arrow function and members of a namespace import', () => {
    expect(edge(report, 'src/format.js#default').confidence).toBe('certain');
    expect(edge(report, 'pkg:node:path#join').confidence).toBe('certain');
  });

  it('follows a member of a default-exported object to the function it names', () => {
    expect(edge(report, 'src/api.js#ping').confidence).toBe('certain');
  });

  it('never invents an external node inside a project module', () => {
    expect(edgesFrom(report).filter((e) => e.to.startsWith('src/math.js#add.'))).toEqual([]);
  });

  it('links static methods through the class name', () => {
    expect(edge(report, 'src/report.js#Clock.static:now').confidence).toBe('certain');
  });

  it('maps every argument caught by a rest parameter to it, and extra arguments to nothing', () => {
    expect(edge(report, 'src/report.js#sum').args).toEqual([
      { expr: 'rows.length', param: 'values' },
      { expr: 'Clock.now()', param: 'values' },
    ]);
    expect(edge(report, 'src/math.js#add').args).toEqual([
      { expr: '1', param: 'a' },
      { expr: '2', param: 'b' },
      { expr: '3' },
    ]);
  });

  it('shortens long argument text to 40 characters', () => {
    const [, long] = edge(report, 'pkg:node:path#join').args ?? [];
    expect(long?.expr).toBe("'a very long argument that will certain…");
  });

  it('skips constructors that do not exist and globals it cannot see', () => {
    expect(edgesFrom(report).map((e) => e.to)).not.toContain('src/report.js#Plain');
    expect(edgesFrom(report).filter((e) => e.kind === 'new')).toEqual([]);
  });
});

describe('analyzeProject: CommonJS', () => {
  const { edge } = analyze('link-cjs');
  const start = 'src/server.js#module.exports';

  it('follows destructured require and module.exports objects', () => {
    expect(edge(start, 'src/db.js#connect').confidence).toBe('certain');
  });

  it('follows members of a required module', () => {
    expect(edge(start, 'src/config.js#exports.load').confidence).toBe('certain');
  });

  it('follows a required module whose whole export is a function', () => {
    expect(edge('src/index.js#<module>', start).confidence).toBe('certain');
  });

  it('names required packages like imported ones', () => {
    expect(edge(start, 'pkg:express#default').confidence).toBe('certain');
    expect(edge(start, 'pkg:body-parser#json').confidence).toBe('certain');
  });
});

describe('analyzeProject: callbacks', () => {
  const { edgesFrom, source, edge } = analyze('link-callbacks');

  it('records a function passed as an argument, and the callee invoking it', () => {
    const passes = edgesFrom('src/main.js#run').filter(
      (e) => e.kind === 'passes' && e.to === 'src/main.js#log',
    );
    expect(passes.map(source)).toEqual(['log);', 'log);']);
    expect(passes.every((e) => e.confidence === 'certain')).toBe(true);

    const invokes = edge('src/main.js#each', 'src/main.js#log', 'invokes');
    expect(invokes.confidence).toBe('likely');
    expect(source(invokes)).toMatch(/^visit\(item\)/);
  });

  it('treats an inline callback the same way, and links the calls inside it', () => {
    const inline = 'src/main.js#run.each()$0';
    expect(edge('src/main.js#run', inline, 'passes').confidence).toBe('certain');
    expect(edge('src/main.js#each', inline, 'invokes').confidence).toBe('likely');
    expect(edge(inline, 'src/main.js#log').confidence).toBe('certain');
  });

  it('does not claim a callee invokes a function it only stores', () => {
    expect(edgesFrom('src/main.js#later')).toEqual([]);
  });
});

describe('analyzeProject: promise chains', () => {
  it('links .then/.catch/.finally handlers in chain order, after the producing call', () => {
    const { result, source } = analyze('link-promises');
    const chain = assembleGraph(result).edges.filter((e) => e.from === 'src/main.js#load');
    expect(chain.map((e) => [e.kind, e.to])).toEqual([
      ['call', 'src/main.js#fetchUser'],
      ['then', 'src/main.js#show'],
      ['then', 'src/main.js#load.fetchUser().then().catch()$0'],
      ['then', 'src/main.js#load.fetchUser().then().catch().finally()$0'],
    ]);
    expect(chain.map(source)).toEqual([
      expect.stringMatching(/^fetchUser\(\)/),
      expect.stringMatching(/^then\(show\)/),
      expect.stringMatching(/^catch\(/),
      expect.stringMatching(/^finally\(/),
    ]);
    expect(chain.every((e) => e.confidence === 'certain')).toBe(true);
  });
});

describe('analyzeProject: events', () => {
  const { edge, edgesFrom } = analyze('link-events');

  it('pairs emit with on by event name: likely when both receivers have the same type', () => {
    const event = edge('src/main.js#signup', 'src/listeners.js#onSignup', 'event');
    expect(event).toMatchObject({ via: 'signup', confidence: 'likely' });
  });

  it('falls back to a guess when the emitter type is unknown', () => {
    const event = edge('src/main.js#tick', 'src/listeners.js#onTick', 'event');
    expect(event).toMatchObject({ via: 'tick', confidence: 'guess' });
  });

  it('never pairs emitters of two different known types', () => {
    expect(edgesFrom('src/main.js#signup').filter((e) => e.kind === 'event')).toHaveLength(1);
  });

  it('never pairs different event names', () => {
    expect(edgesFrom('src/main.js#tick').filter((e) => e.kind === 'event')).toHaveLength(1);
  });
});

describe('analyzeProject: dynamic calls', () => {
  const { edge, node } = analyze('link-dynamic');

  it('sends computed calls and imports to a dynamic placeholder with unknown confidence', () => {
    expect(edge('src/main.js#dispatch', 'src/main.js#<dynamic>', 'dynamic').confidence).toBe(
      'unknown',
    );
    expect(edge('src/main.js#load', 'src/main.js#<dynamic>', 'dynamic').confidence).toBe('unknown');
    expect(node('src/main.js#<dynamic>')).toEqual({
      id: 'src/main.js#<dynamic>',
      kind: 'dynamic',
      name: '<dynamic>',
      module: 'src/main.js',
    });
  });

  it('resolves element access with a literal key like a property', () => {
    expect(edge('src/main.js#literal', 'src/main.js#handlers.a').confidence).toBe('certain');
  });
});

describe('analyzeProject: functions handed to code outside the project', () => {
  const { edge, edgesFrom, source } = analyze('link-handed-over');
  const show = 'src/main.js#show';
  const invoked = (from: string) =>
    edgesFrom(`src/main.js#${from}`)
      .filter((e) => e.kind === 'invokes')
      .map((e) => [e.to, e.confidence]);

  it('takes the caller as running a callback it gives to a call it cannot see into', () => {
    expect(invoked('list')).toEqual([['src/main.js#list.items.map()$0', 'likely']]);
    expect(invoked('named')).toEqual([[show, 'likely']]);
    expect(source(edge('src/main.js#named', show, 'invokes'))).toMatch(/^show\)/);
  });

  it('does the same for timers and promise executors', () => {
    expect(invoked('later')).toEqual([
      ['src/main.js#later.setTimeout()$0', 'likely'],
      ['src/main.js#later.new Promise()$0', 'likely'],
    ]);
  });

  it('carries the await of the call, also through Promise.all, so the order stays right', () => {
    const tx = 'src/main.js#transaction';
    expect(edge(tx, `${tx}.db.transaction()$0`, 'invokes').await).toBe(true);
    const all = 'src/main.js#parallel';
    expect(edge(all, `${all}.items.map()$0`, 'invokes').await).toBe(true);
    expect(edge('src/main.js#named', show, 'invokes').await).toBeUndefined();
  });

  it('guesses that functions inside an options object or a list are run', () => {
    expect(invoked('options')).toEqual([
      ['src/main.js#options.useQuery().queryFn', 'guess'],
      [show, 'guess'],
      ['src/main.js#options.useQuery().onError', 'guess'],
    ]);
  });

  it('only guesses when a project function takes the callback and is not seen calling it', () => {
    expect(invoked('stored')).toEqual([[show, 'guess']]);
  });

  it('leaves the step to the project function that calls it', () => {
    expect(invoked('relayed')).toEqual([]);
    expect(edge('src/own.js#relay', show, 'invokes').confidence).toBe('likely');
  });

  it('guesses that a listener runs when nothing in the project emits its event', () => {
    expect(invoked('listening')).toEqual([[show, 'guess']]);
  });

  it('does not run a listener that is being removed', () => {
    expect(invoked('cleanup')).toEqual([]);
  });
});

describe('analyzeProject: objects made by packages', () => {
  const { edge, edgesFrom } = analyze('link-instances');

  it('names a call on an instance after the class it was made from', () => {
    const call = edge('src/main.js#users', 'pkg:@prisma/client#PrismaClient.user.findMany');
    expect(call.confidence).toBe('likely');
  });

  it('names a call on the result of a default export by its own path', () => {
    expect(edge('src/main.js#start', 'pkg:express#listen').confidence).toBe('likely');
  });

  it('follows an instance created in another file', () => {
    expect(edge('src/main.js#shared', 'pkg:some-client#connect.send').args).toEqual([
      { expr: "'hello'" },
    ]);
  });

  it('adds nothing for a value taken out of a package result, or for a plain object', () => {
    expect(edgesFrom('src/main.js#state').map((e) => e.to)).toEqual(['pkg:react#useState']);
    expect(edgesFrom('src/main.js#plain')).toEqual([]);
  });
});

describe('analyzeProject: calls through a type', () => {
  const { edgesFrom } = analyze('link-implementations');
  const from = (name: string) =>
    edgesFrom(`src/main.ts#${name}`).map((e) => [e.kind, e.to, e.confidence]);
  const file = 'src/implementations.ts';

  it('goes to the class that implements an interface', () => {
    expect(from('save')).toEqual([['call', `${file}#MemoryRepo.save`, 'likely']]);
  });

  it('guesses between several implementations, subclasses included', () => {
    expect(from('notify')).toEqual([
      ['call', `${file}#Mail.send`, 'guess'],
      ['call', `${file}#LoudMail.send`, 'guess'],
    ]);
  });

  it('records a declared method nobody implements as a call it could not follow', () => {
    expect(from('remove')).toEqual([['dynamic', 'src/main.ts#<dynamic>', 'unknown']]);
  });

  it('records such a call once per function, however often it repeats', () => {
    expect(from('translate')).toEqual([
      ['dynamic', 'src/main.ts#<dynamic>', 'unknown'],
      ['dynamic', 'src/main.ts#<dynamic>', 'unknown'],
    ]);
    expect(edgesFrom('src/main.ts#translate').map((e) => e.via)).toEqual(['text.t', 'text.n']);
  });

  it('follows functions returned in an object, destructured or not', () => {
    const made = 'src/factory.ts#makeCounter';
    expect(from('count').filter(([, to]) => to !== made)).toEqual([
      ['call', 'src/factory.ts#makeCounter.next', 'certain'],
      ['call', 'src/factory.ts#makeCounter.reset', 'likely'],
    ]);
  });

  it('leaves a call to a plain parameter to the callers that pass it', () => {
    expect(from('callback')).toEqual([]);
  });
});

describe('jsAdapter', () => {
  it('implements the core adapter contract', () => {
    expect(jsAdapter.id).toBe('js');
    expect(jsAdapter.extensions).toEqual([
      '.js',
      '.mjs',
      '.cjs',
      '.jsx',
      '.ts',
      '.mts',
      '.cts',
      '.tsx',
    ]);
    const root = join(fixtures, 'link-calls');
    expect(jsAdapter.analyze({ root, files: listSources(root) })).toEqual(
      analyzeProject({ root, files: listSources(root) }),
    );
  });
});

describe('analyzeProject properties', () => {
  it('builds the same graph whatever order the files come in', () => {
    const root = join(fixtures, 'link-calls');
    const files = listSources(root);
    const expected = assembleGraph(analyzeProject({ root, files }));
    fc.assert(
      fc.property(fc.shuffledSubarray(files, { minLength: files.length }), (shuffled) => {
        expect(assembleGraph(analyzeProject({ root, files: shuffled }))).toEqual(expected);
      }),
      { numRuns: 15 },
    );
  });
});
