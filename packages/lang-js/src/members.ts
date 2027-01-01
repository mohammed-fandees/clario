import ts from 'typescript';
import { unwrap, wrappedFunction } from './extract.ts';
import { alternatives, calleeName, ENDERS, tagName } from './syntax.ts';

/** How many steps a value is followed: out of a hook, a context, a store, an object in an object. */
const MAX_STEPS = 40;
/** These make something once from the function they get: calling that does not run the function. */
export const MAKERS = /^(?:create|define|make|build)/i;
const CONTEXT_READERS = new Set(['useContext', 'use']);

/** What the lookup needs to know of a project; `Names` provides it. */
export interface Lookup {
  checker: ts.TypeChecker;
  declarations: ReadonlyMap<ts.Node, string>;
  files(): Iterable<ts.SourceFile>;
  /** Names a whole package goes by in a file. */
  packagesOf(file: ts.SourceFile): ReadonlySet<string>;
}

type Fn = ts.FunctionLikeDeclaration;
/** What a property holds: a method written in the object, or an expression. */
type Held = { method: ts.Node } | { value: ts.Expression };

/** Follows one question, and stops where it has been before. */
class Trail {
  private readonly seen = new Set<ts.Node>();

  enter(node: ts.Node): boolean {
    if (this.seen.size >= MAX_STEPS || this.seen.has(node)) return false;
    this.seen.add(node);
    return true;
  }
}

/**
 * Functions reached through the objects that hold them: `can` in `const { can } = useRole()`, by
 * way of what the hook returns, a context's provider is given or a store is made of. It reads the
 * code and not the types: without the libraries' own types, one spread of an unknown value makes a
 * whole object unknown.
 */
export class Members {
  private provided: Map<ts.Symbol, ts.Expression[]> | undefined;

  constructor(private readonly project: Lookup) {}

  /** The function a callee stands for. */
  functionBehind(callee: ts.Expression): string | null {
    return this.functionOf(callee, new Trail());
  }

  /** The function a name stands for, when its declaration alone does not say. */
  functionNamed(symbol: ts.Symbol): string | null {
    return this.functionOfSymbol(this.resolved(symbol), new Trail());
  }

  private functionOf(expression: ts.Expression, trail: Trail): string | null {
    const value = unwrap(expression);
    const direct = this.project.declarations.get(value);
    if (direct) return direct;
    if (!trail.enter(value)) return null;
    if (ts.isIdentifier(value)) {
      const symbol = this.symbolOf(value);
      return symbol ? this.functionOfSymbol(symbol, trail) : null;
    }
    if (ts.isPropertyAccessExpression(value)) {
      return this.functionHeld(this.heldBy(value.expression, value.name.text, trail), trail);
    }
    if (!ts.isCallExpression(value)) return null;
    const picked = this.pickedFrom(value, trail);
    if (picked) return this.functionHeld(picked, trail);
    const callee = unwrap(value.expression);
    const maker = ts.isIdentifier(callee) ? this.symbolOf(callee)?.valueDeclaration : undefined;
    const own = maker && functionIn(maker);
    // A function of the project gives back what its own code says.
    if (own) {
      for (const item of returnedBy(own)) {
        const found = this.functionOf(item, trail);
        if (found) return found;
      }
      return null;
    }
    const holder = value.parent;
    if (
      ts.isVariableDeclaration(holder) &&
      ts.isIdentifier(holder.name) &&
      ENDERS.test(holder.name.text)
    ) {
      return null;
    }
    const kept = wrappedFunction(value, this.project.packagesOf(value.getSourceFile()))?.fn;
    const wrapper = calleeName(callee)?.getText() ?? '';
    return kept && !MAKERS.test(wrapper) ? (this.project.declarations.get(kept) ?? null) : null;
  }

  private functionOfSymbol(symbol: ts.Symbol, trail: Trail): string | null {
    const declaration = symbol.valueDeclaration;
    if (!declaration) return null;
    const direct = this.project.declarations.get(declaration);
    if (direct) return direct;
    const held = this.heldByName(declaration, trail);
    return this.functionHeld(held, trail);
  }

