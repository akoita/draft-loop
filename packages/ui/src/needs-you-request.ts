/**
 * How a guidance surface asks Home's Applications list for its Needs you filter (#3820). The
 * guide and the list are siblings on Home, which keeps no state of its own, so the ask travels
 * as an event: the list listens while it is on screen, and an ask with no list does nothing.
 */
const listeners = new Set<() => void>();

/** Asks every Applications list on screen to show only what needs the person. */
export function requestNeedsYou(): void {
  for (const listener of listeners) listener();
}

/** Listens for the ask; the returned function stops listening. */
export function onNeedsYouRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
