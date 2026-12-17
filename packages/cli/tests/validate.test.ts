import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, copyFixture } from './helpers.ts';

const scanned = async () => {
  const dir = copyFixture('express-auth');
  await clario(['scan'], { cwd: dir });
  return dir;
};

describe('clario validate', () => {
  it('exits 0 for a valid file', async () => {
    const dir = await scanned();
    const result = await clario(['validate', 'project.cgraph'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('project.cgraph is valid');
  });

  it('checks ./project.cgraph when no file is named', async () => {
    const dir = await scanned();
    expect((await clario(['validate'], { cwd: dir })).code).toBe(0);
  });

  it('exits 1 and lists each issue with where it is', async () => {
    const dir = await scanned();
    const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
    doc.edges[0].to = 'src/nowhere.js#ghost';
    doc.stats.edges = 99;
    writeFileSync(join(dir, 'broken.cgraph'), JSON.stringify(doc));

    const result = await clario(['validate', 'broken.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('broken.cgraph has 2 problems');
    expect(result.stderr).toContain('/edges/0/to: ');
    expect(result.stderr).toContain('/stats/edges: ');
  });

  it('rejects a span that ends before it starts and an edge id that is not its hash', async () => {
    const dir = await scanned();
    const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
    doc.nodes[0].span = [10, 5, 2, 0];
    const old = doc.edges[0].id;
    doc.edges[0].id = 'e:ffff';
    for (const action of doc.actions) {
      for (const step of action.steps) if (step.edge === old) step.edge = 'e:ffff';
    }
    writeFileSync(join(dir, 'forged.cgraph'), JSON.stringify(doc));

    const result = await clario(['validate', 'forged.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('forged.cgraph has 2 problems');
    expect(result.stderr).toContain('/edges/0/id: is "e:ffff"');
    expect(result.stderr).toContain('/nodes/0/span: ends at 2:0, before it starts at 10:5');
  });

  it('uses the singular for one problem', async () => {
    const dir = await scanned();
    const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
    doc.stats.edges = 99;
    writeFileSync(join(dir, 'one.cgraph'), JSON.stringify(doc));
    const result = await clario(['validate', 'one.cgraph'], { cwd: dir });
    expect(result.stderr).toContain('one.cgraph has 1 problem:');
  });

  it('exits 1 for a file that is not JSON', async () => {
    const dir = await scanned();
    writeFileSync(join(dir, 'bad.cgraph'), 'not json');
    const result = await clario(['validate', 'bad.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('bad.cgraph is not valid JSON');
  });

  it('exits 1 for a file that is missing, and points at scan', async () => {
    const dir = await scanned();
    const result = await clario(['validate', 'missing.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Can't read missing.cgraph");
    expect(result.stderr).toContain('clario scan');
  });

  it('exits 1 for a major version it does not read', async () => {
    const dir = await scanned();
    const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
    doc.formatVersion = '2.0.0';
    writeFileSync(join(dir, 'v2.cgraph'), JSON.stringify(doc));
    const result = await clario(['validate', 'v2.cgraph'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('supports 1.x only');
  });

  it('uses exit code 2, not 1, for a usage mistake', async () => {
    const dir = await scanned();
    const unknown = await clario(['frobnicate'], { cwd: dir });
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain('Unknown command');
    expect(unknown.stderr).toContain('clario --help');

    const none = await clario([], { cwd: dir });
    expect(none.code).toBe(2);

    const missing = await clario(['query', 'callers'], { cwd: dir });
    expect(missing.code).toBe(2);
  });
});

describe('clario --help and --version', () => {
  it('lists every command with a one-line description', async () => {
    const result = await clario(['--help'], { cwd: process.cwd() });
    expect(result.code).toBe(0);
    for (const name of ['scan', 'validate', 'query', 'context', 'impact']) {
      expect(result.stdout).toContain(name);
    }
  });

  it('shows help for one command', async () => {
    const result = await clario(['scan', '--help'], { cwd: process.cwd() });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('--out');
  });

  it('prints the version', async () => {
    const result = await clario(['--version'], { cwd: process.cwd() });
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
