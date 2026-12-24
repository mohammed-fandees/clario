import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChangedSpan } from '@clario/core';
import type { CgraphDocument, CgraphNode } from '@clario/schema';
import { escapeText } from './escape.ts';
import { shortName } from './query.ts';

/** Shorter functions are often the same by chance. */
const MIN_LINES = 6;
const MAX_LISTED = 10;

/** A changed function, and those that were the same as it before and still are what it was. */
export interface UnchangedCopies {
  changed: string;
  copies: string[];
}

type Located = CgraphNode & { span: NonNullable<CgraphNode['span']> };

const symbolOf = (id: string): string => id.slice(id.indexOf('#') + 1);

/** Lines without their indentation, so a copy inside a function is still the same code. */
const plainLines = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim());

/**
 * Copied code is fixed in one place and forgotten in the others. A function is such a copy when a
 * changed file held its exact text before the change and no longer does, while the function of that
 * name is still there. `before` gives a file's text at the base.
 */
export function unchangedCopies(
  root: string,
  doc: Pick<CgraphDocument, 'nodes'>,
  changes: readonly ChangedSpan[],
  before: (file: string) => string | undefined,
): UnchangedCopies[] {
  const functions = doc.nodes.filter(
    (node): node is Located => node.span !== undefined && node.kind !== 'module-init',
  );
  const isTouched = ({ module, span }: Located): boolean =>
    changes.some(
      ({ file, lines }) =>
        file === module && (!lines || (lines[0] <= span[2] && lines[1] >= span[0])),
    );
  const now = new Map<string, string[]>();
  const linesNow = (file: string): string[] => {
    let lines = now.get(file);
    if (!lines) {
      lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
      now.set(file, lines);
    }
    return lines;
  };
  const textOf = ({ module, span: [first, start, last, end] }: Located): string[] =>
    linesNow(module)
      .slice(first - 1, last)
      .map((line, i, { length }) =>
        line.slice(i === 0 ? start : 0, i === length - 1 ? end : undefined).trim(),
      );

  const long = functions.filter(({ span }) => span[2] - span[0] + 1 >= MIN_LINES);
  const listed = new Set<string>();
  const found: UnchangedCopies[] = [];
  for (const file of new Set(changes.map((change) => change.file))) {
    const own = new Map(
      functions.filter((node) => node.module === file).map((node) => [symbolOf(node.id), node.id]),
    );
    const candidates = long.filter(
      (node) => node.module !== file && own.has(symbolOf(node.id)) && !isTouched(node),
    );
    // Each look at the old text starts git, and most files share no name with another.
    const old = candidates.length > 0 ? before(file) : undefined;
    if (old === undefined) continue;
    const oldLines = plainLines(old);
    const oldText = oldLines.join('\n');
    const newText = plainLines(linesNow(file).join('\n')).join('\n');
    const has = new Set(oldLines);

    const groups = new Map<string, string[]>();
    // Outer functions come first, since an id starts with the id of the function around it.
    for (const node of candidates) {
      if (listed.has(node.id)) continue;
      const changed = own.get(symbolOf(node.id)) as string;
      const lines = textOf(node);
      // One whole line tells most functions apart without a search through the file.
      if (!has.has(lines[1] as string)) continue;
      const text = lines.join('\n');
      if (!oldText.includes(text) || newText.includes(text)) continue;
      listed.add(node.id);
      if ([...listed].some((id) => node.id.startsWith(`${id}.`))) continue;
      groups.set(changed, [...(groups.get(changed) ?? []), node.id]);
    }
    for (const [changed, copies] of groups) found.push({ changed, copies: copies.sort() });
  }
  return found.sort((a, b) => (a.changed < b.changed ? -1 : 1));
}

/** One sentence per changed function. `quote` wraps names the output must not interpret. */
export function describeCopies(
  found: readonly UnchangedCopies[],
  quote: (text: string) => string = escapeText,
): string[] {
  const fileOf = (id: string) => quote(id.slice(0, id.indexOf('#')));
  const lines = found.slice(0, MAX_LISTED).map(({ changed, copies }) => {
    const files = copies.slice(0, MAX_LISTED).map(fileOf);
    const rest = copies.length - files.length;
    const all = rest > 0 ? [...files, `${rest} more`] : files;
    const where = all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0];
    return `${quote(shortName(changed))} changed in ${fileOf(changed)}, but its ${copies.length === 1 ? 'copy' : 'copies'} in ${where} did not.`;
  });
  const more = found.length - lines.length;
  return more > 0 ? [...lines, `${more} more changed functions have copies that did not.`] : lines;
}
