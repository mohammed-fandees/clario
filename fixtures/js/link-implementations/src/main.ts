import type { Notifier, Repo } from './contracts.ts';
import { makeCounter } from './factory.ts';

export function save(repo: Repo) {
  repo.save(1);
}

export function notify(notifier: Notifier) {
  notifier.send('hi');
}

export function remove(repo: Repo) {
  repo.remove(1);
}

export function count() {
  const counter = makeCounter();
  counter.next();
  const { reset } = makeCounter();
  reset();
}

export function callback(done: () => void) {
  done();
}

export function translate(text: { t(key: string): string; n(value: number): string }) {
  return [text.t('one'), text.n(1), text.t('two'), text.t('three')];
}
