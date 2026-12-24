import { toast } from '@/components/shared/Toast';
import { isStarMapLoaded, loadStarMap } from '@/lib/starmap/starMap';

import type { MaybePromise } from './useCampaignStore.types';

/**
 * Runs `run` once the star map is there: at once when it is already loaded.
 * When it cannot be fetched the player is told and `failed` is the answer.
 */
export function withStarMap<T>(
  failed: T,
  run: () => MaybePromise<T>,
): MaybePromise<T> {
  if (isStarMapLoaded()) return run();
  return loadStarMap().then(run, () => {
    toast({
      message:
        'The star map could not be loaded, so nothing changed. Check the connection and try again.',
      variant: 'error',
    });
    return failed;
  });
}
