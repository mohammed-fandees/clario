import ts from 'typescript';
import { unwrap } from './extract.ts';

const MAX_ROWS = 200;

/** What each name a loop gives an item stands for, for one item of the literal list it walks. */
export type LoopRow = ReadonlyMap<string, ts.Expression>;

const keyOf = (name: ts.PropertyName | undefined): string | undefined =>
  name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;

/** The properties of an object literal by name. */
function fieldsOf(value: ts.ObjectLiteralExpression): Map<string, ts.Expression> {
  const fields = new Map<string, ts.Expression>();
  for (const property of value.properties) {
    if (ts.isShorthandPropertyAssignment(property)) fields.set(property.name.text, property.name);
    else if (ts.isPropertyAssignment(property)) {
      const key = keyOf(property.name);
      if (key !== undefined) fields.set(key, property.initializer);
    }
  }
  return fields;
}

/** What an expression in the loop is for one item: `path`, or `route.path` of a whole one. */
export function fromRow(row: LoopRow, expression: ts.Expression): ts.Expression | undefined {
  if (ts.isIdentifier(expression)) return row.get(expression.text);
  if (!ts.isPropertyAccessExpression(expression)) return undefined;
  const holder = unwrap(expression.expression);
  const item = ts.isIdentifier(holder) ? row.get(holder.text) : undefined;
  const value = item && unwrap(item);
  return value && ts.isObjectLiteralExpression(value)
    ? fieldsOf(value).get(expression.name.text)
    : undefined;
}

function rowOf(pattern: ts.BindingName, element: ts.Expression): LoopRow | undefined {
  const value = unwrap(element);
  const row = new Map<string, ts.Expression>();
  if (ts.isIdentifier(pattern)) return row.set(pattern.text, value);
  if (ts.isArrayBindingPattern(pattern) && ts.isArrayLiteralExpression(value)) {
    pattern.elements.forEach((slot, i) => {
      const item = value.elements[i];
      if (ts.isBindingElement(slot) && ts.isIdentifier(slot.name) && item) {
        row.set(slot.name.text, item);
      }
    });
    return row;
  }
  if (ts.isObjectBindingPattern(pattern) && ts.isObjectLiteralExpression(value)) {
    const fields = fieldsOf(value);
    for (const slot of pattern.elements) {
      if (!ts.isIdentifier(slot.name)) continue;
      const key = slot.propertyName ? keyOf(slot.propertyName as ts.PropertyName) : slot.name.text;
      const item = key === undefined ? undefined : fields.get(key);
      if (item) row.set(slot.name.text, item);
    }
    return row;
  }
  return undefined;
}

/**
 * The rows of the `list.forEach(([a, b]) => …)` or `for (const { a, b } of list)` that `node` is in,
 * when `list` is, or is a variable initialized to, an array literal. Anything else gives none.
 */
export function loopRows(
  node: ts.Node,
  listOf: (identifier: ts.Identifier) => ts.Expression | undefined,
): LoopRow[] {
  const rows = (pattern: ts.BindingName | undefined, walked: ts.Expression): LoopRow[] => {
    let list = unwrap(walked);
    if (ts.isIdentifier(list)) {
      const initial = listOf(list);
      if (initial) list = unwrap(initial);
    }
    if (!pattern || !ts.isArrayLiteralExpression(list)) return [];
    return list.elements.slice(0, MAX_ROWS).flatMap((element) => rowOf(pattern, element) ?? []);
  };
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
    if (ts.isForOfStatement(current)) {
      const { initializer } = current;
      return ts.isVariableDeclarationList(initializer)
        ? rows(initializer.declarations[0]?.name, current.expression)
        : [];
    }
    if (!ts.isArrowFunction(current) && !ts.isFunctionExpression(current)) continue;
    const call = current.parent;
    if (
      !ts.isCallExpression(call) ||
      call.arguments[0] !== current ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'forEach'
    ) {
      return [];
    }
    return rows(current.parameters[0]?.name, call.expression.expression);
  }
  return [];
}
