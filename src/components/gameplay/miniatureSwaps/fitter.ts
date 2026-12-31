/**
 * Loads the code and data which fit weapons to a body, once, when the first
 * such body is drawn. A page which only names a miniature never loads them.
 * @spec docs/miniature-weapon-mounts.md
 */
import { useEffect, useSyncExternalStore } from 'react';

import { logger } from '@/utils/logger';

type FitBody = typeof import('./fitBody').fitBody;

/** Undefined until it is there, null after a failure. */
let fitter: FitBody | null | undefined;
let request: Promise<FitBody> | undefined;
const listeners = new Set<() => void>();

function settle(next: typeof fitter): void {
  fitter = next;
  for (const listener of listeners) listener();
}

export function loadFitter(): Promise<FitBody> {
  request ??= import('./fitBody').then(
    ({ fitBody }) => {
      settle(fitBody);
      return fitBody;
    },
    (error: unknown) => {
      request = undefined;
      settle(null);
      throw error;
    },
  );
  return request;
}

/** Asks again after a failure. */
export function retryFitter(): void {
  if (fitter === null) settle(undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const current = () => fitter;
const none = () => undefined;

/** Undefined while it loads or is not wanted yet, null when it cannot load. */
export function useFitter(wanted: boolean): FitBody | null | undefined {
  const found = useSyncExternalStore(subscribe, current, none);
  // A view opened after a failure asks once more.
  useEffect(() => {
    if (wanted) retryFitter();
  }, [wanted]);
  const missing = wanted && found === undefined;
  useEffect(() => {
    if (!missing) return;
    loadFitter().catch((error: unknown) => {
      logger.warn('Unable to load the weapon connection points.', error);
    });
  }, [missing]);
  return found;
}
