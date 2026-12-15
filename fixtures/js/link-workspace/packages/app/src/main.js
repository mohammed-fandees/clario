import { add, scale } from '@acme/math';

export function total(price, tax) {
  return scale(add(price, tax), 2);
}
