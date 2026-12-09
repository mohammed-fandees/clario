import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../dist/cli.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('../../../fixtures/js/express-auth', import.meta.url));
const port = process.env.CLARIO_E2E_PORT ?? '4311';

const dir = mkdtempSync(join(tmpdir(), 'clario-e2e-'));
cpSync(fixture, dir, { recursive: true });

const scan = spawnSync(process.execPath, [bin, 'scan'], { cwd: dir, stdio: 'inherit' });
if (scan.status !== 0) process.exit(scan.status ?? 1);

// A harmless editor: it starts, ignores the file, and exits, so "open in editor" can succeed anywhere.
const view = spawn(process.execPath, [bin, 'view', '--port', port], {
  cwd: dir,
  stdio: 'inherit',
  env: {
    ...process.env,
    CLARIO_EDITOR: `${process.execPath.includes(' ') ? 'node' : process.execPath} -e 0 {file}`,
  },
});

const stop = () => {
  view.kill();
  rmSync(dir, { recursive: true, force: true });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
view.on('exit', (code) => {
  rmSync(dir, { recursive: true, force: true });
  process.exit(code ?? 0);
});
