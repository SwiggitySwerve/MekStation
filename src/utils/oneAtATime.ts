/**
 * Wraps a read so that only one runs at a time: of two at once the older
 * answer could come last. However often it is asked for during a read, one
 * more follows, and everybody who asked waits for that one.
 */
export function oneAtATime(read: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  const run = async (): Promise<void> => {
    try {
      do {
        again = false;
        await read();
      } while (again);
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
