import type { FEATURE_ICONS } from '@clario/schema';

export type FeatureIconName = (typeof FEATURE_ICONS)[number];

/** Checked in order, so "user auth" reads as auth. */
const GUESSES: ReadonlyArray<readonly [RegExp, FeatureIconName]> = [
  [/auth|login|session|token|account|password|oauth|sso/, 'lock'],
  [/user|profile|member|team|people|customer/, 'user'],
  [/db|data|repo|model|store|schema|migration|prisma|sql/, 'database'],
  [/api|route|gateway|http|server|controller|graphql|rest/, 'api'],
  [/job|queue|worker|cron|schedule|task|background/, 'clock'],
  [/flow|workflow|pipeline|saga|step/, 'flow'],
  [/analytic|metric|stat|report|track|insight/, 'chart'],
  [/pay|billing|checkout|invoice|stripe|order|cart|price/, 'card'],
  [/mail|email|notif|message|chat|sms|push/, 'mail'],
  [/file|upload|storage|media|image|asset/, 'file'],
  [/search|index|query/, 'search'],
  [/cli|command|bin|tool|script/, 'terminal'],
  [/config|setting|env/, 'settings'],
  [/ui|view|page|component|screen|web|app/, 'window'],
];

/** The feature's own icon, else a guess from its name (names come from folders and route prefixes). */
export function featureIconName(feature: {
  name: string;
  icon?: FeatureIconName;
}): FeatureIconName {
  if (feature.icon) return feature.icon;
  const name = feature.name.toLowerCase();
  return GUESSES.find(([pattern]) => pattern.test(name))?.[1] ?? 'folder';
}
