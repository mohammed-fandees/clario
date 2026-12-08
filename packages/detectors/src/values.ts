import type { CallSite, PackageInfo, ValueRef } from '@clario/core';

/** Follows variables to the value they were initialized to. Adapters bound the depth. */
export function settle(ref: ValueRef | undefined): ValueRef | undefined {
  let current = ref;
  while (current?.kind === 'binding') current = current.init;
  return current;
}

/** The call a value comes from, after following variables. */
export function creatingCall(ref: ValueRef | undefined): CallSite | undefined {
  const value = settle(ref);
  return value?.kind === 'call' ? value.site : undefined;
}

export function lastFunction(args: readonly ValueRef[]): string | undefined {
  for (let i = args.length - 1; i >= 0; i--) {
    const arg = args[i];
    if (arg?.kind === 'function') return arg.node;
  }
  return undefined;
}

export function stringAt(args: readonly ValueRef[], index: number): string | undefined {
  const arg = args[index];
  return arg?.kind === 'string' ? arg.value : undefined;
}

export function hasDependency(packageJson: PackageInfo | undefined, name: string): boolean {
  return [
    packageJson?.dependencies,
    packageJson?.devDependencies,
    packageJson?.peerDependencies,
  ].some((deps) => deps !== undefined && Object.hasOwn(deps, name));
}
