import type { ChangedSpan } from '@clario/core';

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/** `b/my file.js\t` or `"b/we\"ird.js"` -> the project-relative path. */
function pathOf(header: string): string | undefined {
  let name = header.replace(/\t.*$/, '');
  if (name === '/dev/null') return undefined;
  if (name.startsWith('"') && name.endsWith('"')) {
    name = name.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  return name.startsWith('b/') ? name.slice(2) : name;
}

/**
 * Changed line ranges in the new version of each file, from `git diff -U0`.
 * A pure deletion has no new lines, so it covers the lines on both sides of the gap:
 * the function it was cut out of owns one of them. Deleted files are skipped.
 */
export function parseDiff(text: string): ChangedSpan[] {
  const spans: ChangedSpan[] = [];
  let file: string | undefined;
  for (const line of text.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = pathOf(line.slice(4));
      continue;
    }
    const hunk = HUNK.exec(line);
    if (!hunk || !file) continue;
    const start = Number(hunk[1]);
    const length = hunk[2] === undefined ? 1 : Number(hunk[2]);
    spans.push({
      file,
      lines:
        length === 0
          ? [Math.max(start, 1), Math.max(start, 1) + (start === 0 ? 0 : 1)]
          : [start, start + length - 1],
    });
  }
  return spans;
}
