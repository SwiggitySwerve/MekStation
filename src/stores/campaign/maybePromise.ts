import type { MaybePromise } from './useCampaignStore.types';

/** Whether a value a store action answered with still has to be waited for. */
export function isPromiseLike<T>(value: MaybePromise<T>): value is Promise<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}
