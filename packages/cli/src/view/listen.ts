import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { Failure } from '../io.ts';
import { createViewApp, type ViewAppOptions } from './app.ts';

/** The only address the server ever binds. Other machines on the network can't reach it. */
export const BIND_ADDRESS = '127.0.0.1';

export interface ViewServer {
  address: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export function startViewServer(options: ViewAppOptions & { port: number }): Promise<ViewServer> {
  const app = createViewApp(options);
  return new Promise((resolve, reject) => {
    const server = serve(
      { fetch: app.fetch, port: options.port, hostname: BIND_ADDRESS },
      (info) => {
        const { address, port } = info as AddressInfo;
        resolve({
          address,
          port,
          url: `http://${address}:${port}`,
          close: () =>
            new Promise((done) => {
              if ('closeAllConnections' in server) server.closeAllConnections();
              server.close(() => done());
            }),
        });
      },
    );
    server.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'EADDRINUSE'
          ? new Failure(`Port ${options.port} is already in use. Pick another with --port.`)
          : error,
      );
    });
  });
}
