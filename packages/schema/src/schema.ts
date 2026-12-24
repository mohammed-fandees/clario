import Type, { type Static, type TSchema } from 'typebox';

export const CGRAPH_FORMAT = 'cgraph';
export const CGRAPH_FORMAT_VERSION = '1.5.0';
export const CGRAPH_SCHEMA_URL = 'https://unpkg.com/@clario/schema/dist/cgraph.schema.json';

export const NODE_KINDS = [
  'function',
  'method',
  'callback',
  'constructor',
  'module-init',
  'external',
  'dynamic',
] as const;
/** Node kinds that have no source location of their own. */
export const SPANLESS_NODE_KINDS = ['external', 'dynamic'] as const;
export const NODE_MODIFIERS = ['static', 'get', 'set', 'private'] as const;
export const KNOWN_TAGS = ['utility', 'entry', 'test', 'generated', 'deprecated'] as const;
export const EDGE_KINDS = [
  'call',
  'new',
  'passes',
  'invokes',
  'then',
  'event',
  'next',
  'renders',
  'dynamic',
] as const;
export const CONFIDENCE_LEVELS = ['certain', 'likely', 'guess', 'unknown'] as const;
export const TRIGGER_KINDS = [
  'http',
  'cli',
  'event',
  'ui',
  'cron',
  'bin',
  'export',
  'test',
] as const;
export const FEATURE_SOURCES = ['config', 'route-prefix', 'directory', 'community', 'ai'] as const;
/** A fixed set, so every viewer can draw each one; viewers pick their own when it is absent. */
export const FEATURE_ICONS = [
  'lock',
  'user',
  'database',
  'api',
  'clock',
  'flow',
  'chart',
  'card',
  'mail',
  'file',
  'search',
  'terminal',
  'settings',
  'window',
  'folder',
] as const;
export const IMPORT_KINDS = ['esm', 'cjs', 'dynamic'] as const;

/**
 * Every object is closed (additionalProperties: false) so generator bugs surface as
 * errors, but keys starting with "x-" stay open for third-party extensions.
 */
const closed = { additionalProperties: false, patternProperties: { '^x-': {} } } as const;

const Line = Type.Integer({ minimum: 1 });
const Column = Type.Integer({ minimum: 0 });
const Count = Type.Integer({ minimum: 0 });
const NonEmpty = Type.String({ minLength: 1 });

const NodeId = NonEmpty;
const EdgeId = Type.String({ pattern: '^e:[0-9a-f]{4,}$' });
const ActionId = Type.String({ pattern: '^act:.+' });
const FeatureId = Type.String({ pattern: '^feat:.+' });

const Tag = Type.String({
  pattern: `^(${KNOWN_TAGS.join('|')}|x-[a-z0-9-]+:\\S+)$`,
});

/**
 * Fixed-length array in draft 2020-12 form (prefixItems). TypeBox's Tuple emits the
 * draft-07 `items: [...]` form, which 2020-12 validators reject.
 */
const tuple = <T extends unknown[]>(items: TSchema[], description: string) =>
  Type.Unsafe<T>({
    type: 'array',
    prefixItems: items,
    items: false,
    minItems: items.length,
    maxItems: items.length,
    description,
  });

export const SourceSpanSchema = tuple<[number, number, number, number]>(
  [Line, Column, Line, Column],
  '[startLine, startColumn, endLine, endColumn]; lines 1-based, columns 0-based.',
);

const PositionSchema = tuple<[number, number]>(
  [Line, Column],
  '[line, column]; line 1-based, column 0-based.',
);

const GeneratorSchema = Type.Object({ name: NonEmpty, version: NonEmpty }, closed);

/**
 * A folder inside the project, `/`-separated: `.` for the project itself. Nothing absolute and
 * no `.` or `..` segments, so a shared map never carries a path from the machine that made it.
 */
const ProjectFolder = Type.String({
  pattern: '^(?:\\.|(?!\\.\\.?(?:/|$))[^/\\\\:]+(?:/(?!\\.\\.?(?:/|$))[^/\\\\:]+)*)$',
});

const PackageSchema = Type.Object({ name: NonEmpty, folder: ProjectFolder }, closed);

const ProjectSchema = Type.Object(
  {
    name: NonEmpty,
    languages: Type.Array(NonEmpty),
    commit: Type.Optional(NonEmpty),
    generatedAt: Type.String({ format: 'date-time' }),
    packages: Type.Optional(Type.Array(PackageSchema)),
  },
  closed,
);

const StatsSchema = Type.Object(
  { modules: Count, nodes: Count, edges: Count, actions: Count, features: Count },
  closed,
);

const FeatureSchema = Type.Object(
  {
    id: FeatureId,
    name: NonEmpty,
    source: Type.Enum(FEATURE_SOURCES),
    actions: Type.Array(ActionId),
    summary: Type.Optional(NonEmpty),
    icon: Type.Optional(Type.Enum(FEATURE_ICONS)),
  },
  closed,
);

const TriggerSchema = Type.Object(
  {
    kind: Type.Enum(TRIGGER_KINDS),
    detector: NonEmpty,
    method: Type.Optional(NonEmpty),
    path: Type.Optional(NonEmpty),
    command: Type.Optional(NonEmpty),
    event: Type.Optional(NonEmpty),
    schedule: Type.Optional(NonEmpty),
  },
  closed,
);

