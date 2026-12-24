/** The parts of a path between slashes. */
export const segments = (path: string): string[] =>
  path.split('/').filter((part) => part.length > 0);

export const joinPath = (prefix: string, path: string): string =>
  `/${[...segments(prefix), ...segments(path)].join('/')}`;
