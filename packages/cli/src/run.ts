import { existsSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { coverage, impact, viewTrail } from '@clario/core';
import type { CgraphDocument } from '@clario/schema';
import { type CommandDef, defineCommand, runCommand } from 'citty';
import pkg from '../package.json' with { type: 'json' };
import { mapPackages, packageAliases, projectRoots } from './alias.ts';
import { changedConfig, describeConfig } from './config-changes.ts';
import { renderContext } from './context.ts';
import { describeCopies, unchangedCopies } from './copies.ts';
import { describeNoFunctions, describeStillImported, stillImported } from './deleted.ts';
import { escapeText } from './escape.ts';
import { changesSince } from './git.ts';
import { renderHelp } from './help.ts';
import { inViews, renderImpactComment } from './impact-markdown.ts';
import { EXIT_FAILURE, EXIT_USAGE, Failure, type Io, UsageError } from './io.ts';
import { adapterOf } from './languages.ts';
import { checkOptions } from './options.ts';
import { findNode, related, shortName, where } from './query.ts';
import { analyzeFolder, DEFAULT_OUT, scanFolder, timestamp, withListener } from './scan.ts';
import { describeSetup, setupChanges, withoutSetup } from './setup.ts';
import { describeIssues, readDocument } from './store.ts';
import { describeTopLevel, topLevelChanges } from './top-level.ts';
import { describeUncalled, uncalledAmong } from './uncalled.ts';
import { describeUnmapped } from './unmapped.ts';
import { UPDATE_COMMAND } from './update.ts';
import { viewCommand } from './view/command.ts';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Says how much of the project the paths explain; silent when there are no functions to cover. */
function describeCoverage(doc: CgraphDocument): string {
  const { functions, reached, onlyFromUncalled, cut, unknownCalls } = coverage(doc);
  if (functions === 0) return '';
  const share = Math.floor((reached / functions) * 100);
  const lost = unknownCalls > 0 ? ` ${plural(unknownCalls, 'call')} couldn't be followed.` : '';
  const uncalled =
    onlyFromUncalled > 0
      ? `${onlyFromUncalled} of the functions reached ${onlyFromUncalled === 1 ? 'is' : 'are'} there only through exports nothing was found calling.\n`
      : '';
  const short =
    cut > 0
      ? `Paths stop at the depth limit before ${plural(cut, 'function')}. Raise maxDepth to follow them further.\n`
      : '';
  return `Paths reach ${reached} of ${functions} of your own functions (${share}%).${lost}\n${uncalled}${short}`;
}

function folderOf(io: Io, dir: string | undefined): string {
  const root = resolve(io.cwd, dir ?? '.');
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Failure(`Can't find the folder ${dir ?? root}.`);
  }
  return root;
}

/** Package aliases for a map, saying on stderr when its packages can't be found. */
const aliasesFor = (io: Io, doc: CgraphDocument, file: string) => (): Map<string, string> => {
  const { folders, missing } = mapPackages(doc, projectRoots(io.cwd, file));
  if (missing) io.err(missing);
  return packageAliases(doc, folders);
};

const fileArg = {
  type: 'string',
  alias: 'f',
  description: 'The .cgraph file to read',
  default: DEFAULT_OUT,
} as const;

