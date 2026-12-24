import type { Declaration } from '@clario/core';
import ts from 'typescript';
import { scriptKindOf } from './languages.ts';

function boundNames(name: ts.BindingName, into: string[]): void {
  if (ts.isIdentifier(name)) {
    into.push(name.text);
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) boundNames(element.name, into);
  }
}

/** Variables, classes and enums declared at the top of a file. Functions are nodes of their own. */
export function topLevelDeclarations(file: string, text: string): Declaration[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, scriptKindOf(file));
  const lineAt = (offset: number) => source.getLineAndCharacterOfPosition(offset).line + 1;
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
      lines: [lineAt(statement.getStart(source)), lineAt(statement.getEnd())],
      text: statement.getText(source),
    });
  }
  return found;
}
