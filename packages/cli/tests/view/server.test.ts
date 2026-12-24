import { createHash } from 'node:crypto';

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createViewApp } from '../../src/view/app.ts';
import { fakeAssets, linkDir, project, readJson, writeTree } from './support.ts';

const ORIGIN = 'http://127.0.0.1:4310';

function setup() {
  const { root, outside, graphFile } = project();
  const { dir: assetsDir, secretBeside } = fakeAssets();
  const opened: { file: string; line: number }[] = [];
  const app = createViewApp({
    root,
    graphFile,
    assetsDir,
    openEditor: async (file, line) => {
      opened.push({ file, line });
    },
  });
  const get = (path: string, headers: Record<string, string> = {}) =>
    app.request(`${ORIGIN}${path}`, { headers });
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { app, root, outside, graphFile, assetsDir, secretBeside, opened, get, post };
}

describe('GET /api/graph', () => {
  it('serves the map as JSON', async () => {
    const { get } = setup();
    const res = await get('/api/graph');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await readJson(res)).format).toBe('cgraph');
  });

  it('reads the file again on every request, so a rescan shows up on reload', async () => {
    const { get, graphFile } = setup();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(graphFile, JSON.stringify({ format: 'cgraph', marker: 'second' }));
    expect((await readJson(await get('/api/graph'))).marker).toBe('second');
  });

  it('answers 404 when the map is gone', async () => {
    const { get, graphFile } = setup();
    const { rmSync } = await import('node:fs');
    rmSync(graphFile);
    expect((await get('/api/graph')).status).toBe(404);
  });
});

describe('GET /api/status', () => {
  it('says which files changed since the scan, uncached', async () => {
    const { get, root, graphFile } = setup();
    writeTree(root, { 'src/a.js': 'edited\n' });
    const hash = `sha1:${createHash('sha1').update('before\n').digest('hex')}`;
    writeFileSync(graphFile, JSON.stringify({ modules: [{ id: 'src/a.js', hash }] }));
    const res = await get('/api/status');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await readJson(res)).changed).toEqual(['src/a.js']);
  });

  it('answers 404 while there is no map to compare with', async () => {
    const { get, graphFile } = setup();
    writeFileSync(graphFile, '{');
    expect((await get('/api/status')).status).toBe(404);
  });
});

describe('GET /api/source', () => {
  it('returns a line range with its first line number', async () => {
    const { get } = setup();
    const res = await get('/api/source?file=src/a.js&from=2&to=3');
    expect(res.status).toBe(200);
    expect(await readJson(res)).toEqual({
      file: 'src/a.js',
      startLine: 2,
      text: 'export const b = 2;\nexport const c = 3;',
    });
  });

  it('returns the whole file when no range is given', async () => {
    const { get } = setup();
    const body = await readJson(await get('/api/source?file=src/a.js'));
    expect(body.startLine).toBe(1);
    expect(String(body.text).startsWith('export const a = 1;')).toBe(true);
  });

  it('ignores a range that is not a number rather than guessing', async () => {
    const { get } = setup();
    expect((await get('/api/source?file=src/a.js&from=abc&to=2')).status).toBe(400);
  });

  it('answers 400 without a file', async () => {
    const { get } = setup();
    expect((await get('/api/source')).status).toBe(400);
  });

  it('answers 404 for a file that is not there', async () => {
    const { get } = setup();
    expect((await get('/api/source?file=src/nope.js')).status).toBe(404);
  });

  it('refuses files too big to be source', async () => {
    const { get } = setup();
    expect((await get('/api/source?file=src/big.js')).status).toBe(413);
  });

  it.each([
    ['parent', '../outside/secret.js'],
    ['buried parent', 'src/../../outside/secret.js'],
    ['encoded dots', '%252e%252e/outside/secret.js'],
    ['absolute posix', '/etc/passwd'],
    ['absolute windows', 'C:\\Windows\\win.ini'],
    ['null byte', 'src/a.js%00.txt'],
  ])('rejects %s with 400 and no content', async (_name, file) => {
    const { get } = setup();
    const res = await get(`/api/source?file=${file}`);
    expect(res.status).toBe(400);
    const body = await res.text();
    expect(body).not.toContain('SECRET');
    expect(body).not.toContain('TOP');
  });

  it('rejects the raw encoded form of dots in the query value', async () => {
    const { get } = setup();
    const res = await get('/api/source?file=%2e%2e%2foutside%2fsecret.js');
    expect(res.status).toBe(400);
  });

  it('refuses dotfiles and .git even though they sit in the served folder', async () => {
    const { get, root } = setup();
    writeTree(root, { '.git/config': '[remote "origin"]\nurl = https://token@example.com\n' });
    for (const file of ['.env', '.git/config']) {
      const res = await get(`/api/source?file=${file}`);
      expect(res.status).toBeGreaterThanOrEqual(400);
      const body = await res.text();
      expect(body).not.toContain('SECRET');
      expect(body).not.toContain('token@');
    }
  });

  it('refuses a dotfile even when the map lists it', async () => {
    const { get, graphFile } = setup();
    writeFileSync(
      graphFile,
      JSON.stringify({ format: 'cgraph', modules: [{ id: '.env' }, { id: 'src/a.js' }] }),
    );
    const res = await get('/api/source?file=.env');
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('SECRET');
  });

  it('serves only files the map lists, not any other file in its folder', async () => {
    const { get, root } = setup();
    writeTree(root, { 'notes/todo.txt': 'unlisted\n', 'src/unlisted.js': 'export const u = 1;\n' });
    for (const file of ['notes/todo.txt', 'src/unlisted.js', 'package.json']) {
      const res = await get(`/api/source?file=${file}`);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain('unlisted');
    }
  });

  it('refuses to open an unlisted file in the editor', async () => {
    const { post, opened, root } = setup();
    writeTree(root, { 'src/unlisted.js': 'export const u = 1;\n' });
    const res = await post('/api/open', { file: 'src/unlisted.js', line: 1 });
    expect(res.status).toBe(404);
    expect(opened).toEqual([]);
  });

  it('rejects a symlink that points out of the project', async () => {
    const { get, root, outside } = setup();
    linkDir(outside, join(root, 'src', 'out'));
    const res = await get('/api/source?file=src/out/secret.js');
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('TOP SECRET');
  });
});