export function createMain(io: Io): CommandDef {
  const scan = defineCommand({
    meta: { name: 'scan', description: 'Map a project and write project.cgraph' },
    args: {
      dir: { type: 'positional', description: 'Folder to scan (default: here)', required: false },
      out: {
        type: 'string',
        alias: 'o',
        description: `Where to write the map (default: ${DEFAULT_OUT} in the folder)`,
      },
    },
    run({ args }) {
      const root = folderOf(io, args.dir);
      const out = args.out ? resolve(io.cwd, args.out) : resolve(root, DEFAULT_OUT);
      const shown = relative(io.cwd, out) || out;
      const { document, unchanged } = scanFolder(root, out, io);
      const { actions, features, nodes } = document.stats;
      io.out(
        `${unchanged ? `${shown} is unchanged` : `Wrote ${shown}`}: ${plural(nodes, 'function')}, ${plural(actions, 'action')}, ${plural(features, 'feature')}.\n${describeCoverage(document)}`,
      );
    },
  });

  const validate = defineCommand({
    meta: { name: 'validate', description: 'Check that a .cgraph file is well formed' },
    args: {
      file: {
        type: 'positional',
        description: `File to check (default: ${DEFAULT_OUT})`,
        required: false,
      },
    },
    run({ args }) {
      const name = args.file ?? DEFAULT_OUT;
      const document = readDocument(io.cwd, name);
      io.out(
        `${name} is valid: ${plural(document.nodes.length, 'node')}, ${plural(document.edges.length, 'edge')}.\n`,
      );
    },
  });

  const query = defineCommand({
    meta: { name: 'query', description: 'List the callers or callees of a function' },
    args: {
      kind: { type: 'positional', description: 'callers or callees', required: true },
      id: {
        type: 'positional',
        description: 'Function id, or a name that is unique',
        required: true,
      },
      json: { type: 'boolean', alias: 'j', description: 'Print JSON instead of text' },
      file: fileArg,
    },
    run({ args }) {
      if (args.kind !== 'callers' && args.kind !== 'callees') {
        throw new UsageError(`Ask for callers or callees, not "${args.kind}".`);
      }
      const doc = readDocument(io.cwd, args.file);
      const aliases = aliasesFor(io, doc, args.file)();
      const node = findNode(doc, args.id, aliases);
      const found = related(doc, node, args.kind, aliases);
      if (args.json) {
        const place = node.span ? { file: node.module, line: node.span[0] } : { file: node.module };
        io.out(
          `${JSON.stringify({ node: { id: node.id, ...place }, [args.kind]: found }, null, 2)}\n`,
        );
        return;
      }
      if (found.length === 0) {
        io.out(
          args.kind === 'callers'
            ? `No calls to ${escapeText(shortName(node.id))} were found. Clario can miss a call, so search the code before you treat it as unused.\n`
            : `No calls were found in ${escapeText(shortName(node.id))}.\n`,
        );
        return;
      }
      const lines = found.map((item) => {
        const other = doc.nodes.find((n) => n.id === item.id);
        const site =
          item.at && args.kind === 'callers' ? `${other?.module}:${item.at[0]}` : where(other);
        return `  ${escapeText(shortName(item.id))}  ${escapeText(site)}  ${item.kind}`;
      });
      io.out(
        `${args.kind === 'callers' ? 'Callers' : 'Callees'} of ${escapeText(shortName(node.id))} (${escapeText(where(node))})\n${lines.join('\n')}\n`,
      );
    },
  });

  const context = defineCommand({
    meta: {
      name: 'context',
      description: 'Print a short digest of a feature, action or function, for an AI agent',
    },
    args: {
      name: {
        type: 'positional',
        description: 'Feature, action, view or function (default: the whole project)',
        required: false,
      },
      whole: {
        type: 'boolean',
        alias: 'w',
        description: 'Print long paths whole, with their views in place',
      },
      file: fileArg,
    },
    run({ args }) {
      const doc = readDocument(io.cwd, args.file);
      io.out(renderContext(doc, args.name, aliasesFor(io, doc, args.file), args.whole));
    },
  });

  const impactCommand = defineCommand({
    meta: { name: 'impact', description: 'Show which actions and features a git diff touches' },
    args: {
      dir: { type: 'positional', description: 'Project folder (default: here)', required: false },
      base: {
        type: 'string',
        alias: 'b',
        description: 'Branch, tag or commit to compare with, like origin/main',
        required: true,
      },
      json: { type: 'boolean', alias: 'j', description: 'Print JSON instead of text' },
      markdown: {
        type: 'boolean',
        alias: 'm',
        description: 'Print a pull request comment in Markdown',
      },
    },
    run({ args }) {
      if (args.json && args.markdown) {
        throw new UsageError('Use --markdown and --json one at a time.');
      }
      const root = folderOf(io, args.dir);
      const { spans, files, deleted: removed, before } = changesSince(root, args.base);
      const deleted = removed.filter((file) => adapterOf(file) !== undefined);
      if (deleted.length > 0) {
        io.err(
          `Couldn't map ${plural(deleted.length, 'deleted file')}: ${deleted.join(', ')}. Code that used ${deleted.length === 1 ? 'it' : 'them'} shows up only where it changed too.
`,
        );
      }
      const { document } = withListener(
        args.json ? { ...io, terminal: undefined } : io,
        (listener) => analyzeFolder(root, timestamp(io), undefined, listener),
      );
      const topLevel = topLevelChanges(root, document, spans);
      const config = changedConfig(document, files);
      const setup = setupChanges(root, document, spans, before);
      const imported = stillImported(document, deleted);
      const copies = unchangedCopies(root, document, spans, before);
      const result = impact(
        document,
        spans,
        topLevel.flatMap((change) => change.readers),
      );
      const uncalled = uncalledAmong(document, result.actions);
      const within = Object.fromEntries(
        result.actions.flatMap((id) => {
          const trail = viewTrail(document, id, result.changed);
          return trail.length > 0 ? [[id, trail]] : [];
        }),
      );
      if (args.json) {
        io.out(
          `${JSON.stringify({ base: args.base, files, deleted, ...result, ...(Object.keys(within).length > 0 ? { within } : {}), ...(topLevel.length > 0 ? { topLevel } : {}), ...(config.length > 0 ? { config } : {}), ...(copies.length > 0 ? { copies } : {}), ...(setup.length > 0 ? { setup } : {}), ...(imported.length > 0 ? { stillImported: imported } : {}), ...(uncalled.length > 0 ? { uncalled } : {}) }, null, 2)}\n`,
        );
        return;
      }
      if (args.markdown) {
        io.out(
          renderImpactComment({
            document,
            files: files.length,
            changed: result.changed.length,
            actions: result.actions,
            within,
            unmapped: result.unmapped,
            deleted,
            topLevel,
            config,
            copies,
            setup,
            stillImported: imported,
            uncalled,
          }),
        );
        return;
      }
      const notes = [
        ...describeStillImported(imported),
        ...describeSetup(setup, document),
        ...describeTopLevel(topLevel),
        ...describeConfig(config),
      ];
      if (result.changed.length === 0) {
        io.out(`${describeNoFunctions(deleted.length > 0, notes)}\n`);
        return;
      }
      const names = (
        ids: string[],
        list: { id: string; name: string }[],
        more: (id: string) => string = () => '',
      ) =>
        ids.map((id) => `${list.find((item) => item.id === id)?.name ?? id}${more(id)}`).join(', ');
      io.out(
        `${plural(files.length, 'file')} changed, touching ${plural(result.changed.length, 'function')}.\n` +
          `Actions: ${
            names(result.actions, document.actions, (id) => inViews(within[id])) || 'none found'
          }\n` +
          `Features: ${names(result.features, document.features) || 'none found'}\n` +
          [
            ...describeUnmapped(
              withoutSetup(result.unmapped, setup),
              document,
              result.actions.length > 0,
            ),
            ...describeUncalled(uncalled, document),
            ...describeCopies(copies),
            ...notes,
          ]
            .map((line) => `${line}\n`)
            .join(''),
      );
    },
  });

  return defineCommand({
    meta: { name: 'clario', version: pkg.version, description: pkg.description },
    subCommands: { scan, validate, query, context, impact: impactCommand, view: viewCommand(io) },
  });
}

