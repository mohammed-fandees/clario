import { HostBridgeError } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { describeLoadError } from '../../src/data/load-error.ts';

describe('describeLoadError', () => {
  it('tells the user to start the server when it is unreachable', () => {
    const error = describeLoadError(new HostBridgeError('unavailable', 'x'));
    expect(error.kind).toBe('unreachable');
    expect(error.hint).toContain('clario view');
  });

  it('tells the user to scan when there is no map yet', () => {
    const error = describeLoadError(new HostBridgeError('not-found', 'x'));
    expect(error.kind).toBe('missing');
    expect(error.hint).toContain('clario scan');
  });

  it('explains a map that is not JSON', () => {
    expect(describeLoadError(new HostBridgeError('invalid', 'x')).kind).toBe('malformed');
  });

  it('carries schema issues through for a map that does not validate', () => {
    const issues = [{ kind: 'schema' as const, path: '/nodes/0', message: 'is required' }];
    const error = describeLoadError({ issues });
    expect(error.kind).toBe('invalid');
    expect(error.issues).toEqual(issues);
  });

  it('calls out a version the viewer cannot read', () => {
    const issues = [{ kind: 'version' as const, path: '/formatVersion', message: 'is 2.0.0' }];
    expect(describeLoadError({ issues }).kind).toBe('version');
  });

  it('falls back to a generic message for anything else', () => {
    expect(describeLoadError(new Error('boom')).kind).toBe('unknown');
  });
});
