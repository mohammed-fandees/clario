import { type CommandDef, renderUsage } from 'citty';

const DOCS = 'https://clario.fandees.tech/docs/';

interface CommandHelp {
  /** What the command does and when to reach for it, in a few plain sentences. */
  details: string[];
  /** Commands to copy, each with what it does. */
  examples: [command: string, note: string][];
  /** Facts that save a trip to the docs. */
  notes: string[];
  /** The page of the docs about this command. */
  page: string;
}

const COMMANDS: Record<string, CommandHelp> = {
  scan: {
    details: [
      'Reads the JavaScript and TypeScript in a folder, finds the places where execution starts',
      '(routes, commands, bins, scripts, exported functions nobody calls), follows every call from',
      'each of them and writes the result to project.cgraph. Nothing in your code is run.',
    ],
    examples: [
      ['clario scan', 'Map the project in this folder'],
      ['clario scan apps/api', 'Map one app of a monorepo'],
      ['clario scan -o maps/api.cgraph', 'Write the map somewhere else'],
    ],
    notes: [
      'Skips node_modules, build output, tests and whatever .gitignore lists, and says which folders it skipped.',
      'A file with a syntax error is reported and the rest is still mapped.',
      'Prints how many of your functions the paths reach, and how many calls it could not follow.',
      'Says how many are reached only from exports nothing was found calling: a missed call looks the same.',
      'The same code gives the same file, so the map is safe to commit.',
      'Says how many imports lead to no file in the scan, since calls through them are missing.',
      'Settings (include, exclude, aliases, feature names) go in clario.config.json.',
    ],
    page: 'scan',
  },
  validate: {
    details: [
      'Checks that a .cgraph file follows the format: required fields, ids that point at real',
      'nodes and edges, spans and edge ids. Use it on a map you wrote or generated yourself.',
    ],
    examples: [
      ['clario validate', 'Check project.cgraph in this folder'],
      ['clario validate maps/api.cgraph', 'Check another file'],
    ],
    notes: ['Prints each problem with its place in the file. Exit code 0 means the file is valid.'],
    page: 'validate',
  },
  query: {
    details: [
      'Answers one question about the map: who calls this function (callers), or what does it',
      'call (callees). Give a function id, or a name if it is unique.',
    ],
    examples: [
      ['clario query callers login', 'Who calls login'],
      ['clario query callees src/auth.js#login', 'What login calls, by full id'],
      ['clario query callers login -j', 'The same answer as JSON, for scripts'],
    ],
    notes: [
      'No calls found is not proof that there are none: Clario can miss one.',
      'If a name matches several functions, the message lists their ids so you can pick one.',
      'Run it from the project folder, or point to the map with -f.',
    ],
    page: 'query',
  },
  context: {
    details: [
      "Prints a short digest of the map that fits in an AI agent's context: the whole project,",
      'or one feature, action or function. Put the command in AGENTS.md so the agent asks Clario',
      'instead of reading your files.',
    ],
    examples: [
      ['clario context', 'Overview of the whole project'],
      ['clario context "POST /auth/login"', 'One action and what it runs'],
      ['clario context view:RefundDialog', 'One part of a long path'],
      ['clario context /dashboard --whole', 'A long path with all its parts in place'],
      ['clario context login', 'One function, with its callers and callees'],
    ],
    notes: [
      'Names that come from your code are printed with control characters escaped.',
      'If a name matches more than one thing, the message lists the choices.',
    ],
    page: 'context',
  },
  impact: {
    details: [
      'Shows what a change touches: it takes the git diff against a base, finds the functions',
      'that changed, and lists the actions and features that run them. Uncommitted work counts.',
    ],
    examples: [
      ['clario impact -b origin/main', 'What my branch touches'],
      ['clario impact -b HEAD~1 -j', 'The last commit, as JSON'],
      ['clario impact -b origin/main -m', 'A pull request comment in Markdown'],
    ],
    notes: [
      'A changed top-level const, class or enum counts as a change to the functions that read it.',
      'A changed function that no known path runs is named, so you can check who uses it.',
      'Compares the paths with those at the base: routes, pages and commands that are gone are named,\n    and so are those a middleware was added to or taken from. Nothing is checked out.',
      "When a setting or a package's middleware changes, it names the actions to check.",
      'A function whose exact copy in another file was left as it was is named, with the copy.',
      'Changed config files (package.json, YAML, .env) are listed, since the map does not cover them.',
      'The GitHub Action runs this on every pull request and keeps one comment up to date.',
      'It reads git and your files; it never runs your code.',
    ],
    page: 'impact',
  },
  view: {
    details: [
      'Serves the map as an interactive page on this computer: pick a feature, pick an action,',
      'and the path it runs lights up, one step at a time, with the code beside it.',
    ],
    examples: [
      ['clario view', 'Print the address and keep serving'],
      ['clario view -o', 'Also open it in your browser'],
      ['clario view -p 8080', 'Use another port'],
    ],
    notes: [
      'Listens on 127.0.0.1 only, and serves only the files the map lists.',
      'Shows which files changed since the scan. A new scan appears in the open page by itself.',
      'Stop it with Ctrl+C. The default port is 4310.',
    ],
    page: 'view',
  },
};

const TOP = {
  start: [
    ['clario scan', 'Map the project in this folder and write project.cgraph'],
    ['clario view', 'Look at the map in your browser'],
  ],
  examples: [
    ['clario scan', 'Map the project in this folder'],
    ['clario view -o', 'See it in your browser'],
    ['clario impact -b origin/main', 'What does my branch touch?'],
    ['clario context "POST /login"', 'A digest for an AI agent'],
  ],
} as const;

const OPTIONS: [flags: string, note: string][] = [
  ['-h, --help', 'Show help. After a command it shows that command: clario scan -h'],
  ['-v, --version', 'Print the version'],
  ['--update', 'Update clario to the latest version from npm'],
];

const styled = (usage: string): boolean => usage.includes('\u001b[');
const heading = (text: string, color: boolean): string =>
  color ? `\u001b[4m\u001b[1m${text}\u001b[22m\u001b[24m` : text;

function table(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, note]) => `  ${left.padEnd(width)}    ${note}`);
}

/** citty's usage block, followed by what the command does, examples and notes. */
export async function renderHelp(
  main: CommandDef,
  name: string | undefined,
  commands: Record<string, CommandDef>,
): Promise<string> {
  const sub = name ? commands[name] : undefined;
  const usage = await renderUsage(sub ?? main, sub ? main : undefined);
  const color = styled(usage);
  const h = (text: string) => heading(text, color);
  const lines = [usage, ''];

  const help = name ? COMMANDS[name] : undefined;
  if (help) {
    lines.push(h('DETAILS'), '', ...help.details.map((line) => `  ${line}`), '');
    lines.push(h('EXAMPLES'), '', ...table(help.examples), '');
    lines.push(h('GOOD TO KNOW'), '', ...help.notes.map((line) => `  - ${line}`), '');
    lines.push(`More: ${DOCS}${help.page}/`);
    return lines.join('\n');
  }

  lines.push(h('GET STARTED'), '', ...table(TOP.start), '');
  lines.push(h('OPTIONS'), '', ...table(OPTIONS), '');
  lines.push(h('EXAMPLES'), '', ...table(TOP.examples), '');
  lines.push('Exit codes: 0 done, 1 could not do the job, 2 wrong command line.');
  lines.push(`Docs: ${DOCS}`);
  return lines.join('\n');
}
