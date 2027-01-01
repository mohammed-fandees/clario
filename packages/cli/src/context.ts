import { isUncalledExport } from '@clario/core';
import {
  type CgraphAction,
  type CgraphDocument,
  type CgraphEdge,
  type CgraphFeature,
  type CgraphNode,
  chainOf,
  combined,
  edgeBehavior,
  sharedViews,
} from '@clario/schema';
import { escapeStrings, escapeText } from './escape.ts';
import { functionDigest, lookUpFunction } from './function-context.ts';
import { Failure } from './io.ts';
import { label, shortName } from './names.ts';
import { where } from './query.ts';

const SOURCE_LABEL: Record<CgraphFeature['source'], string> = {
  config: 'set in the config',
  'route-prefix': 'grouped by route prefix',
  directory: 'grouped by directory',
  community: 'grouped by call-graph community',
  ai: 'grouped by an AI pass',
};

const MAX_LISTED = 10;

const listed = (names: readonly string[]): string =>
  names.length > MAX_LISTED
    ? `${names.slice(0, MAX_LISTED).join(', ')} and ${names.length - MAX_LISTED} more`
    : names.join(', ');

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** An action's path or a view's, with the places a reader can go on from. */
function pathDigest(
  doc: CgraphDocument,
  path: Pick<CgraphAction, 'entry' | 'nodes' | 'steps'>,
  isWhole: boolean,
): string[] {
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  const place = (id: string) => `${shortName(id)} (${where(nodes.get(id))})`;
  const views = doc.views ?? [];
  const viewAt = new Map(views.map((view) => [view.entry, view]));
  const action = isWhole ? { ...path, ...combined(path, views, edges) } : path;
  const [start = action.entry] = chainOf(action, edges);
  const inside = new Set(action.nodes);
  const inViews = isWhole
    ? []
    : views.filter((view) => view.entry !== action.entry && inside.has(view.entry));
  const lines = [
    `Starts at ${place(start)}${start === action.entry ? '' : `, answered by ${place(action.entry)}`}`,
  ];

  for (const step of action.steps) {
    const edge = edges.get(step.edge) as CgraphEdge;
    const target = nodes.get(edge.to);
    const flags = [
      ...(edgeBehavior(edge.kind).plain ? [] : [[edge.kind, edge.via].filter(Boolean).join(' ')]),
      ...(edge.await ? ['await'] : []),
      ...(target?.kind === 'external' ? ['external'] : []),
      ...(isWhole || !viewAt.has(edge.to) || edge.to === action.entry ? [] : ['view']),
    ];
    const args = (edge.args ?? [])
      .map((arg) => (arg.param && arg.param !== arg.expr ? `${arg.param}=${arg.expr}` : arg.expr))
      .join(', ');
    const parts = [
      `${'  '.repeat(step.depth - 1)}- ${shortName(edge.from)} -> ${label(target, edge.to)}`,
      ...(args ? [`(${args})`] : []),
      ...(flags.length > 0 ? [`[${flags.join(', ')}]`] : []),
      ...(target?.kind === 'external' ? [] : [where(target)]),
    ];
    lines.push(parts.join(' '));
  }

  const hidden = [
    ...new Set(
      doc.edges
        .filter((edge) => inside.has(edge.from))
        .map((edge) => nodes.get(edge.to))
        .filter((node): node is CgraphNode => !!node?.tags?.includes('utility')),
    ),
  ];
  if (inViews.length > 0) {
    const shared = sharedViews(doc);
    const own = inViews.filter((view) => !shared.has(view.id));
    const common = inViews.filter((view) => shared.has(view.id));
    const parts = [
      ...own.map((view) => `- ${view.id} (${plural(view.steps.length, 'step')})`),
      ...(common.length > 0
        ? [`- shared with many pages: ${common.map((view) => view.id).join(', ')}`]
        : []),
    ];
    lines.push(
      'Views, each with a path of its own. Ask for one by its id, or add --whole for all in place:',
      ...parts,
    );
  }
  if (hidden.length > 0) {
    lines.push(
      `Left out as noise: ${hidden.map((n) => `${shortName(n.id)} (${where(n)})`).join(', ')}`,
    );
  }
  return lines;
}

/** An export is an action when no caller was found, which is not the same as having none. */
const noCaller = (action: CgraphAction): string[] =>
  isUncalledExport(action)
    ? ['No call to it was found. Clario can miss a call, so check who uses it.']
    : [];

/** Merged handlers stay visible: how many there are, and where. */
function alsoStarts(doc: CgraphDocument, { also = [] }: CgraphAction): string[] {
  if (also.length === 0) return [];
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const places = listed(also.map((id) => where(nodes.get(id))));
  return [`Also started by ${also.length} more that do the same: ${places}`];
}

