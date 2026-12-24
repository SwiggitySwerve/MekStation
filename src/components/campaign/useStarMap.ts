import { useCallback, useEffect, useState } from 'react';

import {
  isStarMapLoaded,
  loadStarMap,
  starMap,
  type IStarMap,
} from '@/lib/starmap/starMap';

type StarMapState = IStarMap | 'loading' | 'failed';

/**
 * The star map, fetched when `isNeeded` and not there yet. `retry` fetches it
 * again after a failure.
 */
export function useStarMap(isNeeded = true): {
  readonly map: StarMapState;
  readonly retry: () => void;
} {
  const [map, setMap] = useState<StarMapState>(() =>
    isStarMapLoaded() ? starMap() : 'loading',
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!isNeeded) return;
    let isCurrent = true;
    loadStarMap().then(
      (loaded) => isCurrent && setMap(loaded),
      () => isCurrent && setMap('failed'),
    );
    return () => {
      isCurrent = false;
    };
  }, [isNeeded, attempt]);
  const retry = useCallback(() => {
    setMap('loading');
    setAttempt((count) => count + 1);
  }, []);
  return { map, retry };
}
