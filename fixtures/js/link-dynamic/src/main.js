const handlers = {
  a() {},
  b() {},
};

export function dispatch(key) {
  return handlers[key]();
}

export async function load(name) {
  return import(`./${name}.js`);
}

export function literal() {
  return handlers['a']();
}
