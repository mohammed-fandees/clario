import type { CallSite, DetectedEntry, Plugin, ValueRef } from '@clario/core';
import { lastFunction, settle, stringAt } from '../facts/values.ts';

const PACKAGE = 'pkg:commander#';
/** Commands nest a few levels deep; anything past this leads back to itself. */
const MAX_HOPS = 40;

/**
 * `program.command('add <title>')...action(handler)`, also on a command of a command:
 * `db.command('push')` is `db push`, whether `db` comes from `program.command('db')` or is made
 * with `new Command('db')` and given to `addCommand`.
 */
export const commander: Plugin = {
  id: 'commander',
  packages: ['commander'],
  detect({ calls }) {
    /** What each command made apart is added to. */
    const parents = new Map<string, ValueRef>();
    for (const site of calls) {
      if (site.method !== 'addCommand' || !site.receiver) continue;
      const made = commandPath(site.args[0]).root;
      if (made) parents.set(placeOf(made), site.receiver);
    }

    const entries: DetectedEntry[] = [];
    for (const site of calls) {
      const handler = lastFunction(site.args);
      if (site.method !== 'action' || !handler) continue;
      const names: string[] = [];
      let from = site.receiver;
      let isCommander = false;
      for (let hops = 0; from && hops < MAX_HOPS; hops++) {
        const path = commandPath(from);
        isCommander = path.isCommander;
        if (!isCommander) break;
        names.unshift(...path.names);
        from = path.root && parents.get(placeOf(path.root));
        // A program's own name is not typed after itself; that of a command in it is.
        if (from && path.root) names.unshift(...nameIn(path.root));
      }
      if (!isCommander || names.length === 0) continue;
      const command = names.join(' ');
      entries.push({
        node: handler,
        name: command,
        trigger: { kind: 'cli', detector: 'commander', command },
      });
    }
    return entries;
  },
};

const placeOf = (site: CallSite): string => `${site.module}@${site.at.join(':')}`;

/** `push` in `command('push <file>')`. */
function nameIn(site: CallSite): string[] {
  const name = stringAt(site.args, 0)?.trim().split(/\s+/)[0];
  return name ? [name] : [];
}

interface CommandPath {
  /** The names given to `command` on the way, outermost first. */
  names: string[];
  isCommander: boolean;
  /** The call that made the command it starts from. */
  root?: CallSite;
}

function commandPath(ref: ValueRef | undefined): CommandPath {
  const names: string[] = [];
  let current = settle(ref);
  for (let hops = 0; current && hops < MAX_HOPS; hops++) {
    if (current.kind === 'package') {
      return { names, isCommander: current.target.startsWith(PACKAGE) };
    }
    if (current.kind !== 'call') break;
    const { site }: { site: CallSite } = current;
    if (site.receiver && site.method !== undefined && !isMaker(site)) {
      if (site.method === 'command') names.unshift(...nameIn(site));
      current = settle(site.receiver);
      continue;
    }
    return site.target?.startsWith(PACKAGE)
      ? { names, isCommander: true, root: site }
      : { names, isCommander: false };
  }
  return { names, isCommander: false };
}

/** `new commander.Command()` has the package as its receiver, and no command before it. */
const isMaker = (site: CallSite): boolean =>
  /^pkg:commander#(?:Command|createCommand|default)$/.test(site.target ?? '');
