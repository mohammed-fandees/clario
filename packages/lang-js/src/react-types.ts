/** Where the declarations below are kept. The name is no path, so no file of a project has it. */
export const REACT_TYPES = '/clario:react.d.ts';

/**
 * What React's hooks give back, as far as it says which object a method is called on. The types of
 * packages are not loaded: they may not be installed, and the map would change when they are. These
 * few are written here because refs, state and contexts hold the objects an app runs on. React exports more
 * than this, and what is not here stays as unknown as the exports of any other package.
 */
export const REACT_DECLARATIONS = `declare module 'react' {
  export interface RefObject<T> { current: T }
  export interface Context<T> { Provider: unknown; Consumer: unknown; displayName?: string }
  export function useRef<T>(initial: T): RefObject<T>;
  export function useRef<T = undefined>(): RefObject<T | undefined>;
  export function createRef<T>(): RefObject<T | null>;
  export function createContext<T>(initial: T): Context<T>;
  export function useContext<T>(context: Context<T>): T;
  export function use<T>(source: Context<T> | Promise<T>): T;
  export function useState<T>(initial: T | (() => T)): [T, (next: T | ((now: T) => T)) => void];
  export function useState<T = undefined>(): [
    T | undefined,
    (next: T | undefined | ((now: T | undefined) => T | undefined)) => void,
  ];
  export function useMemo<T>(make: () => T, inputs?: unknown): T;
  const React: {
    useRef: typeof useRef;
    createRef: typeof createRef;
    createContext: typeof createContext;
    useContext: typeof useContext;
    use: typeof use;
    useState: typeof useState;
    useMemo: typeof useMemo;
  };
  export default React;
}
`;
