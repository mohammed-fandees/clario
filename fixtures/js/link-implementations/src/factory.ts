export function makeCounter() {
  let value = 0;
  return {
    next: () => ++value,
    reset() {
      value = 0;
    },
  };
}
