import { HostBridgeError } from './errors.ts';
import { lineRange } from './lines.ts';
import type { HostBridge, MapStatus, SourceSnippet } from './types.ts';

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface HttpBridgeOptions {
  /** Origin and path prefix of the server. Empty means same origin. */
  baseUrl?: string;
  fetch?: FetchLike;
}

const isSnippet = (value: unknown): value is SourceSnippet =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SourceSnippet).file === 'string' &&
  typeof (value as SourceSnippet).startLine === 'number' &&
  typeof (value as SourceSnippet).text === 'string';

const isNames = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isStatus = (value: unknown): value is MapStatus =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as MapStatus).version === 'string' &&
  isNames((value as MapStatus).changed) &&
  isNames((value as MapStatus).added) &&
  isNames((value as MapStatus).removed);

/** The same response, telling how much of it has been read when its size is known. */
function watched(response: Response, onProgress: (share: number) => void): Response {
  const total = Number(response.headers.get('content-length'));
  // The size of a compressed body says nothing of the bytes that come out of it.
  if (!response.body || !(total > 0) || response.headers.has('content-encoding')) return response;
  let read = 0;
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      read += chunk.byteLength;
      onProgress(Math.min(read / total, 1));
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(counted));
}

/** The browser-side bridge: talks to the `clario view` server over HTTP. */
export function createHttpBridge({
  baseUrl = '',
  fetch: send,
}: HttpBridgeOptions = {}): HostBridge {
  const base = baseUrl.replace(/\/$/, '');
  const doFetch: FetchLike = send ?? ((input, init) => fetch(input, init));

  async function request(path: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, init);
    } catch (cause) {
      throw new HostBridgeError('unavailable', 'Could not reach the Clario server.', { cause });
    }
    if (response.status === 404) throw new HostBridgeError('not-found', `Not found: ${path}`);
    if (!response.ok) {
      throw new HostBridgeError('unavailable', `The Clario server answered ${response.status}.`);
    }
    return response;
  }

  async function json(path: string, onProgress?: (share: number) => void): Promise<unknown> {
    const answer = await request(path);
    const response = onProgress ? watched(answer, onProgress) : answer;
    try {
      return await response.json();
    } catch (cause) {
      throw new HostBridgeError('invalid', `${path} did not return JSON.`, { cause });
    }
  }

  return {
    loadGraph: (onProgress) => json('/api/graph', onProgress),

    async readSource(ref, options) {
      const query = new URLSearchParams({ file: ref.file });
      const range = lineRange(ref, options);
      if (range) {
        query.set('from', String(range.from));
        query.set('to', String(range.to));
      }
      const body = await json(`/api/source?${query}`);
      if (!isSnippet(body)) {
        throw new HostBridgeError(
          'invalid',
          'The server sent a source snippet in an unknown shape.',
        );
      }
      return body;
    },

    async mapStatus() {
      const body = await json('/api/status');
      if (!isStatus(body)) {
        throw new HostBridgeError('invalid', 'The server sent a map status in an unknown shape.');
      }
      return body;
    },

    async openInEditor(ref) {
      await request('/api/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file: ref.file, line: ref.span?.[0] ?? 1 }),
      });
    },
  };
}
