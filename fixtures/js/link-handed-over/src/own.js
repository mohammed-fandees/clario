const kept = [];

export function keep(task) {
  kept.push(task);
}

export function relay(task) {
  task();
}
