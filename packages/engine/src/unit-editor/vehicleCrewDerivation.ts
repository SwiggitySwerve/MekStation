/**
 * Derived vehicle crew at the editor's boundaries (STEP-4-ACCEPTANCE A): load,
 * restore and every store update write the one owner's result
 * (utils/construction/vehicle/crew.ts), and the customizer re-derives once the
 * catalog is ready. Mounts resolve through the status bar's own gate
 * (services/equipment/catalogMountedEquipment.ts). While the crew cannot be
 * derived (catalog not ready, an unresolved mount) the state reads unknown
 * (null); a stored count is never kept.
 */
import type { StateCreator, StoreApi, StoreMutatorIdentifier } from 'zustand';

import type { IEquipmentItem } from '@/types/equipment';

import { resolveCatalogMountedEquipment } from '@/services/equipment/catalogMountedEquipment';
import { deriveVehicleCrew } from '@/utils/construction/vehicle/crew';

import type { VehicleState } from './vehicleState';

export function resolveVehicleCrewEquipment(
  equipmentId: string,
  isAmmo?: boolean,
): IEquipmentItem | undefined {
  return resolveCatalogMountedEquipment(equipmentId, isAmmo);
}

export function withDerivedVehicleCrew<TState extends VehicleState>(
  state: TState,
): TState {
  const crew = deriveVehicleCrew(state, resolveVehicleCrewEquipment);
  return crew === state.crewSize ? state : { ...state, crewSize: crew };
}

/**
 * Re-derive a store's crew from its current facts (for example once the catalog
 * is ready). Writes `crewSize` alone; modification flags are untouched.
 */
export function rederiveVehicleCrew<TState extends VehicleState>(
  store: StoreApi<TState>,
): void {
  const state = store.getState();
  const derived = withDerivedVehicleCrew(state);
  if (derived !== state)
    store.setState({ crewSize: derived.crewSize } as Partial<TState>);
}

/**
 * Wrap a store creator so every update re-derives the crew from the current
 * facts (M19). Only `crewSize` is written after the update; modification flags
 * stay as the edit that triggered it left them.
 */
export function withCrewDerivedOnSet<
  TState extends VehicleState,
  Mis extends [StoreMutatorIdentifier, unknown][],
  Mos extends [StoreMutatorIdentifier, unknown][],
>(
  creator: StateCreator<TState, Mis, Mos, TState>,
): StateCreator<TState, Mis, Mos, TState> {
  return (set, get, api) => {
    const setAndDerive = (partial: never, replace?: never) => {
      (set as (partial: unknown, replace?: unknown) => void)(partial, replace);
      const state = get();
      const derived = withDerivedVehicleCrew(state);
      if (derived !== state)
        (set as (partial: Partial<TState>) => void)({
          crewSize: derived.crewSize,
        } as Partial<TState>);
    };
    return creator(setAndDerive as typeof set, get, api);
  };
}
