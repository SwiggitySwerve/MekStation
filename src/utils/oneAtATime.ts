/** A read without an answer must not hold up the ones after it for good. */
const READ_TIMEOUT_MS = 15_000;

/**
 * Wraps a read so that only one runs at a time: of two at once the older
 * answer could come last. However often it is asked for during a read, one
 * more follows, and everybody who asked waits for that one. None follows when
 * `isWanted` says no by then. The read is given a signal that aborts it after
 * 15 seconds, and has to end when it does.
 */
export function oneAtATime(
  read: (signal: AbortSignal) => Promise<void>,
  isWanted: () => boolean,
): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  const run = async (): Promise<void> => {
    try {
      do {
        again = false;
        await read(AbortSignal.timeout(READ_TIMEOUT_MS));
      } while (again && isWanted());
    } finally {
      running = null;
    }
  };
  return () => {
    if (running) again = true;
    else running = run();
    return running;
  };
}