describe('POST /api/open', () => {
  it('opens a project file at a line, with the real path', async () => {
    const { post, opened, root } = setup();
    const res = await post('/api/open', { file: 'src/a.js', line: 3 });
    expect(res.status).toBe(204);
    expect(opened).toHaveLength(1);
    expect(opened[0]?.line).toBe(3);
    expect(opened[0]?.file.endsWith(join('src', 'a.js'))).toBe(true);
    expect(opened[0]?.file.toLowerCase().includes(root.toLowerCase().slice(-12))).toBe(true);
  });

  it('defaults to line 1', async () => {
    const { post, opened } = setup();
    await post('/api/open', { file: 'src/a.js' });
    expect(opened[0]?.line).toBe(1);
  });

  it('refuses a body larger than a request ever needs, without opening anything', async () => {
    const { post, opened } = setup();
    const res = await post('/api/open', {
      file: 'src/a.js',
      line: 1,
      padding: 'x'.repeat(100_000),
    });
    expect(res.status).toBe(413);
    expect(opened).toHaveLength(0);
  });

  it('counts the bytes it reads when the request does not say how long it is', async () => {
    const { app } = setup();
    const chunk = new TextEncoder().encode(`{"file":"src/a.js","padding":"${'x'.repeat(8000)}`);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(sent === 1 ? chunk : new Uint8Array(8000).fill(120));
        if (sent >= 500) controller.close();
      },
    });
    const res = await app.request(`${ORIGIN}/api/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(10);
  });

  it.each([
    ['zero', 0],
    ['negative', -4],
    ['fraction', 1.5],
    ['text', '3; rm -rf /'],
    ['huge', 1e12],
  ])('rejects a line that is %s', async (_name, line) => {
    const { post, opened } = setup();
    expect((await post('/api/open', { file: 'src/a.js', line })).status).toBe(400);
    expect(opened).toHaveLength(0);
  });

  it.each([
    ['parent', '../outside/secret.js'],
    ['absolute posix', '/etc/passwd'],
    ['absolute windows', 'C:\\Windows\\win.ini'],
    ['encoded dots', '%2e%2e/outside/secret.js'],
    ['option-like', '--help'],
    ['shell text', 'src/a.js; calc'],
  ])('never opens %s', async (_name, file) => {
    const { post, opened } = setup();
    const res = await post('/api/open', { file, line: 1 });
    expect([400, 404]).toContain(res.status);
    expect(opened).toHaveLength(0);
  });

  it('never opens a symlink that points out', async () => {
    const { post, opened, root, outside } = setup();
    linkDir(outside, join(root, 'src', 'out'));
    expect((await post('/api/open', { file: 'src/out/secret.js', line: 1 })).status).toBe(400);
    expect(opened).toHaveLength(0);
  });

  it('answers 404 for a file that is not there', async () => {
    const { post, opened } = setup();
    expect((await post('/api/open', { file: 'src/nope.js', line: 1 })).status).toBe(404);
    expect(opened).toHaveLength(0);
  });

  it('answers 400 for a body that is not JSON or has no file', async () => {
    const { post } = setup();
    expect((await post('/api/open', 'not json')).status).toBe(400);
    expect((await post('/api/open', { line: 2 })).status).toBe(400);
    expect((await post('/api/open', { file: 7 })).status).toBe(400);
  });

  it('answers 415 when the body is not declared as JSON, which a plain cross-site form cannot do', async () => {
    const { post, opened } = setup();
    const res = await post('/api/open', { file: 'src/a.js' }, { 'content-type': 'text/plain' });
    expect(res.status).toBe(415);
    expect(opened).toHaveLength(0);
  });

  it('answers 500 with a short message when the editor fails to start', async () => {
    const { root, graphFile, assetsDir } = setup();
    const app = createViewApp({
      root,
      graphFile,
      assetsDir,
      openEditor: async () => {
        throw new Error('spawn code ENOENT at C:\\secret\\place');
      },
    });
    const res = await app.request(`${ORIGIN}/api/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: 'src/a.js' }),
    });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret');
  });
});

