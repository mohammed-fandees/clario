import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../../viewer/dist/', import.meta.url));
const to = fileURLToPath(new URL('../dist/viewer/', import.meta.url));

if (!existsSync(`${from}index.html`)) {
  console.error('The viewer is not built. Run `pnpm --filter @clario/viewer build` first.');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
