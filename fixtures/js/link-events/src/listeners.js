import { EventEmitter } from 'node:events';
import { bus } from './bus.js';

export const system = new EventEmitter();

export function onSignup(user) {
  return user;
}

export function onTick() {}

bus.on('signup', onSignup);
system.on('tick', onTick);
