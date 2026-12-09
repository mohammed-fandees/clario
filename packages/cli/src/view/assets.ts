import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Where the built viewer lives: next to the bundle once installed (`dist/viewer`), or in the
 * viewer package's own build when running from the repository.
 */
export function viewerAssetsDir(): string | undefined {
  const candidates = ['./viewer/', '../../../viewer/dist/'].map((path) =>
    fileURLToPath(new URL(path, import.meta.url)),
  );
  return candidates.find((dir) => existsSync(`${dir}index.html`));
}