describe('who may talk to the server', () => {
  it.each([
    ['another host name (DNS rebinding)', 'http://evil.example:4310/api/graph'],
    ['another ip', 'http://10.0.0.5:4310/api/graph'],
  ])('rejects a request for %s', async (_name, url) => {
    const { get: _get, ...rest } = setup();
    const { root, graphFile, assetsDir } = { ...rest };
    const app = createViewApp({ root, graphFile, assetsDir, openEditor: async () => {} });
    expect((await app.request(url)).status).toBe(403);
  });

  it.each(['http://127.0.0.1:4310/api/graph', 'http://localhost:4310/api/graph'])(
    'accepts %s',
    async (url) => {
      const { root, graphFile, assetsDir } = setup();
      const app = createViewApp({ root, graphFile, assetsDir, openEditor: async () => {} });
      expect((await app.request(url)).status).toBe(200);
    },
  );

  it('rejects a cross-site POST even to a good path', async () => {
    const { post, opened } = setup();
    const res = await post('/api/open', { file: 'src/a.js' }, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(opened).toHaveLength(0);
  });

  it('accepts a POST from its own page', async () => {
    const { post } = setup();
    expect((await post('/api/open', { file: 'src/a.js' }, { origin: ORIGIN })).status).toBe(204);
  });

  it('refuses to be embedded in another page and sends no permissive CORS headers', async () => {
    const { get } = setup();
    const res = await get('/api/graph');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('the viewer files', () => {
  it('serves the page at /', async () => {
    const { get } = setup();
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('<title>Clario</title>');
  });

  it('serves assets with their types', async () => {
    const { get } = setup();
    expect((await get('/assets/app.js')).headers.get('content-type')).toContain('javascript');
    expect((await get('/assets/app.css')).headers.get('content-type')).toContain('text/css');
    expect((await get('/assets/font.woff2')).headers.get('content-type')).toContain('font/woff2');
  });

  it('gives the page for unknown paths without a file extension, so a reload keeps the URL state', async () => {
    const { get } = setup();
    const res = await get('/some/where');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<div id="root">');
  });

  it('answers 404 for a missing asset, not the page', async () => {
    const { get } = setup();
    expect((await get('/assets/missing.js')).status).toBe(404);
  });

  it('does not answer unknown API paths with the page', async () => {
    const { get } = setup();
    expect((await get('/api/nope')).status).toBe(404);
  });

  it.each([
    '/../secret.txt',
    '/assets/../../secret.txt',
    '/%2e%2e/secret.txt',
    '/assets/%2e%2e/%2e%2e/secret.txt',
    '/assets/..%2f..%2fsecret.txt',
    '/assets/..%5c..%5csecret.txt',
  ])('does not serve files outside the viewer folder for %s', async (path) => {
    const { get } = setup();
    const res = await get(path);
    expect(await res.text()).not.toContain('beside the assets');
  });

  it('does not serve the project files as pages', async () => {
    const { get } = setup();
    expect(await (await get('/.env')).text()).not.toContain('SECRET=1');
    expect(await (await get('/src/a.js')).text()).not.toContain('export const a');
  });
});

describe('Content-Security-Policy', () => {
  const policyOf = (res: Response) => res.headers.get('content-security-policy') ?? '';
  const directive = (policy: string, name: string) =>
    policy
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name} `));

  it('comes with the page, the map and the errors', async () => {
    const { get } = setup();
    for (const path of ['/', '/api/graph', '/api/nope']) {
      expect(policyOf(await get(path))).toContain("default-src 'none'");
    }
  });

  it('allows scripts only from the viewer itself, plus the one inline script it ships', async () => {
    const { get } = setup();
    const page = await (await get('/')).text();
    const inline = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '';
    const hash = `'sha256-${createHash('sha256').update(inline).digest('base64')}'`;
    const scripts = directive(policyOf(await get('/')), 'script-src') ?? '';
    expect(scripts).toBe(`script-src 'self' ${hash}`);
  });

  it('does not allow a script that is not in the page the server shipped', async () => {
    const { get } = setup();
    const scripts = directive(policyOf(await get('/')), 'script-src') ?? '';
    const injected = createHash('sha256').update('alert(1)').digest('base64');
    expect(scripts).not.toContain(injected);
    expect(scripts).not.toContain('unsafe-inline');
    expect(scripts).not.toContain('unsafe-eval');
  });

  it('keeps the page out of frames and forms and closes <base>', async () => {
    const policy = policyOf(await setup().get('/'));
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("connect-src 'self'");
  });
});
