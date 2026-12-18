import { existsSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { impact } from '@clario/core';
import { jsAdapter } from '@clario/lang-js';
import type { CgraphDocument } from '@clario/schema';
import { type CommandDef, defineCommand, renderUsage, runCommand } from 'citty';
import pkg from '../package.json' with { type: 'json' };
import { mapPackages, packageAliases, projectRoots } from './alias.ts';
import { changedConfig, describeConfig } from './config-changes.ts';
import { renderContext } from './context.ts';
import { escapeText } from './escape.ts';
import { changesSince } from './git.ts';
import { renderImpactComment } from './impact-markdown.ts';
import { EXIT_FAILURE, EXIT_USAGE, Failure, type Io, UsageError } from './io.ts';
import { findNode, related, shortName, where } from './query.ts';
import {
  analyzeFolder,
  DEFAULT_OUT,
  reportSkipped,
  reportWarning,
  scanFolder,
  timestamp,
} from './scan.ts';
import { describeIssues, readDocument } from './store.ts';
import { describeTopLevel, topLevelChanges } from './top-level.ts';
import { viewCommand } from './view/command.ts';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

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
        `${unchanged ? `${shown} is unchanged` : `Wrote ${shown}`}: ${plural(nodes, 'function')}, ${plural(actions, 'action')}, ${plural(features, 'feature')}.\n`,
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
      json: { type: 'boolean', description: 'Print JSON' },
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
          `Nothing ${args.kind === 'callers' ? 'calls' : 'is called by'} ${escapeText(shortName(node.id))}.\n`,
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
        description: 'Feature, action or function (default: the whole project)',
        required: false,
      },
      file: fileArg,
    },
    run({ args }) {
      const doc = readDocument(io.cwd, args.file);
      io.out(renderContext(doc, args.name, aliasesFor(io, doc, args.file)));
    },
  });

  const impactCommand = defineCommand({
    meta: { name: 'impact', description: 'Show which actions and features a git diff touches' },
    args: {
      dir: { type: 'positional', description: 'Project folder (default: here)', required: false },
      base: {
        type: 'string',
        description: 'Branch, tag or commit to compare with, like origin/main',
        required: true,
      },
      json: { type: 'boolean', description: 'Print JSON' },
      markdown: { type: 'boolean', description: 'Print a pull request comment in Markdown' },
    },
    run({ args }) {
      if (args.json && args.markdown) {
        throw new UsageError('Use --markdown and --json one at a time.');
      }
      const root = folderOf(io, args.dir);
      const { spans, files, deleted: removed } = changesSince(root, args.base);
      const deleted = removed.filter((file) =>
        jsAdapter.extensions.some((ext) => file.endsWith(ext)),
      );
      if (deleted.length > 0) {
        io.err(
          `Couldn't map ${plural(deleted.length, 'deleted file')}: ${deleted.join(', ')}. Code that used ${deleted.length === 1 ? 'it' : 'them'} shows up only where it changed too.
`,
        );
      }
      const { document } = analyzeFolder(
        root,
        timestamp(io),
        undefined,
        reportSkipped(io),
        reportWarning(io),
      );
      const topLevel = topLevelChanges(root, document, spans);
      const config = changedConfig(document, files);
      const result = impact(
        document,
        spans,
        topLevel.flatMap((change) => change.readers),
      );
      if (args.json) {
        io.out(
          `${JSON.stringify({ base: args.base, files, deleted, ...result, ...(topLevel.length > 0 ? { topLevel } : {}), ...(config.length > 0 ? { config } : {}) }, null, 2)}\n`,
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
            deleted,
            topLevel,
            config,
          }),
        );
        return;
      }
      const notes = [...describeTopLevel(topLevel), ...describeConfig(config)];
      if (result.changed.length === 0) {
        io.out(
          notes.length > 0
            ? `No functions changed. ${notes.join(' ')}\n`
            : 'No functions changed, so no actions are affected.\n',
        );
        return;
      }
      const names = (ids: string[], list: { id: string; name: string }[]) =>
        ids.map((id) => list.find((item) => item.id === id)?.name ?? id).join(', ');
      io.out(
        `${plural(files.length, 'file')} changed, touching ${plural(result.changed.length, 'function')}.\n` +
          `Actions: ${names(result.actions, document.actions) || 'none'}\n` +
          `Features: ${names(result.features, document.features) || 'none'}\n` +
          notes.map((line) => `${line}\n`).join(''),
      );
    },
  });

  return defineCommand({
    meta: { name: 'clario', version: pkg.version, description: pkg.description },
    subCommands: { scan, validate, query, context, impact: impactCommand, view: viewCommand(io) },
  });
}

const HELP = new Set(['--help', '-h']);

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const main = createMain(io);
  const rawArgs = [...argv];
  try {
    if (rawArgs.length === 1 && rawArgs[0] === '--version') {
      io.out(`${pkg.version}\n`);
      return 0;
    }
    if (rawArgs.some((arg) => HELP.has(arg))) {
      const subs = (main.subCommands ?? {}) as Record<string, CommandDef>;
      const name = rawArgs.find((arg) => arg in subs);
      const sub = name ? subs[name] : undefined;
      io.out(`${await renderUsage(sub ?? main, sub ? main : undefined)}\n`);
      return 0;
    }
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
