import type { CgraphFeature } from '@clario/schema';
import type { Trigger } from '../plugin.ts';

/** A config override: actions matching any pattern belong to the named feature. */
export interface FeatureRule {
  name: string;
  /** Patterns against the action name (`POST /auth/*`). `*` matches any text, `/` included. */
  actions?: readonly string[];
  /** Patterns against the entry's file (`src/billing/*`). */
  files?: readonly string[];
  /** Icon for the feature with this name, whether the rule or inference grouped it. */
  icon?: CgraphFeature['icon'];
}

export interface ActionInfo {
  id: string;
  name: string;
  trigger: Trigger;
  /** File of the entry node. */
  module: string;
}

type Source = CgraphFeature['source'];

const SOURCE_RANK: Readonly<Record<Source, number>> = {
  config: 0,
  'route-prefix': 1,
  directory: 2,
  community: 3,
  ai: 4,
};

/**
 * Folders that say what kind of file it is, not what it is for. Monorepo containers
 * (`packages`, `apps`, `libs`) are here too, so the package name becomes the feature.
 */
export const GENERIC_DIRS: ReadonlySet<string> = new Set([
  'packages',
  'apps',
  'libs',
  'src',
  'lib',
  'app',
  'api',
  'pages',
  'routes',
  'handlers',
  'controllers',
  'commands',
]);

/** Folders made to hold features, one folder each: `features/queueManagement`. */
const FEATURE_HOLDERS: ReadonlySet<string> = new Set(['features', 'modules', 'domains']);

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const titleOf = (key: string): string => {
  const text = key.replace(/-/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

interface Glob {
  test(text: string): boolean;
}

/**
 * A matcher for `*` wildcards. It scans the text once per piece between the stars instead of
 * building a regular expression, because patterns come from the project's config and a regex with
 * many `.*` backtracks without end on a name that almost matches.
 */
function globMatcher(pattern: string): Glob {
  const [head = '', ...rest] = pattern.split('*');
  const tail = rest.pop();
  return {
    test(text) {
      if (tail === undefined) return text === head;
      if (text.length < head.length + tail.length) return false;
      if (!text.startsWith(head) || !text.endsWith(tail)) return false;
      let at = head.length;
      const end = text.length - tail.length;
      for (const piece of rest) {
        if (piece === '') continue;
        const found = text.indexOf(piece, at);
        if (found === -1 || found + piece.length > end) return false;
        at = found + piece.length;
      }
      return true;
    },
  };
}

/** First path segment that names something: not `api`, a version, or a parameter. */
function routePrefix(path: string | undefined): string | undefined {
  const segment = path
    ?.split('/')
    .filter(Boolean)
    .find((part) => part !== 'api' && !/^(?:v\d+$|[:{*])/.test(part));
  return segment ? slug(segment) || undefined : undefined;
}

/** `queueManagement` is `queue-management`. */
const inWords = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2');

const dirsOf = (module: string): string[] => module.split('/').slice(0, -1);

function commonDirs(actions: readonly ActionInfo[]): number {
  const all = actions.map((action) => dirsOf(action.module));
  const first = all[0] ?? [];
  let shared = 0;
  while (shared < first.length && all.every((dirs) => dirs[shared] === first[shared])) shared++;
  return shared;
}

/**
 * The feature folder the action's file is in, `features/queueManagement`. Without one, the folder
 * that tells the file apart from the others: skip the folders
 * every entry shares, generic ones (`src`, `routes`) and those that stand for a parameter
 * (`[locale]`), and fall back to the file name.
 */
function directoryKey(module: string, shared: number): string {
  const dirs = dirsOf(module);
  const holder = dirs.findLastIndex((part) => FEATURE_HOLDERS.has(part));
  const held = holder < 0 ? undefined : dirs[holder + 1];
  if (held !== undefined) return inWords(held);
  const dir = dirs.slice(shared).find((part) => !GENERIC_DIRS.has(part) && !part.startsWith('['));
  return dir ?? (module.split('/').at(-1) as string).replace(/\.[^.]+$/, '');
}

/**
 * Groups actions into features. Order of precedence: config rules, route prefix,
 * directory. Features come out sorted by id, each with its actions sorted.
 */
export function groupFeatures(
  actions: readonly ActionInfo[],
  rules: readonly FeatureRule[] = [],
): CgraphFeature[] {
  const compiled = rules.map((rule) => {
    const id = slug(rule.name);
    if (!id) throw new Error(`Feature name "${rule.name}" has no letters or digits`);
    return {
      name: rule.name,
      id,
      actions: (rule.actions ?? []).map(globMatcher),
      files: (rule.files ?? []).map(globMatcher),
      icon: rule.icon,
    };
  });
  const iconOf = (key: string) => compiled.find((rule) => rule.id === key && rule.icon)?.icon;
  const shared = commonDirs(actions);
  /** What a page file does belongs with the page, though a click has no address. */
  const prefixOfFile = new Map<string, string>();
  for (const { module, trigger } of actions) {
    const prefix = routePrefix(trigger.path);
    if (prefix && !prefixOfFile.has(module)) prefixOfFile.set(module, prefix);
  }

  const features = new Map<string, CgraphFeature>();
  for (const action of actions) {
    const rule = compiled.find(
      (candidate) =>
        candidate.actions.some((pattern) => pattern.test(action.name)) ||
        candidate.files.some((pattern) => pattern.test(action.module)),
    );
    const prefix =
      routePrefix(action.trigger.path) ??
      (action.trigger.path === undefined ? prefixOfFile.get(action.module) : undefined);

    let source: Source;
    let key: string;
    let name: string;
    if (rule) {
      [source, key, name] = ['config', rule.id, rule.name];
    } else if (prefix) {
      [source, key, name] = ['route-prefix', prefix, titleOf(prefix)];
    } else {
      key = slug(directoryKey(action.module, shared)) || 'other';
      [source, name] = ['directory', titleOf(key)];
    }

    const id = `feat:${key}`;
    const feature = features.get(id);
    if (!feature) {
      const icon = iconOf(key);
      features.set(id, { id, name, source, actions: [action.id], ...(icon && { icon }) });
      continue;
    }
    feature.actions.push(action.id);
    if (SOURCE_RANK[source] < SOURCE_RANK[feature.source]) {
      feature.source = source;
      feature.name = name;
    }
  }

  return [...features.values()]
    .map((feature) => ({ ...feature, actions: feature.actions.sort() }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