const StepSchema = Type.Object({ edge: EdgeId, depth: Type.Integer({ minimum: 1 }) }, closed);

const ActionSchema = Type.Object(
  {
    id: ActionId,
    name: NonEmpty,
    feature: FeatureId,
    trigger: TriggerSchema,
    entry: NodeId,
    also: Type.Optional(Type.Array(NodeId)),
    nodes: Type.Array(NodeId),
    steps: Type.Array(StepSchema),
  },
  closed,
);

const ViewSchema = Type.Object(
  {
    id: Type.String({ pattern: '^view:.+' }),
    name: NonEmpty,
    entry: NodeId,
    nodes: Type.Array(NodeId),
    steps: Type.Array(StepSchema),
  },
  closed,
);

const ImportSchema = Type.Object(
  { from: NonEmpty, names: Type.Array(NonEmpty), kind: Type.Enum(IMPORT_KINDS) },
  closed,
);

const ModuleSchema = Type.Object(
  {
    id: NonEmpty,
    language: NonEmpty,
    hash: Type.String({ pattern: '^[a-z0-9]+:.+' }),
    imports: Type.Array(ImportSchema),
    exports: Type.Array(NonEmpty),
  },
  closed,
);

const NodeSchema = Type.Object(
  {
    id: NodeId,
    kind: Type.Enum(NODE_KINDS),
    name: NonEmpty,
    module: NonEmpty,
    span: Type.Optional(SourceSpanSchema),
    async: Type.Optional(Type.Boolean()),
    generator: Type.Optional(Type.Boolean()),
    exported: Type.Optional(Type.Boolean()),
    modifiers: Type.Optional(Type.Array(Type.Enum(NODE_MODIFIERS))),
    params: Type.Optional(Type.Array(NonEmpty)),
    tags: Type.Optional(Type.Array(Tag)),
  },
  {
    ...closed,
    if: { not: { properties: { kind: { enum: [...SPANLESS_NODE_KINDS] } } } },
    // biome-ignore lint/suspicious/noThenProperty: JSON Schema if/then keyword, never awaited.
    then: { required: ['span'] },
  },
);

const ArgumentSchema = Type.Object({ expr: Type.String(), param: Type.Optional(NonEmpty) }, closed);

const EdgeSchema = Type.Object(
  {
    id: EdgeId,
    from: NodeId,
    to: NodeId,
    kind: Type.Enum(EDGE_KINDS),
    at: Type.Optional(PositionSchema),
    await: Type.Optional(Type.Boolean()),
    args: Type.Optional(Type.Array(ArgumentSchema)),
    via: Type.Optional(NonEmpty),
    confidence: Type.Enum(CONFIDENCE_LEVELS),
  },
  closed,
);

export const CgraphDocumentSchema = Type.Object(
  {
    $schema: Type.Optional(Type.String()),
    format: Type.Literal(CGRAPH_FORMAT),
    formatVersion: Type.String({ pattern: '^\\d+\\.\\d+\\.\\d+$' }),
    generator: GeneratorSchema,
    project: ProjectSchema,
    stats: StatsSchema,
    features: Type.Array(FeatureSchema),
    actions: Type.Array(ActionSchema),
    views: Type.Optional(Type.Array(ViewSchema)),
    modules: Type.Array(ModuleSchema),
    nodes: Type.Array(NodeSchema),
    edges: Type.Array(EdgeSchema),
  },
  {
    ...closed,
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: CGRAPH_SCHEMA_URL,
    title: `Clario .cgraph document, format ${CGRAPH_FORMAT_VERSION}`,
  },
);

export type CgraphDocument = Static<typeof CgraphDocumentSchema>;
export type CgraphNode = Static<typeof NodeSchema>;
export type CgraphEdge = Static<typeof EdgeSchema>;
export type CgraphAction = Static<typeof ActionSchema>;
export type CgraphView = Static<typeof ViewSchema>;
export type CgraphFeature = Static<typeof FeatureSchema>;
export type CgraphModule = Static<typeof ModuleSchema>;
export type CgraphPackage = Static<typeof PackageSchema>;
export type SourceSpan = Static<typeof SourceSpanSchema>;

/** Plain JSON Schema (draft 2020-12) for consumers outside TypeScript. */
export const cgraphJsonSchema: Record<string, unknown> = JSON.parse(
  JSON.stringify(CgraphDocumentSchema),
);

/**
 * Schema used for documents written by a newer minor version: closed objects,
 * enums and patterns are relaxed so new optional fields and values are tolerated,
 * while required fields and types are still enforced.
 */
export const lenientJsonSchema: Record<string, unknown> = relax(cgraphJsonSchema);

function relax(schema: unknown): Record<string, unknown> {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;

    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      // Conditions select which rules apply (e.g. which node kinds need a span); relaxing
      // them would silently switch required fields off.
      if (key === 'if') {
        result[key] = child;
        continue;
      }
      if (key === 'enum' || key === 'pattern' || key === 'patternProperties') continue;
      if (key === 'additionalProperties' && child === false) continue;
      result[key] = visit(child);
    }
    if (Array.isArray((value as { enum?: unknown }).enum)) result.type = 'string';
    return result;
  };
  return visit(schema) as Record<string, unknown>;
}
