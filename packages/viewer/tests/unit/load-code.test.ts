import { createMemoryBridge, HostBridgeError } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { loadCode } from '../../src/inspector/use-code.ts';
import { expressAuthSources } from '../fixtures/graphs.ts';

const bridge = createMemoryBridge({ graph: {}, sources: expressAuthSources });
const SPAN: [number, number, number, number] = [9, 2, 18, 3];
const FILE = 'src/services/auth.js';

describe('loadCode', () => {
  it('reads the function with a line of context either side, highlighted', async () => {
    const state = await loadCode(bridge, FILE, SPAN);
    if (state.status !== 'ready') throw new Error(state.status);
    expect(state.startLine).toBe(8);
    expect(state.lines.length).toBe(12);
    expect(state.lines[1]?.some((token) => token.color)).toBe(true);
  });

  it('falls back to plain lines when the highlighter fails, since the code itself loaded', async () => {
    const state = await loadCode(bridge, FILE, SPAN, () =>
      Promise.reject(new Error('chunk failed')),
    );
    if (state.status !== 'ready') throw new Error(state.status);
    expect(state.startLine).toBe(8);
    expect(state.lines.length).toBe(12);
    expect(state.lines[1]).toEqual([{ text: '  async login(email, password) {' }]);
    expect(state.lines.flat().some((token) => token.color)).toBe(false);
  });

  it('reports an error when the code cannot be read', async () => {
    expect(await loadCode(bridge, 'missing.js', SPAN)).toEqual({ status: 'error' });
  });

  it('reports an error when the host fails, and does not try to highlight', async () => {
    const failing = {
      ...bridge,
      readSource: async () => {
        throw new HostBridgeError('unavailable', 'down');
      },
    };
    let highlighted = false;
    const state = await loadCode(failing, FILE, SPAN, async () => {
      highlighted = true;
      return [];
    });
    expect(state).toEqual({ status: 'error' });
    expect(highlighted).toBe(false);
  });
});
