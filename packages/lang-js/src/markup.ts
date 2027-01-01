import type { CallSite, EdgeDraft, HandedFunction } from '@clario/core';
import ts from 'typescript';
import { unwrap } from './extract.ts';
import type { Names } from './names.ts';
import { alternatives, type Position, position, shorten } from './syntax.ts';
import type { Values } from './values.ts';

export type Element = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

export const isElement = (node: ts.Node): node is Element =>
  ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);

/** A function a component is given: `onSave={save}`, or one inside an object, `actions={{ undo }}`. */
interface Given {
  owner: string;
  node: string;
  at: Position;
  nested: boolean;
  /** The project component that gets it. */
  component: string | null;
  prop: string;
  site: CallSite;
}

interface PropCall {
  component: string;
  prop: string;
  report: (() => void) | undefined;
}

/** Functions in an expression, each with where it is and whether it sits inside an object or list. */
type FunctionsIn = (
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
) => { id: string; at: Position; nested: boolean }[];

const keyOf = (component: string, prop: string): string => JSON.stringify([component, prop]);

/**
 * Markup: which component renders which, and who runs the functions given as props.
 *
 * A shared dialog calls whatever `onSave` it gets, and its own code doesn't say which. So `save`
 * belongs to the component that wrote `<Dialog onSave={save} />`: were it the dialog's, every
 * screen with a dialog would lead to the handlers of all the others.
 */
export class Markup {
  private readonly given: Given[] = [];
  private readonly propCalls: PropCall[] = [];
  /** Props a component is seen calling or handing on, and those some element gives it. */
  private readonly used = new Set<string>();
  private readonly supplied = new Set<string>();

  constructor(
    private readonly names: Names,
    private readonly values: Values,
    private readonly functionsIn: FunctionsIn,
    private readonly addEdge: (edge: EdgeDraft & { at: Position }) => void,
    private readonly addLost: (from: string, at: Position, via: string) => void,
  ) {}

  link(element: Element, sourceFile: ts.SourceFile, owner: () => string): CallSite {
    const at = position(sourceFile, element);
    const site = this.values.describeElement(element, owner());
    const component = this.names.componentOf(element.tagName);
    const attributes = element.attributes.properties.flatMap((attribute) =>
      ts.isJsxAttribute(attribute) ? [attribute] : [],
    );
    const args: NonNullable<EdgeDraft['args']> = [];
    for (const attribute of attributes) {
      const prop = attribute.name.getText(sourceFile);
      const value = attributeValue(attribute);
      args.push({
        expr: attribute.initializer ? shorten((value ?? attribute.initializer).getText()) : 'true',
        param: prop,
      });
      if (component) this.supplied.add(keyOf(component, prop));
      for (const part of value ? alternatives(value) : []) {
        this.use(part);
        for (const { id: node, at: where, nested } of this.functionsIn(part, sourceFile)) {
          this.given.push({ owner: owner(), node, at: where, nested, component, prop, site });
        }
      }
    }
    for (const child of childFunctions(element)) {
      if (component) this.supplied.add(keyOf(component, 'children'));
      for (const { id: node, at: where, nested } of this.functionsIn(child, sourceFile)) {
        this.given.push({
          owner: owner(),
          node,
          at: where,
          nested,
          component,
          prop: 'children',
          site,
        });
      }
    }
    if (args.length > 0) site.written = args;
    const drawn = component ? [component] : this.names.componentsBehind(element.tagName);
    for (const to of drawn) {
      this.addEdge({
        from: owner(),
        to,
        kind: 'renders',
        at,
        ...(args.length > 0 ? { args } : {}),
        confidence: component ? 'certain' : drawn.length === 1 ? 'likely' : 'guess',
      });
    }
    if (drawn.length === 0 && this.names.isLostComponent(element.tagName)) {
      const from = owner();
      const report = () => this.addLost(from, at, element.tagName.getText(sourceFile));
      if (!this.callsProp(element.tagName as ts.Expression, report)) report();
    }
    return site;
  }

  /**
   * Whether a call is to something a component was given. If no element turns out to give it,
   * `report` is called: nobody can follow that call.
   */
  callsProp(callee: ts.Expression, report?: () => void): boolean {
    const found = this.use(callee);
    if (found) this.propCalls.push({ ...found, report });
    return found !== null;
  }

  finish(): void {
    for (const { component, prop, report } of this.propCalls) {
      if (!this.supplied.has(keyOf(component, prop))) report?.();
    }
    const handed = new Map<CallSite, HandedFunction[]>();
    for (const { owner, node, at, nested, component, prop, site } of this.given) {
      const isRun = !nested && (!component || this.used.has(keyOf(component, prop)));
      this.addEdge({
        from: owner,
        to: node,
        kind: 'invokes',
        at,
        via: prop,
        confidence: isRun ? 'likely' : 'guess',
      });
      const list = handed.get(site) ?? [];
      list.push({ node, argument: 0, prop, at });
      handed.set(site, list);
    }
    for (const [site, list] of handed) site.handed = list;
  }

  private use(expression: ts.Expression): { component: string; prop: string } | null {
    const found = this.names.propOf(unwrap(expression));
    if (found) this.used.add(keyOf(found.component, found.prop));
    return found;
  }
}

/** What stands between the tags in braces and can be a function: `<Query>{(data) => …}</Query>`. */
function childFunctions(element: Element): ts.Expression[] {
  const whole = element.parent;
  if (!ts.isJsxOpeningElement(element) || !ts.isJsxElement(whole)) return [];
  return whole.children
    .flatMap((child) =>
      ts.isJsxExpression(child) && child.expression ? alternatives(child.expression) : [],
    )
    .filter((part) => !ts.isCallExpression(part));
}

/** The expression of `onSave={save}`; undefined for `title="Edit"`, `disabled` and markup. */
function attributeValue(attribute: ts.JsxAttribute): ts.Expression | undefined {
  const { initializer } = attribute;
  return initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
}
