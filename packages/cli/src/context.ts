import {
  type CgraphAction,
  type CgraphDocument,
  type CgraphEdge,
  type CgraphFeature,
  type CgraphNode,
  chainOf,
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

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function actionDigest(doc: CgraphDocument, action: CgraphAction): string[] {
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  const place = (id: string) => `${shortName(id)} (${where(nodes.get(id))})`;
  const [start = action.entry] = chainOf(action, edges);
  const lines = [
    `Starts at ${place(start)}${start === action.entry ? '' : `, answered by ${place(action.entry)}`}`,
  ];

  for (const step of action.steps) {
    const edge = edges.get(step.edge) as CgraphEdge;
    const target = nodes.get(edge.to);
    const flags = [
      ...(edge.kind === 'call' || edge.kind === 'new'
        ? []
        : [[edge.kind, edge.via].filter(Boolean).join(' ')]),
      ...(edge.await ? ['await'] : []),
      ...(target?.kind === 'external' ? ['external'] : []),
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

  const inside = new Set(action.nodes);
  const hidden = [
    ...new Set(
      doc.edges
        .filter((edge) => inside.has(edge.from))
        .map((edge) => nodes.get(edge.to))
        .filter((node): node is CgraphNode => !!node?.tags?.includes('utility')),
    ),
  ];
  if (hidden.length > 0) {
    lines.push(
      `Left out as noise: ${hidden.map((n) => `${shortName(n.id)} (${where(n)})`).join(', ')}`,
    );
  }
  return lines;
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
      lines.push(`- ${action.name}${place}`);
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
    for (const action of actions) lines.push('', `## ${action.name}`, ...actionDigest(doc, action));
    return `${lines.join('\n')}\n`;
  }

  const byId = doc.actions.find((a) => a.id.toLowerCase() === wanted);
  const matches = byId
    ? [byId]
    : doc.actions.filter((a) =>
        [a.id.toLowerCase().replace(/^act:/, ''), a.name.toLowerCase()].includes(wanted),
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
    return `${[`# ${action.name}`, `Action in ${owner?.name ?? action.feature}`, ...actionDigest(doc, action)].join('\n')}\n`;
  }

  const packages = aliases();
  const node = lookUpFunction(doc, query.trim(), packages);
  if (node) return functionDigest(doc, node, packages);

  const keys = doc.features.map((f) => f.id.replace(/^feat:/, ''));
  throw new Failure(
    `No feature, action or function called "${query}".\nFeatures: ${keys.join(', ') || 'none'}\nActions: ${doc.actions.map((a) => a.name).join(', ') || 'none'}`,
  );
}
