import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { Legend } from '../../src/canvas/legend.tsx';
import { type EdgeLook, edgeLook } from '../../src/canvas/path-state.ts';
import '../../src/styles.css';

const rows = () =>
  [...document.querySelectorAll('li')].map((row) => {
    const line = row.querySelector('line');
    return {
      label: row.textContent,
      dash: line?.getAttribute('stroke-dasharray') ?? '',
      color: line?.getAttribute('stroke'),
    };
  });

describe('legend', () => {
  it.each([
    ['Certain', 'certain', false],
    ['Likely', 'likely', false],
    ['Guess or noise', 'guess', false],
    ['Guess or noise', 'certain', true],
    ['Unknown target', 'unknown', false],
  ] as const)(
    'draws %s the way the map draws a %s call (to noise: %s)',
    async (label, confidence, toNoise) => {
      await render(<Legend />);
      const look: EdgeLook = edgeLook({ edge: { confidence }, tone: 'ahead', toNoise });
      expect(rows()).toContainEqual({ label, dash: look.dash, color: `var(--${look.color})` });
    },
  );
});
