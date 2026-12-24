import { type spawn as nodeSpawn, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, extname, win32 } from 'node:path';

export interface EditorCommand {
  command: string;
  args: string[];
}

const GOTO = new Set(['code', 'code-insiders', 'cursor', 'codium', 'windsurf']);
const COLON = new Set(['subl', 'sublime_text', 'zed', 'mate']);

/**
 * What to run to show `file` at `line`. The file is always one argument of its own: nothing here
 * is ever joined into a string for a shell to read.
 */
export function editorCommand(
  env: Readonly<Record<string, string | undefined>>,
  file: string,
  line: number,
): EditorCommand {
  const setting = [env.CLARIO_EDITOR, env.VISUAL, env.EDITOR].find((value) => value?.trim());
  const [command = 'code', ...flags] = (setting ?? 'code').trim().split(/\s+/);
  if (flags.some((flag) => flag.includes('{file}'))) {
    return {
      command,
      args: flags.map((flag) => flag.replaceAll('{file}', file).replaceAll('{line}', String(line))),
    };
  }
  const name = basename(command, extname(command)).toLowerCase();
  if (GOTO.has(name)) return { command, args: [...flags, '--goto', `${file}:${line}`] };
  if (COLON.has(name)) return { command, args: [...flags, `${file}:${line}`] };
  return { command, args: [...flags, file] };
}

/** The program each launcher script starts, and how it is spelled on Windows. */
const WINDOWS_PROGRAMS: Readonly<Record<string, string>> = {
  code: 'Code.exe',
  'code-insiders': 'Code - Insiders.exe',
  cursor: 'Cursor.exe',
  codium: 'VSCodium.exe',
  windsurf: 'Windsurf.exe',
};
/** Cursor keeps its launcher in `resources/app/bin`, three folders below the program. */
const MAX_FOLDERS_UP = 4;

/**
 * On Windows `code` is a `.cmd` script, which only a shell can start, and a shell would read
 * characters in the file name. This finds the program itself, next to or above the script.
 */
export function windowsProgram(
  command: string,
  env: Readonly<Record<string, string | undefined>>,
  exists: (file: string) => boolean = existsSync,
): string {
  const program = WINDOWS_PROGRAMS[command.toLowerCase()];
  if (!program) return command;
  const folders = (env.PATH ?? env.Path ?? '')
    .split(';')
    .map((folder) => folder.trim().replace(/^"(.*)"$/, '$1'));
  for (const folder of folders.filter(Boolean)) {
    if (!exists(win32.join(folder, `${command}.cmd`))) continue;
    let current = folder;
    for (let i = 0; i <= MAX_FOLDERS_UP; i++) {
      const candidate = win32.join(current, program);
      if (exists(candidate)) return candidate;
      current = win32.dirname(current);
    }
  }
  return command;
}

/** Starts the editor and returns once it has launched, or rejects if it could not start. */
export function openInEditor(
  env: Readonly<Record<string, string | undefined>>,
  file: string,
  line: number,
  spawnProcess: typeof nodeSpawn = spawn,
): Promise<void> {
  const { command: wanted, args } = editorCommand(env, file, line);
  const command = process.platform === 'win32' ? windowsProgram(wanted, env) : wanted;
  return new Promise((resolve, reject) => {
    const child = spawnProcess(command, args, { shell: false, stdio: 'ignore', detached: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
