import type { ChangedSpan } from '@clario/core';

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** `b/my file.js\t` or `"b/we\"ird.js"` -> the project-relative path. */
function pathOf(header: string): string | undefined {
  let name = header.replace(/\t.*$/, '');
  if (name === '/dev/null') return undefined;
  if (name.startsWith('"') && name.endsWith('"')) {
    name = name.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  return name.startsWith('b/') ? name.slice(2) : name;
}

/** A range of lines: where it starts and how many it has. */
type Lines = readonly [start: number, length: number];

interface Hunk {
  file: string;
  before: Lines;
  after: Lines;
}

/** The hunks of `git diff -U0`, without those of deleted files. */
function hunksIn(text: string): Hunk[] {
  const hunks: Hunk[] = [];
  let file: string | undefined;
  // Lines of a hunk still to come. They are skipped, since an added `++ x` reads like a header.
  let [removed, added] = [0, 0];
  for (const line of text.split('\n')) {
    if (removed > 0 && line.startsWith('-')) {
      removed--;
      continue;
    }
    if (added > 0 && line.startsWith('+')) {
      added--;
      continue;
    }
    if (line.startsWith('+++ ')) {
      file = pathOf(line.slice(4));
      continue;
    }
    const match = HUNK.exec(line);
    if (!match) continue;
    const [start, length, newStart, newLength] = match
      .slice(1)
      .map((part: string | undefined) => (part === undefined ? 1 : Number(part))) as [
      number,
      number,
      number,
      number,
    ];
    [removed, added] = [length, newLength];
    if (file) hunks.push({ file, before: [start, length], after: [newStart, newLength] });
  }
  return hunks;
}

const spanOf = (file: string, [start, length]: Lines): ChangedSpan => ({
  file,
  lines: [start, start + length - 1],
});

/**
 * Changed line ranges in the new version of each file. A pure deletion has no new lines, so it
 * covers the lines on both sides of the gap. Deleted files are skipped.
 */
export const parseDiff = (text: string): ChangedSpan[] =>
  hunksIn(text).map(({ file, after }) => {
    const [start, length] = after;
    if (length > 0) return spanOf(file, after);
    return { file, lines: [Math.max(start, 1), Math.max(start, 1) + (start === 0 ? 0 : 1)] };
  });

/** What a diff writes, by the lines it has now, and what it only takes out, by those it had. */
export function splitDiff(text: string): { written: ChangedSpan[]; removed: ChangedSpan[] } {
  const hunks = hunksIn(text);
  return {
    written: hunks
      .filter(({ after }) => after[1] > 0)
      .map(({ file, after }) => spanOf(file, after)),
    removed: hunks
      .filter(({ after }) => after[1] === 0)
      .map(({ file, before }) => spanOf(file, before)),
  };
}
