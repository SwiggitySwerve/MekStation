import { createJSONStorage, type PersistOptions } from 'zustand/middleware';

import { clientSafeStorage } from './utils/clientSafeStorage';

export function createUnitStorePersistOptions<
  TState,
  TPersisted extends object,
>(
  name: string,
  partialize: (state: TState) => TPersisted,
): {
  name: string;
  storage: ReturnType<typeof createJSONStorage<TPersisted>>;
  skipHydration: boolean;
  partialize: (state: TState) => TPersisted;
} & PersistOptions<TState, TPersisted> {
  return {
    name,
    storage: createJSONStorage(() => clientSafeStorage),
    skipHydration: true,
    partialize,
  };
}
