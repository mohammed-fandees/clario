import { type spawn as nodeSpawn, spawn } from 'node:child_process';
import { basename, extname } from 'node:path';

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

/** Starts the editor and returns once it has launched, or rejects if it could not start. */
export function openInEditor(
  env: Readonly<Record<string, string | undefined>>,
  file: string,
  line: number,
  spawnProcess: typeof nodeSpawn = spawn,
): Promise<void> {
  const { command, args } = editorCommand(env, file, line);
  return new Promise((resolve, reject) => {
    const child = spawnProcess(command, args, { shell: false, stdio: 'ignore', detached: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
