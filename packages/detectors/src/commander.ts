import type { DetectedEntry, EntryDetector, ValueRef } from '@clario/core';
import { creatingCall, hasDependency, lastFunction, settle, stringAt } from './values.ts';

const PACKAGE = 'pkg:commander#';

/** `program.command('add <title>')...action(handler)` on a commander program. */
export const commander: EntryDetector = {
  id: 'commander',
  appliesTo: (packageJson) => hasDependency(packageJson, 'commander'),
  detect({ calls }) {
    const entries: DetectedEntry[] = [];
    for (const site of calls) {
      const handler = lastFunction(site.args);
      if (site.method !== 'action' || !handler) continue;
      let command: string | undefined;
      let current = site.receiver;
      while (current?.kind === 'call') {
        const spec = stringAt(current.site.args, 0);
        if (command === undefined && current.site.method === 'command' && spec !== undefined) {
          command = spec.trim().split(/\s+/)[0];
        }
        current = current.site.receiver;
      }
      if (!command || !isCommander(current)) continue;
      entries.push({
        node: handler,
        name: command,
        trigger: { kind: 'cli', detector: 'commander', command },
      });
    }
    return entries;
  },
};

function isCommander(root: ValueRef | undefined): boolean {
  const value = settle(root);
  if (value?.kind === 'package') return value.target.startsWith(PACKAGE);
  return creatingCall(root)?.target?.startsWith(PACKAGE) ?? false;
}
