import { bus } from './bus.js';
import { system } from './listeners.js';

export function signup(user) {
  bus.emit('signup', user);
}

export function tick() {
  system.emit('tick');
}
