export function each(list, visit) {
  for (const item of list) visit(item);
}

export function later(task) {
  return task;
}

function log(item) {
  return item;
}

export function run(list) {
  each(list, log);
  each(list, (item) => log(item));
  later(log);
}
