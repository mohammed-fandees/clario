import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { defineCommand } from 'citty';
import { Failure, type Io, UsageError } from '../io.ts';
import { DEFAULT_OUT } from '../scan.ts';
import { readDocument } from '../store.ts';
import { viewerAssetsDir } from './assets.ts';
import { openInEditor } from './editor.ts';
import { startViewServer } from './listen.ts';

export const DEFAULT_PORT = 4310;

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(raw) || Number(raw) > 65535) {
    throw new UsageError(`--port wants a number from 0 to 65535, not "${raw}".`);
  }
  return Number(raw);
}

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  const child = spawn(command as string, args as string[], {
    shell: false,
    stdio: 'ignore',
    detached: true,
  });
  child.once('error', () => {});
  child.unref();
}

export function viewCommand(io: Io) {
  return defineCommand({
    meta: { name: 'view', description: 'Serve the map and print its address' },
    args: {
      file: {
        type: 'positional',
        description: `The .cgraph file (default: ${DEFAULT_OUT})`,
        required: false,
      },
      port: {
        type: 'string',
        alias: 'p',
        description: `Port to listen on (default: ${DEFAULT_PORT})`,
      },
      open: { type: 'boolean', alias: 'o', description: 'Also open it in your browser' },
    },
    async run({ args }) {
      const port = parsePort(args.port);
      const name = args.file ?? DEFAULT_OUT;
      readDocument(io.cwd, name);
      const graphFile = resolve(io.cwd, name);
      const assetsDir = viewerAssetsDir();
      if (!assetsDir) {
        throw new Failure('The viewer files are missing from this install. Reinstall clario.');
      }
      const server = await startViewServer({
        root: dirname(graphFile),
        graphFile,
        assetsDir,
        port,
        openEditor: (file, line) => openInEditor(io.env, file, line),
      });
      io.out(`Clario is running at ${server.url}\nPress Ctrl+C to stop.\n`);
      if (args.open) openBrowser(server.url);
      const signal = io.signal;
      if (signal && !signal.aborted) {
        await new Promise<void>((done) =>
          signal.addEventListener('abort', () => done(), { once: true }),
        );
      }
      await server.close();
    },
  });
}
