import ts from 'typescript';
import { unwrap } from './extract.ts';

export type Position = [number, number];

/** The name of the node that stands for a file's top-level code. */
export const MODULE_INIT = '<module>';
const MAX_ARG_LENGTH = 40;

const PROMISE_GROUPS = new Set(['all', 'allSettled', 'any', 'race']);

/** `const unsubscribe = listen(fn)`: a name for what ends something, not for `fn`. */
export const ENDERS = /^(?:un[a-z]|off$|stop|dispose|cancel|cleanup|teardown)/;

/** `import(name)` or `require(name)` with a specifier only known at runtime. */
export function isComputedLoad(call: ts.CallExpression): boolean {
  const isLoader =
    call.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(call.expression) && call.expression.text === 'require');
  const [first] = call.arguments;
  return isLoader && first !== undefined && !ts.isStringLiteralLike(first);
}

/** `const api = { ... }`: its members are fixed where it is declared. */
export function isConstObject(declaration: ts.Declaration | undefined): boolean {
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 &&
    declaration.initializer !== undefined &&
    ts.isObjectLiteralExpression(unwrap(declaration.initializer))
  );
}

export function calleeName(callee: ts.Expression): ts.Node | null {
  if (ts.isIdentifier(callee)) return callee;
  if (ts.isPropertyAccessExpression(callee)) return callee.name;
  if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) {
    return callee.argumentExpression;
  }
  return null;
}

/** The name in a tag that can stand for a component; null for an element such as `div`. */
export function tagName(tag: ts.JsxTagNameExpression): ts.Expression | null {
  if (ts.isPropertyAccessExpression(tag)) return tag;
  return ts.isIdentifier(tag) && !/^[a-z]|-/.test(tag.text) ? tag : null;
}

/** The import a local name came from, as `{ specifier, name }` with `name` the exported name. */
export function importOrigin(symbol: ts.Symbol): { specifier: string; name: string } | null {
  if (!(symbol.flags & ts.SymbolFlags.Alias)) return null;
  const declaration = symbol.declarations?.[0];
  if (!declaration) return null;

  let name: string;
  let node: ts.Node = declaration;
  if (ts.isImportSpecifier(declaration)) name = (declaration.propertyName ?? declaration.name).text;
  else if (ts.isImportClause(declaration)) name = 'default';
  else if (ts.isNamespaceImport(declaration)) name = '*';
  else if (ts.isBindingElement(declaration)) {
    const key = declaration.propertyName ?? declaration.name;
    if (!ts.isIdentifier(key)) return null;
    name = key.text;
  } else if (ts.isVariableDeclaration(declaration)) name = '*';
  else return null;

  while (!ts.isSourceFile(node)) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      return { specifier: node.moduleSpecifier.text, name };
    }
    if (ts.isVariableDeclaration(node)) {
      const specifier = node.initializer ? requiredSpecifier(unwrap(node.initializer)) : null;
      return specifier === null ? null : { specifier, name };
    }
    node = node.parent;
  }
  return null;
}

function requiredSpecifier(expression: ts.Expression): string | null {
  return requiredModule(expression)?.text ?? null;
}

/** The `'./routes'` of `require('./routes')`. */
export function requiredModule(expression: ts.Expression): ts.StringLiteralLike | null {
  if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) return null;
  const [first] = expression.arguments;
  return expression.expression.text === 'require' && first && ts.isStringLiteralLike(first)
    ? first
    : null;
}

/** What a property or an export is set to; for a class property, also by its constructor. */
export function setValue(declaration: ts.Node): ts.Expression | undefined {
  if (ts.isPropertyAssignment(declaration)) return declaration.initializer;
  if (ts.isExportAssignment(declaration)) return declaration.expression;
  if (ts.isPropertyDeclaration(declaration)) {
    return declaration.initializer ?? setInConstructor(declaration);
  }
  const assignment = ts.isBinaryExpression(declaration) ? declaration : declaration.parent;
  return assignment &&
    ts.isBinaryExpression(assignment) &&
    assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    (assignment === declaration || assignment.left === declaration)
    ? assignment.right
    : undefined;
}

