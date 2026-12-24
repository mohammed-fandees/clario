import type { AnalysisStage } from '@clario/core';
import type { Io } from './io.ts';

const LABELS = {
  read: 'Reading the code',
  link: 'Following the calls',
  derive: 'Working out the paths',
} as const satisfies Record<AnalysisStage | 'derive', string>;

export type Stage = keyof typeof LABELS;

/** Work this short is over before a bar could be read. */
const QUIET_MS = 500;
const REDRAW_MS = 80;
const BAR_WIDTH = 24;
const LABEL_WIDTH = Math.max(...Object.values(LABELS).map((label) => label.length));
const ERASE_LINE = '\r\u001b[K';

export interface Progress {
  /** How far a stage is, from 0 to 1; left out when there is no telling. */
  report(stage: Stage, share?: number): void;
  /** Takes the bar off the screen, for a line to be printed in its place. */
  clear(): void;
}

/**
 * One line at the bottom of the terminal, redrawn in place while slow work goes on. The analysis
 * never yields, so there is no timer: the bar moves when the work reports.
 */
export function createProgress({ terminal, now }: Pick<Io, 'terminal' | 'now'>): Progress {
  if (!terminal) return { report() {}, clear() {} };
  const started = now().getTime();
  let drawnAt = Number.NEGATIVE_INFINITY;
  let shown: Stage | undefined;

  return {
    report(stage, share) {
      const time = now().getTime();
      if (time - started < QUIET_MS) return;
      if (stage === shown && time - drawnAt < REDRAW_MS) return;
      const room = terminal.columns - 1;
      terminal.write(`${ERASE_LINE}${line(stage, share).slice(0, room)}`);
      drawnAt = time;
      shown = stage;
    },
    clear() {
      if (shown === undefined) return;
      terminal.write(ERASE_LINE);
      shown = undefined;
    },
  };
}

function line(stage: Stage, share: number | undefined): string {
  if (share === undefined) return `${LABELS[stage]}…`;
  const done = Math.round(share * BAR_WIDTH);
  const bar = '█'.repeat(done) + '░'.repeat(BAR_WIDTH - done);
  const percent = `${Math.floor(share * 100)}%`.padStart(4);
  return `${LABELS[stage].padEnd(LABEL_WIDTH)}  ${bar} ${percent}`;
}
