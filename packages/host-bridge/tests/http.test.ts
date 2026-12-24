import { describe, expect, it } from 'vitest';
import { createHttpBridge } from '../src/index.ts';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

const respond = (body: BodyInit | null, init?: ResponseInit) => async () =>
  new Response(body, init);

const recording = (reply: () => Promise<Response>) => {
  const calls: Call[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return reply();
  };
  return { calls, fetch };
};

describe('createHttpBridge', () => {
  it('loads the graph from /api/graph', async () => {
    const { calls, fetch } = recording(respond(JSON.stringify({ formatVersion: '1.0.0' })));
    const bridge = createHttpBridge({ baseUrl: 'http://host:7000', fetch });
    await expect(bridge.loadGraph()).resolves.toEqual({ formatVersion: '1.0.0' });
    expect(calls[0]?.url).toBe('http://host:7000/api/graph');
  });

  it('tells how much of the map has arrived, up to all of it', async () => {
    const text = JSON.stringify({ filler: 'x'.repeat(5000) });
    const body = new ReadableStream({
      start(controller) {
        for (const half of [text.slice(0, 1000), text.slice(1000)]) {
          controller.enqueue(new TextEncoder().encode(half));
        }
        controller.close();
      },
    });
    const { fetch } = recording(
      respond(body, { headers: { 'content-length': String(text.length) } }),
    );
    const shares: number[] = [];
    const graph = await createHttpBridge({ fetch }).loadGraph((share) => shares.push(share));
    expect(graph).toEqual(JSON.parse(text));
    expect(shares).toEqual([1000 / text.length, 1]);
  });

  it('says nothing of progress when the size is unknown, or is that of a compressed body', async () => {
    const shares: number[] = [];
    for (const headers of [{}, { 'content-length': '1', 'content-encoding': 'gzip' }]) {
      const { fetch } = recording(respond('{"a":1}', { headers: headers as HeadersInit }));
      const graph = await createHttpBridge({ fetch }).loadGraph((share) => shares.push(share));
      expect(graph).toEqual({ a: 1 });
    }
    expect(shares).toEqual([]);
  });

  it('asks how the map compares with the code', async () => {
    const status = { version: '1', changed: ['src/a.js'], added: [], removed: [] };
    const { calls, fetch } = recording(respond(JSON.stringify(status)));
    await expect(createHttpBridge({ fetch }).mapStatus()).resolves.toEqual(status);
    expect(calls[0]?.url).toBe('/api/status');
  });

  it('rejects a status in an unknown shape', async () => {
    const { fetch } = recording(respond('{"version":"1","changed":"src/a.js"}'));
    await expect(createHttpBridge({ fetch }).mapStatus()).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  it('works with a same-origin base', async () => {
    const { calls, fetch } = recording(respond('{}'));
    await createHttpBridge({ fetch }).loadGraph();
    expect(calls[0]?.url).toBe('/api/graph');
  });

  it('asks for the span plus context and parses the snippet', async () => {
    const snippet = { file: 'src/a.js', startLine: 4, text: 'x' };
    const { calls, fetch } = recording(respond(JSON.stringify(snippet)));
    const bridge = createHttpBridge({ fetch });
    await expect(bridge.readSource({ file: 'src/a.js', span: [5, 0, 7, 1] })).resolves.toEqual(
      snippet,
    );
    expect(calls[0]?.url).toBe('/api/source?file=src%2Fa.js&from=4&to=8');
  });

  it('asks for the whole file when there is no span', async () => {
    const { calls, fetch } = recording(
      respond(JSON.stringify({ file: 'a', startLine: 1, text: '' })),
    );
    await createHttpBridge({ fetch }).readSource({ file: 'a' });
    expect(calls[0]?.url).toBe('/api/source?file=a');
  });

  it('posts the file and line to open', async () => {
    const { calls, fetch } = recording(respond(null, { status: 204 }));
    await createHttpBridge({ fetch }).openInEditor({ file: 'src/a.js', span: [9, 0, 9, 4] });
    expect(calls[0]?.url).toBe('/api/open');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ file: 'src/a.js', line: 9 });
  });

  it('maps 404 to not-found', async () => {
    const { fetch } = recording(respond('missing', { status: 404 }));
    await expect(createHttpBridge({ fetch }).readSource({ file: 'x' })).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('maps other failures to unavailable', async () => {
    const { fetch } = recording(respond('boom', { status: 500 }));
    await expect(createHttpBridge({ fetch }).loadGraph()).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('maps a network failure to unavailable', async () => {
    const fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(createHttpBridge({ fetch }).loadGraph()).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('maps a body that is not JSON to invalid', async () => {
    const { fetch } = recording(respond('<html>', { status: 200 }));
    await expect(createHttpBridge({ fetch }).loadGraph()).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  it('maps a snippet with the wrong shape to invalid', async () => {
    const { fetch } = recording(respond(JSON.stringify({ text: 1 })));
    await expect(createHttpBridge({ fetch }).readSource({ file: 'a' })).rejects.toMatchObject({
      code: 'invalid',
    });
  });
});
