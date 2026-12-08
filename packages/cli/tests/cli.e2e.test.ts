import { readFile } from 'node:fs/promises';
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
