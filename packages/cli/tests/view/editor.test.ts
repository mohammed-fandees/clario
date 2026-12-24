import { describe, expect, it } from 'vitest';
import { editorCommand, openInEditor, windowsProgram } from '../../src/view/editor.ts';

const FILE = '/work/app/src/a b.js';

describe('editorCommand', () => {
  it('defaults to VS Code, going to the line', () => {
    expect(editorCommand({}, FILE, 12)).toEqual({
      command: 'code',
      args: ['--goto', `${FILE}:12`],
    });
  });

  it('prefers CLARIO_EDITOR over VISUAL over EDITOR', () => {
    expect(editorCommand({ EDITOR: 'a', VISUAL: 'b', CLARIO_EDITOR: 'c' }, FILE, 1).command).toBe(
      'c',
    );
    expect(editorCommand({ EDITOR: 'a', VISUAL: 'b' }, FILE, 1).command).toBe('b');
    expect(editorCommand({ EDITOR: 'a' }, FILE, 1).command).toBe('a');
  });

  it('ignores an empty setting', () => {
    expect(editorCommand({ CLARIO_EDITOR: '  ', EDITOR: 'a' }, FILE, 1).command).toBe('a');
  });

  it('keeps flags the user put on the command', () => {
    expect(editorCommand({ CLARIO_EDITOR: 'code -r' }, FILE, 4)).toEqual({
      command: 'code',
      args: ['-r', '--goto', `${FILE}:4`],
    });
  });

  it.each([
    ['cursor', ['--goto', `${FILE}:7`]],
    ['codium', ['--goto', `${FILE}:7`]],
    ['subl', [`${FILE}:7`]],
    ['zed', [`${FILE}:7`]],
    ['notepad', [FILE]],
  ])('knows how %s takes a line', (name, args) => {
    expect(editorCommand({ CLARIO_EDITOR: name }, FILE, 7).args).toEqual(args);
  });

  it('fills {file} and {line} in a template, leaving other arguments alone', () => {
    expect(editorCommand({ CLARIO_EDITOR: 'ed +{line} {file}' }, FILE, 9)).toEqual({
      command: 'ed',
      args: ['+9', FILE],
    });
  });

  it('passes the file as one argument, whatever characters it holds', () => {
    const odd = '/work/a; rm -rf x $(id) `id` "q".js';
    const { args } = editorCommand({ CLARIO_EDITOR: 'code' }, odd, 2);
    expect(args).toEqual(['--goto', `${odd}:2`]);
  });
});

describe('windowsProgram', () => {
  const env = { PATH: 'C:\\bin;"C:\\Apps\\VS Code\\bin"', PATHEXT: '.EXE;.CMD' };
  const has =
    (...files: string[]) =>
    (file: string) =>
      files.includes(file);

  it('finds the program behind a .cmd launcher, which Windows starts only through a shell', () => {
    const exists = has('C:\\Apps\\VS Code\\bin\\code.cmd', 'C:\\Apps\\VS Code\\Code.exe');
    expect(windowsProgram('code', env, exists)).toBe('C:\\Apps\\VS Code\\Code.exe');
  });

  it('looks further up for editors that nest their launcher deeper', () => {
    const root = 'C:\\Apps\\cursor';
    const exists = has(`${root}\\resources\\app\\bin\\cursor.cmd`, `${root}\\Cursor.exe`);
    const path = { PATH: `${root}\\resources\\app\\bin` };
    expect(windowsProgram('cursor', path, exists)).toBe(`${root}\\Cursor.exe`);
  });

  it('reads Path, the way Windows spells it', () => {
    const exists = has('C:\\v\\bin\\code.cmd', 'C:\\v\\Code.exe');
    expect(windowsProgram('code', { Path: 'C:\\v\\bin' }, exists)).toBe('C:\\v\\Code.exe');
  });

  it('leaves a command it does not know, or cannot find, as it is', () => {
    expect(windowsProgram('notepad', env, () => false)).toBe('notepad');
    expect(windowsProgram('code', env, () => false)).toBe('code');
    expect(windowsProgram('D:\\x\\Code.exe', env, () => true)).toBe('D:\\x\\Code.exe');
  });
});

describe('openInEditor', () => {
  const fakeSpawn = (outcome: 'spawn' | 'error') => {
    const calls: { command: string; args: string[]; options: Record<string, unknown> }[] = [];
    const spawnProcess = ((command: string, args: string[], options: Record<string, unknown>) => {
      calls.push({ command, args, options });
      const handlers: Record<string, (arg?: Error) => void> = {};
      queueMicrotask(() =>
        outcome === 'spawn' ? handlers.spawn?.() : handlers.error?.(new Error('ENOENT')),
      );
      return {
        once(event: string, handler: (arg?: Error) => void) {
          handlers[event] = handler;
        },
        unref() {},
      };
    }) as unknown as typeof import('node:child_process').spawn;
    return { calls, spawnProcess };
  };

  it('runs the editor without a shell, with the file as a single argument', async () => {
    const { calls, spawnProcess } = fakeSpawn('spawn');
    const odd = '/work/a; rm -rf x $(id).js';
    await openInEditor({}, odd, 5, spawnProcess);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.options.shell).toBe(false);
    expect(calls[0]?.args).toEqual(['--goto', `${odd}:5`]);
  });

  it('rejects when the editor cannot start', async () => {
    const { spawnProcess } = fakeSpawn('error');
    await expect(openInEditor({}, '/a.js', 1, spawnProcess)).rejects.toThrow('ENOENT');
  });
});