  private functionHeld(held: Held | null, trail: Trail): string | null {
    if (!held) return null;
    return 'method' in held
      ? (this.project.declarations.get(held.method) ?? null)
      : this.functionOf(held.value, trail);
  }

  /** What a variable was set to, whole or taken out of an object. */
  private heldByName(declaration: ts.Node, trail: Trail): Held | null {
    if (ts.isVariableDeclaration(declaration)) {
      return declaration.initializer ? { value: declaration.initializer } : null;
    }
    if (!ts.isBindingElement(declaration) || declaration.dotDotDotToken) return null;
    const pattern = declaration.parent;
    const key = declaration.propertyName ?? declaration.name;
    if (!ts.isObjectBindingPattern(pattern) || !ts.isIdentifier(key)) return null;
    const holder = pattern.parent;
    if (ts.isVariableDeclaration(holder)) {
      return holder.initializer ? this.heldBy(holder.initializer, key.text, trail) : null;
    }
    if (!ts.isBindingElement(holder)) return null;
    const outer = this.heldByName(holder, trail);
    return outer && 'value' in outer ? this.heldBy(outer.value, key.text, trail) : null;
  }

  private heldBy(expression: ts.Expression, key: string, trail: Trail): Held | null {
    for (const object of this.objectsIn(expression, trail)) {
      const held = this.propertyOf(object, key, trail);
      if (held) return held;
    }
    return null;
  }

  private propertyOf(object: ts.ObjectLiteralExpression, key: string, trail: Trail): Held | null {
    for (const property of object.properties.toReversed()) {
      if (ts.isSpreadAssignment(property)) {
        const held = this.heldBy(property.expression, key, trail);
        if (held) return held;
        continue;
      }
      if (!property.name || nameText(property.name) !== key) continue;
      if (ts.isPropertyAssignment(property)) return { value: property.initializer };
      if (ts.isMethodDeclaration(property)) return { method: property };
      if (!ts.isShorthandPropertyAssignment(property)) return null;
      const symbol = this.project.checker.getShorthandAssignmentValueSymbol(property);
      const declaration = symbol && this.resolved(symbol).valueDeclaration;
      if (!declaration) return null;
      if (this.project.declarations.has(declaration)) return { method: declaration };
      return this.heldByName(declaration, trail);
    }
    return null;
  }

  /** The object literals an expression can give. */
  private objectsIn(expression: ts.Expression, trail: Trail): ts.ObjectLiteralExpression[] {
    return alternatives(expression).flatMap((part) => {
      const value = ts.isAwaitExpression(part) ? unwrap(part.expression) : part;
      if (ts.isObjectLiteralExpression(value)) return [value];
      if (!trail.enter(value)) return [];
      if (ts.isIdentifier(value)) {
        const declaration = this.symbolOf(value)?.valueDeclaration;
        const held = declaration ? this.heldByName(declaration, trail) : null;
        return held && 'value' in held ? this.objectsIn(held.value, trail) : [];
      }
      if (ts.isPropertyAccessExpression(value)) {
        const held = this.heldBy(value.expression, value.name.text, trail);
        return held && 'value' in held ? this.objectsIn(held.value, trail) : [];
      }
      return ts.isCallExpression(value) ? this.objectsFrom(value, trail) : [];
    });
  }

