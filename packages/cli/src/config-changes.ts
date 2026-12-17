import { posix } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { escapeText } from './escape.ts';

const CONFIG_EXTENSIONS = new Set(['.json', '.jsonc', '.yml', '.yaml', '.toml', '.ini']);
const MAX_LISTED = 10;

const isConfig = (file: string): boolean => {
  const name = posix.basename(file);
  return CONFIG_EXTENSIONS.has(posix.extname(name)) || name === '.env' || name.startsWith('.env.');
};

/** Changed configuration files the map doesn't cover: a version or setting change can alter behaviour with no code diff. */
export function changedConfig(document: CgraphDocument, files: readonly string[]): string[] {
  const mapped = new Set(document.modules.map((module) => module.id));
  return files.filter((file) => isConfig(file) && !mapped.has(file));
}

/** One sentence naming the files, or none. `quote` wraps names the output must not interpret. */
export function describeConfig(
  files: readonly string[],
  quote: (text: string) => string = escapeText,
): string[] {
  if (files.length === 0) return [];
  const shown = files.slice(0, MAX_LISTED).map(quote).join(', ');
  const rest = files.length - MAX_LISTED;
  return [`Configuration changed, not mapped: ${shown}${rest > 0 ? ` and ${rest} more` : ''}.`];
}
