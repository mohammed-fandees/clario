import type { SetupCall } from '@clario/core';
import ts from 'typescript';
import { unsafeReason } from './guard.ts';
import { scriptKindOf } from './languages.ts';

const WORD = /[\w$]/;

/** The code without comments, layout or what functions do, so that only a changed call differs. */
function signature(node: ts.Node, source: ts.SourceFile): string {
  let text = '';
  const add = (part: string) => {
    const touches = WORD.test(text.at(-1) ?? '') && WORD.test(part[0] ?? '');
    text += touches ? ` ${part}` : part;
  };
  const visit = (part: ts.Node) => {
    if (ts.isFunctionLike(part)) {
      add('ƒ');
      return;
    }
    const children = part.getChildren(source);
    if (children.length === 0) add(part.getText(source));
    else children.forEach(visit);
  };
  visit(node);
  return text.replace(/,([)\]}])/g, '$1');
}

/** `new Hono().get('/', list).post('/', add)`: made and set up in one go. */
function isChain(value: ts.Expression): boolean {
  if (!ts.isCallExpression(value) || !ts.isPropertyAccessExpression(value.expression)) return false;
  const on = value.expression.expression;
  return ts.isCallExpression(on) || ts.isNewExpression(on);
}

/** The calls a file makes when it is loaded: registering routes, adding middleware, starting. */
export function topLevelSetup(file: string, text: string): SetupCall[] {
  if (unsafeReason(file, text)) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKindOf(file));
  const calls: SetupCall[] = [];
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { initializer } of statement.declarationList.declarations) {
        if (initializer && isChain(initializer)) {
          calls.push({ text: signature(initializer, source), isValue: true });
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      if (isChain(statement.expression)) {
        calls.push({ text: signature(statement.expression, source), isValue: true });
      }
    } else if (ts.isExpressionStatement(statement)) {
      calls.push({ text: signature(statement.expression, source) });
    } else if (
      ts.isIfStatement(statement) ||
      ts.isIterationStatement(statement, false) ||
      ts.isTryStatement(statement) ||
      ts.isBlock(statement) ||
      ts.isSwitchStatement(statement)
    ) {
      calls.push({ text: signature(statement, source) });
    }
  }
  return calls;
}
