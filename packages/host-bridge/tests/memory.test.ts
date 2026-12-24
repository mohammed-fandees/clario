import { describe, expect, it } from 'vitest';
import { createMemoryBridge, HostBridgeError, sliceLines } from '../src/index.ts';

const text = ['one', 'two', 'three', 'four', 'five'].join('\n');

describe('sliceLines', () => {
  it('returns the 1-based inclusive range with its real start line', () => {
    expect(sliceLines(text, 2, 3)).toEqual({ startLine: 2, text: 'two\nthree' });
  });

  it('clamps the range to the file', () => {
    expect(sliceLines(text, -4, 99)).toEqual({ startLine: 1, text });
  });

  it('returns an empty snippet when the range lies past the end', () => {
    expect(sliceLines(text, 9, 12)).toEqual({ startLine: 6, text: '' });
  });
});

describe('createMemoryBridge', () => {
  const graph = { formatVersion: '1.0.0' };
  const opened: Array<{ file: string; line: number }> = [];
  const bridge = createMemoryBridge({
    graph,
    sources: { 'src/a.js': text },
    onOpen: (target) => opened.push(target),
  });

  it('loads the graph it was given', async () => {
    await expect(bridge.loadGraph()).resolves.toBe(graph);
  });

  it('reads a span with one line of context on each side by default', async () => {
    await expect(bridge.readSource({ file: 'src/a.js', span: [3, 0, 3, 5] })).resolves.toEqual({
      file: 'src/a.js',
      startLine: 2,
      text: 'two\nthree\nfour',
    });
  });

  it('honours the requested context', async () => {
    const snippet = await bridge.readSource(
      { file: 'src/a.js', span: [3, 0, 3, 5] },
      { context: 0 },
    );
    expect(snippet).toEqual({ file: 'src/a.js', startLine: 3, text: 'three' });
  });

  it('returns the whole file when there is no span', async () => {
    const snippet = await bridge.readSource({ file: 'src/a.js' });
    expect(snippet.text).toBe(text);
  });

  it('rejects an unknown file with a not-found error', async () => {
    await expect(bridge.readSource({ file: 'nope.js' })).rejects.toMatchObject({
      name: 'HostBridgeError',
      code: 'not-found',
    });
  });

  it('reports the file and line it was asked to open', async () => {
    await bridge.openInEditor({ file: 'src/a.js', span: [4, 2, 6, 1] });
    expect(opened).toEqual([{ file: 'src/a.js', line: 4 }]);
  });

  it('opens line 1 when there is no span', async () => {
    await bridge.openInEditor({ file: 'src/a.js' });
    expect(opened.at(-1)).toEqual({ file: 'src/a.js', line: 1 });
  });

  it('is a HostBridgeError subclass of Error', () => {
    const error = new HostBridgeError('unavailable', 'x');
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('unavailable');
  });
});

describe('mapStatus in memory', () => {
  const graph = {};

  it('is up to date unless told otherwise', async () => {
    await expect(createMemoryBridge({ graph }).mapStatus()).resolves.toEqual({
      version: '1',
      changed: [],
      added: [],
      removed: [],
    });
  });

  it('gives the status of the moment', async () => {
    let version = '1';
    const status = () => ({ version, changed: ['a.js'], added: [], removed: [] });
    const bridge = createMemoryBridge({ graph, status });
    expect((await bridge.mapStatus()).changed).toEqual(['a.js']);
    version = '2';
    expect((await bridge.mapStatus()).version).toBe('2');
  });
});
