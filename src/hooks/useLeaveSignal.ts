import { useCallback, useEffect, useRef } from 'react';

/**
 * Gives a function that starts a signal for one piece of work. It is aborted
 * when the component goes away, when `subject`, what the page is about, changes,
 * or when the next piece of work starts.
 */
export function useLeaveSignal(subject?: string | null): () => AbortSignal {
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), [subject]);
  return useCallback(() => {
    work.current?.abort();
    work.current = new AbortController();
    return work.current.signal;
  }, []);
}