  private objectsFrom(call: ts.CallExpression, trail: Trail): ts.ObjectLiteralExpression[] {
    const callee = unwrap(call.expression);
    const given = (expressions: readonly ts.Expression[]) =>
      expressions.flatMap((item) => this.objectsIn(item, trail));
    const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
    if (ts.isIdentifier(name) && CONTEXT_READERS.has(name.text)) {
      const [context] = call.arguments;
      const symbol = context && ts.isIdentifier(context) ? this.symbolOf(context) : undefined;
      return symbol ? given(this.providers().get(symbol) ?? []) : [];
    }
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'getState') {
      return this.stateOf(callee.expression, trail);
    }
    if (ts.isIdentifier(callee)) {
      const declaration = this.symbolOf(callee)?.valueDeclaration;
      const own = declaration && functionIn(declaration);
      if (own) return given(returnedBy(own));
      const state = this.stateOf(callee, trail);
      if (state.length > 0) return state;
    }
    const kept = wrappedFunction(call, this.project.packagesOf(call.getSourceFile()))?.fn;
    return kept ? given(returnedBy(kept)) : [];
  }

  /** What a store is made of: `create((set) => ({ … }))`, with middleware around it or not. */
  private stateOf(store: ts.Expression, trail: Trail): ts.ObjectLiteralExpression[] {
    const symbol = ts.isIdentifier(store) ? this.symbolOf(store) : undefined;
    const declaration = symbol?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) {
      return [];
    }
    const made = firstFunction(unwrap(declaration.initializer));
    return made ? returnedBy(made).flatMap((item) => this.objectsIn(item, trail)) : [];
  }

  /** `useStore((state) => state.show)` is what the store holds under `show`. */
  private pickedFrom(call: ts.CallExpression, trail: Trail): Held | null {
    const selector = call.arguments[0] && unwrap(call.arguments[0]);
    if (!selector || !ts.isArrowFunction(selector) || ts.isBlock(selector.body)) return null;
    const body = unwrap(selector.body);
    const parameter = selector.parameters[0]?.name;
    if (
      !ts.isPropertyAccessExpression(body) ||
      !ts.isIdentifier(body.expression) ||
      !parameter ||
      !ts.isIdentifier(parameter) ||
      parameter.text !== body.expression.text
    ) {
      return null;
    }
    for (const object of this.stateOf(unwrap(call.expression), trail)) {
      const held = this.propertyOf(object, body.name.text, trail);
      if (held) return held;
    }
    return null;
  }

  /** The values each context is given, wherever its provider is drawn. */
  private providers(): Map<ts.Symbol, ts.Expression[]> {
    if (this.provided) return this.provided;
    const provided = new Map<ts.Symbol, ts.Expression[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = tagName(node.tagName);
        const context =
          tag && ts.isPropertyAccessExpression(tag) && tag.name.text === 'Provider'
            ? tag.expression
            : tag;
        const value = node.attributes.properties.find(
          (item): item is ts.JsxAttribute =>
            ts.isJsxAttribute(item) && item.name.getText() === 'value',
        )?.initializer;
        const symbol = context && ts.isIdentifier(context) ? this.symbolOf(context) : undefined;
        if (symbol && value && ts.isJsxExpression(value) && value.expression) {
          provided.set(symbol, [...(provided.get(symbol) ?? []), value.expression]);
        }
      }
      ts.forEachChild(node, visit);
    };
    for (const file of this.project.files()) visit(file);
    this.provided = provided;
    return provided;
  }

  private symbolOf(identifier: ts.Identifier): ts.Symbol | undefined {
    const symbol = this.project.checker.getSymbolAtLocation(identifier);
    return symbol && this.resolved(symbol);
  }

  private resolved(symbol: ts.Symbol): ts.Symbol {
    return symbol.flags & ts.SymbolFlags.Alias
      ? this.project.checker.getAliasedSymbol(symbol)
      : symbol;
  }
}

function nameText(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined;
}

/** The function a name is declared as: `function useIt() {}`, `const useIt = () => …`. */
function functionIn(declaration: ts.Node): Fn | undefined {
  if (ts.isFunctionDeclaration(declaration)) return declaration.body ? declaration : undefined;
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  const value = unwrap(declaration.initializer);
  return ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? value : undefined;
}

/** The first function handed over in a call, or in a call inside or before it. */
function firstFunction(value: ts.Expression): Fn | undefined {
  if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
  if (!ts.isCallExpression(value)) return undefined;
  for (const part of [...value.arguments, value.expression]) {
    const found = firstFunction(unwrap(part));
    if (found) return found;
  }
  return undefined;
}

/** Every expression a function can return, without those of functions inside it. */
function returnedBy(fn: Fn): ts.Expression[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const found: ts.Expression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
    else ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return found;
}
