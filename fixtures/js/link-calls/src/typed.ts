import { Store } from './store.js';

export function keep(store: Store, ...extra: unknown[]) {
  return store.save(extra);
}
