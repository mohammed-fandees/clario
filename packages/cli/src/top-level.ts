import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChangedSpan } from '@clario/core';
import type { CgraphDocument } from '@clario/schema';
import ts from 'typescript';
import { escapeText } from './escape.ts';

/** Changed top-level declarations of one file and the functions that read them. */
export interface TopLevelChange {
  file: string;
  /** Sorted names of the changed top-level declarations, including ones built from them. */
  names: string[];
  /** Ids of the functions that read one of the names, in this file or in a file that imports it. */
  readers: string[];
}

const wordOf = (name: string): RegExp =>
  new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`);

function boundNames(name: ts.BindingName, into: string[]): void {
  if (ts.isIdentifier(name)) {
    into.push(name.text);
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) boundNames(element.name, into);
  }
}

interface Declaration {
  names: string[];
  start: number;
  end: number;
  text: string;
}

/** Variables, classes and enums declared at the top of a file. Functions are nodes of their own. */
function declarationsOf(file: string, text: string): Declaration[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const found: Declaration[] = [];
  for (const statement of source.statements) {
    const names: string[] = [];
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        boundNames(declaration.name, names);
      }
    } else if (
      (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      names.push(statement.name.text);
    }
    if (names.length === 0) continue;
    found.push({
      names,
      start: source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1,
      end: source.getLineAndCharacterOfPosition(statement.getEnd()).line + 1,
      text: statement.getText(source),
    });
  }
  return found;
}

/**
 * Edits outside every function change top-level declarations, which no call edge links to the
 * functions that read them. This finds the changed declarations by parsing the file, follows
 * them into declarations built from them, and returns the functions whose code mentions one of
 * the names: in the same file, and in files that import the name from it.
 */
export function topLevelChanges(
  root: string,
  doc: Pick<CgraphDocument, 'modules' | 'nodes'>,
  changes: readonly ChangedSpan[],
): TopLevelChange[] {
  const results: TopLevelChange[] = [];
  const texts = new Map<string, string[]>();
  const linesOf = (file: string): string[] => {
    let lines = texts.get(file);
    if (!lines) {
      try {
        lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
      } catch {
        lines = [];
      }
      texts.set(file, lines);
    }
    return lines;
  };
  const readersIn = (file: string, names: readonly string[]): string[] => {
    const patterns = names.map(wordOf);
    const lines = linesOf(file);
    return doc.nodes.flatMap((node) => {
      if (node.module !== file || !node.span) return [];
      if (node.kind === 'module-init' || node.kind === 'external' || node.kind === 'dynamic') {
        return [];
      }
      const body = lines.slice(node.span[0] - 1, node.span[2]).join('\n');
      return patterns.some((pattern) => pattern.test(body)) ? [node.id] : [];
    });
  };

  for (const file of new Set(changes.map((change) => change.file))) {
    const module = doc.modules.find((candidate) => candidate.id === file);
    if (!module) continue;
    const declarations = declarationsOf(file, linesOf(file).join('\n'));
    const ranges = changes.flatMap((change) => (change.file === file ? [change.lines] : []));
    const functions = doc.nodes.filter(
      (node) =>
        node.module === file &&
        node.span &&
        node.kind !== 'module-init' &&
        node.kind !== 'external' &&
        node.kind !== 'dynamic',
    );
    // A line inside a function belongs to that function; only the lines around them are top-level.
    const outside = (line: number) =>
      !functions.some((node) => node.span && node.span[0] <= line && node.span[2] >= line);
    const touched = declarations.filter((declaration) =>
      ranges.some((range) => {
        const [from, to] = range ?? [1, Number.POSITIVE_INFINITY];
        for (
          let line = Math.max(from, declaration.start);
          line <= Math.min(to, declaration.end);
          line++
        ) {
          if (outside(line)) return true;
        }
        return false;
      }),
    );
    if (touched.length === 0) continue;

    const names = new Set(touched.flatMap((declaration) => declaration.names));
    // A declaration built from a changed one changes with it.
    for (let grew = true; grew; ) {
      grew = false;
      for (const declaration of declarations) {
        if (declaration.names.every((name) => names.has(name))) continue;
        const body = declaration.text;
        if ([...names].some((name) => wordOf(name).test(body))) {
          for (const name of declaration.names) names.add(name);
          grew = true;
        }
      }
    }

    const readers = new Set(readersIn(file, [...names]));
    for (const importer of doc.modules) {
      for (const link of importer.imports) {
        if (link.from !== file) continue;
        const used = [...names].filter(
          (name) =>
            module.exports.includes(name) &&
            (link.names.includes(name) || link.names.includes('*')),
        );
        if (used.length > 0) for (const id of readersIn(importer.id, used)) readers.add(id);
      }
    }
    results.push({ file, names: [...names].sort(), readers: [...readers].sort() });
  }
  return results.sort((a, b) => (a.file < b.file ? -1 : 1));
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const MAX_LISTED = 10;

const listed = (names: readonly string[], quote: (text: string) => string): string =>
  names.length > MAX_LISTED
    ? `${names.slice(0, MAX_LISTED).map(quote).join(', ')} and ${names.length - MAX_LISTED} more`
    : names.map(quote).join(', ');

/** One sentence per file, for the terminal. `quote` wraps names the output must not interpret. */
export function describeTopLevel(
  changes: readonly TopLevelChange[],
  quote: (text: string) => string = escapeText,
): string[] {
  return changes.map(({ file, names, readers }) => {
    const where = `Top-level code changed in ${quote(file)} (${listed(names, quote)})`;
    return readers.length > 0
      ? `${where}, read by ${plural(readers.length, 'function')}.`
      : `${where}, and no function in the map reads it.`;
  });
}
