import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { sliceLines } from '@clario/host-bridge';
import type { Plugin } from 'vite';

/**
 * Serves the same endpoints as `clario view`, for `pnpm dev`.
 * Point `CLARIO_GRAPH` at a `.cgraph`; source files resolve next to it.
 */
export function devServerBridge(): Plugin {
  return {
    name: 'clario-dev-bridge',
    apply: 'serve',
    configureServer(server) {
      const graphPath = process.env.CLARIO_GRAPH && resolve(process.env.CLARIO_GRAPH);
      const root = graphPath && dirname(graphPath);

      server.middlewares.use('/api', async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const send = (status: number, body?: unknown) => {
          res.statusCode = status;
          if (body === undefined) return res.end();
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };

        if (!graphPath || !root) return send(404);

        try {
          if (url.pathname === '/graph') {
            res.setHeader('content-type', 'application/json');
            return res.end(await readFile(graphPath));
          }
          if (url.pathname === '/source') {
            const file = resolve(root, url.searchParams.get('file') ?? '');
            if (relative(root, file).startsWith('..')) return send(404);
            const text = await readFile(file, 'utf8');
            const from = Number(url.searchParams.get('from') ?? 1);
            const to = Number(url.searchParams.get('to') ?? Number.POSITIVE_INFINITY);
            return send(200, {
              file: url.searchParams.get('file'),
              ...sliceLines(text, from, to),
            });
          }
          if (url.pathname === '/open') return send(204);
          if (url.pathname === '/status') {
            return send(200, { version: '1', changed: [], added: [], removed: [] });
          }
        } catch {
          return send(404);
        }
        send(404);
      });
    },
  };
}
