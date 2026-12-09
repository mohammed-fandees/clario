import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };

// Resolve the binary through package.json so a wrong `bin` path fails here, not after publish.
const binPath = fileURLToPath(new URL(`../${pkg.bin.clario}`, import.meta.url));

const runClario = (args: string[]) => execa('node', [binPath, ...args], { reject: false });

describe('clario binary', () => {
  it('starts with a node shebang so npm can link it as an executable', async () => {
    const source = await readFile(binPath, 'utf8');
    expect(source.startsWith('#!/usr/bin/env node')).toBe(true);
  });

  it('prints the package version for --version', async () => {
    const result = await runClario(['--version']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(pkg.version);
  });

  it('prints usage with the name and description for --help', async () => {
    const result = await runClario(['--help']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('clario');
    expect(result.stdout).toContain(pkg.description);
  });
});

describe('clario binary: the whole flow', () => {
  const fixture = fileURLToPath(new URL('../../../fixtures/js/express-auth', import.meta.url));

  const inCopy = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clario-e2e-'));
    await cp(fixture, dir, { recursive: true });
    return dir;
  };
  const clarioIn = (cwd: string, args: string[]) =>
    execa('node', [binPath, ...args], { cwd, reject: false });

  it('scans, validates and queries a project end to end, with exit codes', async () => {
    const dir = await inCopy();
    try {
      const scan = await clarioIn(dir, ['scan']);
      expect(scan.exitCode).toBe(0);
      const first = await readFile(join(dir, 'project.cgraph'), 'utf8');

      expect((await clarioIn(dir, ['validate'])).exitCode).toBe(0);

      const callers = await clarioIn(dir, ['query', 'callers', 'signToken', '--json']);
      expect(JSON.parse(callers.stdout).callers).toHaveLength(1);

      const context = await clarioIn(dir, ['context', 'auth']);
      expect(context.stdout.startsWith('# Auth')).toBe(true);

      await clarioIn(dir, ['scan']);
      expect(await readFile(join(dir, 'project.cgraph'), 'utf8')).toBe(first);

      expect((await clarioIn(dir, ['nope'])).exitCode).toBe(2);
      expect((await clarioIn(dir, ['validate', 'missing.cgraph'])).exitCode).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('ships its own code: the bundle imports no workspace package', async () => {
    const source = await readFile(binPath, 'utf8');
    expect(source).not.toMatch(/from ["']@clario\//);
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@hono/node-server',
      'citty',
      'hono',
      'typescript',
    ]);
  });
});

describe('clario binary: view', () => {
  it('ships the viewer inside the package and serves it', async () => {
    const fixture = fileURLToPath(new URL('../../../fixtures/js/express-auth', import.meta.url));
    const dir = await mkdtemp(join(tmpdir(), 'clario-view-e2e-'));
    await cp(fixture, dir, { recursive: true });
    await execa('node', [binPath, 'scan'], { cwd: dir });
    const child = execa('node', [binPath, 'view', '--port', '0'], { cwd: dir, reject: false });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let seen = '';
        child.stdout?.on('data', (chunk: Buffer) => {
          seen += chunk.toString();
          const found = /http:\/\/127\.0\.0\.1:\d+/.exec(seen);
          if (found) resolve(found[0]);
        });
        setTimeout(() => reject(new Error(`no url in: ${seen}`)), 15_000);
      });
      const page = await (await fetch(url)).text();
      expect(page).toContain('<div id="root">');
      const script = /src="(\.\/assets\/[^"]+\.js)"/.exec(page)?.[1];
      expect(script).toBeDefined();
      expect((await fetch(`${url}/${script?.slice(2)}`)).status).toBe(200);
    } finally {
      child.kill();
      await child;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
