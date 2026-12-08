import { isBuiltin } from 'node:module';
import { isAbsolute, join, relative } from 'node:path';
import type { CgraphModule } from '@clario/schema';
import ts from 'typescript';
import { languageOf } from './languages.ts';

export interface ProjectInput {
  /** Absolute path of the project root. Module ids are relative to it. */
  root: string;
  /** Source files to analyze: project-relative paths with forward slashes. */
  files: readonly string[];
  /**
   * Bundler aliases tsconfig doesn't know (Vite/webpack `resolve.alias`):
   * `{ "~": "src" }` maps `~/lib/store` to `src/lib/store`.
   */
  aliases?: Readonly<Record<string, string>>;
}

export type ModuleLinks = Pick<CgraphModule, 'id' | 'language' | 'imports' | 'exports'>;

type ImportKind = CgraphModule['imports'][number]['kind'];

interface ImportSite {
  specifier: string;
  names: string[];
  kind: ImportKind;
}

const CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];

/** npm package name at the start of a bare specifier; the rest is a subpath. */
const PACKAGE_NAME = /^(?:@[a-z0-9-][a-z0-9._-]*\/)?[a-z0-9-][a-z0-9._-]*(?=\/|$)/;

const ALL = '*';

/**
 * Resolves every import of the given files and lists what each file exports.
 * Uses one TypeScript program, so resolution matches what the project's own
 * tsconfig/jsconfig would do (`paths`, index files, extension probing).
 */
export function resolveModules({ root, files, aliases = {} }: ProjectInput): ModuleLinks[] {
  for (const file of files) languageOf(file);

  const options = compilerOptions(root);
  const host = ts.createCompilerHost(options);
  const program = ts.createProgram({
    rootNames: files.map((file) => join(root, file)),
    options,
    host,
  });
  const checker = program.getTypeChecker();
  const known = new Set(files);
  const aliasEntries = Object.entries(aliases).sort(([a], [b]) => b.length - a.length);

  const toProjectPath = (absolute: string): string =>
    relative(root, absolute).split('\\').join('/');

  const resolveWith = (specifier: string, containingFile: string): string | null => {
    const { resolvedModule } = ts.resolveModuleName(specifier, containingFile, options, host);
    if (!resolvedModule) return null;
    if (resolvedModule.isExternalLibraryImport) {
      return `pkg:${resolvedModule.packageId?.name ?? packageName(specifier) ?? specifier}`;
    }
    const path = toProjectPath(resolvedModule.resolvedFileName);
    return known.has(path) ? path : `unresolved:${specifier}`;
  };

  const resolveSpecifier = (specifier: string, containingFile: string): string => {
    if (isBuiltin(specifier)) return `pkg:node:${specifier.replace(/^node:/, '')}`;

    const viaProject = resolveWith(specifier, containingFile);
    if (viaProject) return viaProject;

    for (const [alias, target] of aliasEntries) {
      if (specifier !== alias && !specifier.startsWith(`${alias}/`)) continue;
      const rewritten = join(root, target, specifier.slice(alias.length));
      return resolveWith(rewritten, containingFile) ?? `unresolved:${specifier}`;
    }

    const name = packageName(specifier);
    return name ? `pkg:${name}` : `unresolved:${specifier}`;
  };

  return [...new Set(files)].sort().map((id) => {
    const sourceFile = program.getSourceFile(join(root, id));
    if (!sourceFile) throw new Error(`Could not read ${id}`);
    return {
      id,
      language: languageOf(id),
      imports: mergeImports(
        collectImports(sourceFile).map((site) => ({
          from: resolveSpecifier(site.specifier, sourceFile.fileName),
          names: site.names,
          kind: site.kind,
        })),
      ),
      exports: collectExports(sourceFile, checker),
    };
  });
}

function compilerOptions(root: string): ts.CompilerOptions {
  const defaults: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
  };
  const configPath = CONFIG_FILES.map((name) => join(root, name)).find(ts.sys.fileExists);
  const fromConfig = configPath
    ? ts.parseJsonConfigFileContent(
        ts.readConfigFile(configPath, ts.sys.readFile).config,
        ts.sys,
        root,
      ).options
    : {};
  return {
    ...defaults,
    ...fromConfig,
    allowJs: true,
    noEmit: true,
    // Only the given files are analyzed: don't pull in node_modules, @types or lib files.
    noResolve: true,
    noLib: true,
    types: [],
  };
}

function packageName(specifier: string): string | null {
  if (specifier.startsWith('.') || isAbsolute(specifier)) return null;
  return PACKAGE_NAME.exec(specifier)?.[0] ?? null;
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
    if (target.flags & ts.SymbolFlags.Value) names.add(symbol.name);
  }
  return [...names].sort();
}
