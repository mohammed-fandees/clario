import { useQuery } from 'some-query-lib';
import { keep, relay } from './own.js';

function show(item) {
  return item;
}

export function list(items) {
  return items.map((item) => show(item));
}

export function named(items) {
  items.forEach(show);
}

export async function transaction(db) {
  await db.transaction(async (tx) => show(tx));
}

export async function parallel(items) {
  await Promise.all(items.map(async (item) => show(item)));
}

export function later() {
  setTimeout(() => show(1), 10);
  return new Promise((resolve) => resolve(show(2)));
}

export function options() {
  return useQuery({ queryFn: () => show(1), hooks: [show], onError() {} });
}

export function stored() {
  keep(show);
}

export function relayed() {
  relay(show);
}

export function listening(target) {
  target.on('ready', show);
}

export function cleanup(target) {
  target.off('ready', show);
  target.removeEventListener('ready', show);
}
