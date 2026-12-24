import { bus } from './bus.js';

function onLogin() {}
function onLogout() {}

[
  ['login', onLogin],
  ['logout', onLogout],
].forEach(([name, handler]) => bus.on(name, handler));

export function leave() {
  bus.emit('logout');
}
