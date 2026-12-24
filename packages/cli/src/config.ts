import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DeriveOptions, FeatureRule, NoiseOptions, ViewOptions } from '@clario/core';
import { FEATURE_ICONS } from '@clario/schema';
import { Failure } from './io.ts';

export const CONFIG_FILE = 'clario.config.json';

export interface ClarioConfig {
  /** Gitignore-style patterns; when set, only matching files are scanned. */
  include: readonly string[];
  /** Gitignore-style patterns for files to leave out, on top of .gitignore. */
  exclude: readonly string[];
  /** Bundler aliases tsconfig doesn't know: `{ "~": "src" }`. */
  aliases: Readonly<Record<string, string>>;
  derive: DeriveOptions;
}

const KNOWN = ['include', 'exclude', 'aliases', 'maxDepth', 'features', 'noise', 'views'] as const;
const NOISE_NUMBERS = ['minActions', 'minShare', 'maxFanOut', 'maxLines'] as const;

const bad = (key: string, what: string): never => {
  throw new Failure(`"${key}" in ${CONFIG_FILE} must be ${what}.`);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const strings = (value: unknown, key: string): string[] => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return bad(key, 'a list of strings');
  }
  return value as string[];
};

function noiseOf(value: unknown): NoiseOptions {
  if (!isRecord(value)) return bad('noise', 'an object');
  const noise: NoiseOptions = {};
  if (value.ignore !== undefined) noise.ignore = strings(value.ignore, 'noise.ignore');
  for (const key of NOISE_NUMBERS) {
    const item = value[key];
    if (item === undefined) continue;
    if (typeof item !== 'number' || !Number.isFinite(item)) bad(`noise.${key}`, 'a number');
    noise[key] = item as number;
  }
  return noise;
}

function viewsOf(value: unknown): ViewOptions | false {
  if (value === false) return false;
  if (!isRecord(value)) return bad('views', 'an object or false');
  const views: ViewOptions = {};
  for (const key of ['minSteps', 'splitOver'] as const) {
    const item = value[key];
    if (item === undefined) continue;
    if (!Number.isInteger(item) || (item as number) < 1) {
      bad(`views.${key}`, 'a positive whole number');
    }
    views[key] = item as number;
  }
  return views;
}

function featuresOf(value: unknown): FeatureRule[] {
  if (!Array.isArray(value)) return bad('features', 'a list');
  return value.map((item, i) => {
    const at = `features[${i}]`;
    if (!isRecord(item)) return bad(at, 'an object');
    if (typeof item.name !== 'string' || item.name.trim() === '') {
      return bad(`${at}.name`, 'a non-empty string');
    }
    const rule: FeatureRule = { name: item.name };
    if (item.actions !== undefined) rule.actions = strings(item.actions, `${at}.actions`);
    if (item.files !== undefined) rule.files = strings(item.files, `${at}.files`);
    if (item.icon !== undefined) {
      if (!(FEATURE_ICONS as readonly unknown[]).includes(item.icon)) {
        bad(`${at}.icon`, `one of: ${FEATURE_ICONS.join(', ')}`);
      }
      rule.icon = item.icon as FeatureRule['icon'];
    }
    return rule;
  });
}

/** Reads `clario.config.json` from the project root. It is data, never executed. */
export function loadConfig(root: string): ClarioConfig {
  const path = join(root, CONFIG_FILE);
  const config: ClarioConfig = { include: [], exclude: [], aliases: {}, derive: {} };
  if (!existsSync(path)) return config;

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Failure(`${CONFIG_FILE} is not valid JSON.`);
  }
  if (!isRecord(raw)) throw new Failure(`${CONFIG_FILE} must hold a JSON object.`);
  for (const key of Object.keys(raw)) {
    if (!(KNOWN as readonly string[]).includes(key)) {
      throw new Failure(
        `Unknown option "${key}" in ${CONFIG_FILE}. Known options: ${KNOWN.join(', ')}.`,
      );
    }
  }

  if (raw.include !== undefined) config.include = strings(raw.include, 'include');
  if (raw.exclude !== undefined) config.exclude = strings(raw.exclude, 'exclude');
  if (raw.aliases !== undefined) {
    if (!isRecord(raw.aliases)) bad('aliases', 'an object');
    const aliases: Record<string, string> = {};
    for (const [name, target] of Object.entries(raw.aliases as Record<string, unknown>)) {
      if (typeof target !== 'string') bad(`aliases.${name}`, 'a folder path');
      aliases[name] = target as string;
    }
    config.aliases = aliases;
  }
  if (raw.maxDepth !== undefined) {
    if (!Number.isInteger(raw.maxDepth) || (raw.maxDepth as number) < 1) {
      bad('maxDepth', 'a positive whole number');
    }
    config.derive.maxDepth = raw.maxDepth as number;
  }
  if (raw.features !== undefined) config.derive.features = featuresOf(raw.features);
  if (raw.noise !== undefined) config.derive.noise = noiseOf(raw.noise);
  if (raw.views !== undefined) config.derive.views = viewsOf(raw.views);
  return config;
}