function setInConstructor(property: ts.PropertyDeclaration): ts.Expression | undefined {
  const name = property.name.getText();
  const body = property.parent.members.find(ts.isConstructorDeclaration)?.body;
  for (const statement of body?.statements ?? []) {
    if (!ts.isExpressionStatement(statement)) continue;
    const { expression } = statement;
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(expression.left) &&
      expression.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
      expression.left.name.text === name
    ) {
      return expression.right;
    }
  }
  return undefined;
}

/** `await Promise.all(items.map(fn))`: the group waits for what the inner call started. */
export function isAwaitedInGroup(call: ts.Node): boolean {
  const group = call.parent;
  return (
    ts.isCallExpression(group) &&
    ts.isPropertyAccessExpression(group.expression) &&
    ts.isIdentifier(group.expression.expression) &&
    group.expression.expression.text === 'Promise' &&
    PROMISE_GROUPS.has(group.expression.name.text) &&
    isAwaited(group)
  );
}

export function isAwaited(call: ts.Node): boolean {
  let node = call.parent;
  while (ts.isParenthesizedExpression(node)) node = node.parent;
  return ts.isAwaitExpression(node);
}

export function shorten(text: string): string {
  const raw = text.replace(/\s+/g, ' ');
  return raw.length > MAX_ARG_LENGTH ? `${raw.slice(0, MAX_ARG_LENGTH - 1)}…` : raw;
}

export function position(sourceFile: ts.SourceFile, node: ts.Node): Position {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return [line + 1, character];
}

/** The file an arrow function does nothing but import, and the name of the export it gives. */
export function importedBy(
  fn: ts.ArrowFunction,
): { specifier: ts.StringLiteralLike; name: string } | null {
  let load = ts.isBlock(fn.body) ? null : unwrap(fn.body);
  let name = 'default';
  if (
    load &&
    ts.isCallExpression(load) &&
    ts.isPropertyAccessExpression(load.expression) &&
    load.expression.name.text === 'then'
  ) {
    const picked = load.arguments[0] && pickedExport(load.arguments[0]);
    if (!picked) return null;
    name = picked;
    load = unwrap(load.expression.expression);
  }
  if (!load || !ts.isCallExpression(load)) return null;
  const [specifier] = load.arguments;
  return load.expression.kind === ts.SyntaxKind.ImportKeyword &&
    specifier &&
    ts.isStringLiteralLike(specifier)
    ? { specifier, name }
    : null;
}

/** `Page` in `(m) => m.Page` and `(m) => ({ default: m.Page })`. */
function pickedExport(pick: ts.Expression): string | null {
  if (!ts.isArrowFunction(pick) || ts.isBlock(pick.body)) return null;
  const [module] = pick.parameters;
  if (!module || !ts.isIdentifier(module.name)) return null;
  let value = unwrap(pick.body);
  if (ts.isObjectLiteralExpression(value)) {
    const [property] = value.properties;
    if (value.properties.length !== 1 || !property || !ts.isPropertyAssignment(property)) {
      return null;
    }
    value = unwrap(property.initializer);
  }
  return ts.isPropertyAccessExpression(value) &&
    ts.isIdentifier(value.expression) &&
    value.expression.text === module.name.text
    ? value.name.text
    : null;
}

/** What an expression can turn out to be: both sides of `ready ? save : undefined`. */
export function alternatives(expression: ts.Expression): ts.Expression[] {
  const value = unwrap(expression);
  if (ts.isConditionalExpression(value)) {
    return [...alternatives(value.whenTrue), ...alternatives(value.whenFalse)];
  }
  if (
    ts.isBinaryExpression(value) &&
    (value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      value.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  ) {
    return [...alternatives(value.left), ...alternatives(value.right)];
  }
  return [value];
}