function overview(doc: CgraphDocument): string {
  const { features, actions } = doc;
  const lines = [
    `# ${doc.project.name}`,
    `${doc.project.languages.join(', ')} · ${plural(features.length, 'feature')} · ${plural(actions.length, 'action')}`,
  ];
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const seen = new Map<string, number>();
  for (const action of actions) seen.set(action.name, (seen.get(action.name) ?? 0) + 1);
  for (const feature of features) {
    lines.push('', `## ${feature.name}`);
    for (const id of feature.actions) {
      const action = actions.find((a) => a.id === id);
      if (!action) {
        lines.push(`- ${id}`);
        continue;
      }
      // Repeated names get their place, so each line points at one action.
      const place = (seen.get(action.name) ?? 0) > 1 ? ` (${where(nodes.get(action.entry))})` : '';
      const times = action.also ? ` ×${action.also.length + 1}` : '';
      lines.push(`- ${action.name}${times}${place}`);
    }
  }
  lines.push('', 'Ask for one with: clario context <feature or action>');
  return `${lines.join('\n')}\n`;
}

/**
 * A digest sized for an AI agent: names, places and call order, no source code.
 * `aliases` is only called when the query names a function, the one case that needs packages.
 */
export function renderContext(
  source: CgraphDocument,
  rawQuery: string | undefined,
  rawAliases: () => ReadonlyMap<string, string>,
  isWhole = false,
): string {
  // The digest is read by terminals and AI agents, so every name from the code is escaped first.
  const doc = escapeStrings(source);
  const query = rawQuery === undefined ? undefined : escapeText(rawQuery);
  const aliases = () =>
    new Map([...rawAliases()].map(([from, to]) => [escapeText(from), escapeText(to)]));
  if (!query) return overview(doc);

  const wanted = query.trim().toLowerCase();
  const feature = doc.features.find((f) =>
    [f.id, f.id.replace(/^feat:/, ''), f.name.toLowerCase()].includes(wanted),
  );
  if (feature) {
    const actions = feature.actions.map(
      (id) => doc.actions.find((a) => a.id === id) as CgraphAction,
    );
    const lines = [
      `# ${feature.name}`,
      `Feature · ${plural(actions.length, 'action')} · ${SOURCE_LABEL[feature.source]}`,
    ];
    for (const action of actions)
      lines.push(
        '',
        `## ${action.name}`,
        ...alsoStarts(doc, action),
        ...pathDigest(doc, action, isWhole),
      );
    return `${lines.join('\n')}\n`;
  }

  const byId = doc.actions.find((a) => a.id.toLowerCase() === wanted);
  const matches = byId
    ? [byId]
    : doc.actions.filter((a) =>
        [
          a.id.toLowerCase().replace(/^act:/, ''),
          a.name.toLowerCase(),
          // `/login` finds `/login (admin)` and `/login (web)`, to pick from.
          a.name.toLowerCase().replace(/ \([^()]+\)$/, ''),
        ].includes(wanted),
      );
  if (matches.length > 1) {
    const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
    const choices = matches.map((a) => `  ${a.id}  ${where(nodes.get(a.entry))}`);
    throw new Failure(
      `"${query}" matches ${plural(matches.length, 'action')}. Pick one by id:\n${choices.join('\n')}`,
    );
  }
  const action = matches[0];
  if (action) {
    const owner = doc.features.find((f) => f.id === action.feature);
    return `${[`# ${action.name}`, `Action in ${owner?.name ?? action.feature}`, ...noCaller(action), ...alsoStarts(doc, action), ...pathDigest(doc, action, isWhole)].join('\n')}\n`;
  }

  const view = doc.views?.find((item) => item.id.toLowerCase() === wanted);
  if (view) {
    const shownBy = doc.actions.filter((item) => item.nodes.includes(view.entry));
    const within = (doc.views ?? []).filter(
      (item) => item !== view && item.nodes.includes(view.entry),
    );
    const on = [...shownBy, ...within].map((item) => item.name);
    return `${[`# ${view.name}`, `View on ${listed(on)}`, ...pathDigest(doc, view, isWhole)].join('\n')}\n`;
  }

  const packages = aliases();
  const node = lookUpFunction(doc, query.trim(), packages);
  if (node) {
    const own = doc.views?.find((item) => item.entry === node.id);
    const more = own ? `Its whole path: clario context ${own.id}\n` : '';
    return `${functionDigest(doc, node, packages)}${more}`;
  }

  const keys = doc.features.map((f) => f.id.replace(/^feat:/, ''));
  throw new Failure(
    `No feature, action or function called "${query}".\nFeatures: ${keys.join(', ') || 'none'}\nActions: ${doc.actions.map((a) => a.name).join(', ') || 'none'}`,
  );
}
