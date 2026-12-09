import { createMemoryBridge, type HostBridge } from '@clario/host-bridge';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { BridgeProvider } from '../../src/host/bridge-context.tsx';
import { CodeView } from '../../src/inspector/code-view.tsx';
import '../../src/styles.css';
import { expressAuthSources } from '../fixtures/graphs.ts';

function Harness({ bridge }: { bridge: HostBridge }) {
  const [renders, setRenders] = useState(0);
  return (
    <BridgeProvider bridge={bridge}>
      <button type="button" onClick={() => setRenders((n) => n + 1)}>
        rerender {renders}
      </button>
      <CodeView file="src/services/auth.js" span={[9, 2, 18, 3]} callLines={new Set([10])} />
    </BridgeProvider>
  );
}

it('reads the code once, even when the span arrives as a fresh array on every render', async () => {
  let reads = 0;
  const bridge = createMemoryBridge({ graph: {}, sources: expressAuthSources });
  const counting: HostBridge = {
    ...bridge,
    readSource: (...args) => {
      reads++;
      return bridge.readSource(...args);
    },
  };

  await render(<Harness bridge={counting} />);
  await expect.poll(() => document.querySelectorAll('[data-code-line]').length).toBe(12);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /rerender/ }).click();
  await new Promise((r) => setTimeout(r, 150));
  expect(reads).toBe(1);
});