const HELP = new Set(['--help', '-h']);
const VERSION = new Set(['--version', '-v']);

async function update(io: Io): Promise<number> {
  io.out(`Updating clario ${pkg.version} with \`${UPDATE_COMMAND}\`...\n`);
  const code = io.update ? await io.update() : 1;
  if (code !== 0) {
    io.err(`Couldn't update clario. Run it yourself: ${UPDATE_COMMAND}\n`);
    return EXIT_FAILURE;
  }
  io.out('Done. Run `clario -v` to see the version you have now.\n');
  return 0;
}

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const main = createMain(io);
  const rawArgs = [...argv];
  const commands = (main.subCommands ?? {}) as Record<string, CommandDef>;
  try {
    const [first, second] = rawArgs;
    if (rawArgs.length === 1 && first !== undefined && VERSION.has(first)) {
      io.out(`${pkg.version}\n`);
      return 0;
    }
    if (rawArgs.includes('--update')) {
      if (rawArgs.length > 1) throw new UsageError('--update works on its own: clario --update');
      return await update(io);
    }
    if (first === 'help') {
      if (second !== undefined && !(second in commands)) {
        throw new UsageError(`There's no command called "${second}".`);
      }
      io.out(`${await renderHelp(main, second, commands)}\n`);
      return 0;
    }
    if (rawArgs.some((arg) => HELP.has(arg))) {
      const name = rawArgs.find((arg) => arg in commands);
      io.out(`${await renderHelp(main, name, commands)}\n`);
      return 0;
    }
    checkOptions(rawArgs, commands);
    await runCommand(main, { rawArgs });
    return 0;
  } catch (error) {
    if (error instanceof Failure) {
      io.err(`${error.message}\n`);
      return EXIT_FAILURE;
    }
    if (error instanceof UsageError || (error instanceof Error && error.name === 'CLIError')) {
      io.err(`${error.message}\nRun \`clario --help\` to see what's available.\n`);
      return EXIT_USAGE;
    }
    throw error;
  }
}

export { describeIssues };
