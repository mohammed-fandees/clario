import { HostBridgeError } from '@clario/host-bridge';
import type { CgraphIssue } from '@clario/schema';

export type LoadErrorKind =
  | 'unreachable'
  | 'missing'
  | 'malformed'
  | 'version'
  | 'invalid'
  | 'unknown';

export interface LoadError {
  kind: LoadErrorKind;
  title: string;
  hint: string;
  issues: readonly CgraphIssue[];
}

const failure = (
  kind: LoadErrorKind,
  title: string,
  hint: string,
  issues: readonly CgraphIssue[] = [],
): LoadError => ({ kind, title, hint, issues });

/** Turns anything that can go wrong while loading a map into words the user can act on. */
export function describeLoadError(cause: unknown): LoadError {
  if (cause instanceof HostBridgeError) {
    switch (cause.code) {
      case 'unavailable':
        return failure(
          'unreachable',
          "Couldn't reach Clario.",
          'Check that `clario view` is still running, then reload.',
        );
      case 'not-found':
        return failure(
          'missing',
          'No map found yet.',
          'Run `clario scan` in your project, then reload.',
        );
      case 'invalid':
        return failure(
          'malformed',
          "This map isn't valid JSON.",
          'Run `clario scan` again to rebuild it.',
        );
    }
  }

  if (typeof cause === 'object' && cause !== null && 'issues' in cause) {
    const issues = (cause as { issues: readonly CgraphIssue[] }).issues;
    if (issues.some((issue) => issue.kind === 'version')) {
      return failure(
        'version',
        'This map was written for a different Clario.',
        'Update clario, or run `clario scan` again with the version you have.',
        issues,
      );
    }
    return failure(
      'invalid',
      "This map doesn't match the .cgraph format.",
      'Run `clario scan` again. If it keeps happening, the issues below help a bug report.',
      issues,
    );
  }

  return failure(
    'unknown',
    'Something went wrong.',
    'Reload the page. If it persists, run `clario scan` again.',
  );
}
