/**
 * Shared answer-save queue. Answer saves are serialized so they reach the
 * server in click order, and every in-flight save is tracked so other pages
 * (e.g. the review/calculation flow) can wait until the server state is
 * consistent before reading answers or invoking the irreversible calculation.
 */
const chain: { current: Promise<unknown> } = { current: Promise.resolve() };
const pending = new Set<Promise<unknown>>();

/**
 * Enqueue a save operation behind every previously enqueued save. Earlier
 * failures never block later saves. The returned promise settles with the
 * operation's own outcome.
 */
export function enqueueSave<T>(operation: () => Promise<T>): Promise<T> {
  const promise = chain.current
    .catch(() => undefined)
    .then(operation);
  chain.current = promise;
  const tracked = promise.catch(() => undefined);
  pending.add(tracked);
  void tracked.finally(() => pending.delete(tracked));
  return promise;
}

export function hasPendingSaves(): boolean {
  return pending.size > 0;
}

/**
 * Wait until every save enqueued so far has settled (successfully or not).
 * The loop also covers saves enqueued while earlier ones were settling.
 */
export async function drainSaves(): Promise<void> {
  for (let guard = 0; guard < 100 && pending.size > 0; guard += 1) {
    await Promise.allSettled([...pending]);
  }
}
