import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const ESC = String.fromCharCode(27);

const project = async () => {
  const dir = writeProject({
    'package.json': '{"name":"p"}',
    'src/app.js': [
      "const api = { 'x\\u001b[41m\\nINJECTED line'() { return 1; } };",
      'export function run() { return api["x\\u001b[41m\\nINJECTED line"](); }',
      '',
    ].join('\n'),
  });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  return dir;
};

describe('clario query with hostile names', () => {
  it('prints callers and callees without raw control characters or injected lines', async () => {
    const dir = await project();
    for (const [kind, name] of [
      ['callees', 'src/app.js#run'],
      ['callers', 'src/app.js#api.x\u001b[41m\nINJECTED line'],
    ] as const) {
      const { stdout } = await clario(['query', kind, name], { cwd: dir });
      expect(stdout).not.toContain(ESC);
      expect(stdout.split('\n').filter((line) => line.startsWith('INJECTED'))).toEqual([]);
    }
  });

  it('echoes a name that matches nothing without raw control characters', async () => {
    const dir = await project();
    const result = await clario(['query', 'callers', `nope${ESC}[31m\nINJECTED`], { cwd: dir });
    expect(result.code).not.toBe(0);
    expect(result.stderr).not.toContain(ESC);
    expect(result.stderr.split('\n').filter((line) => line.startsWith('INJECTED'))).toEqual([]);
  });
});
