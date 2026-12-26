/**
 * Runs `load` for every item at once. The caller sees what a loop awaiting one
 * item after another would give: results in item order, and of several failures
 * the one of the earliest item, whichever answer arrives first.
 */
export async function loadTogether<T, R>(
  items: readonly T[],
  load: (item: T) => Promise<R>,
): Promise<R[]> {
  const loads = items.map((item) => load(item));
  // Only one failure reaches the caller; this marks the others as handled.
  void Promise.allSettled(loads);
  const results: R[] = [];
  for (const pending of loads) results.push(await pending);
  return results;
}

/** Gives everyone who asks for the same thing during one read that read. */
export function sharePending<A extends readonly (string | number)[], T>(
  read: (...asked: A) => Promise<T>,
): (...asked: A) => Promise<T> {
  const pending = new Map<string, Promise<T>>();
  return async (...asked) => {
    const key = JSON.stringify(asked);
    const running = pending.get(key) ?? read(...asked);
    pending.set(key, running);
    try {
      return await running;
    } finally {
      if (pending.get(key) === running) pending.delete(key);
    }
  };
}
