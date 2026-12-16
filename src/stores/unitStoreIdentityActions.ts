import { createJSONStorage, type PersistOptions } from 'zustand/middleware';

import { composeUnitName } from '@/utils/unit/composeUnitName';

import { clientSafeStorage } from './utils/clientSafeStorage';

export interface UnitIdentityState {
  name: string;
  chassis: string;
  model: string;
  mulId: string;
  year: number;
  rulesLevel: unknown;
  isModified: boolean;
  lastModifiedAt: number;
}

export interface PersistedUnitIdentityState extends UnitIdentityState {
  readonly id: string;
}

type IdentitySet<TState extends UnitIdentityState> = (
  partial: Partial<TState> | ((state: TState) => Partial<TState>),
) => void;

export type UnitIdentityActions<TState extends UnitIdentityState> = {
  setName: (name: string) => void;
  setChassis: (chassis: string) => void;
  setModel: (model: string) => void;
  setMulId: (mulId: string) => void;
  setYear: (year: number) => void;
  setRulesLevel: (rulesLevel: TState['rulesLevel']) => void;
};

export function modifiedPatch<TPatch extends object>(
  patch: TPatch,
): TPatch & { isModified: true; lastModifiedAt: number } {
  return {
    ...patch,
    isModified: true,
    lastModifiedAt: Date.now(),
  };
}

export function modificationPatch(modified = true): {
  isModified: boolean;
  lastModifiedAt: number;
} {
  return {
    isModified: modified,
    lastModifiedAt: Date.now(),
  };
}

export function createUnitIdentityActions<TState extends UnitIdentityState>(
  set: IdentitySet<TState>,
): UnitIdentityActions<TState> {
  return {
    setName: (name) => set(modifiedPatch({ name }) as Partial<TState>),

    setChassis: (chassis) =>
      set(
        (state) =>
          modifiedPatch({
            chassis,
            name: composeUnitName(chassis, state.model),
          }) as Partial<TState>,
      ),

    setModel: (model) =>
      set(
        (state) =>
          modifiedPatch({
            model,
            name: composeUnitName(state.chassis, model),
          }) as Partial<TState>,
      ),

    setMulId: (mulId) => set(modifiedPatch({ mulId }) as Partial<TState>),

    setYear: (year) => set(modifiedPatch({ year }) as Partial<TState>),

    setRulesLevel: (rulesLevel) =>
      set(modifiedPatch({ rulesLevel }) as Partial<TState>),
  };
}

export function pickPersistedUnitIdentity<
  TState extends PersistedUnitIdentityState,
>(
  state: TState,
): Pick<
  TState,
  'id' | 'name' | 'chassis' | 'model' | 'mulId' | 'year' | 'rulesLevel'
> {
  return {
    id: state.id,
    name: state.name,
    chassis: state.chassis,
    model: state.model,
    mulId: state.mulId,
    year: state.year,
    rulesLevel: state.rulesLevel,
  };
}

export function pickPersistedUnitIdentityWithClanName<
  TState extends PersistedUnitIdentityState & { clanName: string },
>(
  state: TState,
): Pick<
  TState,
  | 'id'
  | 'name'
  | 'chassis'
  | 'model'
  | 'mulId'
  | 'year'
  | 'rulesLevel'
  | 'clanName'
> {
  return {
    ...pickPersistedUnitIdentity(state),
    clanName: state.clanName,
  };
}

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
