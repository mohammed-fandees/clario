import { spawn } from 'node:child_process';

export const UPDATE_COMMAND = 'npm install -g clario@latest';

/** Installs the latest clario from npm, showing npm's own output. Resolves with npm's exit code. */
export function updateWithNpm(): Promise<number> {
  return new Promise((done) => {
    const child = spawn('npm', ['install', '-g', 'clario@latest'], {
      stdio: 'inherit',
      // npm is a .cmd file on Windows, which only a shell can start. The arguments are fixed.
      shell: process.platform === 'win32',
    });
    child.once('error', () => done(1));
    child.once('close', (code) => done(code ?? 1));
  });
}
