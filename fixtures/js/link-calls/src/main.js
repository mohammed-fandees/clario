import scale, { add } from './math.js';
import { Store } from './store.js';
import bcrypt from 'bcrypt';
import { readFile } from 'node:fs/promises';

const store = new Store('main');

export async function run(input) {
  const total = add(input.a, input.b);
  await store.save(scale(total));
  const ok = await bcrypt.compare(input.password, input.hash);
  return [ok, await readFile('config.json')];
}
