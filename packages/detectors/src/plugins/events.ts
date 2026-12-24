import type { CallSite, Claim, EdgeDraft, Plugin } from '@clario/core';

const EMIT = 'emit';
const LISTEN = new Set(['on', 'once', 'addListener', 'prependListener']);
/** These take a function to stop it from running. */
const REMOVE = new Set(['off', 'removeListener', 'removeEventListener']);
/** `bus.on(name, handler)` */
const HANDLER = 1;

interface Listener {
  event: string;
  handler: string;
  site: CallSite;
  at: EdgeDraft['at'];
}

/** The event a call names, unless part of the name is only known at runtime. */
function eventOf(site: CallSite): string | undefined {
  const [name] = site.args;
  return name?.kind === 'string' && !name.value.includes('${') ? name.value : undefined;
}

/** `bus.emit('signup')` runs what `bus.on('signup', handler)` registered, on any event emitter. */
export const events: Plugin = {
  id: 'events',
  link({ calls }) {
    const edges: EdgeDraft[] = [];
    const claims: Claim[] = [];
    const emits: { site: CallSite; event: string }[] = [];
    const listeners: Listener[] = [];
    for (const site of calls) {
      if (site.method === undefined) continue;
      if (REMOVE.has(site.method)) claims.push({ site });
      const event = eventOf(site);
      if (event === undefined) continue;
      if (site.method === EMIT) emits.push({ site, event });
      const handler = site.args[HANDLER];
      if (!LISTEN.has(site.method) || handler?.kind !== 'function') continue;
      const at = site.handed?.find((item) => item.argument === HANDLER)?.at ?? site.at;
      listeners.push({ event, handler: handler.node, site, at });
      claims.push({ site, argument: HANDLER });
    }

    const heard = new Set<Listener>();
    for (const { site, event } of emits) {
      for (const listener of listeners) {
        if (listener.event !== event) continue;
        const [from, to] = [site.receiverType, listener.site.receiverType];
        const bothKnown = from !== undefined && to !== undefined;
        if (bothKnown && from !== to) continue;
        edges.push({
          from: site.owner,
          to: listener.handler,
          kind: 'event',
          at: site.at,
          via: event,
          confidence: bothKnown ? 'likely' : 'guess',
        });
        heard.add(listener);
      }
    }
    // Something outside the project emits these: `process.on('exit', save)`.
    for (const { site, handler, at } of listeners.filter((item) => !heard.has(item))) {
      edges.push({
        from: site.owner,
        to: handler,
        kind: 'invokes',
        ...(at ? { at } : {}),
        confidence: 'guess',
      });
    }
    return { edges, claims };
  },
};
