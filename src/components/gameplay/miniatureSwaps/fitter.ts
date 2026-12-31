/**
 * Loads what fits weapons to a body, once for each body, when it is first
 * drawn. A page which only names a miniature never loads any of it.
 * @spec docs/miniature-weapon-mounts.md
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { logger } from '@/utils/logger';

import type { FitBody } from './fitBody';

/** By model id. Absent until it is there, null after a failure. */
const fitters = new Map<string, FitBody | null>();
const requests = new Map<string, Promise<FitBody>>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

export function loadFitter(modelId: string): Promise<FitBody> {
  let request = requests.get(modelId);
  if (!request) {
    request = import('./fitBody')
      .then(({ bodyFitter }) => bodyFitter(modelId))
      .then(
        (fitBody) => {
          fitters.set(modelId, fitBody);
          changed();
          return fitBody;
        },
        (error: unknown) => {
          requests.delete(modelId);
          fitters.set(modelId, null);
          changed();
          throw error;
        },
      );
    requests.set(modelId, request);
  }
  return request;
}

/** Asks again after a failure. */
export function retryFitter(modelId: string): void {
  if (fitters.get(modelId) !== null) return;
  fitters.delete(modelId);
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const none = () => undefined;

/** Undefined without a body or while it loads, null when it cannot load. */
export function useFitter(
  modelId: string | undefined,
): FitBody | null | undefined {
  const current = useCallback(
    () => (modelId === undefined ? undefined : fitters.get(modelId)),
    [modelId],
  );
  const found = useSyncExternalStore(subscribe, current, none);
  // A view opened after a failure asks once more.
  useEffect(() => {
    if (modelId !== undefined) retryFitter(modelId);
  }, [modelId]);
  const missing = found === undefined ? modelId : undefined;
  useEffect(() => {
    if (missing === undefined) return;
    loadFitter(missing).catch((error: unknown) => {
      logger.warn(
        'Unable to load the weapon connection points of ' + missing + '.',
        error,
      );
    });
  }, [missing]);
  return found;
}
