import { derive, render } from '@acme/engine';

export function build(input) {
  return render(derive(input));
}
