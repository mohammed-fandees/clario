import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { sliceLines } from '@clario/host-bridge';
import { Hono } from 'hono';
import { PathMissing, PathRejected, resolveInside } from './paths.ts';
import { createMapStatus } from './status.ts';

export interface ViewAppOptions {
  /** The project folder. `/api/source` and `/api/open` never reach outside it. */
  root: string;
  graphFile: string;
  /** The built viewer. */
  assetsDir: string;
  openEditor: (file: string, line: number) => Promise<void>;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_LINE = 10_000_000;
const MAX_OPEN_BODY_BYTES = 4096;

/** The request's JSON, or 'too-large' once it passes the limit; the rest of the stream is never read. */
async function readJsonLimited(request: Request, limit: number): Promise<unknown> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) return 'too-large';
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return 'too-large';
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function positiveInt(raw: string | undefined): number | undefined | null {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 1 && value <= MAX_LINE ? value : null;
}

/** The hashes of the inline scripts in the page, so only those run and an injected one doesn't. */
function inlineScriptHashes(assetsDir: string): string[] {
  let page: string;
  try {
    page = readFileSync(join(assetsDir, 'index.html'), 'utf8');
  } catch {
    return [];
  }
  const hashes: string[] = [];
  for (const [, attributes, body] of page.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\bsrc\s*=/.test(attributes ?? '')) {
      hashes.push(
        `'sha256-${createHash('sha256')
          .update(body ?? '')
          .digest('base64')}'`,
      );
    }
  }
  return hashes;
}

/**
 * Style attributes set by the UI can't be hashed, so styles allow inline; scripts, which can run
 * code, do not.
 */
const policyFor = (assetsDir: string) =>
  [
    "default-src 'none'",
    `script-src 'self' ${inlineScriptHashes(assetsDir).join(' ')}`.trimEnd(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');

/** Whether any part of the path is hidden (`.env`, `.git/config`, `.ssh/id_rsa`). */
const isHidden = (file: string) =>
  file.split(/[\\/]+/).some((part) => part.startsWith('.') && part !== '.');

const normalise = (file: string) =>
  file
    .split(/[\\/]+/)
    .filter((part) => part !== '' && part !== '.')
    .join('/');

/** The files the map names. The map is read on each call, so a rescan shows up without a restart. */
async function listedFiles(graphFile: string): Promise<Set<string>> {
  try {
    const doc = JSON.parse(await readFile(graphFile, 'utf8')) as { modules?: { id?: unknown }[] };
    const ids = (doc.modules ?? []).map((module) => module.id);
    return new Set(ids.filter((id): id is string => typeof id === 'string').map(normalise));
  } catch {
    return new Set();
  }
}

export function createViewApp({ root, graphFile, assetsDir, openEditor }: ViewAppOptions): Hono {
  const app = new Hono();
  const policy = policyFor(assetsDir);
  const mapStatus = createMapStatus(root, graphFile);

  app.use('*', async (c, next) => {
    const url = new URL(c.req.url);
    // A page on another site can point its own name at 127.0.0.1; only our own names get in.
    if (!LOCAL_HOSTS.has(url.hostname)) return c.text('Forbidden', 403);
    const origin = c.req.header('origin');
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && origin !== url.origin) {
      return c.text('Forbidden', 403);
    }
    await next();
    c.header('content-security-policy', policy);

    c.header('x-frame-options', 'DENY');
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
  });

  app.get('/api/graph', async (c) => {
    try {
      const body = await readFile(graphFile);
      return c.body(new Uint8Array(body), 200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
    } catch {
      return c.text('The map is not there. Run `clario scan`.', 404);
    }
  });

  app.get('/api/status', async (c) => {
    const status = await mapStatus();
    if (!status) return c.text('There is no readable map.', 404);
    return c.json(status, 200, { 'cache-control': 'no-store' });
  });

  /** The real path of a file the map lists, or a refusal. Nothing else in the folder is served. */
  async function mappedFile(file: string): Promise<string> {
    if (isHidden(file)) throw new PathRejected('Hidden file.');
    const real = await resolveInside(root, file);
    if (!(await listedFiles(graphFile)).has(normalise(file)))
      throw new PathMissing('Not in the map.');
    return real;
  }

  app.get('/api/source', async (c) => {
    const file = c.req.query('file');
    const from = positiveInt(c.req.query('from'));
    const to = positiveInt(c.req.query('to'));
    if (!file || from === null || to === null) return c.text('Bad request', 400);
    try {
      const real = await mappedFile(file);
      if ((await stat(real)).size > MAX_SOURCE_BYTES) return c.text('File too large', 413);
      const text = await readFile(real, 'utf8');
      return c.json({
        file,
        ...sliceLines(text, from ?? 1, to ?? Number.POSITIVE_INFINITY),
      });
    } catch (error) {
      return refusal(c, error);
    }
  });

  app.post('/api/open', async (c) => {
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) {
      return c.text('Send JSON', 415);
    }
    const body = await readJsonLimited(c.req.raw, MAX_OPEN_BODY_BYTES);
    if (body === 'too-large') return c.text('Request too large', 413);
    const { file, line } = (body ?? {}) as { file?: unknown; line?: unknown };
    const wanted = line === undefined ? 1 : line;
    if (
      typeof file !== 'string' ||
      typeof wanted !== 'number' ||
      !Number.isInteger(wanted) ||
      wanted < 1 ||
      wanted > MAX_LINE
    ) {
      return c.text('Bad request', 400);
    }
    let real: string;
    try {
      real = await mappedFile(file);
    } catch (error) {
      return refusal(c, error);
    }
    try {
      await openEditor(real, wanted);
    } catch {
      return c.text("Couldn't open the editor.", 500);
    }
    return c.body(null, 204);
  });

  app.all('/api/*', (c) => c.text('Not found', 404));

  app.get('*', async (c) => {
    let requested: string;
    try {
      requested = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return c.text('Not found', 404);
    }
    const wantsFile = extname(requested) !== '';
    let real: string;
    try {
      real = await resolveInside(assetsDir, wantsFile ? requested.slice(1) : 'index.html');
    } catch {
      return c.text('Not found', 404);
    }
    const isPage = real.endsWith('index.html');
    return c.body(new Uint8Array(await readFile(real)), 200, {
      'content-type': TYPES[extname(real).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': isPage ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
  });

  return app;
}

function refusal(c: { text: (body: string, status: 400 | 404 | 500) => Response }, error: unknown) {
  if (error instanceof PathRejected) return c.text('That path is outside the project.', 400);
  if (error instanceof PathMissing) return c.text('Not found', 404);
  return c.text('Something went wrong.', 500);
}
