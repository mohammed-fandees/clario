import { afterEach, describe, expect, it } from 'vitest';
import { startViewServer, type ViewServer } from '../../src/view/listen.ts';
import { fakeAssets, project, readJson } from './support.ts';

const started: ViewServer[] = [];
afterEach(async () => {
  await Promise.all(started.splice(0).map((server) => server.close()));
});

async function start(port = 0) {
  const { root, graphFile } = project();
  const { dir } = fakeAssets();
  const server = await startViewServer({
    root,
    graphFile,
    assetsDir: dir,
    port,
    openEditor: async () => {},
  });
  started.push(server);
  return server;
}

describe('startViewServer', () => {
  it('listens on 127.0.0.1 only, never on every interface', async () => {
    const server = await start();
    expect(server.address).toBe('127.0.0.1');
    expect(server.url).toBe(`http://127.0.0.1:${server.port}`);
  });

  it('serves real requests', async () => {
    const server = await start();
    const res = await fetch(`${server.url}/api/graph`);
    expect(res.status).toBe(200);
    // The viewer needs the size to say how much has arrived.
    expect(Number(res.headers.get('content-length'))).toBeGreaterThan(0);
    expect((await readJson(res)).format).toBe('cgraph');
  });

  it('refuses a request whose Host is not a local name', async () => {
    const server = await start();
    const { request } = await import('node:http');
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: server.port,
          path: '/api/graph',
          headers: { host: 'evil.example' },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(403);
  });

  it('says plainly when the port is taken', async () => {
    const first = await start();
    await expect(start(first.port)).rejects.toThrow(`Port ${first.port} is already in use`);
  });
});
