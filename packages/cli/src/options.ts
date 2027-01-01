import type { ArgsDef, CommandDef } from 'citty';
import { UsageError } from './io.ts';

interface Option {
  name: string;
  alias: string[];
  takesValue: boolean;
}

const optionsOf = (command: CommandDef): Option[] =>
  Object.entries((command.args ?? {}) as ArgsDef).flatMap(([name, def]) =>
    def.type === 'positional'
      ? []
      : [
          {
            name,
            alias: 'alias' in def ? [def.alias ?? []].flat() : [],
            takesValue: def.type === 'string',
          },
        ],
  );

/**
 * The parser drops options it does not know, so a typo such as `--jsn` would pass for a run that
 * did what was asked. This refuses them first.
 */
export function checkOptions(
  rawArgs: readonly string[],
  commands: Readonly<Record<string, CommandDef>>,
): void {
  const at = rawArgs.findIndex((arg) => !arg.startsWith('-'));
  const name = rawArgs[at];
  const command = name === undefined ? undefined : commands[name];
  if (name === undefined || !command) return;
  if (at > 0) {
    throw new UsageError(
      `Options go after the command: clario ${name} ${rawArgs.slice(0, at).join(' ')}`,
    );
  }

  const options = optionsOf(command);
  const find = (given: string) =>
    options.find((option) => option.name === given || option.alias.includes(given));
  const refuse = (given: string): never => {
    const known = options.map((o) => [...o.alias.map((a) => `-${a}`), `--${o.name}`].join('/'));
    const takes = known.length > 0 ? ` It takes ${known.join(', ')}.` : '';
    throw new UsageError(`clario ${name} has no option ${given}.${takes}`);
  };

  for (let i = 1; i < rawArgs.length; i++) {
    const arg = rawArgs[i] as string;
    if (arg === '--') return;
    if (!arg.startsWith('-') || arg === '-') continue;
    if (arg.startsWith('--')) {
      const [given = '', value] = arg.slice(2).split('=', 2);
      const positive = given.startsWith('no-') ? find(given.slice(3)) : undefined;
      if (positive && !positive.takesValue) continue;
      const option = find(given) ?? refuse(`--${given}`);
      if (option.takesValue && value === undefined) i++;
      continue;
    }
    for (let c = 1; c < arg.length; c++) {
      const option = find(arg[c] as string) ?? refuse(`-${arg[c]}`);
      if (!option.takesValue) continue;
      // The rest of `-ofile` is the value; after a lone `-o` it is the next argument.
      if (c === arg.length - 1) i++;
      break;
    }
  }
}
