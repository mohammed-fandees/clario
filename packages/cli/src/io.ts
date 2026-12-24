/** Everything the commands touch outside their arguments, so tests can run them in-process. */
export interface Io {
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  now: () => Date;
  out: (text: string) => void;
  err: (text: string) => void;
  /** Set when a person is watching stderr: where a progress bar can be drawn and wiped. */
  terminal?: { columns: number; write: (text: string) => void } | undefined;
  /**
   * Resolves when the user asks a command that waits, such as `view`, to stop. Only then is Ctrl+C
   * held: a scan never yields to answer it, so there the system has to end the process.
   */
  untilStopped?: (() => Promise<void>) | undefined;
  /** Installs the latest clario and resolves with the exit code, for `clario --update`. */
  update?: (() => Promise<number>) | undefined;
}

/** Wrong command line: exit code 2. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

/** The command ran but couldn't do its job: exit code 1. The message is meant for people. */
export class Failure extends Error {
  override readonly name = 'Failure';
}

export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
