export async function boot(name) {
  const plugins = await import('./plugins.js');
  const chosen = await import(`./${name}.js`);
  return [plugins, chosen];
}
