import type {
  AnalysisResult,
  CallSite,
  EdgeDraft,
  HandedFunction,
  LanguageAdapter,
  ProjectInput,
} from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import ts from 'typescript';
import { topLevelDeclarations } from './declarations.ts';
import { calleeLabel, collectNodes, unwrap } from './extract.ts';
import { isStackOverflow, TOO_DEEP } from './guard.ts';
import { SCRIPT_KINDS } from './languages.ts';
import { layout } from './layout.ts';
import { isElement, Markup } from './markup.ts';
import { Names, type Target } from './names.ts';
import { isActive, isProgram } from './programs.ts';
import { createProject, type Project } from './project.ts';
import { moduleLinks } from './resolve.ts';
import { topLevelSetup } from './setup.ts';
import {
  isAwaited,
  isAwaitedInGroup,
  isComputedLoad,
  MODULE_INIT,
  type Position,
  position,
  shorten,
} from './syntax.ts';
import { Values } from './values.ts';

const DYNAMIC = '<dynamic>';
const PROMISE_HANDLERS = new Set(['then', 'catch', 'finally']);
/** How deep functions are looked for inside object and list arguments: `{ hooks: { run() {} } }`. */
const MAX_OPTION_DEPTH = 3;

/** A function found in an argument. `nested` ones sit inside an options object or a list. */
interface Passed {
  id: string;
  at: Position;
  nested: boolean;
}

/**
 * Analyzes a JavaScript/TypeScript project: modules with their imports and
 * exports, every function as a node, and the calls between them as edges.
 */
export function analyzeProject(input: ProjectInput): AnalysisResult {
  const project = createProject(input);
  const nodes: CgraphNode[] = [];
  const declarations = new Map<ts.Node, string>();
  // The depth check in createProject keeps deep files out; this catches whatever it missed.
  const skipped = new Set<string>();
  const guarded = (id: string, work: () => void): void => {
    if (skipped.has(id)) return;
    try {
      work();
    } catch (error) {
      if (!isStackOverflow(error)) throw error;
      skipped.add(id);
      input.onSkip?.(id, TOO_DEEP);
    }
  };
  for (const id of project.ids) {
    guarded(id, () => {
      const collected = collectNodes(project.sourceFile(id), id);
      nodes.push(...collected.nodes);
      for (const [declaration, nodeId] of collected.declarations) {
        declarations.set(declaration, nodeId);
      }
    });
  }

  const linker = new Linker(new Names(project, declarations), nodes);
  for (const [i, id] of project.ids.entries()) {
    input.onProgress?.('link', i / project.ids.length);
    guarded(id, () => linker.linkFile(project.sourceFile(id), id));
  }
  input.onProgress?.('link', 1);
  const linked = linker.finish();

  return {
    modules: moduleLinks(project),
    nodes: [...nodes, ...linked.nodes],
    edges: linked.edges,
    calls: linked.calls,
    exported: exportedFunctions(project, linker.names),
    programs: project.ids.filter((id) => isProgram(project.sourceFile(id))),
    active: project.ids.filter((id) => isActive(project.sourceFile(id))),
  };
}

function exportedFunctions(project: Project, names: Names): Record<string, Record<string, string>> {
  const found: Record<string, Record<string, string>> = {};
  for (const id of project.ids) {
    const module = names.checker.getSymbolAtLocation(project.sourceFile(id));
    if (!module) continue;
    const functions = names.checker.getExportsOfModule(module).flatMap((symbol) => {
      const node = names.functionNamed(symbol);
      return node ? [[symbol.name, node] as const] : [];
    });
    if (functions.length > 0) found[id] = Object.fromEntries(functions);
  }
  return found;
}

export const jsAdapter: LanguageAdapter = {
  id: 'js',
  extensions: Object.keys(SCRIPT_KINDS),
  layout,
  declarations: topLevelDeclarations,
  setup: topLevelSetup,
  analyze: analyzeProject,
};

/** Turns calls into edges: who calls, runs or hands over what. */
class Linker {
  private readonly nodesById: Map<string, CgraphNode>;
  private readonly extraNodes = new Map<string, CgraphNode>();
  private readonly edges = new Map<string, EdgeDraft>();
  private readonly invokedParams = new Map<string, Map<number, Position>>();
  private readonly calls: CallSite[] = [];
  private readonly lostCalls = new Set<string>();
  private readonly values: Values;
  private readonly markup: Markup;

