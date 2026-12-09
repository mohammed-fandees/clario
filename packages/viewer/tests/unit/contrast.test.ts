import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');

type Rgb = [number, number, number];

const HEX = /#[0-9a-f]{6,8}/gi;

const token = (name: string): { light: string; dark: string } => {
  const line = css.split('\n').find((row) => row.trim().startsWith(`--${name}:`));
  const [light, dark] = line?.match(HEX) ?? [];
  if (!light || !dark) throw new Error(`token --${name} not found`);
  return { light, dark };
};

const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const alpha = (hex: string): number =>
  hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1;
const over = (top: string, base: string): Rgb => {
  const a = alpha(top);
  const [t, b] = [rgb(top), rgb(base)];
  return t.map((c, i) => c * a + (b[i] as number) * (1 - a)) as Rgb;
};

const luminance = ([r, g, b]: Rgb): number => {
  const lin = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

const contrast = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(['light', 'dark'] as const)('amber text in the %s theme', (theme) => {
  const text = rgb(token('filament-text')[theme]);
  const bg = token('bg')[theme];
  const surface = token('surface')[theme];
  const soft = token('filament-soft')[theme];

  it.each([
    ['the app background', rgb(bg)],
    ['a panel surface', rgb(surface)],
    ['a selected row over a panel', over(soft, surface)],
  ] as const)('reaches 4.5:1 on %s', (_, ground) => {
    expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
  });
});
