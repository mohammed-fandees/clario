import { describe, expect, it } from 'vitest';
import { clario, copyFixture } from './helpers.ts';

const scanned = async () => {
  const dir = copyFixture('express-auth');
  await clario(['scan'], { cwd: dir });
  return dir;
};

describe('options', () => {
  it.each([
    [['scan', '--nope'], '--nope'],
    [['scan', '-z'], '-z'],
    [['scan', '--output=x'], '--output'],
    [['context', '--jsn'], '--jsn'],
    [['query', 'callers', 'signToken', '-jx'], '-x'],
    [['impact', '-b', 'HEAD', '--no-such'], '--no-such'],
    [['impact', '-b', 'HEAD', '--no-base'], '--no-base'],
    [['view', '--host'], '--host'],
  ])('refuses %j with exit code 2', async (args, option) => {
    const result = await clario(args, { cwd: await scanned() });
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`clario ${args[0]} has no option ${option}.`);
  });

  it('lists the options there are', async () => {
    const { stderr } = await clario(['impact', '--jsn'], { cwd: await scanned() });
    expect(stderr).toContain('It takes -b/--base, -j/--json, -m/--markdown.');
  });

  it('asks for options after the command instead of dropping them', async () => {
    const result = await clario(['-j', 'query', 'callers', 'signToken'], { cwd: await scanned() });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Options go after the command: clario query -j');
  });

  it.each([
    [['scan', '-o', 'x.cgraph']],
    [['scan', '-ox.cgraph']],
    [['scan', '--out=x.cgraph']],
    [['query', 'callers', 'signToken', '--json', '--file', 'project.cgraph']],
    [['query', '-jf', 'project.cgraph', 'callers', 'signToken']],
    [['query', 'callers', 'signToken', '--no-json']],
    [['context', 'auth', '-w']],
  ])('takes %j', async (args) => {
    expect(await clario(args, { cwd: await scanned() })).toMatchObject({ code: 0, stderr: '' });
  });

  it('takes the argument after an option as its value, even with a dash', async () => {
    const result = await clario(['query', 'callers', 'signToken', '--file', '--odd'], {
      cwd: await scanned(),
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('--odd');
  });

  it('leaves what follows -- alone', async () => {
    const result = await clario(['context', '--', '--odd'], { cwd: await scanned() });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('called "--odd"');
  });
});