  constructor(
    readonly names: Names,
    nodes: readonly CgraphNode[],
  ) {
    this.nodesById = new Map(nodes.map((node) => [node.id, node]));
    this.values = new Values(names);
    this.markup = new Markup(
      names,
      this.values,
      (expression, sourceFile) => this.functionsIn(expression, sourceFile),
      (edge) => this.addEdge(edge),
      (from, at, via) => this.addDynamic(from, from.slice(0, from.indexOf('#')), at, via),
    );
  }

  linkFile(sourceFile: ts.SourceFile, id: string): void {
    const moduleOwner = (): string => this.moduleInit(sourceFile, id);
    const visit = (node: ts.Node, owner: () => string): void => {
      const declared = this.names.declarations.get(node);
      const current = declared ? () => declared : owner;
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        this.linkCall(node, sourceFile, id, current);
      } else if (ts.isPropertyAccessExpression(node)) {
        for (const target of this.names.accessors(node, id)) {
          if (target.kind !== 'project') continue;
          const at = position(sourceFile, node.name);
          const { id: to, confidence } = target;
          this.addEdge({ from: current(), to, kind: 'call', at, confidence });
        }
      } else if (ts.isTaggedTemplateExpression(node)) {
        this.linkTemplate(node, sourceFile, id, current);
      } else if (isElement(node)) {
        this.calls.push(this.markup.link(node, sourceFile, current));
      }
      ts.forEachChild(node, (child) => visit(child, current));
    };
    ts.forEachChild(sourceFile, (child) => visit(child, moduleOwner));
  }

  finish(): { nodes: CgraphNode[]; edges: EdgeDraft[]; calls: CallSite[] } {
    this.markup.finish();
    const calls = [...this.calls].sort(
      (a, b) =>
        compare(a.module, b.module) || compare(a.at[0], b.at[0]) || compare(a.at[1], b.at[1]),
    );
    return { nodes: [...this.extraNodes.values()], edges: [...this.edges.values()], calls };
  }

  /** `` sql`select 1` `` calls `sql`. Tags from packages only build text, so they are left out. */
  private linkTemplate(
    template: ts.TaggedTemplateExpression,
    sourceFile: ts.SourceFile,
    moduleId: string,
    owner: () => string,
  ): void {
    const target = this.names.resolveCallee(unwrap(template.tag), false, moduleId);
    if (target?.kind !== 'project') return;
    const at = position(sourceFile, template);
    const { id: to, confidence } = target;
    this.addEdge({ from: owner(), to, kind: 'call', at, confidence });
  }

  private linkCall(
    call: ts.CallExpression | ts.NewExpression,
    sourceFile: ts.SourceFile,
    moduleId: string,
    owner: () => string,
  ): void {
    const written = unwrap(call.expression);
    const through = ts.isCallExpression(call) ? this.calledThrough(written) : null;
    const callee = through?.fn ?? written;
    const given = call.arguments ?? ts.factory.createNodeArray<ts.Expression>();
    const args = through ? through.args(given) : given;
    const at = position(sourceFile, call);
    this.calls.push(
      this.values.describeCall(call, owner()),
      ...this.values.expandLoopCall(call, owner()),
    );

    if (ts.isCallExpression(call) && isComputedLoad(call)) {
      this.addDynamic(owner(), moduleId, at);
      return;
    }
    if (
      ts.isElementAccessExpression(callee) &&
      !ts.isStringLiteralLike(callee.argumentExpression)
    ) {
      this.addDynamic(owner(), moduleId, at, calleeLabel(callee));
      return;
    }

    if (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(callee) &&
      PROMISE_HANDLERS.has(callee.name.text)
    ) {
      const handlerAt = position(sourceFile, callee.name);
      for (const arg of args) {
        const handler = this.names.functionTarget(arg);
        if (handler) {
          this.addEdge({
            from: owner(),
            to: handler,
            kind: 'then',
            at: handlerAt,
            confidence: 'certain',
          });
        }
      }
      return;
    }

    const target = this.names.resolveCallee(callee, ts.isNewExpression(call), moduleId);
    const replaced: Target[] =
      target?.kind === 'project'
        ? this.names
            .replacements(callee)
            .map((other) => ({ kind: 'project', id: other, confidence: 'guess' }))
        : [];
    const reached = target
      ? [target, ...replaced]
      : this.names.indirectTargets(callee, ts.isNewExpression(call));
    for (const item of reached) {
      const to = item.kind === 'project' ? item.id : this.external(item);
      const params = item.kind === 'project' ? this.nodesById.get(item.id)?.params : undefined;
      const edge: EdgeDraft & { at: Position } = {
        from: owner(),
        to,
        kind: ts.isNewExpression(call) ? 'new' : 'call',
        at,
        confidence: item.confidence,
      };
      if (isAwaited(call)) edge.await = true;
      if (args.length > 0) edge.args = args.map((arg, i) => argument(arg, i, params, sourceFile));
      this.addEdge(edge);
    }
    if (reached.length === 0 && ts.isCallExpression(call)) {
      const isLost = this.names.isLostCall(callee);
      // Told once per function: a translation helper called on every line is one unknown, not fifty.
      const via = calleeLabel(callee);
      const from = owner();
      const report = (): void => {
        const key = `${from}|${via}`;
        if (!this.lostCalls.has(key)) this.addDynamic(from, moduleId, at, via);
        this.lostCalls.add(key);
      };
      if (!this.markup.callsProp(callee, isLost ? report : undefined) && isLost) report();
    }

    const handed: HandedFunction[] = [];
    for (const [index, arg] of args.entries()) {
      for (const passed of this.functionsIn(arg, sourceFile)) {
        if (!passed.nested) {
          this.addEdge({
            from: owner(),
            to: passed.id,
            kind: 'passes',
            at: passed.at,
            confidence: 'certain',
          });
        }
        const runners = passed.nested
          ? []
          : reached.flatMap((item) => {
              const invokedAt =
                item.kind === 'project' ? this.invocations(item.id).get(index) : undefined;
              return item.kind === 'project' && invokedAt ? [{ id: item.id, invokedAt }] : [];
            });
        for (const { id, invokedAt } of runners) {
          this.addEdge({
            from: id,
            to: passed.id,
            kind: 'invokes',
            at: invokedAt,
            confidence: 'likely',
          });
        }
        if (runners.length > 0) continue;
        // Nothing in the project is seen running it, so the step belongs to whoever handed it over.
        const intoProject = reached.some((item) => item.kind === 'project');
        const invokes: EdgeDraft & { at: Position } = {
          from: owner(),
          to: passed.id,
          kind: 'invokes',
          at: passed.at,
          confidence: passed.nested || intoProject ? 'guess' : 'likely',
        };
        if (isAwaited(call) || isAwaitedInGroup(call)) invokes.await = true;
        this.addEdge(invokes);
        handed.push({ node: passed.id, argument: index, at: passed.at });
      }
    }
    if (handed.length > 0) this.values.describeCall(call, owner()).handed = handed;
  }

  /** `fn.call(self, a)`, `fn.apply(self, list)` and `fn.bind(self)(a)` run `fn`. */
  private calledThrough(callee: ts.Expression): {
    fn: ts.Expression;
    args: (given: readonly ts.Expression[]) => readonly ts.Expression[];
  } | null {
    const bound = ts.isCallExpression(callee) ? callee : null;
    const access = bound ? unwrap(bound.expression) : callee;
    if (!ts.isPropertyAccessExpression(access)) return null;
    const how = access.name.text;
    if (bound ? how !== 'bind' : how !== 'call' && how !== 'apply') return null;
    const fn = unwrap(access.expression);
    if (!this.names.functionTarget(fn)) return null;
    if (how === 'apply') return { fn, args: () => [] };
    if (how === 'call') return { fn, args: (given) => given.slice(1) };
    return { fn, args: (given) => [...(bound?.arguments.slice(1) ?? []), ...given] };
  }

  /** Functions an argument hands over: itself, or those inside an object or list literal. */
  private functionsIn(arg: ts.Expression, sourceFile: ts.SourceFile): Passed[] {
    const found: Passed[] = [];
    const add = (id: string | null, node: ts.Node, depth: number): void => {
      if (id) found.push({ id, at: position(sourceFile, node), nested: depth > 0 });
    };
    const visit = (expression: ts.Expression, depth: number): void => {
      const value = unwrap(expression);
      if (ts.isObjectLiteralExpression(value)) {
        if (depth >= MAX_OPTION_DEPTH) return;
        for (const property of value.properties) {
          if (ts.isPropertyAssignment(property)) visit(property.initializer, depth + 1);
          else if (ts.isMethodDeclaration(property)) {
            add(this.names.declarations.get(property) ?? null, property, depth + 1);
          } else if (ts.isShorthandPropertyAssignment(property)) {
            const symbol = this.names.checker.getShorthandAssignmentValueSymbol(property);
            add(symbol ? this.names.functionOfSymbol(symbol, false) : null, property, depth + 1);
          }
        }
      } else if (ts.isArrayLiteralExpression(value)) {
        if (depth >= MAX_OPTION_DEPTH) return;
        for (const element of value.elements) visit(element, depth + 1);
      } else add(this.names.functionTarget(value), expression, depth);
    };
    visit(arg, 0);
    return found;
  }

  private external(target: Extract<Target, { kind: 'external' }>): string {
    const id = `${target.module}#${target.path}`;
    if (!this.extraNodes.has(id)) {
      this.extraNodes.set(id, { id, kind: 'external', name: target.path, module: target.module });
    }
    return id;
  }

  private moduleInit(sourceFile: ts.SourceFile, moduleId: string): string {
    const id = `${moduleId}#${MODULE_INIT}`;
    if (!this.extraNodes.has(id)) {
      const end = sourceFile.getLineAndCharacterOfPosition(sourceFile.getEnd());
      this.extraNodes.set(id, {
        id,
        kind: 'module-init',
        name: MODULE_INIT,
        module: moduleId,
        span: [1, 0, end.line + 1, end.character],
      });
    }
    return id;
  }

  private addDynamic(owner: string, moduleId: string, at: Position, via?: string): void {
    const id = `${moduleId}#${DYNAMIC}`;
    if (!this.extraNodes.has(id)) {
      this.extraNodes.set(id, { id, kind: 'dynamic', name: DYNAMIC, module: moduleId });
    }
    this.addEdge({
      from: owner,
      to: id,
      kind: 'dynamic',
      at,
      ...(via ? { via } : {}),
      confidence: 'unknown',
    });
  }

  /** The same call site reached twice (a function passed in two places) is one edge. */
  private addEdge(edge: EdgeDraft & { at: Position }): void {
    const key = `${edge.from}|${edge.to}|${edge.kind}|${edge.at.join(':')}`;
    if (!this.edges.has(key)) this.edges.set(key, edge);
  }

  /** Where a function calls each of its own parameters: parameter index to first call site. */
  private invocations(id: string): Map<number, Position> {
    const cached = this.invokedParams.get(id);
    if (cached) return cached;
    const found = new Map<number, Position>();
    const fn = this.names.declarationsById.get(id);
    if (fn && ts.isFunctionLike(fn)) {
      const params = fn.parameters;
      const sourceFile = fn.getSourceFile();
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(unwrap(node.expression))) {
          const declaration = this.names.checker.getSymbolAtLocation(
            unwrap(node.expression),
          )?.valueDeclaration;
          const index = declaration ? params.indexOf(declaration as ts.ParameterDeclaration) : -1;
          if (index >= 0 && !found.has(index)) found.set(index, position(sourceFile, node));
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(fn, visit);
    }
    this.invokedParams.set(id, found);
    return found;
  }
}

function compare(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function argument(
  arg: ts.Expression,
  index: number,
  params: readonly string[] | undefined,
  sourceFile: ts.SourceFile,
): { expr: string; param?: string } {
  const expr = shorten(arg.getText(sourceFile));
  const param = paramFor(index, params);
  return param ? { expr, param } : { expr };
}

function paramFor(index: number, params: readonly string[] | undefined): string | undefined {
  if (!params) return undefined;
  const own = params[index];
  if (own !== undefined) return own.startsWith('...') ? own.slice(3) : own;
  const last = params[params.length - 1];
  return last?.startsWith('...') ? last.slice(3) : undefined;
}
