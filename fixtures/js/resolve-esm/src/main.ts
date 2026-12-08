import './polyfill.ts';
import mul, { add, sub as minus } from './lib/math.ts';
import type { Shape } from './lib/math.ts';
import * as lib from './lib';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { Button } from '@acme/ui/button';

export function run(shape: Shape) {
  return [mul(add(1, 2), minus(4, 3)), lib.fmt(shape.sides), readFile, z, Button];
}
