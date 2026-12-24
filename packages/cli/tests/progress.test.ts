import { describe, expect, it } from 'vitest';
import { clario, copyFixture, FIXED_NOW, git } from './helpers.ts';

const ERASE = '\r\u001b[K';

/** A clock that moves this many milliseconds each time it is read. */
const clock = (tick: number) => {
  let at = FIXED_NOW.getTime();
  return () => {
    at += tick;
    return new Date(at);
  };
};

const scan = async (tick: number, args: string[] = [], columns = 80) => {
  const cwd = copyFixture('express-auth');
  const drawn: string[] = [];
  const result = await clario(['scan', ...args], {
    cwd,
    clock: clock(tick),
    terminal: { columns, write: (text) => drawn.push(text) },
  });
  return { ...result, drawn };
};

describe('progress in the terminal', () => {
  it('draws a bar for each part of a slow scan, and wipes it before the summary', async () => {
    const { code, drawn, stdout, stderr } = await scan(1000);
    expect(code).toBe(0);
    const text = drawn.join('');
    for (const stage of ['Reading the code', 'Following the calls', 'Working out the paths']) {
      expect(text).toContain(stage);
    }
    expect(text).toMatch(/[█░]+ +\d+%/);
    expect(text).toContain('100%');
    expect(drawn.at(-1)).toBe(ERASE);
    expect(stdout + stderr).not.toContain('█');
  });

  it('never goes back within one part', async () => {
    const { drawn } = await scan(1000);
    const shares = drawn
      .filter((text) => text.includes('Following the calls'))
      .map((text) => Number(/(\d+)%/.exec(text)?.[1]));
    expect(shares.length).toBeGreaterThan(1);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
  });

  it('stays out of the way when the scan is quick', async () => {
    expect((await scan(0)).drawn).toEqual([]);
  });

  it('fits a narrow window, so a line never wraps', async () => {
    const { drawn } = await scan(1000, [], 24);
    for (const text of drawn) expect(text.replace(ERASE, '').length).toBeLessThan(24);
  });

  it('draws nothing where there is no terminal', async () => {
    const result = await clario(['scan'], {
      cwd: copyFixture('express-auth'),
      clock: clock(1000),
    });
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).not.toMatch(/█/);
  });

  it('wipes the bar when the scan fails', async () => {
    const { code, drawn, stderr } = await scan(1000, ['--out', 'src']);
    expect(code).toBe(1);
    expect(stderr).toContain("it's a folder");
    expect(drawn.at(-1)).toBe(ERASE);
  });
});

describe('progress of impact', () => {
  const impact = async (...args: string[]) => {
    const cwd = copyFixture('express-auth');
    git(cwd, 'init', '-q');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-q', '-m', 'init');
    const drawn: string[] = [];
    const { code } = await clario(['impact', '--base', 'HEAD', ...args], {
      cwd,
      clock: clock(1000),
      terminal: { columns: 80, write: (text) => drawn.push(text) },
    });
    expect(code).toBe(0);
    return drawn.join('');
  };

  it('is drawn too', async () => {
    expect(await impact()).toContain('Following the calls');
  });

  it('is left out with --json, which a program reads', async () => {
    expect(await impact('--json')).toBe('');
  });
});
