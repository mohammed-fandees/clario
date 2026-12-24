#!/usr/bin/env node
import { EXIT_FAILURE } from './io.ts';
import { run } from './run.ts';
import { updateWithNpm } from './update.ts';

const untilStopped = () =>
  new Promise<void>((done) => {
    for (const name of ['SIGINT', 'SIGTERM'] as const) process.once(name, () => done());
  });

/** Nobody watches a pipe, a CI log or a terminal that can't redraw a line. */
function watchedTerminal() {
  const { stderr, env } = process;
  if (!stderr.isTTY || env.CI || env.TERM === 'dumb') return undefined;
  return { columns: stderr.columns || 80, write: (text: string) => void stderr.write(text) };
}

try {
  process.exitCode = await run(process.argv.slice(2), {
    cwd: process.cwd(),
    env: process.env,
    now: () => new Date(),
    untilStopped,
    update: updateWithNpm,
    terminal: watchedTerminal(),
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
} catch (error) {
  process.stderr.write(
    `Something went wrong inside clario: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = EXIT_FAILURE;
}
