import { describe, expect, it } from 'vitest';
import { aborted, clario, copyFixture } from '../helpers.ts';
import { readJson } from './support.ts';

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timed out');
}

describe('clario view', () => {
  it('serves the map and the viewer until stopped, then exits 0', async () => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir });
    const controller = new AbortController();
    let stdout = '';
    const { run } = await import('../../src/run.ts');
    const done = run(['view', '--port', '0'], {
      cwd: dir,
      env: {},
      now: () => new Date(),
      untilStopped: () => aborted(controller.signal),
      out: (text) => {
        stdout += text;
      },
      err: () => {},
    });
    const url = await until(() => /http:\/\/127\.0\.0\.1:\d+/.exec(stdout)?.[0]);
    const graph = await readJson(await fetch(`${url}/api/graph`));
    expect(graph.format).toBe('cgraph');
    const page = await fetch(url);
    expect(await page.text()).toContain('<div id="root">');
    const source = await readJson(
      await fetch(`${url}/api/source?file=src/routes/auth.js&from=1&to=2`),
    );
    expect(source.startLine).toBe(1);
    expect((await fetch(`${url}/api/source?file=../x`)).status).toBe(400);
    expect(stdout).toContain('Ctrl+C');
    controller.abort();
    expect(await done).toBe(0);
    await expect(fetch(`${url}/api/graph`)).rejects.toThrow();
  });

  it('fails with the usual message when there is no map yet', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['view'], { cwd: dir, signal: new AbortController().signal });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('clario scan');
  });

  it.each(['abc', '-1', '70000', '1.5'])('rejects --port %s as a usage error', async (port) => {
    const dir = copyFixture('express-auth');
    await clario(['scan'], { cwd: dir });
    const result = await clario(['view', '--port', port], {
      cwd: dir,
      signal: new AbortController().signal,
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--port');
  });
});
