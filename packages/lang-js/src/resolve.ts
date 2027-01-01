import type { ModuleLinks, ProjectInput } from '@clario/core';
import type { CgraphModule } from '@clario/schema';
import ts from 'typescript';
import { languageOf } from './languages.ts';
import { createProject, type Project } from './project.ts';
import { REACT_TYPES } from './react-types.ts';

export type { ModuleLinks, ProjectInput };

type ImportKind = CgraphModule['imports'][number]['kind'];

interface ImportSite {
  specifier: string;
  names: string[];
  kind: ImportKind;
}

const ALL = '*';

/**
 * Resolves every import of the given files and lists what each file exports.
 * Uses one TypeScript program, so resolution matches what the project's own
 * tsconfig/jsconfig would do (`paths`, index files, extension probing).
 */
export function resolveModules(input: ProjectInput): ModuleLinks[] {
  return moduleLinks(createProject(input));
}

export function moduleLinks(project: Project): ModuleLinks[] {
  return project.ids.map((id) => {
    const sourceFile = project.sourceFile(id);
    return {
      id,
      language: languageOf(id),
      imports: mergeImports(
        collectImports(sourceFile).map((site) => ({
          from: project.resolveSpecifier(site.specifier, sourceFile.fileName),
          names: site.names,
          kind: site.kind,
        })),
      ),
      exports: collectExports(sourceFile, project.checker),
    };
  });
}

function collectImports(sourceFile: ts.SourceFile): ImportSite[] {
  const sites: ImportSite[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const names = importedNames(node.importClause);
      if (names) sites.push({ specifier: node.moduleSpecifier.text, names, kind: 'esm' });
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      sites.push({
        specifier: node.moduleSpecifier.text,
        names: reExportedNames(node.exportClause),
        kind: 'esm',
      });
    } else if (ts.isCallExpression(node)) {
      const specifier = literalArgument(node);
      if (specifier !== null && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        sites.push({ specifier, names: [ALL], kind: 'dynamic' });
      } else if (
        specifier !== null &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require'
      ) {
        sites.push({ specifier, names: requiredNames(node), kind: 'cjs' });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return sites;
}

/** Names taken from the source module, or null for a type-only import. */
function importedNames(clause: ts.ImportClause | undefined): string[] | null {
  if (!clause) return [];
  if (clause.isTypeOnly) return null;
  const names: string[] = [];
  if (clause.name) names.push('default');
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) names.push(ALL);
  if (bindings && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      if (!element.isTypeOnly) names.push((element.propertyName ?? element.name).text);
    }
  }
  return names.length > 0 ? names : null;
}

function reExportedNames(clause: ts.NamedExportBindings | undefined): string[] {
  if (!clause || ts.isNamespaceExport(clause)) return [ALL];
  return clause.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName ?? element.name).text);
}

function literalArgument(call: ts.CallExpression): string | null {
  const [first] = call.arguments;
  return call.arguments.length === 1 && first && ts.isStringLiteralLike(first) ? first.text : null;
}

/** `require('x').a` and `const { a } = require('x')` take `a`; anything else takes the whole module. */
function requiredNames(call: ts.CallExpression): string[] {
  const parent = call.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === call) {
    return [parent.name.text];
  }
  if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
    return parent.name.elements.map((element) => {
      const key = element.propertyName ?? element.name;
      return !element.dotDotDotToken && ts.isIdentifier(key) ? key.text : ALL;
    });
  }
  return [ALL];
}

function mergeImports(imports: CgraphModule['imports']): CgraphModule['imports'] {
  const merged = new Map<string, { from: string; kind: ImportKind; names: Set<string> }>();
  for (const { from, kind, names } of imports) {
    const key = `${kind}\0${from}`;
    const entry = merged.get(key) ?? { from, kind, names: new Set<string>() };
    for (const name of names) entry.names.add(name);
    merged.set(key, entry);
  }
  return [...merged.values()].map(({ from, kind, names }) => ({
    from,
    names: [...names].sort(),
    kind,
  }));
}

/** Runtime names the module exports; types and interfaces are left out. */
function collectExports(sourceFile: ts.SourceFile, checker: ts.TypeChecker): string[] {
  // The binder gives CommonJS files a module symbol too, but getSymbolAtLocation
  // only returns it for ES modules.
  const moduleSymbol = (sourceFile as ts.SourceFile & { symbol?: ts.Symbol }).symbol;
  if (!moduleSymbol) return [];
  const names = new Set<string>();
  // `module.exports = value` and `export = value` replace the whole module.
  if (moduleSymbol.exports?.has(ts.InternalSymbolName.ExportEquals)) names.add('default');
  for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    // `export * from 'react'` passes on what nobody listed, as it does for any other package.
    const isListedHere = moduleSymbol.exports?.has(symbol.escapedName);
    if (!isListedHere && target.declarations?.some(isReactType)) continue;
    if (target.flags & ts.SymbolFlags.Value) names.add(symbol.name);
  }
  return [...names].sort();
}

const isReactType = (declaration: ts.Declaration): boolean =>
  declaration.getSourceFile().fileName === REACT_TYPES;
