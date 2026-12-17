import ts from 'typescript';
import { unwrap } from './extract.ts';

const MAX_ROWS = 200;

/** What each parameter of a `forEach` callback is, for one element of the literal list it walks. */
export type LoopRow = ReadonlyMap<string, ts.Expression>;

const keyOf = (name: ts.PropertyName | undefined): string | undefined =>
  name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;

function rowOf(pattern: ts.BindingName, element: ts.Expression): LoopRow | undefined {
  const value = unwrap(element);
  const row = new Map<string, ts.Expression>();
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
    const fields = new Map<string, ts.Expression>();
    for (const property of value.properties) {
      if (ts.isShorthandPropertyAssignment(property)) fields.set(property.name.text, property.name);
      else if (ts.isPropertyAssignment(property)) {
        const key = keyOf(property.name);
        if (key !== undefined) fields.set(key, property.initializer);
      }
    }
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
 * The rows of `list.forEach(([a, b]) => …)` or `list.forEach(({ a, b }) => …)` that contain `node`,
 * when `list` is, or is a variable initialized to, an array literal. Anything else gives none.
 */
export function loopRows(
  node: ts.Node,
  listOf: (identifier: ts.Identifier) => ts.Expression | undefined,
): LoopRow[] {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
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
    const pattern = current.parameters[0]?.name;
    let list = unwrap(call.expression.expression);
    if (ts.isIdentifier(list)) {
      const initial = listOf(list);
      if (initial) list = unwrap(initial);
    }
    if (!pattern || !ts.isArrayLiteralExpression(list)) return [];
    return list.elements.slice(0, MAX_ROWS).flatMap((element) => rowOf(pattern, element) ?? []);
  }
  return [];
}
