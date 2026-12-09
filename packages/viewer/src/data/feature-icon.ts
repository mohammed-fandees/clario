import type { FEATURE_ICONS } from '@clario/schema';

export type FeatureIconName = (typeof FEATURE_ICONS)[number];

/**
 * Whole words, or prefixes ending in `*` for words that take endings (`notif*`
 * covers notify, notification). Matching words rather than substrings keeps
 * "border" from reading as "order" and "build" as "ui".
 */
const KEYWORDS: ReadonlyArray<readonly [FeatureIconName, readonly string[]]> = [
  [
    'lock',
    [
      'auth',
      'authn',
      'authz',
      'authentication',
      'authorization',
      'authorisation',
      'login',
      'logout',
      'signin',
      'signup',
      'session*',
      'token*',
      'account*',
      'password*',
      'oauth',
      'sso',
    ],
  ],
  ['user', ['user*', 'profile*', 'member*', 'team*', 'people', 'customer*']],
  [
    'database',
    [
      'db',
      'data*',
      'repo',
      'repos',
      'repositor*',
      'model*',
      'store*',
      'schema*',
      'migrat*',
      'prisma',
      'sql',
    ],
  ],
  ['api', ['api*', 'route*', 'gateway*', 'http', 'server*', 'controller*', 'graphql', 'rest']],
  ['clock', ['job*', 'queue*', 'worker*', 'cron*', 'schedul*', 'task*', 'background']],
  ['flow', ['flow', 'flows', 'workflow*', 'pipeline*', 'saga*', 'step*']],
  ['chart', ['analytic*', 'metric*', 'stats', 'statistic*', 'report*', 'track*', 'insight*']],
  [
    'card',
    [
      'pay',
      'payment*',
      'payout*',
      'billing',
      'checkout',
      'invoice*',
      'stripe',
      'order*',
      'cart*',
      'pric*',
    ],
  ],
  ['mail', ['mail*', 'email*', 'notif*', 'message*', 'chat*', 'sms', 'push']],
  ['file', ['file*', 'upload*', 'storage', 'media', 'image*', 'asset*']],
  ['search', ['search*', 'index*', 'quer*']],
  ['terminal', ['cli', 'command*', 'bin', 'bins', 'tool*', 'script*']],
  ['settings', ['config*', 'setting*', 'env']],
  [
    'window',
    ['ui', 'view*', 'page', 'pages', 'component*', 'screen*', 'web', 'app', 'apps', 'frontend'],
  ],
];

const matches = (word: string, keyword: string) =>
  keyword.endsWith('*') ? word.startsWith(keyword.slice(0, -1)) : word === keyword;

/** Splits camelCase, kebab-case, snake_case, spaces and slashes into lower-case words. */
const words = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The feature's own icon, else a guess from its name (names come from folders and route prefixes). */
export function featureIconName(feature: {
  name: string;
  icon?: FeatureIconName;
}): FeatureIconName {
  if (feature.icon) return feature.icon;
  const parts = words(feature.name);
  const hit = KEYWORDS.find(([, keywords]) =>
    parts.some((part) => keywords.some((keyword) => matches(part, keyword))),
  );
  return hit?.[0] ?? 'folder';
}
