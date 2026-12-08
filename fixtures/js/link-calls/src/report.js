import * as path from 'node:path';
import api from './api.js';
import format from './format.js';
import { add } from './math.js';

class Clock {
  static now() {
    return 0;
  }
}

class Plain {}

function sum(...values) {
  return values.length;
}

export function report(rows) {
  const plain = new Plain();
  const line = format(sum(rows.length, Clock.now()));
  add(1, 2, 3);
  add.call(null, 4, 5);
  api.ping();
  return path.join(line, 'a very long argument that will certainly be cut short', String(plain));
}
